import { useEffect, useRef, useState } from "react";
import { useStore } from "./store.jsx";

export const percent = (b) => Math.round((b.page / b.pages) * 100);
export const shelfNames = { reading: "Currently Reading", next: "Up Next", want: "Want to Read", done: "Completed" };

const paths = {
    home: "M4 11 12 4l8 7M6 10v10h12V10M10 20v-6h4v6",
    library: "M5 4v16M9 4v16M13 5l5 15M3 20h18",
    discover: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
    progress: "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4M9 14l2 2 4-4",
    reader: "M6 3h8l4 4v14H6zM14 3v4h4M12 10l1 3 3 1-3 1-1 3-1-3-3-1 3-1z",
};
export const Icon = ({ name }) => (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>
);

export function Cover({ book, onClick }) {
    const Tag = onClick ? "button" : "div";
    return (
        <Tag className="cover" style={{ "--book": book.color }} onClick={onClick}>
            <b>{book.title}</b>
            <i aria-hidden="true">❦</i>
            <small>{book.author}</small>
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
    const [quote, setQuote] = useState(book.quote);
    const [review, setReview] = useState(book.review);
    const changed = genre !== book.genre || quote !== book.quote || review !== book.review;
    return (
        <form onSubmit={(e) => { e.preventDefault(); save({ genre, quote, review }); }}>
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
                    <p>{book.author}, {book.pages} pages</p>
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
                    <label>Shelf
                        <select value={book.status} onChange={(e) => updateBook(book.id, { status: e.target.value })}>
                            {Object.entries(shelfNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </label>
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
