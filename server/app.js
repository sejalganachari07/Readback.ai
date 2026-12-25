import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { discover } from "./catalog.js";
import { readState } from "./db.js";
import { askSarvam, planParts, readPdf, summarise } from "./reader.js";

const STATUSES = ["reading", "next", "want", "done"];
const FORMATS = ["Physical", "Ebook", "Audiobook"];

class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
const check = (ok, message, status = 400) => { if (!ok) throw new HttpError(status, message); };
const text = (v, name, max = 200) => {
    check(typeof v === "string" && v.trim() && v.trim().length <= max, `${name} must be 1 to ${max} characters`);
    return v.trim();
};
const int = (v, name, min, max) => {
    check(Number.isInteger(v) && v >= min && v <= max, `${name} must be a whole number from ${min} to ${max}`);
    return v;
};
// The browser sends its own calendar day, so a server in another time zone can't shift streaks.
const day = (v) => {
    check(typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), "date must be YYYY-MM-DD");
    return v;
};
const optional = (v, name, max) => {
    check(typeof v === "string" && v.trim().length <= max, `${name} must be at most ${max} characters`);
    return v.trim();
};
const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : "#7A2632");

export function createApp(db, { ask = askSarvam } = {}) {
    const app = express();
    app.use(express.json({ limit: "1mb" }));
    const api = express.Router();
    const send = (res, status = 200) => res.status(status).json(readState(db));

    api.get("/state", (req, res) => send(res));
    api.get("/discover", (req, res) => res.json(discover));

    api.post("/books", (req, res) => {
        const b = req.body ?? {};
        const title = text(b.title, "title");
        const author = text(b.author, "author");
        const pages = int(b.pages, "pages", 1, 100000);
        const exists = db.prepare("SELECT 1 FROM books WHERE lower(title) = lower(?) AND lower(author) = lower(?)").get(title, author);
        check(!exists, "That book is already on your shelves", 409);
        db.prepare("INSERT INTO books (title, author, pages, color, genre) VALUES (?,?,?,?,?)")
            .run(title, author, pages, color(b.color), optional(b.genre ?? "", "genre", 60));
        send(res, 201);
    });

    api.patch("/books/:id", (req, res) => {
        const book = db.prepare("SELECT * FROM books WHERE id = ?").get(Number(req.params.id));
        check(book, "No such book", 404);
        const { status, page, date } = req.body ?? {};
        const body = req.body ?? {};
        const fields = ["status", "page", "genre", "format", "rating", "review", "quote"];
        check(fields.some((f) => body[f] !== undefined), "Nothing to change");

        const next = { ...book };
        if (body.genre !== undefined) next.genre = optional(body.genre, "genre", 60);
        if (body.review !== undefined) next.review = optional(body.review, "review", 2000);
        if (body.quote !== undefined) next.quote = optional(body.quote, "quote", 500);
        if (body.rating !== undefined) next.rating = int(body.rating, "rating", 0, 5);
        if (body.format !== undefined) {
            check(FORMATS.includes(body.format), `format must be one of ${FORMATS.join(", ")}`);
            next.format = body.format;
        }
        if (status !== undefined) {
            check(STATUSES.includes(status), `status must be one of ${STATUSES.join(", ")}`);
            next.status = status;
            if (book.status === "done" && status !== "done") next.page = 0;
        }
        if (page !== undefined) next.page = int(page, "page", 0, book.pages);

        if (status === "done" || (page !== undefined && next.page === next.pages)) {
            next.status = "done";
            next.page = next.pages;
            next.finishedOn = book.finishedOn || day(date);
        } else if (next.status !== "done") next.finishedOn = null;

        if (status === "reading" && book.status !== "reading" && (!book.startedOn || book.status === "done")) next.startedOn = date === undefined ? null : day(date);

        const saved = ["status", "page", "finishedOn", "startedOn", "genre", "format", "rating", "review", "quote"];
        db.prepare(`UPDATE books SET ${saved.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
            .run(...saved.map((c) => next[c]), book.id);
        send(res);
    });

    api.delete("/books/:id", (req, res) => {
        const result = db.prepare("DELETE FROM books WHERE id = ?").run(Number(req.params.id));
        check(result.changes, "No such book", 404);
        send(res);
    });

    api.post("/log", (req, res) => {
        const minutes = int(req.body?.minutes, "minutes", 1, 1440);
        db.prepare(`INSERT INTO log VALUES (?, ?)
                    ON CONFLICT(day) DO UPDATE SET minutes = min(1440, minutes + excluded.minutes)`)
            .run(day(req.body.date), minutes);
        send(res);
    });

    api.put("/goal", (req, res) => {
        const goal = int(req.body?.goal, "goal", 1, 1440);
        db.prepare("UPDATE settings SET value = ? WHERE key = 'goal'").run(String(goal));
        send(res);
    });

    // One-time move of data saved by the old browser-only version.
    api.post("/import", (req, res) => {
        const old = req.body ?? {};
        const untouched = !db.prepare("SELECT 1 FROM settings WHERE key = 'imported'").get()
            && !db.prepare("SELECT 1 FROM log").get()
            && db.prepare("SELECT count(*) AS n FROM books").get().n === 4;
        check(untouched, "This library already has data", 409);
        check(Array.isArray(old.books), "books must be a list");

        db.exec("BEGIN");
        try {
            db.exec("DELETE FROM books");
            const add = db.prepare("INSERT INTO books (title, author, pages, page, status, color, finishedOn) VALUES (?,?,?,?,?,?,?)");
            for (const b of old.books) {
                const pages = int(b.pages, "pages", 1, 100000);
                check(STATUSES.includes(b.status), "Unknown status");
                add.run(text(b.title, "title"), text(b.author, "author"), pages,
                    Math.min(Math.max(Math.trunc(b.page) || 0, 0), pages), b.status, color(b.color),
                    b.finishedOn ? day(b.finishedOn) : null);
            }
            for (const [d, m] of Object.entries(old.log ?? {})) db.prepare("INSERT INTO log VALUES (?,?)").run(day(d), int(m, "minutes", 0, 1e6));
            if (old.goal) db.prepare("UPDATE settings SET value = ? WHERE key = 'goal'").run(String(int(old.goal, "goal", 1, 1e6)));
            db.prepare("INSERT INTO settings VALUES ('imported', '1')").run();
            db.exec("COMMIT");
        } catch (e) {
            db.exec("ROLLBACK");
            throw e;
        }
        send(res);
    });

    // Long books take a while, so progress is streamed as one JSON message per line.
    api.post("/ai-reader", express.raw({ type: "application/pdf", limit: "50mb" }), async (req, res) => {
        check(Buffer.isBuffer(req.body) && req.body.length, "Upload a PDF file");
        const gone = new AbortController();
        res.on("close", () => gone.abort());
        const { pages, text: bookText } = await readPdf(req.body);
        const parts = planParts(bookText);
        if (gone.signal.aborted) return;
        const write = (message) => res.write(`${JSON.stringify(message)}\n`);

        res.type("application/x-ndjson");
        write({ done: 0, total: parts.length });
        try {
            const summary = await summarise(parts, { ask, signal: gone.signal, onProgress: (done, total) => write({ done, total }) });
            write({ summary, pages });
        } catch (e) {
            if (gone.signal.aborted) return;
            if (!e.status) console.error(e);
            write({ error: e.status ? e.message : "Something went wrong on the server" });
        }
        res.end();
    });

    api.use((req, res) => res.status(404).json({ error: "Not found" }));
    app.use("/api", api);

    // After `npm run build`, the same server also serves the site.
    const dist = fileURLToPath(new URL("../dist", import.meta.url));
    if (existsSync(dist)) app.use(express.static(dist));

    app.use((err, req, res, next) => {
        const status = err.status ?? 500;
        if (status === 500) console.error(err);
        res.status(status).json({ error: status === 500 ? "Something went wrong on the server" : err.message });
    });
    return app;
}
