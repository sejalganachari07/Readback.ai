// Who is on which plan, what the plan allows, and the XP and coins a reader has earned.
// Everything here only reads the database, so db.js can call it when it builds the app's state.
import { existsSync, readFileSync } from "node:fs";

export const PERK_XP = 2000;
export const STARTER_BOOKS = 4; // the sample shelf every new account gets; it never counts toward the free limit

// Default prices are the owner's (99 monthly, 899 yearly). Change them, add checkout links, in a JSON file or PLANS_JSON.
const DEFAULTS = {
    free: { books: 5, ask: 2, listen: 2 },
    plans: [
        { id: "monthly", name: "Monthly", interval: "month", days: 30, price: 99, currency: "INR", checkoutUrl: null },
        { id: "yearly", name: "Yearly", interval: "year", days: 365, price: 899, currency: "INR", checkoutUrl: null },
    ],
    billingPortalUrl: null,
    selfServe: false, // true only for demos: upgrading then takes effect without any payment
};

const whole = (v, fallback) => (v === null || (Number.isInteger(v) && v >= 0) ? v : fallback);

export function loadPlans(env = process.env) {
    let given = {};
    try {
        if (env.PLANS_JSON) given = JSON.parse(env.PLANS_JSON);
        else if (env.PLANS_FILE && existsSync(env.PLANS_FILE)) given = JSON.parse(readFileSync(env.PLANS_FILE, "utf8"));
    } catch (e) {
        console.error(`Plans config ignored: ${e.message}`);
    }
    const plans = Array.isArray(given.plans) && given.plans.length
        ? given.plans.filter((p) => p && /^[a-z0-9-]{1,20}$/.test(p.id) && Number.isInteger(p.days) && p.days > 0)
            .map((p) => ({ interval: "", price: null, currency: null, checkoutUrl: null, ...p, name: p.name || p.id }))
        : DEFAULTS.plans;
    return {
        free: {
            books: whole(given.free?.books, DEFAULTS.free.books),
            ask: whole(given.free?.ask, DEFAULTS.free.ask),
            listen: whole(given.free?.listen, DEFAULTS.free.listen),
        },
        plans,
        billingPortalUrl: given.billingPortalUrl || null,
        selfServe: given.selfServe === true || env.PLANS_SELF_SERVE === "1",
    };
}

let config = loadPlans();
export const configure = (next) => { config = next; };
export const plansConfig = () => config;

// Voices kept for readers who earned them (or have Premium). The rest are open to everyone.
export const EXCLUSIVE_VOICES = ["kavya", "ishita", "shreya"];

// Level L starts at 50 * L * (L - 1) XP: 100 for level 2, 300 for level 3, 600 for level 4...
export const xpFor = (level) => 50 * level * (level - 1);
export const levelOf = (xp) => Math.max(1, Math.floor(0.5 + Math.sqrt(0.25 + xp / 50)));

const monthOf = (now) => new Date(now).toISOString().slice(0, 7);

function premiumOf(db, userId, now) {
    const sub = db.prepare("SELECT plan, startedAt, periodEnd, cancelAtPeriodEnd FROM subscriptions WHERE user_id = ?").get(userId);
    const until = db.prepare("SELECT premiumUntil FROM users WHERE id = ?").get(userId)?.premiumUntil ?? 0;
    const paid = sub && sub.periodEnd > now ? { ...sub } : null;
    return { sub: sub ? { ...sub } : null, paid, until, premium: Boolean(paid) || until > now };
}

export const isPremium = (db, userId, now = Date.now()) => premiumOf(db, userId, now).premium;

