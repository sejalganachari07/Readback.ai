import { useEffect, useRef, useState } from "react";
import { useStore } from "./store.jsx";

// The running session is kept in this browser, so a reload or a closed tab doesn't lose it.
// Time comes from the clock, not from counting ticks, so it stays right if the tab sleeps.
export function useReadingSession() {
    const { user, books } = useStore();
    const storeKey = `readback.session.${user}`;
    const [session, setSession] = useState(() => {
        try { return JSON.parse(localStorage.getItem(storeKey)); } catch { return null; }
    });
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        if (!session) return;
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [session]);

    const keep = (next) => {
        setSession(next);
        try { next ? localStorage.setItem(storeKey, JSON.stringify(next)) : localStorage.removeItem(storeKey); } catch { /* the timer still works, it just won't survive a reload */ }
    };
    const book = session && books.find((b) => b.id === session.bookId);
    return {
        session: book ? session : null,
        book,
        seconds: session ? Math.max(0, Math.floor((now - session.start) / 1000)) : 0,
        start: (bookId) => keep({ bookId, start: Date.now() }),
        stop: () => keep(null),
    };
}

export const clock = (seconds) => {
    const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    const two = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
};

// Pick a book and start reading, or see the timer and finish.
export function SessionCard({ tracker, onFinished }) {
    const { books, finishSession } = useStore();
    const { session, book, seconds, start, stop } = tracker;
    const open = books.filter((b) => b.status !== "done");
    const recent = [...open].sort((a, b) => (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "") || (b.status === "reading") - (a.status === "reading"));
    const [choice, setChoice] = useState("");
    const [finishing, setFinishing] = useState(false);
    const chosen = open.find((b) => String(b.id) === choice) ?? recent[0];

    if (!session) {
        return (
            <section className="paper session">
                <div>
                    <h3>Reading session</h3>
                    <p><small>Start the timer when you open your book. Finish it and your reading time, pages and streak update.</small></p>
                </div>
                {open.length === 0 ? <p>Add a book to your library to start a session.</p> : (
                    <div className="row">
                        <label className="sr-only" htmlFor="session-book">Book to read</label>
                        <select id="session-book" value={chosen.id} onChange={(e) => setChoice(e.target.value)}>
                            {recent.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                        </select>
                        <button onClick={() => start(chosen.id)}>Start reading</button>
                    </div>
                )}
            </section>
        );
    }

    return (
        <section className="paper session running" aria-live="off">
            <div>
                <h3>Reading now: {book.title}</h3>
                <p className="timer" role="timer" aria-label={`${Math.floor(seconds / 60)} minutes reading`}>{clock(seconds)}</p>
            </div>
            <div className="row">
                <button onClick={() => setFinishing(true)}>Finish session</button>
                <button className="ghost" onClick={() => confirm("Throw away this session without saving it?") && stop()}>Discard</button>
            </div>
            {finishing && <FinishDialog book={book} seconds={seconds} onClose={() => setFinishing(false)}
                onSave={async (minutes, page) => {
                    if (!(await finishSession(book.id, minutes, page))) return false;
                    stop();
                    onFinished?.({ minutes, pages: Math.max(0, page - book.page), title: book.title });
                    return true;
                }} />}
        </section>
    );
}

function FinishDialog({ book, seconds, onClose, onSave }) {
    const ref = useRef(null);
    const [minutes, setMinutes] = useState(Math.min(1440, Math.max(1, Math.round(seconds / 60))));
    const [page, setPage] = useState(book.page);
    const [busy, setBusy] = useState(false);
    useEffect(() => { ref.current?.showModal(); }, []);

    async function submit(e) {
        e.preventDefault();
        setBusy(true);
        const ok = await onSave(minutes, page);
        setBusy(false);
        if (ok) ref.current?.close(); // the session has ended by now, so this dialog may already be gone
    }

    return (
        <dialog ref={ref} className="modal" onClose={onClose} aria-label="Finish reading session">
            <form onSubmit={submit}>
                <h2>Nice reading</h2>
                <p>{book.title}</p>
                <label>Minutes read
                    <input type="number" min="1" max="1440" required value={minutes} onChange={(e) => setMinutes(Math.min(1440, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))} />
                </label>
                <label>Page you reached (of {book.pages})
                    <input type="number" min="0" max={book.pages} required value={page} onChange={(e) => setPage(Math.min(book.pages, Math.max(0, Math.trunc(Number(e.target.value)) || 0)))} />
                </label>
                {page >= book.pages && <p className="tag">That's the last page. The book will be marked as read.</p>}
                <div className="row">
                    <button disabled={busy}>Save session</button>
                    <button type="button" className="ghost" onClick={() => ref.current.close()}>Keep reading</button>
                </div>
            </form>
        </dialog>
    );
}
