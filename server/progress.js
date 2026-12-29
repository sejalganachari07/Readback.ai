// Reading sessions, listening time, and the scratch cards earned by meeting goals.
import express from "express";
import { discover } from "./catalog.js";
import { transaction } from "./db.js";
import { awardDayGoal, awardMonthGoal, awardSession } from "./game.js";
import { check, day, int } from "./http.js";

// Every book in the Discover shelves, once. Scratch cards recommend from these.
const CATALOG = [...new Map(discover.flatMap((shelf) => shelf.books).map((b) => [b.title.toLowerCase(), b])).values()];

// The same text always gives the same number, so a card's book doesn't change if it is looked up again.
const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

// A book that isn't on your shelves and hasn't been on an earlier card, when there is one.
function recommend(db, userId, kind, period) {
    const titles = (sql) => new Set(db.prepare(sql).all(userId).map((r) => r.title));
    const owned = titles("SELECT lower(title) AS title FROM books WHERE user_id = ?");
    const given = titles("SELECT lower(title) AS title FROM rewards WHERE user_id = ?");
    const lower = (b) => b.title.toLowerCase();
    const fresh = CATALOG.filter((b) => !owned.has(lower(b)) && !given.has(lower(b)));
    const unowned = CATALOG.filter((b) => !owned.has(lower(b)));
    const options = fresh.length ? fresh : unowned.length ? unowned : CATALOG;
    return options[hash(`${userId}:${kind}:${period}`) % options.length];
}

function give(db, userId, kind, period) {
    if (db.prepare("SELECT 1 FROM rewards WHERE user_id = ? AND kind = ? AND period = ?").get(userId, kind, period)) return;
    const b = recommend(db, userId, kind, period);
    db.prepare("INSERT INTO rewards (user_id, kind, period, title, author, pages, color, genre, olKey, coverId) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(userId, kind, period, b.title, b.author, b.pages, b.color, b.genre, b.olKey, b.coverId);
}

// Meeting the daily goal on a day, or the monthly goal in a month, earns one scratch card for it.
// Only reading minutes count. Listening is tracked on its own.
export function awardGoals(db, userId, date) {
    const user = db.prepare("SELECT goal, monthlyGoal FROM users WHERE id = ?").get(userId);
    const today = db.prepare("SELECT minutes FROM log WHERE user_id = ? AND day = ?").get(userId, date)?.minutes ?? 0;
    const month = date.slice(0, 7);
    const total = db.prepare("SELECT coalesce(sum(minutes), 0) AS minutes FROM log WHERE user_id = ? AND day LIKE ?").get(userId, `${month}-%`).minutes;
    if (today >= user.goal) { give(db, userId, "day", date); awardDayGoal(db, userId, date); }
    if (total >= user.monthlyGoal) { give(db, userId, "month", month); awardMonthGoal(db, userId, month); }
}

export function progressRoutes(db, send, clock = Date.now) {
    const router = express.Router();

    // The timer starts here as well as in the browser. Reading time can only be saved against it.
    router.post("/timer", (req, res) => {
        const book = db.prepare("SELECT id FROM books WHERE id = ? AND user_id = ?").get(Number(req.body?.bookId), req.user.id);
        check(book, "No such book", 404);
        db.prepare(`INSERT INTO timers (user_id, book_id, startedAt) VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET book_id = excluded.book_id, startedAt = excluded.startedAt`)
            .run(req.user.id, book.id, clock());
        send(res);
    });

    router.delete("/timer", (req, res) => {
        db.prepare("DELETE FROM timers WHERE user_id = ?").run(req.user.id);
        send(res);
    });

    // Finishing a reading session adds the time the timer counted, moves you on to the page you reached,
    // and completes the book if that was the last page. Going back a page isn't reading, so it never subtracts.
    // The seconds must fit inside the time that has really passed since the timer started.
    router.post("/sessions", (req, res) => {
        const body = req.body ?? {};
        const date = day(body.date);
        const seconds = int(body.seconds, "seconds", 0, 86400);
        const timer = db.prepare("SELECT * FROM timers WHERE user_id = ?").get(req.user.id);
        check(timer && timer.book_id === Number(body.bookId), "Start the timer first. Reading time can only come from the timer.", 409);
        check(seconds <= (clock() - timer.startedAt) / 1000 + 3, "That is more time than the timer has run.", 400);
        const minutes = Math.round(seconds / 60);
        const book = db.prepare("SELECT * FROM books WHERE id = ? AND user_id = ?").get(Number(body.bookId), req.user.id);
        check(book, "No such book", 404);
        const endPage = body.endPage === undefined ? book.page : int(body.endPage, "endPage", 0, book.pages);

        transaction(db, () => {
            db.prepare("DELETE FROM timers WHERE user_id = ?").run(req.user.id);
            const wasDone = book.status === "done";
            const page = wasDone ? book.page : Math.max(book.page, endPage);
            const status = wasDone || page >= book.pages ? "done" : "reading";
            db.prepare(`UPDATE books SET page = ?, status = ?, lastReadAt = ?,
                        startedOn = coalesce(startedOn, ?), finishedOn = ? WHERE id = ?`)
                .run(page, status, new Date().toISOString(), wasDone ? null : date, status === "done" ? book.finishedOn || date : null, book.id);
            db.prepare(`INSERT INTO log (user_id, day, minutes, pages) VALUES (?, ?, ?, ?)
                        ON CONFLICT(user_id, day) DO UPDATE SET minutes = min(1440, minutes + excluded.minutes), pages = pages + excluded.pages`)
                .run(req.user.id, date, minutes, page - book.page);
            awardGoals(db, req.user.id, date);
            awardSession(db, req.user.id, {
                date, minutes, ref: `${date}:${timer.startedAt}`, book, finished: status === "done" && !wasDone,
                at: new Date(clock()).toISOString(),
            });
        });
        send(res);
    });

    // Seconds of audiobook actually played, sent by the player every so often.
    router.post("/listen", (req, res) => {
        const seconds = int(req.body?.seconds, "seconds", 1, 3600);
        db.prepare(`INSERT INTO log (user_id, day, minutes, listen) VALUES (?, ?, 0, ?)
                    ON CONFLICT(user_id, day) DO UPDATE SET listen = min(86400, listen + excluded.listen)`)
            .run(req.user.id, day(req.body.date), seconds);
        send(res);
    });

    // Seconds spent chatting with a book, tracked on their own. They are never pages read.
    router.post("/aitime", (req, res) => {
        const seconds = int(req.body?.seconds, "seconds", 1, 3600);
        db.prepare(`INSERT INTO log (user_id, day, minutes, ask) VALUES (?, ?, 0, ?)
                    ON CONFLICT(user_id, day) DO UPDATE SET ask = min(86400, ask + excluded.ask)`)
            .run(req.user.id, day(req.body.date), seconds);
        send(res);
    });

    router.post("/rewards/:id/scratch", (req, res) => {
        const done = db.prepare("UPDATE rewards SET scratched = 1 WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
        check(done.changes, "No such card", 404);
        send(res);
    });

    return router;
}
