import { useEffect, useRef, useState } from "react";
import { api, useStore } from "./store.jsx";
import { useDocuments } from "./documents.jsx";
import { clock, FinishDialog } from "./session.jsx";

// Reading a PDF in the app. The timer starts by itself, and the page you reach is tracked as you turn pages.
export default function DigitalReader({ doc, book, tracker, onClose, onFinished }) {
    const { finishSession } = useStore();
    const documents = useDocuments();
    const ref = useRef(null);
    const [page, setPage] = useState(Math.min(doc.pages, Math.max(1, book.page || doc.lastPage || 1)));
    const [text, setText] = useState(null);
    const [finishing, setFinishing] = useState(false);
    const reached = useRef(book.page);
    reached.current = Math.max(reached.current, page);
    const mine = tracker.session?.bookId === book.id;
    const busyElsewhere = Boolean(tracker.session) && !mine;

    useEffect(() => { ref.current?.showModal(); }, []);
    // Opening the book starts the timer, unless another book's session is already running.
    useEffect(() => { if (!tracker.session) tracker.start(book.id); }, []);
    useEffect(() => {
        let live = true;
        setText(null);
        api("GET", `/documents/${doc.id}/pages/${page}`)
            .then((d) => live && setText(d.text || "This page has no selectable text."))
            .catch((e) => live && setText(e.message));
        documents.update(doc, { lastPage: page }).catch(() => { });
        return () => { live = false; };
    }, [doc.id, page]);

    const finish = () => { tracker.pause(); setFinishing(true); };

    return (
        <dialog ref={ref} className="modal digital" onClose={onClose} aria-label={`Reading ${doc.name}`}>
            <header className="digital-head">
                <div>
                    <h2>{doc.name}</h2>
                    <p className="tag">Page {page} of {doc.pages}</p>
                </div>
                {mine ? (
                    <div className="digital-timer" role="timer" aria-label="Reading time">
                        <b>{clock(tracker.seconds)}</b>
                        <small>{tracker.running ? "Reading, timed automatically" : "Paused"}</small>
                    </div>
                ) : <p className="reader-error">Another reading session is running. Finish it first to time this one.</p>}
            </header>
            <progress value={page} max={doc.pages} aria-label="Progress through the book" />
            <p className="page-text">{text ?? "Loading…"}</p>
            <div className="row">
                <button className="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous page</button>
                <button className="ghost" disabled={page >= doc.pages} onClick={() => setPage(page + 1)}>Next page</button>
                {mine && (tracker.running
                    ? <button className="ghost" onClick={tracker.pause}>Pause</button>
                    : <button className="ghost" onClick={tracker.resume}>Resume</button>)}
                {mine && <button onClick={finish}>Finish and save</button>}
                <button className="ghost" onClick={() => ref.current.close()}>{mine ? "Close, keep timing" : "Close"}</button>
            </div>
            {finishing && mine && (
                <FinishDialog book={book} seconds={tracker.seconds} auto reached={reached.current}
                    onClose={() => setFinishing(false)} onKeepReading={tracker.resume}
                    onSave={async (reachedPage) => {
                        if (!(await finishSession(book.id, tracker.seconds, reachedPage))) return false;
                        const seconds = tracker.seconds;
                        tracker.stop();
                        onFinished?.({ minutes: Math.round(seconds / 60), seconds, pages: Math.max(0, reachedPage - book.page), title: book.title });
                        ref.current?.close();
                        return true;
                    }} />
            )}
        </dialog>
    );
}