export function accountOf(db, userId, now = Date.now()) {
    const { sub, paid, until, premium } = premiumOf(db, userId, now);
    const count = (sql) => db.prepare(sql).get(userId).n;
    const month = `${monthOf(now)}-%`;
    const log = db.prepare(`SELECT coalesce(sum(queries), 0) AS q, coalesce(sum(listen), 0) AS l,
                            coalesce(sum(CASE WHEN day LIKE ? THEN queries END), 0) AS qm,
                            coalesce(sum(CASE WHEN day LIKE ? THEN listen END), 0) AS lm FROM log WHERE user_id = ?`).get(month, month, userId);
    const plan = paid ? config.plans.find((p) => p.id === paid.plan) : null;
    // Earned perks: 2000 XP adds 5 books; the first 7-day streak adds 2 PDFs to each AI Reader tab.
    const earned = coinsOf(db, userId).xp;
    const perks = {
        extraBooks: earned >= PERK_XP ? 5 : 0, perkXp: PERK_XP,
        extraAi: db.prepare("SELECT 1 FROM xp_events WHERE user_id = ? AND kind = 'first-week'").get(userId) ? 2 : 0,
    };
    const add = (n, extra) => (n === null ? null : n + extra);
    const free = {
        books: add(config.free.books, perks.extraBooks),
        ask: add(config.free.ask, perks.extraAi),
        listen: add(config.free.listen, perks.extraAi),
        pdfs: add(config.free.books, perks.extraBooks + perks.extraAi),
    };
    return {
        perks,
        premium,
        source: paid ? "subscription" : until > now ? "reward" : null,
        plan: paid?.plan ?? null,
        planName: plan?.name ?? paid?.plan ?? null,
        periodEnd: paid?.periodEnd ?? null,
        cancelAtPeriodEnd: Boolean(paid?.cancelAtPeriodEnd),
        premiumUntil: until > now ? until : null,
        expired: Boolean(sub && !paid && !(until > now)), // had a plan once
        limits: premium ? { books: null, ask: null, listen: null, pdfs: null } : free,
        usage: {
            books: count("SELECT count(*) AS n FROM books WHERE user_id = ? AND starter = 0"),
            ask: count("SELECT count(*) AS n FROM documents WHERE user_id = ? AND askUsed = 1"),
            listen: count("SELECT count(*) AS n FROM documents WHERE user_id = ? AND listenUsed = 1"),
            pdfs: count("SELECT count(*) AS n FROM documents WHERE user_id = ?"),
            queries: log.q, queriesMonth: log.qm,
            listenMinutes: Math.round(log.l / 60), listenMinutesMonth: Math.round(log.lm / 60),
        },
    };
}

export function coinsOf(db, userId) {
    const earned = db.prepare("SELECT coalesce(sum(xp), 0) AS xp, coalesce(sum(coins), 0) AS coins FROM xp_events WHERE user_id = ?").get(userId);
    const spent = db.prepare("SELECT coalesce(sum(spentCoins), 0) AS n FROM redemptions WHERE user_id = ?").get(userId).n;
    return { xp: earned.xp, coins: earned.coins - spent, earnedCoins: earned.coins, spent };
}

// What the reader has put on: one item per slot (shelf, room, avatar, badge, cover).
export function equippedOf(db, userId) {
    const rows = db.prepare(`SELECT e.slot, c.effect, c.title, c.id FROM equipped e JOIN reward_catalog c ON c.id = e.reward_id WHERE e.user_id = ?`).all(userId);
    return Object.fromEntries(rows.map((r) => [r.slot, { id: r.id, effect: r.effect, title: r.title }]));
}

export function voicesOf(db, userId) {
    const rows = db.prepare(`SELECT c.effect FROM redemptions r JOIN reward_catalog c ON c.id = r.reward_id
                             WHERE r.user_id = ? AND c.kind = 'voice'`).all(userId);
    return [...new Set(rows.flatMap((r) => r.effect.split(",").map((v) => v.trim()).filter(Boolean)))];
}

export const canUseVoice = (db, userId, voice, now = Date.now()) =>
    !EXCLUSIVE_VOICES.includes(voice) || isPremium(db, userId, now) || voicesOf(db, userId).includes(voice);

export function gameOf(db, userId, now = Date.now()) {
    const { xp, coins } = coinsOf(db, userId);
    const level = levelOf(xp);
    const premium = isPremium(db, userId, now);
    const unlocked = voicesOf(db, userId);
    return {
        xp, coins, level,
        levelStart: xpFor(level), nextLevelAt: xpFor(level + 1),
        equipped: equippedOf(db, userId),
        voices: EXCLUSIVE_VOICES.filter((v) => premium || unlocked.includes(v)),
        lockedVoices: EXCLUSIVE_VOICES.filter((v) => !premium && !unlocked.includes(v)),
    };
}
