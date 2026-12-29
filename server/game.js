// XP and coins for reading, and the shop where they are spent: themes, badges, avatars, voices and more.
import express from "express";
import { coinsOf, equippedOf, gameOf } from "./account.js";
import { adminsOf, isAdmin } from "./billing.js";
import { transaction } from "./db.js";
import { check, int, optional, text } from "./http.js";

export const KINDS = ["shelf", "room", "avatar", "badge", "cover", "premium", "voice", "certificate"];
// Worn items occupy one slot each; premium days, voices and certificates are used rather than worn.
const SLOT = { shelf: "shelf", room: "room", avatar: "avatar", badge: "badge", cover: "cover" };

const RATES = { perMinute: 2, minutesPerCoin: 5, book: [100, 25], dayGoal: [30, 10], monthGoal: [150, 50] };
const STREAKS = { 3: [20, 5], 7: [50, 15], 14: [100, 30], 30: [250, 75], 60: [400, 120], 100: [600, 200], 365: [2000, 600] };

// Every award has a unique (user, kind, ref), so checking twice never pays twice.
export function earn(db, userId, kind, ref, xp, coins, label, at = new Date().toISOString()) {
    return db.prepare("INSERT OR IGNORE INTO xp_events (user_id, kind, ref, xp, coins, label, at) VALUES (?,?,?,?,?,?,?)")
        .run(userId, kind, String(ref), xp, coins, label, at).changes > 0;
}

// Consecutive days with reading, counting back from `date`.
export function streakEnding(db, userId, date) {
    const days = new Set(db.prepare("SELECT day FROM log WHERE user_id = ? AND minutes > 0").all(userId).map((r) => r.day));
    let length = 0;
    let at = Date.parse(`${date}T00:00:00Z`);
    while (days.has(new Date(at).toISOString().slice(0, 10))) { length++; at -= 86400_000; }
    return { length, start: new Date(at + 86400_000).toISOString().slice(0, 10) };
}

// Big milestones: every 100 pages read, 10 questions asked and 5 listening chapters finished pay a lump of XP.
// The number reached decides how many have been paid, and each one is stored once.
export const MILESTONE_XP = { pages: 1000, questions: 999, chapters: 1000 };
export function awardMilestones(db, userId, at) {
    const one = (sql) => db.prepare(sql).get(userId).n;
    const pages = one("SELECT coalesce(sum(pages), 0) AS n FROM log WHERE user_id = ?");
    for (let k = 1; k <= Math.floor(pages / 100); k++) earn(db, userId, "pages", k, MILESTONE_XP.pages, 0, `${k * 100} pages read`, at);
    const asked = one("SELECT coalesce(sum(queries), 0) AS n FROM log WHERE user_id = ?");
    for (let k = 1; k <= Math.floor(asked / 10); k++) earn(db, userId, "questions", k, MILESTONE_XP.questions, 0, `${k * 10} questions asked`, at);
    const heard = one("SELECT count(*) AS n FROM xp_events WHERE user_id = ? AND kind = 'chapter'");
    for (let k = 1; k <= Math.floor(heard / 5); k++) earn(db, userId, "chapters", k, MILESTONE_XP.chapters, 0, `${k * 5} chapters heard`, at);
}

// Moving the listening place past the end of a chapter completes it. Only as many chapters count as the
// minutes really listened allow (a minute of audio each at least), so the place can't just be dragged to the end.
export function awardChapters(db, userId, doc, listenPage, chapters, at = new Date().toISOString()) {
    if (!Array.isArray(chapters) || !chapters.length) return;
    const seconds = db.prepare("SELECT coalesce(sum(listen), 0) AS n FROM log WHERE user_id = ?").get(userId).n;
    const have = () => db.prepare("SELECT count(*) AS n FROM xp_events WHERE user_id = ? AND kind = 'chapter'").get(userId).n;
    chapters.forEach((c, i) => {
        const end = i + 1 < chapters.length ? chapters[i + 1].page - 1 : doc.pages;
        const done = i + 1 < chapters.length ? listenPage > end : listenPage >= doc.pages;
        if (done && have() < Math.floor(seconds / 60)) earn(db, userId, "chapter", `${doc.id}:${i}`, 0, 0, "Chapter heard", at);
    });
    awardMilestones(db, userId, at);
}

