import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../server/db.js";
import { start, signUp } from "./helpers.js";

let server, base;
before(async () => { ({ server, base } = await start({})); });
after(() => server.close());

// A new account each time, so tests don't share a log. Starter book 1 is Pride and Prejudice, on page 120 of 432.
// `pride` and `eyre` are this account's own ids for its first two starter books.
const account = (() => {
    let n = 0;
    return async () => {
        const reader = await signUp(base, `Reader${++n}`);
        const [, s] = await reader.call("GET", "/state");
        return { ...reader, pride: s.books[0].id, eyre: s.books[1].id };
    };
})();

test("a new account has a 600 minute monthly goal and an empty log", async () => {
    const { call } = await account();
    const [, s] = await call("GET", "/state");
    assert.deepEqual([s.monthlyGoal, s.goal, s.log, s.pagesLog, s.listenLog, s.rewards], [600, 20, {}, {}, {}, []]);
});

test("finishing a reading session adds time and pages, and moves the book on", async () => {
    const { call, pride } = await account();
    const [status, s] = await call("POST", "/sessions", { bookId: pride, minutes: 30, endPage: 200, date: "2026-12-10" });
    assert.equal(status, 200);
    assert.deepEqual([s.log["2026-12-10"], s.pagesLog["2026-12-10"], s.listenLog["2026-12-10"]], [30, 80, undefined]);
    assert.deepEqual([s.books[0].page, s.books[0].status], [200, "reading"]);
    assert.ok(s.books[0].lastReadAt);

    // Going back a page isn't reading: the time counts but the page and pages read don't go down.
    const [, back] = await call("POST", "/sessions", { bookId: pride, minutes: 10, endPage: 100, date: "2026-12-10" });
    assert.deepEqual([back.log["2026-12-10"], back.pagesLog["2026-12-10"], back.books[0].page], [40, 80, 200]);

    // A session without an end page only adds time.
    const [, timeOnly] = await call("POST", "/sessions", { bookId: pride, minutes: 5, date: "2026-12-10" });
    assert.deepEqual([timeOnly.log["2026-12-10"], timeOnly.pagesLog["2026-12-10"]], [45, 80]);
});

test("a session that reaches the last page completes the book from its reading progress", async () => {
    const { call, eyre } = await account();
    const [, s] = await call("POST", "/sessions", { bookId: eyre, minutes: 15, endPage: 100, date: "2026-12-11" }); // Jane Eyre, up next
    assert.deepEqual([s.books[1].status, s.books[1].startedOn, s.books[1].page], ["reading", "2026-12-11", 100]);
    const [, done] = await call("POST", "/sessions", { bookId: eyre, minutes: 40, endPage: 500, date: "2026-12-12" });
    assert.deepEqual([done.books[1].status, done.books[1].page, done.books[1].finishedOn], ["done", 500, "2026-12-12"]);
    assert.equal(done.pagesLog["2026-12-12"], 400);
    // Reading time on a finished book is still counted, but it doesn't move or reopen it.
    const [, again] = await call("POST", "/sessions", { bookId: eyre, minutes: 5, endPage: 10, date: "2026-12-13" });
    assert.deepEqual([again.books[1].status, again.books[1].page, again.log["2026-12-13"], again.pagesLog["2026-12-13"]], ["done", 500, 5, undefined]);
});

test("rejects bad sessions", async () => {
    const { call, pride } = await account();
    const ok = { bookId: pride, minutes: 5, date: "2026-12-10" };
    assert.equal((await call("POST", "/sessions", { ...ok, bookId: 999 }))[0], 404);
    assert.equal((await call("POST", "/sessions", { ...ok, minutes: 0 }))[0], 400);
    assert.equal((await call("POST", "/sessions", { ...ok, minutes: 1.5 }))[0], 400);
    assert.equal((await call("POST", "/sessions", { ...ok, endPage: 433 }))[0], 400);
    assert.equal((await call("POST", "/sessions", { ...ok, date: "yesterday" }))[0], 400);
    assert.equal((await call("GET", "/state"))[1].log["2026-12-10"], undefined);
});

