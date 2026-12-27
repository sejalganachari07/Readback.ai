import { useState } from "react";
import { Link } from "react-router-dom";
import { useStore, dayKey, streak, bestStreak } from "../store.jsx";
import { BookDialog, Cover, Shelf, percent } from "../ui.jsx";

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
    const { books, log, goal, discover, logMinutes, activity } = useStore();
    const [openId, setOpenId] = useState(null);
    const [which, setWhich] = useState(0);
    const reading = books.filter((b) => b.status === "reading");
    const current = reading[which % reading.length || 0];
    const readDays = current?.startedOn ? Math.round((Date.parse(dayKey()) - Date.parse(current.startedOn)) / 86400000) + 1 : 0;
    const pace = readDays > 0 ? current.page / readDays : 0;
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const week = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(monday);
        d.setDate(d.getDate() + i);
        return { key: dayKey(d), label: d.toLocaleString("en", { weekday: "short" }) };
    });
    const finished = books.filter((b) => b.status === "done").sort((a, b) => (b.finishedOn || "").localeCompare(a.finishedOn || ""));
    const today = log[dayKey()] || 0;
    const days = streak(activity); // reading or listening on a day keeps the streak
    const recommended = discover[0].books.filter((r) => !books.some((b) => b.title === r.title));

    return (
        <>
            <h1>Welcome to your reading corner</h1>
            <p className="lede">{reminders[new Date().getDate() % reminders.length]}</p>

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

                <section className="paper goal">
                    <h3>Today's reading</h3>
                    <p className="big">{today}<span> of {goal} minutes</span></p>
                    <progress value={Math.min(today, goal)} max={goal} aria-label="Daily goal progress" />
                    <p>{today >= goal ? "Goal met. Lovely." : `${goal - today} minutes to go.`} Streak: {days} {days === 1 ? "day" : "days"}, best {bestStreak(activity)}.</p>
                    <ol className="week">
                        {week.map((d) => (
                            <li key={d.key} className={activity[d.key] ? "on" : ""} aria-label={`${d.label}: ${log[d.key] || 0} minutes read${activity[d.key] ? ", active" : ""}`}>
                                <i aria-hidden="true">{activity[d.key] ? "✓" : ""}</i>{d.label}
                            </li>
                        ))}
                    </ol>
                    <div className="row">
                        {[5, 10, 20].map((m) => <button key={m} onClick={() => logMinutes(m)}>Log {m} min</button>)}
                    </div>
                </section>
            </div>

            <Shelf title="Recently read" empty="Books you finish will appear here.">
                {finished.slice(0, 8).map((b) => <Cover key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
            </Shelf>

            <Shelf title="Next on your list" empty="Search for a book in your Library to fill this shelf.">
                {[...books.filter((b) => b.status === "next" || b.status === "want")]
                    .map((b) => <Cover key={b.id} book={b} onClick={() => setOpenId(b.id)} />)}
            </Shelf>

            <Shelf title="Recommended books" empty="You have every recommendation already.">
                {recommended.map((b) => <Link key={b.title} to="/discover" aria-label={`${b.title}, see more like it`}><Cover book={b} /></Link>)}
            </Shelf>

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
