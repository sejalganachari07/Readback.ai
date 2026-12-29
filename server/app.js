import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { discover } from "./catalog.js";
import { accountOf, configure } from "./account.js";
import { createAuth } from "./auth.js";
import { adminsOf, billingRoutes, isAdmin } from "./billing.js";
import { gameRoutes, seedRewards } from "./game.js";
import { readState, transaction } from "./db.js";
import { documentRoutes } from "./documents.js";
import { check, day, int, optional, text } from "./http.js";
import { createOpenLibrary } from "./openlibrary.js";
import { awardGoals, progressRoutes } from "./progress.js";
import { askSarvam } from "./reader.js";
import { sarvamSpeech } from "./speech.js";

const STATUSES = ["want", "reading", "done", "hold"];
const STATUS_ALIASES = { next: "want" }; // old exports used "next"
const FORMATS = ["Physical", "Ebook", "Audiobook"];

const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : "#7A2632");

// Ids from Open Library are only kept when they look right.
const olKey = (v) => (/^\/works\/OL\d+W$/.test(v) ? v : null);
const positive = (v) => (Number.isInteger(v) && v > 0 && v < 1e10 ? v : null);

export function createApp(db, { ask = askSarvam, openLibrary = createOpenLibrary(), speech = sarvamSpeech, clock = Date.now, plans, admins = adminsOf() } = {}) {
    const app = express();
    if (plans) configure(plans);
    seedRewards(db);
    // Behind a host's proxy (Render, Railway), so sign-in cookies are marked Secure over https.
    if (process.env.TRUST_PROXY || process.env.RENDER) app.set("trust proxy", 1);
    app.get("/healthz", (req, res) => res.type("text").send("ok")); // for the host's health check
    app.use(express.json({ limit: "1mb" }));
    const api = express.Router();
    const stateOf = (req) => readState(db, req.user.id, clock());
    const send = (res, status = 200) => res.status(status).json(stateOf(res.req));
    const auth = createAuth(db, clock);

    api.use(auth.router);
    api.use(auth.requireUser); // everything below needs a signed-in user

    api.get("/me", (req, res) => res.json({ name: req.user.name, admin: isAdmin(req.user, admins) }));
    api.get("/state", (req, res) => send(res));
    api.get("/discover", (req, res) => res.json(discover));

    api.get("/openlibrary/pdf", async (req, res) => {
        const key = olKey(req.query.key);
        check(key, "That isn't an Open Library book.");
        let url;
        try {
            url = await openLibrary.pdf(key);
        } catch {
            check(false, "Couldn't reach Open Library. Try again in a moment.", 502);
        }
        res.json({ url });
    });

    api.get("/openlibrary", async (req, res) => {
        const q = text(req.query.q, "search", 200);
        try {
            res.json(await openLibrary.search(q));
        } catch (e) {
            console.error(e.message);
            check(false, "Couldn't reach Open Library. Try again in a moment.", 502);
        }
    });

    // Fills in covers and details for books that haven't been looked up yet, a few at a time.
    api.post("/books/enrich", async (req, res) => {
        const todo = db.prepare("SELECT * FROM books WHERE user_id = ? AND olChecked = 0 ORDER BY id LIMIT 2").all(req.user.id);
        for (const book of todo) {
            let found;
            try {
                found = await openLibrary.lookup(book);
            } catch (e) {
                console.error(e.message);
                break; // try again on a later visit
            }
            db.prepare(`UPDATE books SET olChecked = 1, olKey = coalesce(olKey, ?), coverId = coalesce(coverId, ?), year = ?, about = ? WHERE id = ?`)
                .run(found?.olKey ?? null, found?.coverId ?? null, found?.year ?? null, found?.about ?? "", book.id);
        }
        send(res);
    });

    api.post("/books", (req, res) => {
        const b = req.body ?? {};
        const title = text(b.title, "title");
        const author = text(b.author, "author");
        const pages = int(b.pages, "pages", 1, 100000);
        const account = accountOf(db, req.user.id, clock());
        check(account.limits.books === null || account.usage.books < account.limits.books,
            `The free plan holds ${account.limits.books} books of your own. Upgrade to Premium to add more.`, 402, "limit");
        const exists = db.prepare("SELECT 1 FROM books WHERE user_id = ? AND lower(title) = lower(?) AND lower(author) = lower(?)").get(req.user.id, title, author);
        check(!exists, "That book is already on your shelves", 409);
        const status = STATUS_ALIASES[b.status] ?? b.status ?? "want";
        check(STATUSES.includes(status) && status !== "done", `status must be one of ${STATUSES.filter((s) => s !== "done").join(", ")}`);
        const format = b.format ?? "Physical";
        check(FORMATS.includes(format), `format must be one of ${FORMATS.join(", ")}`);
        const target = b.targetOn ? day(b.targetOn) : null;
        let docId = null;
        if (b.docId !== undefined && b.docId !== null) {
            docId = Number(b.docId);
            check(db.prepare("SELECT 1 FROM documents WHERE id = ? AND user_id = ?").get(docId, req.user.id), "No such document", 404);
        }
        const added = db.prepare(`INSERT INTO books (title, author, pages, status, startedOn, color, genre, format, olKey, coverId, targetOn, docId, user_id)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .run(title, author, pages, status, status === "reading" ? day(b.date ?? new Date().toISOString().slice(0, 10)) : null,
                color(b.color), optional(b.genre ?? "", "genre", 60), format, olKey(b.olKey), positive(b.coverId), target, docId, req.user.id);
        // The new book's id comes back too, so the app can start reading it straight away.
        res.status(201).json({ ...stateOf(req), bookId: Number(added.lastInsertRowid) });
    });

    api.patch("/books/:id", (req, res) => {
        const book = db.prepare("SELECT * FROM books WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.user.id);
        check(book, "No such book", 404);
        const { page, date } = req.body ?? {};
        const status = STATUS_ALIASES[req.body?.status] ?? req.body?.status;
        const body = req.body ?? {};
        const fields = ["status", "page", "genre", "format", "rating", "review", "quote", "collection", "targetOn"];
        check(fields.some((f) => body[f] !== undefined), "Nothing to change");

        const next = { ...book };
        if (body.targetOn !== undefined) next.targetOn = body.targetOn ? day(body.targetOn) : null;
        if (body.collection !== undefined) next.collection = optional(body.collection, "collection", 60);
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

        // Moving the bookmark is not reading. Pages count toward "pages read" only from a finished timer session.
        const read = page !== undefined && book.status !== "done" ? next.page - book.page : 0;
        if (read > 0) next.lastReadAt = new Date().toISOString();

        const saved = ["status", "page", "finishedOn", "startedOn", "genre", "format", "rating", "review", "quote", "collection", "lastReadAt", "targetOn"];
        transaction(db, () => {
            db.prepare(`UPDATE books SET ${saved.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
                .run(...saved.map((c) => next[c]), book.id);
        });
        send(res);
    });

    api.delete("/books/:id", (req, res) => {
        const result = db.prepare("DELETE FROM books WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
        check(result.changes, "No such book", 404);
        send(res);
    });

    // Reading time is never typed in. It comes only from the timer: see /timer and /sessions.

    api.put("/goal", (req, res) => {
        const body = req.body ?? {};
        check(body.goal !== undefined || body.monthlyGoal !== undefined, "Nothing to change");
        if (body.goal !== undefined) db.prepare("UPDATE users SET goal = ? WHERE id = ?").run(int(body.goal, "goal", 1, 1440), req.user.id);
        if (body.monthlyGoal !== undefined) db.prepare("UPDATE users SET monthlyGoal = ? WHERE id = ?").run(int(body.monthlyGoal, "monthlyGoal", 1, 100000), req.user.id);
        // Lowering a goal below what has already been read earns its card straight away.
        if (body.date !== undefined) awardGoals(db, req.user.id, day(body.date));
        send(res);
    });

    // One-time move of data saved by the old browser-only version, into the first account.
    api.post("/import", (req, res) => {
        const old = req.body ?? {};
        const me = req.user.id;
        const untouched = db.prepare("SELECT min(id) AS id FROM users").get().id === me
            && !db.prepare("SELECT 1 FROM settings WHERE key IN ('imported', 'goal')").get()
            && !db.prepare("SELECT 1 FROM log WHERE user_id = ?").get(me)
            && db.prepare("SELECT count(*) AS n FROM books WHERE user_id = ?").get(me).n === 4;
        check(untouched, "This library already has data", 409);
        check(Array.isArray(old.books), "books must be a list");

        transaction(db, () => {
            db.prepare("DELETE FROM books WHERE user_id = ?").run(me);
            const add = db.prepare("INSERT INTO books (title, author, pages, page, status, color, finishedOn, user_id) VALUES (?,?,?,?,?,?,?,?)");
            for (const b of old.books) {
                const pages = int(b.pages, "pages", 1, 100000);
                check(STATUSES.includes(b.status), "Unknown status");
                add.run(text(b.title, "title"), text(b.author, "author"), pages,
                    Math.min(Math.max(Math.trunc(b.page) || 0, 0), pages), b.status, color(b.color),
                    b.finishedOn ? day(b.finishedOn) : null, me);
            }
            for (const [d, m] of Object.entries(old.log ?? {})) db.prepare("INSERT INTO log (user_id, day, minutes) VALUES (?,?,?)").run(me, day(d), int(m, "minutes", 0, 1e6));
            if (old.goal) db.prepare("UPDATE users SET goal = ? WHERE id = ?").run(int(old.goal, "goal", 1, 1e6), me);
            db.prepare("INSERT INTO settings VALUES ('imported', '1')").run();
        });
        send(res);
    });

    api.use(progressRoutes(db, send, clock));
    api.use(billingRoutes(db, send, { clock, admins }));
    api.use(gameRoutes(db, stateOf, { clock, admins }));
    api.use(documentRoutes(db, { ask, speech, clock }));
    api.use((req, res) => res.status(404).json({ error: "Not found" }));
    app.use("/api", api);

    // After `npm run build`, the same server also serves the site.
    const dist = fileURLToPath(new URL("../dist", import.meta.url));
    if (existsSync(dist)) app.use(express.static(dist));

    app.use((err, req, res, next) => {
        const status = err.status ?? 500;
        if (status === 500) console.error(err);
        res.status(status).json({ error: status === 500 ? "Something went wrong on the server" : err.message, ...(err.code && { code: err.code }) });
    });
    return app;
}
