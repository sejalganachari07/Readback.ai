import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fake, finish, roomy, start, signUp } from "./helpers.js";
import { loadPlans } from "../server/account.js";
import { openDb } from "../server/db.js";

// A minimal PDF with one string of text per page, wrapped to stay inside the page.
function makePdf(lines) {
    const kids = lines.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
    const objects = [
        "<</Type/Catalog/Pages 2 0 R>>",
        `<</Type/Pages/Count ${lines.length}/Kids[${kids}]>>`,
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ];
    lines.forEach((line, i) => {
        const stream = `BT /F1 8 Tf 10 TL 20 1980 Td ${(line.match(/.{1,80}/g) ?? []).map((l) => `(${l}) Tj T*`).join(" ")} ET`;
        objects.push(
            `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 2000]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`,
            `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
        );
    });
    let pdf = "%PDF-1.4\n";
    const at = objects.map((o, i) => {
        const offset = pdf.length;
        pdf += `${i + 1} 0 obj${o}endobj\n`;
        return `${String(offset).padStart(10, "0")} 00000 n \n`;
    });
    const xref = pdf.length;
    const size = objects.length + 1;
    return `${pdf}xref\n0 ${size}\n0000000000 65535 f \n${at.join("")}trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}

const plans = { ...loadPlans({}), selfServe: true, free: { books: 5, ask: 2, listen: 2 } };
const speech = { translate: async () => "x", speak: async () => "QUJD" };
const ask = async () => "An answer [D1 p.1]";
let server, base, db;
const date = "2027-01-10";
const book = (n) => ({ title: `Book ${n}`, author: "Someone", pages: 100 });
const upload = (user, n) => user.request("POST", `/documents?name=Doc${n}`, makePdf([`Words for document ${n} about whales and the sea. `.repeat(8)]), "application/pdf");

before(async () => {
    db = openDb(":memory:");
    ({ server, base } = await start({ plans, ask, speech, admins: ["owner"] }, db));
});
after(() => server.close());

test("free readers can add five books of their own; the sample shelf doesn't count", async () => {
    const { call } = await signUp(base, "Free1");
    const [, state] = await call("GET", "/state");
    assert.equal(state.books.length, 4);
    assert.deepEqual(state.account.limits, { books: 5, ask: 2, listen: 2, pdfs: 5 });
    assert.equal(state.account.usage.books, 0);
    for (let n = 1; n <= 5; n++) assert.equal((await call("POST", "/books", book(n)))[0], 201);
    const [status, body] = await call("POST", "/books", book(6));
    assert.equal(status, 402);
    assert.equal(body.code, "limit");
    assert.match(body.error, /Premium/);
    assert.equal((await call("GET", "/state"))[1].account.usage.books, 5);
});

test("Ask your Book and the Listening Room each work on two books on the free plan", async () => {
    const { call, request } = await signUp(base, "Free2");
    const ids = [];
    for (let n = 1; n <= 3; n++) ids.push((await (await upload({ request }, n)).json()).id);
    assert.equal((await call("POST", "/chat", { question: "Hi?", documentIds: [ids[0]], date }))[0], 200);
    assert.equal((await call("POST", "/chat", { question: "Hi?", documentIds: [ids[1]], date }))[0], 200);
    const [status, body] = await call("POST", "/chat", { question: "Hi?", documentIds: [ids[2]], date });
    assert.equal(status, 402);
    assert.equal(body.code, "limit");
    // a book that already has a place keeps working
    assert.equal((await call("POST", "/chat", { question: "Again?", documentIds: [ids[0]], date }))[0], 200);
    // listening has its own two places
    const say = (id) => call("POST", `/documents/${id}/audio`, { page: 1, sentence: 0, voice: "shubh", language: "en-IN" });
    assert.equal((await say(ids[2]))[0], 200);
    assert.equal((await say(ids[0]))[0], 200);
    assert.equal((await say(ids[1]))[0], 402);
    const [, state] = await call("GET", "/state");
    assert.equal(state.account.usage.ask, 2);
    assert.equal(state.account.usage.listen, 2);
});

test("AI questions and listening minutes are counted apart", async () => {
    const { call, request } = await signUp(base, "Counter");
    const id = (await (await upload({ request }, 1)).json()).id;
    await call("POST", "/chat", { question: "One?", documentIds: [id], date });
    await call("POST", "/chat", { question: "Two?", documentIds: [id], date });
    await call("POST", "/listen", { seconds: 180, date });
    const { account } = (await call("GET", "/state"))[1];
    assert.equal(account.usage.queries, 2);
    assert.equal(account.usage.listenMinutes, 3);
});

test("a plan lifts the limits for its length and then lapses", async () => {
    const { call } = await signUp(base, "Payer");
    for (let n = 1; n <= 5; n++) await call("POST", "/books", book(n));
    assert.equal((await call("POST", "/books", book(6)))[0], 402);
    const [, info] = await call("GET", "/plans");
    assert.deepEqual(info.plans.map((p) => p.id), ["monthly", "yearly"]);
    assert.deepEqual(info.plans.map((p) => p.price), [99, 899]);
    const [status, state] = await call("POST", "/subscription", { plan: "monthly" });
    assert.equal(status, 200);
    assert.equal(state.account.premium, true);
    assert.equal(state.account.limits.books, null);
    assert.equal((await call("POST", "/books", book(6)))[0], 201);
    assert.equal((await call("PATCH", "/subscription", { cancelAtPeriodEnd: true }))[1].account.cancelAtPeriodEnd, true);
    const before = fake.now;
    fake.now += 31 * 86400_000; // away so long the sign-in ended too, so sign in again
    const back = await fetch(`${base}/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Payer", password: "long enough" }) });
    const cookie = back.headers.get("set-cookie").split(";")[0];
    const lapsed = (await (await fetch(`${base}/state`, { headers: { cookie } })).json()).account;
    assert.equal(lapsed.premium, false);
    assert.equal(lapsed.expired, true);
    assert.equal(lapsed.limits.books, 5);
    fake.now = before;
});

test("without a payment setup, a plan can't be bought and a checkout link is passed on", async () => {
    const closed = openDb(":memory:");
    const shop = await start({ plans: { ...plans, selfServe: false, plans: [{ ...plans.plans[0], checkoutUrl: "https://pay.example/m" }, plans.plans[1]] } }, closed);
    const { call } = await signUp(shop.base, "Browser");
    assert.equal((await call("POST", "/subscription", { plan: "monthly" }))[1].checkoutUrl, "https://pay.example/m");
    const [status] = await call("POST", "/subscription", { plan: "yearly" });
    assert.equal(status, 501);
    shop.server.close();
    (await import("../server/account.js")).configure(plans);
});

test("only the owner can grant a plan", async () => {
    const reader = await signUp(base, "Plain");
    const owner = await signUp(base, "Owner");
    assert.equal((await reader.call("POST", "/admin/grant", { name: "Plain", plan: "yearly" }))[0], 403);
    const [status, body] = await owner.call("POST", "/admin/grant", { name: "plain", plan: "yearly" });
    assert.equal(status, 200);
    assert.equal(body.account.plan, "yearly");
    assert.equal((await reader.call("GET", "/state"))[1].account.premium, true);
});

test("reading earns XP and coins once, and finishing a book adds a bonus", async () => {
    const { call } = await signUp(base, "Xp");
    const books = (await call("GET", "/state"))[1].books;
    const pride = books.find((b) => b.title === "Pride and Prejudice");
    await finish(call, { bookId: pride.id, minutes: 10, endPage: 130, date });
    let g = (await call("GET", "/state"))[1].game;
    assert.equal(g.xp, 20); // 2 XP a minute
    assert.equal(g.coins, 2); // 1 coin for every 5 minutes
    assert.equal(g.level, 1);
    await finish(call, { bookId: pride.id, minutes: 1, endPage: 432, date });
    g = (await call("GET", "/state"))[1].game;
    // 2 XP for the minute, 100 for the finished book, and 3 x 1000 for passing 100, 200 and 300 pages
    assert.equal(g.xp, 20 + 2 + 100 + 3000);
    assert.equal(g.level, 8);
});

test("every 100 pages read pays 1000 XP, once", async () => {
    const { call } = await signUp(base, "Pager");
    const pride = (await call("GET", "/state"))[1].books[0];
    await finish(call, { bookId: pride.id, minutes: 5, endPage: 150, date }); // 30 pages
    assert.equal((await call("GET", "/state"))[1].game.xp, 10);
    await finish(call, { bookId: pride.id, minutes: 5, endPage: 230, date }); // 110 pages in all
    const g = (await call("GET", "/state"))[1].game;
    assert.equal(g.xp, 20 + 1000);
    const events = (await call("GET", "/shop"))[1].events.map((e) => e.label);
    assert.ok(events.includes("100 pages read"));
});

test("every 10 questions pays 999 XP", async () => {
    const { call, request } = await signUp(base, "Curious");
    const id = (await (await upload({ request }, 1)).json()).id;
    for (let n = 1; n <= 9; n++) await call("POST", "/chat", { question: `Q${n}?`, documentIds: [id], date });
    assert.equal((await call("GET", "/state"))[1].game.xp, 0);
    await call("POST", "/chat", { question: "Q10?", documentIds: [id], date });
    assert.equal((await call("GET", "/state"))[1].game.xp, 999);
});

test("5 finished listening chapters pay 1000 XP, and only as far as real listening goes", async () => {
    const { call, request } = await signUp(base, "Hearer");
    const id = (await (await upload({ request }, 1)).json()).id;
    const chapters = Array.from({ length: 6 }, (_, i) => ({ title: `Chapter ${i + 1}`, page: i + 1 }));
    db.prepare("UPDATE documents SET chapters = ?, pages = 6 WHERE id = ?").run(JSON.stringify(chapters), id);
    // dragging to the end without listening earns nothing
    await call("PATCH", `/documents/${id}`, { listenPage: 6 });
    assert.equal((await call("GET", "/state"))[1].game.xp, 0);
    await call("POST", "/listen", { seconds: 600, date });
    await call("PATCH", `/documents/${id}`, { listenPage: 6, listenSentence: 1 });
    assert.equal((await call("GET", "/state"))[1].game.xp, 1000);
    await call("PATCH", `/documents/${id}`, { listenPage: 6, listenSentence: 2 });
    assert.equal((await call("GET", "/state"))[1].game.xp, 1000); // nothing twice
});

test("2000 XP adds 5 books, and the first 7-day streak adds bonus XP and 2 AI Reader PDFs", async () => {
    const { call } = await signUp(base, "Climber");
    const pride = (await call("GET", "/state"))[1].books[0];
    let acct = (await call("GET", "/state"))[1].account;
    assert.equal(acct.limits.books, 5);
    assert.equal(acct.limits.ask, 2);
    for (let d = 1; d <= 7; d++) await finish(call, { bookId: pride.id, minutes: 5, endPage: 120 + d * 40, date: `2027-05-0${d}` });
    const state = (await call("GET", "/state"))[1];
    acct = state.account;
    assert.ok(state.game.xp >= 2000);
    assert.equal(acct.limits.books, 10);
    assert.equal(acct.limits.ask, 4);
    assert.equal(acct.limits.listen, 4);
    assert.equal(acct.limits.pdfs, 12);
    assert.ok(db.prepare("SELECT 1 FROM xp_events WHERE kind = 'first-week' AND user_id = (SELECT id FROM users WHERE name = 'Climber')").get());
    for (let n = 1; n <= 10; n++) assert.equal((await call("POST", "/books", book(n)))[0], 201);
    assert.equal((await call("POST", "/books", book(11)))[0], 402);
    // a second week doesn't pay the first-week bonus again
    const before = state.game.xp;
    await finish(call, { bookId: pride.id, minutes: 5, date: "2027-05-08" });
    const gained = (await call("GET", "/state"))[1].game.xp - before;
    assert.ok(gained < 500);
});

test("meeting the daily goal and streaks pay out once", async () => {
    const { call } = await signUp(base, "Streaky");
    const pride = (await call("GET", "/state"))[1].books[0];
    await call("PUT", "/goal", { goal: 5 });
    for (const d of ["2027-02-01", "2027-02-02", "2027-02-03"]) await finish(call, { bookId: pride.id, minutes: 5, date: d });
    const shop = (await call("GET", "/shop"))[1];
    const labels = shop.events.map((e) => e.label);
    assert.equal(labels.filter((l) => l === "Daily goal met").length, 3);
    assert.equal(labels.filter((l) => l === "3-day streak").length, 1);
    // checking the goal again pays nothing more
    const xp = shop.game.xp;
    await call("PUT", "/goal", { goal: 5, date: "2027-02-03" });
    assert.equal((await call("GET", "/shop"))[1].game.xp, xp);
});

test("rewards unlock with XP or coins, once, and show in the history", async () => {
    const { call } = await signUp(base, "Shopper");
    const shop = (await call("GET", "/shop"))[1];
    assert.ok(shop.rewards.length >= 10);
    const kinds = new Set(shop.rewards.map((r) => r.kind));
    for (const k of ["shelf", "badge", "avatar", "cover", "room", "premium", "voice", "certificate"]) assert.ok(kinds.has(k), k);
    const fox = shop.rewards.find((r) => r.title === "Fox avatar");
    const [status, body] = await call("POST", `/shop/${fox.id}/redeem`, { method: "xp" });
    assert.equal(status, 402);
    assert.match(body.error, /XP/);
    // earn plenty: a long session each day
    const pride = (await call("GET", "/state"))[1].books[0];
    for (let d = 1; d <= 9; d++) await finish(call, { bookId: pride.id, minutes: 120, date: `2027-03-0${d}` });
    const rich = (await call("GET", "/shop"))[1];
    assert.ok(rich.game.xp >= 2000);
    const coinsBefore = rich.game.coins;
    const ok = (await call("POST", `/shop/${fox.id}/redeem`, { method: "xp" }))[1];
    assert.equal(ok.game.coins, coinsBefore); // unlocking with XP spends nothing
    assert.equal(ok.rewards.find((r) => r.id === fox.id).equipped, true);
    assert.equal(ok.game.equipped.avatar.effect, "🦊");
    assert.equal((await call("POST", `/shop/${fox.id}/redeem`, { method: "xp" }))[0], 400);
    const walnut = rich.rewards.find((r) => r.title === "Walnut shelf");
    const paid = (await call("POST", `/shop/${walnut.id}/redeem`, { method: "coins" }))[1];
    assert.equal(paid.game.coins, coinsBefore - walnut.coins);
    assert.deepEqual(paid.history.map((h) => h.title), ["Walnut shelf", "Fox avatar"]);
    // wearing something else, and taking it off
    const candle = rich.rewards.find((r) => r.title === "Candle avatar");
    await call("POST", `/shop/${candle.id}/redeem`, { method: "coins" });
    assert.equal((await call("GET", "/state"))[1].game.equipped.avatar.effect, "🕯️");
    await call("POST", `/shop/${fox.id}/equip`, {});
    assert.equal((await call("GET", "/state"))[1].game.equipped.avatar.effect, "🦊");
    await call("POST", `/shop/${fox.id}/equip`, { off: true });
    assert.equal((await call("GET", "/state"))[1].game.equipped.avatar, undefined);
});

test("temporary Premium and exclusive voices are real rewards", async () => {
    const { call, request } = await signUp(base, "Perks");
    const pride = (await call("GET", "/state"))[1].books[0];
    for (let d = 1; d <= 9; d++) await finish(call, { bookId: pride.id, minutes: 120, date: `2027-04-0${d}` });
    const id = (await (await upload({ request }, 9)).json()).id;
    const say = (voice) => call("POST", `/documents/${id}/audio`, { page: 1, sentence: 0, voice, language: "en-IN" });
    assert.equal((await say("shubh"))[0], 200);
    const locked = await say("kavya");
    assert.equal(locked[0], 403);
    assert.equal(locked[1].code, "voice");
    const rewards = (await call("GET", "/shop"))[1].rewards;
    const pack = rewards.find((r) => r.kind === "voice");
    await call("POST", `/shop/${pack.id}/redeem`, { method: "xp" });
    assert.equal((await say("kavya"))[0], 200);
    const days = rewards.find((r) => r.kind === "premium");
    const got = (await call("POST", `/shop/${days.id}/redeem`, { method: "coins" }))[1].state;
    assert.equal(got.account.premium, true);
    assert.equal(got.account.source, "reward");
    fake.now += 4 * 86400_000;
    assert.equal((await call("GET", "/state"))[1].account.premium, false);
    fake.now -= 4 * 86400_000;
    // premium can be bought again
    db.prepare("INSERT INTO xp_events (user_id, kind, ref, coins, at) SELECT id, 'gift', 'x', 1000, '2027-01-01' FROM users WHERE name = 'Perks'").run();
    assert.equal((await call("POST", `/shop/${days.id}/redeem`, { method: "coins" }))[0], 200);
    // the certificate
    const cert = rewards.find((r) => r.kind === "certificate");
    assert.equal((await call("GET", "/certificate"))[0], 403);
    await call("POST", `/shop/${cert.id}/redeem`, { method: "xp" });
    const [, sheet] = await call("GET", "/certificate");
    assert.equal(sheet.name, "Perks");
    assert.ok(sheet.hours > 0);
});

test("readers can't manage rewards", async () => {
    const reader = await signUp(base, "Nosy");
    assert.equal((await reader.call("POST", "/admin/shop", { kind: "badge", title: "X", coins: 5 }))[0], 403);
    assert.equal((await reader.call("DELETE", "/admin/shop/1"))[0], 403);
});

test("the owner's reward changes reach readers", async () => {
    const ownerDb = openDb(":memory:");
    const world = await start({ plans, admins: ["boss"] }, ownerDb);
    const boss = await signUp(world.base, "Boss");
    const reader = await signUp(world.base, "Reader");
    const made = await boss.call("POST", "/admin/shop", { kind: "badge", title: "Page turner", description: "For fast readers", coins: 5, effect: "📜 Page turner" });
    assert.equal(made[0], 201);
    const added = made[1].rewards.find((r) => r.title === "Page turner");
    assert.ok((await reader.call("GET", "/shop"))[1].rewards.some((r) => r.title === "Page turner"));
    assert.equal((await boss.call("PATCH", `/admin/shop/${added.id}`, { coins: 9999 }))[0], 200);
    assert.equal((await reader.call("GET", "/shop"))[1].rewards.find((r) => r.id === added.id).coins, 9999);
    assert.equal((await boss.call("POST", "/admin/shop", { kind: "nonsense", title: "Bad", coins: 5 }))[0], 400);
    assert.equal((await boss.call("POST", "/admin/shop", { kind: "badge", title: "Free", xp: 0, coins: 0 }))[0], 400);
    const gone = (await boss.call("DELETE", `/admin/shop/${added.id}`))[1];
    assert.ok(!gone.rewards.some((r) => r.id === added.id));
    // an unlocked reward is hidden from the shop but stays in its owner's history
    const keep = (await boss.call("GET", "/shop"))[1].rewards.find((r) => r.title === "Candle avatar");
    ownerDb.prepare("INSERT INTO xp_events (user_id, kind, ref, xp, coins, at) VALUES (2, 'test', 'x', 0, 500, '2027-01-01')").run();
    await reader.call("POST", `/shop/${keep.id}/redeem`, { method: "coins" });
    await boss.call("DELETE", `/admin/shop/${keep.id}`);
    const mine = (await reader.call("GET", "/shop"))[1];
    assert.ok(mine.rewards.find((r) => r.id === keep.id).owned);
    assert.equal(mine.history[0].title, "Candle avatar");
    world.server.close();
    (await import("../server/account.js")).configure(plans);
});

test("a session stays signed in, is renewed while used, and ends cleanly", async () => {
    const res = await fetch(`${base}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Steady", password: "long enough" }) });
    const cookie = res.headers.get("set-cookie").split(";")[0];
    const get = (path) => fetch(base + path, { headers: { cookie } });
    assert.equal((await get("/me")).status, 200);
    fake.now += 3 * 86400_000;
    const renewed = await get("/me");
    assert.equal(renewed.status, 200);
    assert.match(renewed.headers.get("set-cookie"), /session=/); // the cookie is re-sent with a fresh 30 days
    fake.now += 29 * 86400_000; // 32 days after sign-in, but only 29 since the last visit
    assert.equal((await get("/me")).status, 200);
    fake.now += 31 * 86400_000; // gone a month
    const late = await get("/me");
    assert.equal(late.status, 401);
    assert.match((await late.json()).error, /safe/);
    // the account is still there: the same name and password sign in again, with the same data
    const again = await fetch(`${base}/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "steady", password: "long enough" }) });
    assert.equal(again.status, 200);
    const dup = await fetch(`${base}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "STEADY", password: "another one" }) });
    assert.equal(dup.status, 409);
    assert.equal(db.prepare("SELECT count(*) AS n FROM users WHERE name = 'Steady' COLLATE NOCASE").get().n, 1);
});

test("logging out removes the session on the server", async () => {
    const res = await fetch(`${base}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Leaver", password: "long enough" }) });
    const cookie = res.headers.get("set-cookie").split(";")[0];
    await fetch(`${base}/logout`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: "{}" });
    assert.equal((await fetch(`${base}/me`, { headers: { cookie } })).status, 401);
    assert.equal((await (await fetch(`${base}/session`, { headers: { cookie } })).json()).signedIn, false);
});

test("data survives restarting the server on the same database", async () => {
    const kept = openDb(":memory:");
    const first = await start({ plans }, kept);
    const { call } = await signUp(first.base, "Remembered");
    await call("POST", "/books", book(1));
    first.server.close();
    const second = await start({ plans }, kept);
    const login = await fetch(`${second.base}/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Remembered", password: "long enough" }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const state = await (await fetch(`${second.base}/state`, { headers: { cookie } })).json();
    assert.ok(state.books.some((b) => b.title === "Book 1"));
    second.server.close();
});

void roomy;
