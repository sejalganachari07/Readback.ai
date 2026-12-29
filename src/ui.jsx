import { useEffect, useRef, useState } from "react";
import { api, useStore } from "./store.jsx";

export const percent = (b) => Math.round((b.page / b.pages) * 100);
export const shelfNames = { want: "Want to Read", reading: "Currently Reading", done: "Completed", hold: "On Hold" };

const paths = {
    home: "M4 11 12 4l8 7M6 10v10h12V10M10 20v-6h4v6",
    library: "M5 4v16M9 4v16M13 5l5 15M3 20h18",
    discover: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
    chat: "M4 5h16v11H9.5L5 20v-4H4zM8 9h8M8 12h5",
    book: "M3 5.5C5 4.6 8 4.6 12 6.5c4-1.9 7-1.9 9-1v13c-2-.9-5-.9-9 1-4-1.9-7-1.9-9-1zM12 6.5v13",
    headphones: "M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z",
    flame: "M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2 0 2 1 3 2 3 0-3-1-5 1-8.8z",
    clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
    calendar: "M5 6h14v14H5zM5 10h14M9 4v4M15 4v4",
    target: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5v1",
    pencil: "M4 20l4-1 11-11-3-3L5 16zM14 7l3 3",
    sun: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
    moon: "M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z",
    expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
    gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7C10 3 6 4 7 7M12 7c2-4 6-3 5 0",
    progress: "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4M9 14l2 2 4-4",
    reader: "M6 3h8l4 4v14H6zM14 3v4h4M12 10l1 3 3 1-3 1-1 3-1-3-3-1 3-1z",
};
export const Icon = ({ name }) => (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>
);

