import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";

let server, base;
before(async () => {
    server = createApp(openDb(":memory:")).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

const call = async (method, path, body) => {
    const res = await fetch(base + path, {
        method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body),
    });
    return [res.status, await res.json()];
};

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
    await call("POST", "/log", { minutes: 10, date: "2026-12-25" });
    const [, s] = await call("POST", "/log", { minutes: 15, date: "2026-12-25" });
    assert.equal(s.log["2026-12-25"], 25);
    assert.equal((await call("POST", "/log", { minutes: 10, date: "today" }))[0], 400);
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
