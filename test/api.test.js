import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../server/db.js";
import { start, signUp, finish } from "./helpers.js";

const found = { olKey: "/works/OL1W", coverId: 7, year: 1813, about: "A novel.", genre: "Romance" };
const openLibrary = { search: async () => [{ title: "Emma", ...found }], lookup: async () => found, pdf: async () => "https://archive.org/download/emma/emma.pdf" };

let server, base, call;
before(async () => {
    ({ server, base } = await start({ openLibrary }));
    ({ call } = await signUp(base, "Asha"));
});
after(() => server.close());

test("starts with the four starter books and a 20 minute goal", async () => {
    const [status, s] = await call("GET", "/state");
    assert.equal(status, 200);
    assert.equal(s.books.length, 4);
    assert.equal(s.goal, 20);
});

test("adds a book once and rejects bad input", async () => {
    const book = { title: " Villette ", author: "Charlotte Brontë", pages: 570 };
    const [status, s] = await call("POST", "/books", book);
    assert.equal(status, 201);
    assert.equal(s.books.at(-1).title, "Villette");
    assert.equal(s.books.at(-1).status, "want");
    assert.equal((await call("POST", "/books", book))[0], 409);
    assert.equal((await call("POST", "/books", { title: "  ", author: "x", pages: 3 }))[0], 400);
    assert.equal((await call("POST", "/books", { title: "y", author: "x", pages: -1 }))[0], 400);
});

test("reaching the last page completes a book; moving it back resets it", async () => {
    let [, s] = await call("PATCH", "/books/1", { page: 432, date: "2026-12-25" });
    assert.deepEqual([s.books[0].status, s.books[0].finishedOn], ["done", "2026-12-25"]);
    [, s] = await call("PATCH", "/books/1", { status: "reading" });
    assert.deepEqual([s.books[0].page, s.books[0].finishedOn], [0, null]);
    assert.equal((await call("PATCH", "/books/1", { page: 9999 }))[0], 400);
    assert.equal((await call("PATCH", "/books/999", { page: 1 }))[0], 404);
});

test("reading minutes add up per day", async () => {
    const BOOK = (await call("GET", "/state"))[1].books[0].id;
    await finish(call, { bookId: BOOK, minutes: 10, date: "2026-12-25" });
    const [, s] = await finish(call, { bookId: BOOK, minutes: 15, date: "2026-12-25" });
    assert.equal(s.log["2026-12-25"], 25);
    assert.equal((await finish(call, { bookId: BOOK, minutes: 10, date: "today" }))[0], 400);
});

test("import is refused once the library has data", async () => {
    assert.equal((await call("POST", "/import", { books: [] }))[0], 409);
});

test("saves rating and notes, and stamps the start date", async () => {
    let [status, s] = await call("PATCH", "/books/2", { status: "reading", date: "2026-12-25" });
    assert.equal(s.books[1].startedOn, "2026-12-25");
    [status, s] = await call("PATCH", "/books/2", { rating: 4, genre: "Classics", quote: "q", review: "r", format: "Ebook" });
    assert.equal(status, 200);
    assert.deepEqual([s.books[1].rating, s.books[1].format, s.books[1].status], [4, "Ebook", "reading"]);
    assert.equal((await call("PATCH", "/books/2", { rating: 6 }))[0], 400);
});

test("needs a signed-in user, and a right password", async () => {
    assert.equal((await fetch(`${base}/state`)).status, 401);
    const login = (password) => fetch(`${base}/login`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "asha", password }),
    });
    assert.equal((await login("wrong password")).status, 401);
    const res = await login("long enough");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
});

test("keeps each account's library private", async () => {
    const other = await signUp(base, "Ravi");
    const [, s] = await other.call("GET", "/state");
    assert.equal(s.books.length, 4);
    assert.deepEqual([s.log, s.goal], [{}, 20]);
    assert.equal((await other.call("PATCH", "/books/1", { page: 1 }))[0], 404);
    assert.equal((await other.call("DELETE", "/books/1"))[0], 404);
});

test("fills in covers and details from Open Library", async () => {
    const [, s] = await call("POST", "/books/enrich", {});
    assert.deepEqual([s.books[0].coverId, s.books[0].about, s.books[0].genre], [7, "A novel.", "Classics"]);
    assert.equal((await call("GET", "/openlibrary?q=emma"))[1][0].coverId, 7);
    assert.match((await call("GET", "/openlibrary/pdf?key=/works/OL1W"))[1].url, /emma\.pdf$/);
    assert.equal((await call("GET", "/openlibrary/pdf?key=../etc"))[0], 400);
});

test("the first account takes over data saved before accounts existed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "readback-"));
    const file = join(dir, "old.db");
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE books (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, author TEXT NOT NULL, pages INTEGER NOT NULL,
                page INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'want', color TEXT NOT NULL DEFAULT '#7A2632', finishedOn TEXT);
              CREATE TABLE log (day TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
              CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
              INSERT INTO books (title, author, pages) VALUES ('Kim', 'Rudyard Kipling', 300);
              INSERT INTO log VALUES ('2026-12-01', 30);
              INSERT INTO settings VALUES ('goal', '45');`);
    old.close();
    const db = openDb(file);
    const upgraded = await start({ openLibrary }, db);
    const [, s] = await (await signUp(upgraded.base, "Owner")).call("GET", "/state");
    assert.deepEqual([s.books.map((b) => b.title), s.log, s.goal], [["Kim"], { "2026-12-01": 30 }, 45]);
    upgraded.server.close();
    db.close();
    rmSync(dir, { recursive: true });
});
