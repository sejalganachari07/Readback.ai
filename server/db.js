import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, author TEXT NOT NULL,
  pages INTEGER NOT NULL CHECK (pages > 0),
  page INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'want' CHECK (status IN ('reading','next','want','done')),
  color TEXT NOT NULL DEFAULT '#7A2632',
  finishedOn TEXT
);
CREATE TABLE IF NOT EXISTS log (day TEXT PRIMARY KEY, minutes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

// Columns added after the first release; older databases get them on start.
const EXTRA = {
    genre: "TEXT NOT NULL DEFAULT ''", format: "TEXT NOT NULL DEFAULT 'Physical'",
    rating: "INTEGER NOT NULL DEFAULT 0", startedOn: "TEXT",
    review: "TEXT NOT NULL DEFAULT ''", quote: "TEXT NOT NULL DEFAULT ''",
};

export function openDb(file) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec(SCHEMA);
    const have = db.prepare("PRAGMA table_info(books)").all().map((c) => c.name);
    for (const [name, type] of Object.entries(EXTRA)) {
        if (!have.includes(name)) db.exec(`ALTER TABLE books ADD COLUMN ${name} ${type}`);
    }

    // Starter shelf, added once on a brand new database.
    if (!db.prepare("SELECT 1 FROM settings WHERE key = 'goal'").get()) {
        const add = db.prepare("INSERT INTO books (title, author, pages, page, status, color) VALUES (?,?,?,?,?,?)");
        add.run("Pride and Prejudice", "Jane Austen", 432, 120, "reading", "#7A2632");
        add.run("Jane Eyre", "Charlotte Brontë", 500, 0, "next", "#5E6B3B");
        add.run("Dracula", "Bram Stoker", 418, 0, "want", "#3F3A52");
        add.run("Emma", "Jane Austen", 474, 474, "done", "#8A5A36");
        db.exec("UPDATE books SET genre = CASE title WHEN 'Dracula' THEN 'Gothic' ELSE 'Classics' END");
        db.prepare("INSERT INTO settings VALUES ('goal', '20')").run();
    }
    return db;
}

export function readState(db) {
    const all = (sql) => db.prepare(sql).all().map((row) => ({ ...row }));
    return {
        goal: Number(db.prepare("SELECT value FROM settings WHERE key = 'goal'").get().value),
        log: Object.fromEntries(all("SELECT * FROM log").map((r) => [r.day, r.minutes])),
        books: all("SELECT * FROM books ORDER BY id"),
    };
}
