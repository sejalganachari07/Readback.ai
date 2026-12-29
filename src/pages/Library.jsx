import { useEffect, useState } from "react";
import { useStore } from "../store.jsx";
import { Link } from "react-router-dom";
import { Meter } from "../upgrade.jsx";
import { BookDialog, BookSearch, Cover, Spine, Shelf, shelfNames } from "../ui.jsx";
import { AddBookButton } from "../add-book.jsx";

const colors = ["#7A2632", "#5E6B3B", "#3F3A52", "#8A5A36", "#2F4A45"];
const types = {
    all: { name: "All books", of: () => "Everything" },
    status: { name: "Reading status", of: (b) => shelfNames[b.status] },
    collection: { name: "Collection", of: (b) => b.collection || "Not in a collection" },
    genre: { name: "Genre", of: (b) => b.genre || "No genre yet" },
    author: { name: "Author", of: (b) => b.author },
    rating: { name: "Stars", of: (b) => (b.rating ? "★".repeat(b.rating) : "Not rated") },
    format: { name: "Format", of: (b) => b.format },
};
// One shelf to start with. Use the status buttons to filter it, or add shelves grouped by genre, author and more.
const starting = [{ id: 1, type: "all" }];

// View choices stay in this browser.
function useSaved(key, fallback) {
    const [value, setValue] = useState(() => {
        try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    });
    useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { } }, [key, value]);
    return [value, setValue];
}

function exportCsv(books) {
    const columns = ["title", "author", "collection", "genre", "format", "status", "page", "pages", "rating", "startedOn", "finishedOn", "quote", "review"];
    // A leading quote mark stops spreadsheets running text as a formula.
    const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const csv = [columns, ...books.map((b) => columns.map((c) => b[c]))].map((row) => row.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = "readback-library.csv";
    a.click();
    URL.revokeObjectURL(a.href);
}

export default function Library() {
    const { books, account } = useStore();
    const [only, setOnly] = useState(""); // a reading status, or all
    const [query, setQuery] = useState("");
    const [openId, setOpenId] = useState(null);
    const [view, setView] = useSaved("readbackView", "covers");
    const [size, setSize] = useSaved("readbackSize", "m");
    const [shelves, setShelves] = useSaved("readbackShelves2", starting);

    const matches = books.filter((b) => (!only || b.status === only) && `${b.title} ${b.author}`.toLowerCase().includes(query.trim().toLowerCase()));
    const done = books.filter((b) => b.status === "done").length;
    const rated = books.filter((b) => b.rating);
    const stats = [
        ["Books total", books.length],
        ["Read", `${done} (${books.length ? Math.round((done / books.length) * 100) : 0}%)`],
        ["Reading now", books.filter((b) => b.status === "reading").length],
        ["Want to read", books.filter((b) => b.status === "want").length],
        ["On hold", books.filter((b) => b.status === "hold").length],
        ["Average stars", rated.length ? (rated.reduce((a, b) => a + b.rating, 0) / rated.length).toFixed(1) : "None yet"],
    ];

    const change = (id, patch) => setShelves(shelves.map((s) => (s.id === id ? { ...s, ...patch } : s)));

    return (
        <>
            <div className="home-head">
                <div>
                    <h1>My Bookshelf</h1>
                    <p className="lede">Your personal reading collection</p>
                </div>
                <AddBookButton className="add-big" />
            </div>

            <div className="toolbar">
                <div className="switch" role="group" aria-label="Show books as">
                    {["covers", "spines"].map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === "covers" ? "Covers" : "Spines"}</button>)}
                </div>
                <div className="switch" role="group" aria-label="Book size">
                    {["s", "m", "l"].map((v) => <button key={v} aria-pressed={size === v} onClick={() => setSize(v)}>{v.toUpperCase()}</button>)}
                </div>
                <input type="search" placeholder="Search by title or author" aria-label="Search your shelves" value={query} onChange={(e) => setQuery(e.target.value)} />
                <button className="ghost" onClick={() => exportCsv(books)}>Export CSV</button>
            </div>

            <BookSearch />

            <div className="switch status-filter" role="group" aria-label="Show books with status">
                {[["", "All"], ...Object.entries(shelfNames)].map(([k, v]) => <button key={k} aria-pressed={only === k} onClick={() => setOnly(k)}>{v}</button>)}
            </div>

            {account.limits.books !== null && (
                <div className="paper plan-note">
                    <Meter label="Your books" used={account.usage.books} max={account.limits.books} note="The four sample books are free to keep or remove." />
                    {account.usage.books >= account.limits.books && <p><small>You've used every place on the free plan. <Link to="/pricing">See Premium</Link> to add more.</small></p>}
                </div>
            )}
            <dl className="stats">{stats.map(([label, value]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}</dl>

            <div className={`bookcase size-${size}`}>
                {shelves.map((s) => {
                    const type = types[s.type] ?? types.all;
                    const options = [...new Set(books.map(type.of))].sort();
                    if (s.value && !options.includes(s.value)) options.push(s.value);
                    const value = s.value ?? options[0];
                    const list = matches.filter((b) => type.of(b) === value);
                    const Book = view === "covers" ? Cover : Spine;
                    const label = (
                        <span className="picker">
                            <select aria-label="Group shelf by" value={s.type} onChange={(e) => change(s.id, { type: e.target.value, value: undefined })}>
                                {Object.entries(types).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
                            </select>
                            {s.type !== "all" && (
                                <select aria-label="Shelf shows" value={value} onChange={(e) => change(s.id, { value: e.target.value })}>
                                    {options.map((o) => <option key={o}>{o}</option>)}
                                </select>
                            )}
                            <b>{list.length}</b>
                            <button className="ghost" aria-label="Remove shelf" onClick={() => setShelves(shelves.filter((x) => x.id !== s.id))}>×</button>
                        </span>
                    );
                    return (
                        <Shelf key={s.id} title={`${type.name} shelf`} label={label} empty={query ? "No match on this shelf." : undefined}>
                            {list.map((b) => <Book key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
                        </Shelf>
                    );
                })}
                <button className="add-shelf" onClick={() => setShelves([...shelves, { id: Date.now(), type: "genre" }])}>+ Add a shelf</button>
            </div>

            {openId && <BookDialog id={openId} onClose={() => setOpenId(null)} />}
        </>
    );
}
