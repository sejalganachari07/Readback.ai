import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "./store.jsx";
import { useDocuments } from "./documents.jsx";
import { BookSearch, Icon } from "./ui.jsx";
import { useReadingSession } from "./session.jsx";
import DigitalReader from "./digital-reader.jsx";

// One doorway for every kind of book: a copy on your shelf, a PDF of your own, or a find on Open Library.
export default function AddBook({ tracker, onDigital, onClose }) {
    const { addBook, setGoals, books, error, dismissError } = useStore();
    const documents = useDocuments();
    const navigate = useNavigate();
    const ref = useRef(null);
    const [way, setWay] = useState(null); // null | "physical" | "pdf" | "openlibrary"
    const [docId, setDocId] = useState("");
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");

    useEffect(() => { dismissError(); ref.current?.showModal(); }, []);
    useEffect(() => { if (way === "pdf") documents.refresh(); }, [way]);
    const choose = (next) => { dismissError(); setNote(""); setWay(next); };

    async function physical(e) {
        e.preventDefault();
        const f = new FormData(e.target);
        setBusy(true);
        dismissError();
        const added = await addBook({
            title: f.get("title").trim(), author: f.get("author").trim(), pages: Number(f.get("pages")),
            genre: f.get("genre").trim(), status: "reading", format: "Physical", color: "#8A5A36", targetOn: f.get("targetOn") || undefined,
        });
        if (added) {
            const goal = Number(f.get("goal"));
            if (goal >= 1) await setGoals({ goal });
            if (tracker.session) {
                setNote("Added to your library. Finish your current session, then start this one from the Reading time card.");
            } else {
                await tracker.start(added.bookId); // time and pages are tracked from here; you update the page by hand
                ref.current.close();
            }
        }
        setBusy(false);
    }

    const docs = documents.docs ?? [];
    const doc = docs.find((d) => String(d.id) === docId) ?? docs[0];

    return (
        <dialog ref={ref} className="modal add-book" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label="Add a book">
            <h2>Add a Book</h2>
            {!way && (
                <>
                    <p>How would you like to read it?</p>
                    <div className="ways">
                        <button className="way" onClick={() => choose("physical")}><Icon name="book" /><b>Physical copy</b><small>A book from your shelf. Time it, and update the page yourself.</small></button>
                        <button className="way" onClick={() => choose("pdf")}><Icon name="reader" /><b>Existing PDF</b><small>Read it here with an automatic timer, or ask and listen to it.</small></button>
                        <button className="way" onClick={() => choose("openlibrary")}><Icon name="discover" /><b>Open Library</b><small>Search millions of books, see covers and details, add one.</small></button>
                    </div>
                </>
            )}

            {way === "physical" && (
                <form onSubmit={physical}>
                    <h3>Physical copy</h3>
                    <label>Title<input name="title" required maxLength="200" autoFocus /></label>
                    <label>Author<input name="author" required maxLength="200" /></label>
                    <div className="row">
                        <label>Pages<input name="pages" type="number" min="1" max="100000" required /></label>
                        <label>Genre (optional)<input name="genre" maxLength="60" /></label>
                    </div>
                    <div className="row">
                        <label>Finish by (optional)<input name="targetOn" type="date" /></label>
                        <label>Daily goal in minutes (optional)<input name="goal" type="number" min="1" max="1440" placeholder="e.g. 30" /></label>
                    </div>
                    <p><small>It goes on your shelf as Currently Reading and the Reading time timer starts. When you finish a session you enter the page you reached.</small></p>
                    {error && <p className="reader-error" role="alert">{error}</p>}
                    {note && <p className="tag" role="status">{note}</p>}
                    <div className="row">
                        <button disabled={busy}>{busy ? "Adding…" : "Add and start reading"}</button>
                        <button type="button" className="ghost" onClick={() => choose(null)}>Back</button>
                    </div>
                </form>
            )}

            {way === "pdf" && (
                <div>
                    <h3>Existing PDF</h3>
                    {documents.docs === null && <p>Loading your PDFs…</p>}
                    {documents.docs && docs.length === 0 && (
                        <>
                            <p>You have no PDFs yet. Add one in The Listening Room, then come back.</p>
                            <div className="row"><button onClick={() => { ref.current.close(); navigate("/ai-reader"); }}>Go to The Listening Room</button></div>
                        </>
                    )}
                    {doc && (
                        <>
                            <label>Choose a PDF
                                <select value={doc.id} onChange={(e) => setDocId(e.target.value)}>
                                    {docs.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.pages} pages)</option>)}
                                </select>
                            </label>
                            {books.some((b) => b.docId === doc.id) && <p><small>Already in your library. Your place and time carry on.</small></p>}
                            <div className="ways">
                                <button className="way" onClick={() => { ref.current.close(); onDigital(doc); }}><Icon name="book" /><b>Read digitally</b><small>The timer starts by itself and pages are tracked as you turn them.</small></button>
                                <button className="way" onClick={() => { ref.current.close(); navigate("/ai-reader"); }}><Icon name="reader" /><b>Open AI Reader</b><small>The Listening Room, where the book is read aloud.</small></button>
                                <button className="way" onClick={() => { ref.current.close(); navigate("/ask", { state: { docId: doc.id } }); }}><Icon name="chat" /><b>Ask your Book</b><small>Chat with it and get answers with page citations.</small></button>
                            </div>
                            <p><small>Chatting and listening are timed on their own and never counted as pages read.</small></p>
                        </>
                    )}
                    <div className="row"><button type="button" className="ghost" onClick={() => choose(null)}>Back</button></div>
                </div>
            )}

            {way === "openlibrary" && (
                <div>
                    <BookSearch />
                    {error && <p className="reader-error" role="alert">{error}</p>}
                    <div className="row"><button type="button" className="ghost" onClick={() => choose(null)}>Back</button></div>
                </div>
            )}

            {!way && <div className="row"><button className="ghost" onClick={() => ref.current.close()}>Cancel</button></div>}
            {way && <div className="row"><button className="ghost" onClick={() => ref.current.close()}>Close</button></div>}
        </dialog>
    );
}

// The button, the dialog and the digital reader it can open, so any page can offer "Add a Book".
export function AddBookButton({ onFinished, className = "" }) {
    const { books, addBook, updateBook } = useStore();
    const documents = useDocuments();
    const tracker = useReadingSession();
    const [adding, setAdding] = useState(false);
    const [digital, setDigital] = useState(null); // { docId, bookId }

    // Reading a PDF in the app: it gets a book on your shelf, then the timer and page tracking start.
    async function startDigital(doc) {
        let book = books.find((b) => b.docId === doc.id);
        if (!book) {
            const added = await addBook({ title: doc.name, author: "My PDF", pages: doc.pages, status: "reading", format: "Ebook", docId: doc.id, color: "#2F4A45" });
            if (!added) return;
            book = { id: added.bookId };
        } else if (book.status !== "reading" && book.status !== "done") await updateBook(book.id, { status: "reading" });
        setDigital({ docId: doc.id, bookId: book.id });
    }
    const doc = digital && documents.docs?.find((d) => d.id === digital.docId);
    const book = digital && books.find((b) => b.id === digital.bookId);

    return (
        <>
            <button className={className} onClick={() => setAdding(true)}>+ Add a Book</button>
            {adding && <AddBook tracker={tracker} onDigital={startDigital} onClose={() => setAdding(false)} />}
            {doc && book && <DigitalReader doc={doc} book={book} tracker={tracker} onClose={() => setDigital(null)} onFinished={onFinished} />}
        </>
    );
}
