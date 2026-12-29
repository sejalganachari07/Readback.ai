import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { accountOf, gameOf } from "./account.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  goal INTEGER NOT NULL DEFAULT 20
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, author TEXT NOT NULL,
  pages INTEGER NOT NULL CHECK (pages > 0),
  page INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'want' CHECK (status IN ('reading','next','want','done','hold')),
  color TEXT NOT NULL DEFAULT '#7A2632',
  finishedOn TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  pages INTEGER NOT NULL,
  collection TEXT NOT NULL DEFAULT '',
  lastPage INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  file BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS clips (
  doc INTEGER NOT NULL, page INTEGER NOT NULL, sentence INTEGER NOT NULL,
  language TEXT NOT NULL, voice TEXT NOT NULL,
  spoken TEXT NOT NULL, audio TEXT NOT NULL,
  PRIMARY KEY (doc, page, sentence, language, voice)
);
CREATE VIRTUAL TABLE IF NOT EXISTS doc_pages USING fts5(text, doc UNINDEXED, page UNINDEXED);
-- The reading timer, kept by the server too, so a session can never claim more time than really passed.
CREATE TABLE IF NOT EXISTS timers (
  user_id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL,
  startedAt INTEGER NOT NULL
);
-- A scratch card earned by meeting a goal: one per user per day or month.
CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('day','month')),
  period TEXT NOT NULL,
  title TEXT NOT NULL, author TEXT NOT NULL,
  pages INTEGER NOT NULL, color TEXT NOT NULL, genre TEXT NOT NULL DEFAULT '',
  olKey TEXT, coverId INTEGER,
  scratched INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, kind, period)
);
-- Plans: one row per paid subscriber. users.premiumUntil holds Premium earned as a reward.
CREATE TABLE IF NOT EXISTS subscriptions (
  user_id INTEGER PRIMARY KEY,
  plan TEXT NOT NULL,
  startedAt INTEGER NOT NULL,
  periodEnd INTEGER NOT NULL,
  cancelAtPeriodEnd INTEGER NOT NULL DEFAULT 0
);
-- XP and coins earned. The unique key makes every award happen once, however often it is checked.
CREATE TABLE IF NOT EXISTS xp_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, ref TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT '', at TEXT NOT NULL,
  UNIQUE (user_id, kind, ref)
);
CREATE TABLE IF NOT EXISTS reward_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  xp INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0,
  effect TEXT NOT NULL DEFAULT '', repeatable INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, reward_id INTEGER NOT NULL,
  title TEXT NOT NULL, method TEXT NOT NULL, spentCoins INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS equipped (user_id INTEGER NOT NULL, slot TEXT NOT NULL, reward_id INTEGER NOT NULL, PRIMARY KEY (user_id, slot));
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL
);
`;

// Columns added after the first release; older databases get them on start.
// user_id is empty for books saved before accounts existed.
const EXTRA = {
    genre: "TEXT NOT NULL DEFAULT ''", format: "TEXT NOT NULL DEFAULT 'Physical'",
    rating: "INTEGER NOT NULL DEFAULT 0", startedOn: "TEXT",
    review: "TEXT NOT NULL DEFAULT ''", quote: "TEXT NOT NULL DEFAULT ''",
    user_id: "INTEGER", collection: "TEXT NOT NULL DEFAULT ''",
    olKey: "TEXT", coverId: "INTEGER", year: "INTEGER", about: "TEXT NOT NULL DEFAULT ''",
    olChecked: "INTEGER NOT NULL DEFAULT 0", lastReadAt: "TEXT",
    targetOn: "TEXT", docId: "INTEGER", starter: "INTEGER NOT NULL DEFAULT 0",
};

// Monthly goal, in minutes. Daily pages read and seconds listened sit beside the reading minutes in the log.
const PROGRESS = { monthlyGoal: "INTEGER NOT NULL DEFAULT 600", premiumUntil: "INTEGER NOT NULL DEFAULT 0" };
const LOGGED = { pages: "INTEGER NOT NULL DEFAULT 0", listen: "INTEGER NOT NULL DEFAULT 0", ask: "INTEGER NOT NULL DEFAULT 0", queries: "INTEGER NOT NULL DEFAULT 0" };

// Listening position and player settings, kept apart from the reading position.
const LISTENING = {
    listenPage: "INTEGER NOT NULL DEFAULT 0", listenSentence: "INTEGER NOT NULL DEFAULT 0",
    voice: "TEXT NOT NULL DEFAULT ''", language: "TEXT NOT NULL DEFAULT ''", speed: "REAL NOT NULL DEFAULT 1",
    chapters: "TEXT", askUsed: "INTEGER NOT NULL DEFAULT 0", listenUsed: "INTEGER NOT NULL DEFAULT 0",
};

const columns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

export function transaction(db, work) {
    db.exec("BEGIN");
    try {
        const result = work();
        db.exec("COMMIT");
        return result;
    } catch (e) {
        db.exec("ROLLBACK");
        throw e;
    }
}

// Older databases only allow four statuses. SQLite can't change a CHECK in place, so copy the table once.
function allowOnHold(db) {
    const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'books'").get()?.sql ?? "";
    if (!sql || sql.includes("'hold'")) return;
    const wider = sql.replace("'done')", "'done','hold')").replace(/CREATE TABLE (IF NOT EXISTS )?"?books"?/, "CREATE TABLE books_new");
    db.exec("BEGIN");
    try {
        db.exec(wider);
        db.exec("INSERT INTO books_new SELECT * FROM books");
        db.exec("DROP TABLE books");
        db.exec("ALTER TABLE books_new RENAME TO books");
        db.exec("COMMIT");
    } catch (e) {
        db.exec("ROLLBACK");
        throw e;
    }
}

export function openDb(file) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec(SCHEMA);
    // The reading log is kept per user; old rows stay unowned (user_id 0) until claimed.
    const log = columns(db, "log");
    if (!log.includes("user_id")) {
        transaction(db, () => {
            if (log.length) db.exec("ALTER TABLE log RENAME TO log_old");
            db.exec("CREATE TABLE log (user_id INTEGER NOT NULL, day TEXT NOT NULL, minutes INTEGER NOT NULL, PRIMARY KEY (user_id, day))");
            if (log.length) db.exec("INSERT INTO log (user_id, day, minutes) SELECT 0, day, minutes FROM log_old; DROP TABLE log_old");
        });
    }

    const hadStarter = columns(db, "books").includes("starter");
    for (const [table, wanted] of [["books", EXTRA], ["documents", LISTENING], ["users", PROGRESS], ["log", LOGGED]]) {
        const have = columns(db, table);
        for (const [name, type] of Object.entries(wanted)) {
            if (!have.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
        }
    }
    allowOnHold(db);
    if (!hadStarter) { // books made before the free limit existed: the sample shelf is recognised by name
        const mark = db.prepare("UPDATE books SET starter = 1 WHERE title = ? AND author = ?");
        for (const [title, author] of STARTERS) mark.run(title, author);
    }
    db.exec("UPDATE books SET status = 'want' WHERE status = 'next'"); // "Up next" folded into Want to Read
    return db;
}

const STARTERS = [
    ["Pride and Prejudice", "Jane Austen", 432, 120, "reading", "#7A2632", "Classics"],
    ["Jane Eyre", "Charlotte Brontë", 500, 0, "want", "#5E6B3B", "Classics"],
    ["Dracula", "Bram Stoker", 418, 0, "want", "#3F3A52", "Gothic"],
    ["Emma", "Jane Austen", 474, 474, "done", "#8A5A36", "Classics"],
];

// The first account takes over anything saved before accounts existed. Everyone else gets the starter shelf.
export function setUpLibrary(db, userId) {
    const first = db.prepare("SELECT min(id) AS id FROM users").get().id === userId;
    if (first) {
        const claimed = db.prepare("UPDATE books SET user_id = ? WHERE user_id IS NULL").run(userId).changes;
        db.prepare("UPDATE log SET user_id = ? WHERE user_id = 0").run(userId);
        const goal = db.prepare("SELECT value FROM settings WHERE key = 'goal'").get();
        if (goal) db.prepare("UPDATE users SET goal = ? WHERE id = ?").run(Number(goal.value), userId);
        if (claimed || goal) return;
    }
    const add = db.prepare("INSERT INTO books (title, author, pages, page, status, color, genre, user_id, starter) VALUES (?,?,?,?,?,?,?,?,1)");
    for (const starter of STARTERS) add.run(...starter, userId);
}

const BOOK_COLUMNS = "id, title, author, pages, page, status, color, finishedOn, genre, format, rating, startedOn, review, quote, collection, olKey, coverId, year, about, olChecked, lastReadAt, targetOn, docId";

export function readState(db, userId, now = Date.now()) {
    const all = (sql) => db.prepare(sql).all(userId).map((row) => ({ ...row }));
    const days = all("SELECT day, minutes, pages, listen, ask FROM log WHERE user_id = ?");
    // Per day: reading minutes (log), pages read (pagesLog) and seconds listened (listenLog), kept apart.
    const by = (field) => Object.fromEntries(days.filter((r) => r[field]).map((r) => [r.day, r[field]]));
    const user = db.prepare("SELECT goal, monthlyGoal FROM users WHERE id = ?").get(userId);
    return {
        goal: user.goal,
        monthlyGoal: user.monthlyGoal,
        log: Object.fromEntries(days.map((r) => [r.day, r.minutes])),
        pagesLog: by("pages"),
        listenLog: by("listen"),
        askLog: by("ask"),
        books: all(`SELECT ${BOOK_COLUMNS} FROM books WHERE user_id = ? ORDER BY id`),
        account: accountOf(db, userId, now),
        game: gameOf(db, userId, now),
        rewards: all("SELECT id, kind, period, title, author, pages, color, genre, olKey, coverId, scratched FROM rewards WHERE user_id = ? ORDER BY id DESC LIMIT 40"),
    };
}