export const coverUrl = (id, size = "M") => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`;

export function Cover({ book, onClick }) {
    const Tag = onClick ? "button" : "div";
    return (
        <Tag className="cover" style={{ "--book": book.color }} onClick={onClick}>
            <b>{book.title}</b>
            <i aria-hidden="true">❦</i>
            <small>{book.author}</small>
            {/* Sits over the drawn cover, which shows through if there is no picture. */}
            {book.coverId && <img key={book.coverId} src={coverUrl(book.coverId)} alt="" loading="lazy" onError={(e) => e.target.remove()} />}
            {book.status === "reading" && <span className="ribbon">{percent(book)}%</span>}
        </Tag>
    );
}

export function Spine({ book, onClick }) {
    const width = Math.round(34 + Math.min(book.pages, 900) / 30);
    return (
        <button className="spine" onClick={onClick} title={`${book.title}, ${book.author}`}
            style={{ "--book": book.color, width, height: 172 + (book.title.length % 5) * 8 }}>
            <span>{book.title}</span>
        </button>
    );
}

// A shelf whose row of books scrolls sideways; arrows appear when there is more to see.
export function Shelf({ title, label, children, empty = "This shelf is waiting for its first book." }) {
    const row = useRef(null);
    const [more, setMore] = useState(false);
    const hasItems = Array.isArray(children) ? children.flat().length > 0 : Boolean(children);

    useEffect(() => {
        const el = row.current;
        const measure = () => setMore(el.scrollWidth > el.clientWidth + 4);
        const watch = new ResizeObserver(measure);
        watch.observe(el);
        measure();
        return () => watch.disconnect();
    }, [children]);

    const scroll = (dir) => row.current.scrollBy({ left: dir * row.current.clientWidth * 0.8, behavior: "smooth" });

    return (
        <section className="shelf">
            <header>
                {label ?? <h2>{title}</h2>}
                {more && (
                    <span>
                        <button className="arrow" onClick={() => scroll(-1)} aria-label={`Scroll ${title} left`}>‹</button>
                        <button className="arrow" onClick={() => scroll(1)} aria-label={`Scroll ${title} right`}>›</button>
                    </span>
                )}
            </header>
            <div className="shelf-row" ref={row}>{hasItems ? children : <p className="empty">{empty}</p>}</div>
        </section>
    );
}

const dateText = (d) => (d ? new Date(`${d}T00:00`).toLocaleDateString("en", { dateStyle: "medium" }) : "Not yet");

function Notes({ book, save }) {
    const [genre, setGenre] = useState(book.genre);
    const [collection, setCollection] = useState(book.collection);
    const [quote, setQuote] = useState(book.quote);
    const [review, setReview] = useState(book.review);
    const changed = collection !== book.collection || genre !== book.genre || quote !== book.quote || review !== book.review;
    return (
        <form onSubmit={(e) => { e.preventDefault(); save({ genre, collection, quote, review }); }}>
            <label>Collection<input value={collection} maxLength="60" placeholder="e.g. Book club" onChange={(e) => setCollection(e.target.value)} /></label>
            <label>Genre<input value={genre} maxLength="60" onChange={(e) => setGenre(e.target.value)} /></label>
            <label>Favourite quote<textarea rows="2" value={quote} maxLength="500" onChange={(e) => setQuote(e.target.value)} /></label>
            <label>My review<textarea rows="3" value={review} maxLength="2000" onChange={(e) => setReview(e.target.value)} /></label>
            <button disabled={!changed}>Save notes</button>
        </form>
    );
}

export function BookDialog({ id, onClose }) {
    const { books, updateBook, removeBook } = useStore();
    const book = books.find((b) => b.id === id);
    const ref = useRef(null);
    const [page, setPage] = useState(book?.page ?? 0);

    useEffect(() => { ref.current?.showModal(); }, []);
    useEffect(() => { if (book) setPage(book.page); }, [book?.page]);

    if (!book) return null;
    const savePage = () => page !== book.page && updateBook(book.id, { page });

    return (
        <dialog ref={ref} className="modal" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}
            aria-label={book.title}>
            <div className="modal-body">
                <Cover book={book} />
                <div>
                    <h2>{book.title}</h2>
                    <p>{book.author}, {book.pages} pages{book.year ? `, first published ${book.year}` : ""}</p>
                    {book.about && <p className="about">{book.about}</p>}
                    {book.olKey && <p><a href={`https://openlibrary.org${book.olKey}`} target="_blank" rel="noreferrer">View on Open Library</a></p>}
                    <div className="stars" role="group" aria-label="Rating">
                        {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} className={n <= book.rating ? "on" : ""} aria-label={`${n} stars`} aria-pressed={n === book.rating}
                                onClick={() => updateBook(book.id, { rating: n === book.rating ? 0 : n })}>★</button>
                        ))}
                    </div>
                    <div className="tiles">
                        <p><small>Started</small>{dateText(book.startedOn)}</p>
                        <p><small>Finished</small>{dateText(book.finishedOn)}</p>
                    </div>
                    <label>Format
                        <select value={book.format} onChange={(e) => updateBook(book.id, { format: e.target.value })}>
                            {["Physical", "Ebook", "Audiobook"].map((f) => <option key={f}>{f}</option>)}
                        </select>
                    </label>
                    <label>Reading status
                        <select value={book.status} onChange={(e) => updateBook(book.id, { status: e.target.value })}>
                            {Object.entries(shelfNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </label>
                    {book.status !== "done" && (
                        <label>Finish by (optional)
                            <input type="date" value={book.targetOn ?? ""} onChange={(e) => updateBook(book.id, { targetOn: e.target.value })} />
                        </label>
                    )}
                    {book.status === "reading" && (
                        <form onSubmit={(e) => { e.preventDefault(); savePage(); }}>
                            <label>Current page
                                <input type="number" min="0" max={book.pages} value={page}
                                    onChange={(e) => setPage(Math.min(book.pages, Math.max(0, Math.trunc(Number(e.target.value)))))} />
                            </label>
                            <input type="range" min="0" max={book.pages} value={page} aria-label="Current page slider"
                                onChange={(e) => setPage(Number(e.target.value))} />
                            <button disabled={page === book.page}>Save page</button>
                        </form>
                    )}
                    <Notes book={book} save={(changes) => updateBook(book.id, changes)} />
                    <div className="row">
                        <button className="ghost" onClick={() => ref.current.close()}>Close</button>
                        <button className="ghost" onClick={() => confirm(`Remove "${book.title}" from your library?`) && removeBook(book.id)}>Remove book</button>
                    </div>
                </div>
            </div>
        </dialog>
    );
}