// Called when a reading session is saved.
export function awardSession(db, userId, { date, minutes, ref, book, finished, at }) {
    if (minutes > 0) {
        earn(db, userId, "session", ref, minutes * RATES.perMinute, Math.floor(minutes / RATES.minutesPerCoin), `Read ${minutes} min`, at);
    }
    if (finished) earn(db, userId, "book", book.id, RATES.book[0], RATES.book[1], `Finished ${book.title}`, at);
    const { length, start } = streakEnding(db, userId, date);
    if (STREAKS[length]) earn(db, userId, "streak", `${length}:${start}`, ...STREAKS[length], `${length}-day streak`, at);
    // The first full week in a row pays extra, once, and opens two more PDFs for the AI Reader (see account.js).
    if (length >= 7) earn(db, userId, "first-week", "1", 500, 150, "First 7-day streak bonus", at);
    awardMilestones(db, userId, at);
}

export const awardDayGoal = (db, userId, date) => earn(db, userId, "day-goal", date, ...RATES.dayGoal, "Daily goal met");
export const awardMonthGoal = (db, userId, month) => earn(db, userId, "month-goal", month, ...RATES.monthGoal, "Monthly goal met");

const DEFAULT_REWARDS = [
    ["shelf", "Walnut shelf", "Dark walnut boards for your Library shelf.", 200, 80, "walnut"],
    ["shelf", "Sage shelf", "A soft green painted shelf.", 400, 150, "sage"],
    ["badge", "Bookworm badge", "Shown next to your name.", 150, 60, "🐛 Bookworm"],
    ["badge", "Night owl badge", "For those who read by lamplight.", 600, 200, "🦉 Night owl"],
    ["avatar", "Candle avatar", "A little flame beside your name.", 100, 40, "🕯️"],
    ["avatar", "Fox avatar", "A clever fox for your profile.", 300, 120, "🦊"],
    ["cover", "Gilded covers", "A gold frame for books without a cover picture.", 500, 200, "gilt"],
    ["room", "Candlelight reading room", "A warmer glow for the whole site.", 350, 140, "candle"],
    ["room", "Evergreen reading room", "Library-green walls.", 800, 300, "evergreen"],
    ["premium", "3 days of Premium", "Every limit lifted for three days. Buy it again whenever you like.", 0, 250, "3"],
    ["voice", "Exclusive voice pack", "Unlocks the voices Kavya, Ishita and Shreya in The Listening Room.", 1000, 400, "kavya,ishita,shreya"],
    ["certificate", "Reading achievement certificate", "A printable certificate with your books, hours and level.", 750, 300, "reader"],
];

// The first time only. Afterwards the owner's edits and removals are never undone.
export function seedRewards(db) {
    if (db.prepare("SELECT 1 FROM settings WHERE key = 'rewardsSeeded'").get()) return;
    const add = db.prepare("INSERT INTO reward_catalog (kind, title, description, xp, coins, effect, repeatable, sort) VALUES (?,?,?,?,?,?,?,?)");
    DEFAULT_REWARDS.forEach(([kind, title, about, xp, coins, effect], i) => add.run(kind, title, about, xp, coins, effect, kind === "premium" ? 1 : 0, i));
    db.prepare("INSERT INTO settings VALUES ('rewardsSeeded', '1')").run();
}

