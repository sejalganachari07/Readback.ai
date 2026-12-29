import { useState } from "react";
import { Link } from "react-router-dom";
import { useStore, dayKey, streak, bestStreak } from "../store.jsx";
import { BookDialog, Cover, Shelf, percent, shelfNames } from "../ui.jsx";
import { AddBookButton } from "../add-book.jsx";
import { listened, paceFor } from "../progress.js";
import { SessionCard, savedLine, useReadingSession } from "../session.jsx";
import DailyChart from "../daily-chart.jsx";

const reminders = [
    "Even a few pages today keeps the story going.",
    "Your bookmark is exactly where you left it.",
    "Make a cup of something warm and read one chapter.",
    "Ten quiet minutes is enough to begin.",
];

function Stepper({ book }) {
    const { updateBook } = useStore();
    const step = (n) => updateBook(book.id, { page: Math.min(book.pages, Math.max(0, book.page + n)) });
    return (
        <p className="stepper">
            <button onClick={() => step(-1)} aria-label="Back one page">−</button>
            <output>{book.page}</output>
            <button onClick={() => step(1)} aria-label="Forward one page">+</button>
            <button onClick={() => step(10)}>+10 pages</button>
        </p>
    );
}

export default function Home() {
    const { books, log, goal, activity, listenLog, askLog, updateBook } = useStore();
    const tracker = useReadingSession();
    const [saved, setSaved] = useState(null);
    const [openId, setOpenId] = useState(null);
    const [which, setWhich] = useState(0);
    const reading = books.filter((b) => b.status === "reading");
    const current = reading[which % reading.length || 0];
    const readDays = current?.startedOn ? Math.round((Date.parse(dayKey()) - Date.parse(current.startedOn)) / 86400000) + 1 : 0;
    const pace = readDays > 0 ? current.page / readDays : 0;
    const finished = books.filter((b) => b.status === "done").sort((a, b) => (b.finishedOn || "").localeCompare(a.finishedOn || ""));
    const today = log[dayKey()] || 0;
    const days = streak(activity); // reading or listening on a day keeps the streak
    const counts = Object.fromEntries(Object.keys(shelfNames).map((k) => [k, books.filter((b) => b.status === k).length]));
    const target = paceFor(current);


    return (
        <>
            <div className="home-head">
                <div>
                    <h1>Welcome to your reading corner</h1>
                    <p className="lede">{reminders[new Date().getDate() % reminders.length]}</p>
                </div>
                <AddBookButton className="add-big" onFinished={setSaved} />
            </div>

            <div className="hero">
                <section className="nook">
                    {current ? (
                        <>
                            <Cover book={current} onClick={() => setOpenId(current.id)} />
                            <div>
                                <h2>{current.title}</h2>
                                <p>{current.author}</p>
                                <progress value={current.page} max={current.pages} aria-label="Book progress" />
                                <p>Page {current.page} of {current.pages}, {percent(current)}% read</p>
                                <Stepper key={current.id} book={current} />
                                <label className="status-pick">Reading status
                                    <select value={current.status} onChange={(e) => updateBook(current.id, { status: e.target.value })}>
                                        {Object.entries(shelfNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </label>
                                {target && (
                                    <p className="tag">{target.late
                                        ? `Finish-by date has passed. ${target.left} pages left.`
                                        : `Finish by ${new Date(current.targetOn + "T00:00").toLocaleDateString("en", { month: "short", day: "numeric" })}: about ${target.perDay} ${target.perDay === 1 ? "page" : "pages"} a day.`}</p>
                                )}
                                {pace > 0 && (
                                    <p className="pills">
                                        <span>{readDays} {readDays === 1 ? "day" : "days"} reading</span>
                                        <span>{Math.round(pace)} pages a day</span>
                                        <span>About {Math.ceil((current.pages - current.page) / pace)} days left</span>
                                    </p>
                                )}
                                <div className="row">
                                    <button onClick={() => setOpenId(current.id)}>Book details</button>
                                    {reading.length > 1 && <button className="ghost" onClick={() => setWhich(which + 1)}>Next book</button>}
                                </div>
                            </div>
                        </>
                    ) : (
                        <div>
                            <h2>Nothing open yet</h2>
                            <p><Link to="/library">Choose a book from your shelves</Link></p>
                        </div>
                    )}
                </section>

                <SessionCard tracker={tracker} onFinished={setSaved} note={
                    <p className="today" role="status">
                        Today <b>{today}</b> of {goal} min{today >= goal ? ", goal met" : ""}. Streak <b>{days}</b> {days === 1 ? "day" : "days"}, best {bestStreak(activity)}.
                        {(listenLog[dayKey()] > 0 || askLog[dayKey()] > 0) && <><br />{listenLog[dayKey()] > 0 && <>Listened {listened(listenLog[dayKey()])}. </>}{askLog[dayKey()] > 0 && <>Chatting with books {listened(askLog[dayKey()])}. </>}<small>Not counted as pages.</small></>}
                    </p>
                } />
            </div>

            {saved && (
                <p className="paper session-saved" role="status">
                    {savedLine(saved)} <button className="ghost" onClick={() => setSaved(null)}>Dismiss</button>
                </p>
            )}

            <section className="status-row" aria-label="Your books by reading status">
                {Object.entries(shelfNames).map(([k, v]) => (
                    <div key={k} className={`status-tile ${k}`}><b>{counts[k]}</b><span>{v}</span></div>
                ))}
            </section>

            <DailyChart />

            <Shelf title="Recently read" empty="Books you finish will appear here.">
                {finished.slice(0, 8).map((b) => <Cover key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
            </Shelf>

            <Shelf title="Want to Read" empty="Search for a book in your Library to fill this shelf.">
                {books.filter((b) => b.status === "want").map((b) => <Cover key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
            </Shelf>

            {counts.hold > 0 && (
                <Shelf title="On Hold" empty="">
                    {books.filter((b) => b.status === "hold").map((b) => <Cover key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
                </Shelf>
            )}

            <div className="grid">
                <section className="paper">
                    <h3>Reading assistant</h3>
                    <p>Upload your own PDFs, then ask questions and get summaries with page citations.</p>
                    <Link to="/ai-reader">Open The Listening Room</Link>
                </section>
            </div>

            {openId && <BookDialog id={openId} onClose={() => setOpenId(null)} />}
        </>
    );
}