// Looks for a free PDF only when asked, as it takes a few requests.
function FreePdf({ olKey }) {
    const [url, setUrl] = useState(undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function find() {
        setBusy(true);
        setError("");
        try { setUrl((await api("GET", `/openlibrary/pdf?key=${encodeURIComponent(olKey)}`)).url); }
        catch (err) { setError(err.message); }
        setBusy(false);
    }

    if (url) return <a href={url} target="_blank" rel="noreferrer">⬇ Download PDF</a>;
    if (url === null) return <small>No PDF found. Try the Open Library page.</small>;
    return (
        <>
            <button type="button" className="ghost" disabled={busy} onClick={find}>{busy ? "Looking…" : "Get free PDF"}</button>
            {error && <small role="alert">{error}</small>}
        </>
    );
}

// Search openlibrary.org and add a result to your shelves.
export function BookSearch() {
    const { books, addBook } = useStore();
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function search(e) {
        e.preventDefault();
        if (!query.trim()) return;
        setBusy(true);
        setError("");
        try { setResults(await api("GET", `/openlibrary?q=${encodeURIComponent(query.trim())}`)); }
        catch (err) { setError(err.message); setResults(null); }
        setBusy(false);
    }

    function add(e, found) {
        e.preventDefault();
        const f = new FormData(e.target);
        addBook({ ...found, pages: Number(f.get("pages")), status: f.get("status"), format: "Physical", color: "#3F3A52", genre: "" });
    }

    return (
        <section className="paper search">
            <h3>Find a book on Open Library</h3>
            <form className="row" onSubmit={search}>
                <input type="search" value={query} maxLength="200" placeholder="Title, author or ISBN" aria-label="Search Open Library" onChange={(e) => setQuery(e.target.value)} />
                <button disabled={busy}>{busy ? "Searching…" : "Search"}</button>
            </form>
            {error && <p className="reader-error" role="alert">{error}</p>}
            {results && !results.length && <p>No books matched that search.</p>}
            <ul>
                {results?.map((r) => {
                    const owned = books.some((b) => b.title.toLowerCase() === r.title.toLowerCase() && b.author.toLowerCase() === r.author.toLowerCase());
                    return (
                        <li key={r.olKey}>
                            <Cover book={{ ...r, color: "#3F3A52" }} />
                            <form onSubmit={(e) => add(e, r)}>
                                <b>{r.title}</b>
                                <span>{r.author}{r.year ? `, ${r.year}` : ""}</span>
                                <label>Pages<input name="pages" type="number" min="1" max="100000" defaultValue={r.pages ?? ""} required disabled={owned} /></label>
                                <label>Add as
                                    <select name="status" defaultValue="want" disabled={owned}>
                                        {Object.entries(shelfNames).filter(([k]) => k !== "done").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </label>
                                <button className="gold" disabled={owned}>{owned ? "On your shelf" : "Add to my library"}</button>
                                <a href={`https://openlibrary.org${r.olKey}`} target="_blank" rel="noreferrer">View on Open Library</a>
                                {r.free ? <FreePdf olKey={r.olKey} /> : <small>No free download</small>}
                            </form>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

// Cassette looks borrowed from real tapes: shell, label paper and stripe colours.
const TAPES = [
    { shell: "#26211d", dark: "#171310", paper: "#f1e3bf", stripe: "#e0a02c", tag: "C-90" },
    { shell: "#e6d8b5", dark: "#cdbd96", paper: "#f6ecd2", stripe: "#a3302b", tag: "C60" },
    { shell: "#24201c", dark: "#15110e", paper: "#f1e3bf", stripe: "#4f8a5c", tag: "90" },
    { shell: "#a9a39a", dark: "#7f7a72", paper: "#efe1bd", stripe: "#2b7f86", tag: "90", clear: true },
    { shell: "#24201c", dark: "#15110e", paper: "#f1e3bf", stripe: "#35709c", tag: "90" },
    { shell: "#e8d5ad", dark: "#cfba8e", paper: "#f5e9cc", stripe: "#d9552d", tag: "C-90" },
    { shell: "#22201f", dark: "#131110", paper: "#efe0bb", stripe: "#6e4a99", tag: "SA 90" },
    { shell: "#26211d", dark: "#171310", paper: "#f1e3bf", stripe: "#a3302b", tag: "LH-EI 90" },
    { shell: "#b9b4ab", dark: "#8c877f", paper: "#f1e3bf", stripe: "#1d1a17", tag: "D90", clear: true },
];

function tapeFor(doc) {
    const key = String(doc?.id ?? doc?.name ?? "");
    let h = 0;
    for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return TAPES[(doc?.id != null && Number.isInteger(doc.id) ? doc.id : h) % TAPES.length];
}

// A cassette for a book. The reels turn while `spinning` is true.
export function Cassette({ doc, spinning = false, className = "" }) {
    const t = tapeFor(doc);
    const title = (doc?.name ?? "Mix tape").replace(/\s+/g, " ");
    const name = title.length > 22 ? `${title.slice(0, 21)}…` : title;
    const reel = (cx) => (
        <g className="reel" key={cx} transform={`translate(${cx} 55)`}>
            <g className="turn">
                <circle r="11" fill="#f4efe4" />
                <path d="M0-10V10M-8.7-5 8.7 5M-8.7 5 8.7-5" stroke="#3a3128" strokeWidth="2.4" />
                <circle r="4.5" fill="#f4efe4" stroke="#3a3128" strokeWidth="1.4" />
            </g>
        </g>
    );
    return (
        <svg className={`cassette${spinning ? " spinning" : ""} ${className}`.trim()} viewBox="0 0 200 130" role="img" aria-label={`Cassette: ${title}`}>
            <rect x="2" y="2" width="196" height="126" rx="10" fill={t.shell} stroke={t.dark} strokeWidth="2" opacity={t.clear ? .92 : 1} />
            <rect x="16" y="12" width="168" height="68" rx="4" fill={t.paper} />
            <text x="24" y="27" fontSize="10" fontWeight="700" fill="#3a3128">A</text>
            <text x="100" y="28" textAnchor="middle" fontSize="11" fontStyle="italic" fill="#3a3128" fontFamily="'Segoe Script','Brush Script MT',cursive">{name}</text>
            <path d="M34 34H184M34 41H184" stroke="#3a312833" />
            <rect x="16" y="68" width="168" height="12" fill={t.stripe} />
            <text x="22" y="77.5" fontSize="7" fontWeight="700" fill="#fff" opacity=".9">{t.tag}</text>
            <rect x="46" y="38" width="108" height="34" rx="17" fill="#2b2119" />
            <rect x="84" y="49" width="32" height="12" fill="#6b4a32" opacity=".8" />
            {reel(72)}{reel(128)}
            <polygon points="54,96 146,96 156,126 44,126" fill={t.dark} />
            <circle cx="70" cy="111" r="3.5" fill={t.shell} /><circle cx="130" cy="111" r="3.5" fill={t.shell} />
            <rect x="92" y="105" width="16" height="12" rx="2" fill={t.shell} />
            <circle cx="10" cy="10" r="2.4" fill={t.dark} /><circle cx="190" cy="10" r="2.4" fill={t.dark} />
            <circle cx="10" cy="120" r="2.4" fill={t.dark} /><circle cx="190" cy="120" r="2.4" fill={t.dark} />
        </svg>
    );
}
