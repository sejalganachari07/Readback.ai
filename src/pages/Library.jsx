import { useEffect, useState } from "react";
import { useStore } from "../store.jsx";
import { BookDialog, BookSearch, Cover, Spine, Shelf, shelfNames } from "../ui.jsx";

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
const starting = [
    { id: 1, type: "all" }, { id: 2, type: "status", value: "Currently Reading" }, { id: 3, type: "status", value: "Completed" },
    { id: 4, type: "genre" }, { id: 5, type: "author" },
];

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
    const { books, addBook } = useStore();
    const [query, setQuery] = useState("");
    const [openId, setOpenId] = useState(null);
    const [view, setView] = useSaved("readbackView", "covers");
    const [size, setSize] = useSaved("readbackSize", "m");
    const [shelves, setShelves] = useSaved("readbackShelves", starting);

    const matches = books.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(query.trim().toLowerCase()));
    const done = books.filter((b) => b.status === "done").length;
    const rated = books.filter((b) => b.rating);
    const genres = books.map((b) => b.genre).filter(Boolean);
    const favourite = [...new Set(genres)].sort((a, b) => genres.filter((g) => g === b).length - genres.filter((g) => g === a).length)[0];
    const stats = [
        ["Books total", books.length],
        ["Read", `${done} (${books.length ? Math.round((done / books.length) * 100) : 0}%)`],
        ["Reading now", books.filter((b) => b.status === "reading").length],
        ["Want to read", books.filter((b) => b.status === "want").length],
        ["Average stars", rated.length ? (rated.reduce((a, b) => a + b.rating, 0) / rated.length).toFixed(1) : "None yet"],
        [favourite ? `Genres, most: ${favourite}` : "Genres", new Set(genres).size],
    ];

    const change = (id, patch) => setShelves(shelves.map((s) => (s.id === id ? { ...s, ...patch } : s)));

    async function submit(e) {
        e.preventDefault();
        const form = e.target;
        const f = new FormData(form);
        const ok = await addBook({
            title: f.get("title").trim(), author: f.get("author").trim(), pages: Number(f.get("pages")),
            genre: f.get("genre").trim(), color: colors[books.length % colors.length],
        });
        if (ok) form.reset();
    }

    return (
        <>
            <h1>My Bookshelf</h1>
            <p className="lede">Your personal reading collection</p>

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

            <BookSearch />

            <form className="paper add" onSubmit={submit}>
                <h3>Add a book by hand</h3>
                <input name="title" placeholder="Title" aria-label="Title" required pattern=".*\S.*" maxLength="200" />
                <input name="author" placeholder="Author" aria-label="Author" required pattern=".*\S.*" maxLength="200" />
                <input name="genre" placeholder="Genre (optional)" aria-label="Genre" maxLength="60" />
                <input name="pages" type="number" min="1" max="100000" placeholder="Pages" aria-label="Pages" required />
                <button>Add to Want to Read</button>
            </form>

            {openId && <BookDialog id={openId} onClose={() => setOpenId(null)} />}
        </>
    );
}