test("one account can't add a session to another account's book", async () => {
    const mine = await account(), theirs = await account();
    const [, s] = await theirs.call("GET", "/state");
    assert.equal((await mine.call("POST", "/sessions", { bookId: s.books[0].id, minutes: 5, date: "2026-12-10" }))[0], 404);
});

test("listening time is tracked in seconds, apart from reading, and never counts as a goal", async () => {
    const { call } = await account();
    await call("POST", "/listen", { seconds: 90, date: "2026-12-10" });
    const [, s] = await call("POST", "/listen", { seconds: 30, date: "2026-12-10" });
    assert.deepEqual([s.listenLog["2026-12-10"], s.log["2026-12-10"], s.pagesLog["2026-12-10"], s.rewards], [120, 0, undefined, []]);
    // Hours of listening still leave the reading log alone.
    const [, lots] = await call("POST", "/listen", { seconds: 3600, date: "2026-12-10" });
    assert.deepEqual([lots.log["2026-12-10"], lots.rewards.length], [0, 0]);
    assert.equal((await call("POST", "/listen", { seconds: 0, date: "2026-12-10" }))[0], 400);
    assert.equal((await call("POST", "/listen", { seconds: 5000, date: "2026-12-10" }))[0], 400);
    assert.equal((await call("POST", "/listen", { seconds: 5 }))[0], 400);
});

test("reading and listening on the same day each keep their own totals", async () => {
    const { call, pride } = await account();
    await call("POST", "/listen", { seconds: 600, date: "2026-12-10" });
    const [, s] = await call("POST", "/sessions", { bookId: pride, minutes: 12, endPage: 130, date: "2026-12-10" });
    assert.deepEqual([s.log["2026-12-10"], s.listenLog["2026-12-10"], s.pagesLog["2026-12-10"]], [12, 600, 10]);
});

test("saving a page in the book dialog counts pages read, and only going forward", async () => {
    const { call, pride } = await account();
    let [, s] = await call("PATCH", `/books/${pride}`, { page: 150, date: "2026-12-05" });
    assert.equal(s.pagesLog["2026-12-05"], 30);
    [, s] = await call("PATCH", `/books/${pride}`, { page: 140, date: "2026-12-05" });
    assert.equal(s.pagesLog["2026-12-05"], 30);
    [, s] = await call("PATCH", `/books/${pride}`, { status: "done", date: "2026-12-06" });
    assert.equal(s.pagesLog["2026-12-06"], undefined);
});

test("meeting the daily goal earns one scratch card for that day, not before", async () => {
    const { call, pride } = await account();
    let [, s] = await call("POST", "/log", { minutes: 15, date: "2026-12-11" });
    assert.equal(s.rewards.length, 0);
    [, s] = await call("POST", "/log", { minutes: 5, date: "2026-12-11" }); // 20 minutes is the goal
    assert.equal(s.rewards.length, 1);
    const card = s.rewards[0];
    assert.deepEqual([card.kind, card.period, card.scratched], ["day", "2026-12-11", 0]);
    assert.ok(card.title && card.author && card.pages > 0 && card.coverId);
    const onShelf = s.books.map((b) => b.title.toLowerCase());
    assert.ok(!onShelf.includes(card.title.toLowerCase()), "recommends a book you don't already have");

    [, s] = await call("POST", "/log", { minutes: 30, date: "2026-12-11" }); // the same day again
    assert.equal(s.rewards.length, 1);
    [, s] = await call("POST", "/sessions", { bookId: pride, minutes: 25, date: "2026-12-12" }); // a reading session counts too
    assert.deepEqual(s.rewards.map((r) => r.period), ["2026-12-12", "2026-12-11"]);
    assert.notEqual(s.rewards[0].title, s.rewards[1].title, "two cards recommend different books");
});