export function gameRoutes(db, stateOf, { clock = Date.now, admins = adminsOf() } = {}) {
    const router = express.Router();

    const shop = (userId) => {
        const owned = new Map(db.prepare("SELECT reward_id, count(*) AS n FROM redemptions WHERE user_id = ? GROUP BY reward_id").all(userId).map((r) => [r.reward_id, r.n]));
        const worn = new Set(Object.values(equippedOf(db, userId)).map((e) => e.id));
        const { xp, coins } = coinsOf(db, userId);
        const rows = db.prepare("SELECT * FROM reward_catalog ORDER BY sort, id").all().filter((r) => r.active || owned.has(r.id));
        const rewards = rows.map((r) => ({
            id: r.id, kind: r.kind, title: r.title, description: r.description, xp: r.xp, coins: r.coins, effect: r.effect,
            repeatable: Boolean(r.repeatable), active: Boolean(r.active),
            owned: owned.has(r.id), times: owned.get(r.id) ?? 0, equipped: worn.has(r.id), equippable: r.kind in SLOT,
            canXp: r.xp > 0 && xp >= r.xp && !r.repeatable && !owned.has(r.id),
            canCoins: r.coins > 0 && coins >= r.coins && (r.repeatable || !owned.has(r.id)),
        }));
        const next = rewards.filter((r) => r.active && !r.owned && r.xp > xp).sort((a, b) => a.xp - b.xp)[0] ?? null;
        const history = db.prepare("SELECT id, title, method, spentCoins, at FROM redemptions WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(userId).map((r) => ({ ...r }));
        const events = db.prepare("SELECT label, xp, coins, at FROM xp_events WHERE user_id = ? AND (xp > 0 OR coins > 0) ORDER BY id DESC LIMIT 12").all(userId).map((r) => ({ ...r }));
        return { game: gameOf(db, userId, clock()), rewards, next, history, events };
    };
    const reply = (req) => ({ ...shop(req.user.id), admin: isAdmin(req.user, admins) });
    const reward = (id) => {
        const row = db.prepare("SELECT * FROM reward_catalog WHERE id = ?").get(Number(id));
        check(row, "No such reward", 404);
        return row;
    };
    router.get("/shop", (req, res) => res.json(reply(req)));

    router.post("/shop/:id/redeem", (req, res) => {
        const r = reward(req.params.id);
        const method = req.body?.method;
        check(method === "xp" || method === "coins", "Choose XP or coins");
        const have = coinsOf(db, req.user.id);
        const owned = db.prepare("SELECT 1 FROM redemptions WHERE user_id = ? AND reward_id = ?").get(req.user.id, r.id);
        check(r.active, "That reward is no longer offered", 410);
        check(!owned || r.repeatable, "You already have that");
        if (method === "xp") {
            check(r.xp > 0 && !r.repeatable, "That reward can't be unlocked with XP");
            check(have.xp >= r.xp, `You need ${r.xp} XP for that. You have ${have.xp}.`, 402);
        } else {
            check(r.coins > 0, "That reward can't be bought with coins");
            check(have.coins >= r.coins, `You need ${r.coins} coins for that. You have ${have.coins}.`, 402);
        }
        transaction(db, () => {
            db.prepare("INSERT INTO redemptions (user_id, reward_id, title, method, spentCoins, at) VALUES (?,?,?,?,?,?)")
                .run(req.user.id, r.id, r.title, method, method === "coins" ? r.coins : 0, new Date(clock()).toISOString());
            if (r.kind === "premium") {
                const days = Math.max(1, Number.parseInt(r.effect, 10) || 1);
                const now = clock();
                const until = db.prepare("SELECT premiumUntil FROM users WHERE id = ?").get(req.user.id).premiumUntil;
                db.prepare("UPDATE users SET premiumUntil = ? WHERE id = ?").run(Math.max(until, now) + days * 86400_000, req.user.id);
            } else if (r.kind in SLOT) {
                db.prepare("INSERT OR REPLACE INTO equipped (user_id, slot, reward_id) VALUES (?,?,?)").run(req.user.id, SLOT[r.kind], r.id);
            }
        });
        res.json({ ...reply(req), state: stateOf(req) });
    });

    router.post("/shop/:id/equip", (req, res) => {
        const r = reward(req.params.id);
        check(r.kind in SLOT, "That reward can't be worn");
        check(db.prepare("SELECT 1 FROM redemptions WHERE user_id = ? AND reward_id = ?").get(req.user.id, r.id), "Unlock it first", 403);
        if (req.body?.off) db.prepare("DELETE FROM equipped WHERE user_id = ? AND slot = ?").run(req.user.id, SLOT[r.kind]);
        else db.prepare("INSERT OR REPLACE INTO equipped (user_id, slot, reward_id) VALUES (?,?,?)").run(req.user.id, SLOT[r.kind], r.id);
        res.json({ ...reply(req), state: stateOf(req) });
    });

    // What the certificate says: only numbers the database can back up.
    router.get("/certificate", (req, res) => {
        const owned = db.prepare("SELECT 1 FROM redemptions r JOIN reward_catalog c ON c.id = r.reward_id WHERE r.user_id = ? AND c.kind = 'certificate'").get(req.user.id);
        check(owned, "Unlock the certificate in Rewards first", 403);
        const g = gameOf(db, req.user.id, clock());
        const one = (sql) => db.prepare(sql).get(req.user.id).n;
        res.json({
            name: req.user.name, level: g.level, xp: g.xp,
            booksFinished: one("SELECT count(*) AS n FROM books WHERE user_id = ? AND status = 'done'"),
            hours: Math.round(one("SELECT coalesce(sum(minutes), 0) AS n FROM log WHERE user_id = ?") / 6) / 10,
            pages: one("SELECT coalesce(sum(pages), 0) AS n FROM log WHERE user_id = ?"),
            date: new Date(clock()).toISOString().slice(0, 10),
        });
    });

    const requireAdmin = (req, res, next) => {
        check(isAdmin(req.user, admins), "Only the library owner can do that", 403);
        next();
    };
    const fields = (body, base = {}) => {
        const next = { ...base };
        if (body.kind !== undefined) { check(KINDS.includes(body.kind), `kind must be one of ${KINDS.join(", ")}`); next.kind = body.kind; }
        if (body.title !== undefined) next.title = text(body.title, "title", 80);
        if (body.description !== undefined) next.description = optional(body.description, "description", 300);
        if (body.xp !== undefined) next.xp = int(body.xp, "xp", 0, 1e7);
        if (body.coins !== undefined) next.coins = int(body.coins, "coins", 0, 1e7);
        if (body.effect !== undefined) next.effect = optional(String(body.effect), "effect", 120);
        if (body.active !== undefined) next.active = body.active ? 1 : 0;
        if (body.repeatable !== undefined) next.repeatable = body.repeatable ? 1 : 0;
        check(next.kind && next.title, "A reward needs a kind and a title");
        check(next.xp > 0 || next.coins > 0, "Give the reward an XP or a coin price");
        return next;
    };

    router.get("/admin/shop", requireAdmin, (req, res) => res.json({ rewards: db.prepare("SELECT * FROM reward_catalog ORDER BY sort, id").all().map((r) => ({ ...r, active: Boolean(r.active), repeatable: Boolean(r.repeatable) })) }));

    router.post("/admin/shop", requireAdmin, (req, res) => {
        const b = fields(req.body ?? {}, { xp: 0, coins: 0, description: "", effect: "", active: 1, repeatable: 0 });
        const sort = db.prepare("SELECT coalesce(max(sort), 0) + 1 AS n FROM reward_catalog").get().n;
        db.prepare("INSERT INTO reward_catalog (kind, title, description, xp, coins, effect, repeatable, active, sort) VALUES (?,?,?,?,?,?,?,?,?)")
            .run(b.kind, b.title, b.description, b.xp, b.coins, b.effect, b.repeatable, b.active, sort);
        res.status(201).json(reply(req));
    });

    router.patch("/admin/shop/:id", requireAdmin, (req, res) => {
        const b = fields(req.body ?? {}, reward(req.params.id));
        db.prepare("UPDATE reward_catalog SET kind=?, title=?, description=?, xp=?, coins=?, effect=?, repeatable=?, active=? WHERE id=?")
            .run(b.kind, b.title, b.description, b.xp, b.coins, b.effect, b.repeatable, b.active, b.id);
        res.json(reply(req));
    });

    // A reward nobody has unlocked is deleted. One that has been unlocked is only hidden, so history keeps its name.
    router.delete("/admin/shop/:id", requireAdmin, (req, res) => {
        const r = reward(req.params.id);
        if (db.prepare("SELECT 1 FROM redemptions WHERE reward_id = ?").get(r.id)) db.prepare("UPDATE reward_catalog SET active = 0 WHERE id = ?").run(r.id);
        else db.prepare("DELETE FROM reward_catalog WHERE id = ?").run(r.id);
        res.json(reply(req));
    });

    return router;
}