test("meeting the monthly goal earns a monthly card, and the goal can be edited", async () => {
    const { call } = await account();
    await call("PUT", "/goal", { goal: 60 });                                   // a high daily goal, so only the month matters
    await call("POST", "/log", { minutes: 50, date: "2026-12-01" });
    await call("POST", "/log", { minutes: 50, date: "2026-12-02" });
    let [, s] = await call("GET", "/state");
    assert.equal(s.rewards.length, 0);

    [, s] = await call("PUT", "/goal", { monthlyGoal: 100, date: "2026-12-02" }); // lowering the goal below what is read earns it now
    assert.equal(s.monthlyGoal, 100);
    assert.deepEqual(s.rewards.map((r) => [r.kind, r.period]), [["month", "2026-12"]]);

    // Another month starts again from zero.
    [, s] = await call("POST", "/log", { minutes: 60, date: "2027-01-03" });
    assert.deepEqual(s.rewards.map((r) => r.kind + r.period).sort(), ["day2027-01-03", "month2026-12"]);
});

test("goal changes are checked, and the daily goal can still be changed alone", async () => {
    const { call } = await account();
    assert.equal((await call("PUT", "/goal", {}))[0], 400);
    assert.equal((await call("PUT", "/goal", { monthlyGoal: 0 }))[0], 400);
    assert.equal((await call("PUT", "/goal", { monthlyGoal: 100001 }))[0], 400);
    assert.equal((await call("PUT", "/goal", { goal: 0 }))[0], 400);
    const [, s] = await call("PUT", "/goal", { goal: 45 });
    assert.deepEqual([s.goal, s.monthlyGoal], [45, 600]);
    const [, both] = await call("PUT", "/goal", { goal: 30, monthlyGoal: 900 });
    assert.deepEqual([both.goal, both.monthlyGoal], [30, 900]);
});

test("scratching a card is saved, and only the owner can do it", async () => {
    const mine = await account(), theirs = await account();
    await mine.call("POST", "/log", { minutes: 20, date: "2026-12-11" });
    const [, s] = await mine.call("GET", "/state");
    const id = s.rewards[0].id;
    assert.equal((await theirs.call("POST", `/rewards/${id}/scratch`, {}))[0], 404);
    assert.equal((await theirs.call("GET", "/state"))[1].rewards.length, 0);
    const [status, after] = await mine.call("POST", `/rewards/${id}/scratch`, {});
    assert.deepEqual([status, after.rewards[0].scratched], [200, 1]);
    assert.equal((await mine.call("POST", "/rewards/9999/scratch", {}))[0], 404);
});

test("a database from before progress tracking is upgraded and keeps its log", async () => {
    const dir = mkdtempSync(join(tmpdir(), "readback-"));
    const file = join(dir, "old.db");
    // The previous version's tables: no monthly goal, no pages or listening in the log, no rewards table.
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, goal INTEGER NOT NULL DEFAULT 20);
              CREATE TABLE log (user_id INTEGER NOT NULL, day TEXT NOT NULL, minutes INTEGER NOT NULL, PRIMARY KEY (user_id, day));
              INSERT INTO users (name, password, goal) VALUES ('x', 'y', 45);
              INSERT INTO log VALUES (1, '2026-12-01', 30);`);
    old.close();

    const db = openDb(file);
    assert.deepEqual({ ...db.prepare("SELECT goal, monthlyGoal FROM users WHERE id = 1").get() }, { goal: 45, monthlyGoal: 600 });
    assert.deepEqual({ ...db.prepare("SELECT minutes, pages, listen FROM log WHERE user_id = 1").get() }, { minutes: 30, pages: 0, listen: 0 });
    const upgraded = await start({}, db);
    const { call } = await signUp(upgraded.base, "Newcomer");
    const [status, s] = await call("POST", "/sessions", { bookId: 1, minutes: 20, endPage: 130, date: "2026-12-10" });
    assert.deepEqual([status, s.rewards.length], [200, 1]);
    upgraded.server.close();
    db.close();
    rmSync(dir, { recursive: true });
});
