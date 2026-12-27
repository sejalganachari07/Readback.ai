import { useEffect, useRef, useState } from "react";
import { useStore } from "../store.jsx";
import { axis, bestStreak, duration, listened, monthGoal, PERIODS, streak, summary, weekDots } from "../progress.js";
import { coverUrl, Icon, percent } from "../ui.jsx";
import { SessionCard, useReadingSession } from "../session.jsx";
import { ScratchCard } from "../scratch.jsx";

const METRICS = [["minutes", "Minutes"], ["pages", "Pages"], ["listen", "Listening"]];
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const inPeriod = { month: "this month", week: "in the last 7 days", year: "this year" };

// A small arrow and percentage against the same stretch of the previous period.
function Change({ value }) {
    if (value === null) return null;
    return <span className={`chip${value < 0 ? " down" : ""}`}>{value < 0 ? "↓" : "↑"} {value > 0 ? "+" : ""}{value}%</span>;
}

function Stat({ icon, value, label, change, art }) {
    return (
        <div className="paper pg-stat">
            <span className="ring"><Icon name={icon} /></span>
            <div><b>{value}</b><small>{label}</small></div>
            {change !== undefined && <Change value={change} />}
            {art && <Icon name={art} />}
        </div>
    );
}

function GoalDialog({ goal, monthlyGoal, onSave, onClose }) {
    const ref = useRef(null);
    const [daily, setDaily] = useState(goal);
    const [monthly, setMonthly] = useState(monthlyGoal);
    useEffect(() => { ref.current?.showModal(); }, []);
    const clamp = (set, max) => (e) => set(Math.min(max, Math.max(1, Math.trunc(Number(e.target.value)) || 1)));

    async function submit(e) {
        e.preventDefault();
        if (await onSave({ goal: daily, monthlyGoal: monthly })) ref.current?.close();
    }

    return (
        <dialog ref={ref} className="modal" onClose={onClose} aria-label="Edit reading goals">
            <form onSubmit={submit}>
                <h2>Your reading goals</h2>
                <label>Monthly goal (minutes of reading)
                    <input type="number" min="1" max="100000" required value={monthly} onChange={clamp(setMonthly, 100000)} />
                </label>
                <label>Daily goal (minutes of reading)
                    <input type="number" min="1" max="1440" required value={daily} onChange={clamp(setDaily, 1440)} />
                </label>
                <p><small>Meeting a goal earns a scratch card with a book to read next. Only reading counts towards goals. Listening is tracked on its own.</small></p>
                <div className="row">
                    <button>Save goals</button>
                    <button type="button" className="ghost" onClick={() => ref.current.close()}>Cancel</button>
                </div>
            </form>
        </dialog>
    );
}

export default function Progress() {
    const { books, log, listenLog, pagesLog, goal, monthlyGoal, activity, rewards, setGoals } = useStore();
    const tracker = useReadingSession();
    const [name, setName] = useState("month");
    const [metric, setMetric] = useState("minutes");
    const [editing, setEditing] = useState(false);
    const [saved, setSaved] = useState(null); // the session just finished

    const now = new Date();
    const s = summary({ log, listenLog, pagesLog, books, goal }, name, now);
    const month = monthGoal(log, monthlyGoal, now);
    const days = streak(activity, now);
    const week = weekDots(activity, now);
    const fresh = rewards.filter((r) => !r.scratched);

    const values = s.bars.map((b) => b[metric]);
    const scale = axis(Math.max(...values, 0));
    const peak = Math.max(...values, 0);
    const unit = metric === "pages" ? "pages" : "min";

    // Books you've read most recently, or the ones you're partway through.
    const recent = [...books]
        .filter((b) => b.lastReadAt || b.status === "reading")
        .sort((a, b) => (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? ""))
        .slice(0, 3);

    return (
        <>
            <header className="pg-head">
                <div>
                    <h1>Your Reading Progress</h1>
                    <p className="lede">Track your goals, build streaks, and see how your reading habit is growing.</p>
                </div>
                <div className="switch" role="group" aria-label="Time period">
                    {PERIODS.map(([key, label]) => <button key={key} aria-pressed={name === key} onClick={() => setName(key)}>{label}</button>)}
                </div>
            </header>

            <SessionCard tracker={tracker} onFinished={setSaved} />
            {saved && (
                <p className="paper note" role="status">
                    Saved {count(saved.minutes, "minute")}{saved.pages ? ` and ${count(saved.pages, "page")}` : ""} of {saved.title}.
                    <button className="ghost" onClick={() => setSaved(null)}>Dismiss</button>
                </p>
            )}
            {fresh.length > 0 && (
                <a className="paper note reward" href="#/progress" onClick={(e) => { e.preventDefault(); document.getElementById("cards")?.scrollIntoView({ behavior: "smooth" }); }}>
                    <Icon name="gift" /> You earned {fresh.length === 1 ? "a scratch card" : `${fresh.length} scratch cards`}. Scratch to find your next book.
                </a>
            )}

            <div className="pg-stats">
                <Stat icon="book" value={duration(s.minutes)} label="Total Reading Time" change={s.readingChange} />
                <Stat icon="headphones" value={listened(s.listenSeconds)} label="Listening Time" change={s.listeningChange} />
                <Stat icon="book" value={s.booksRead} label={s.booksRead === 1 ? "Book Read" : "Books Read"} />
                <Stat icon="flame" value={count(days, "day")} label="Current Streak" art="flame" />
            </div>

            <div className="pg-main">
                <div className="pg-side">
                    <section className="paper">
                        <div className="pg-title"><h2>Monthly Reading Goal</h2><b>{month.minutes} / {month.goal} min</b></div>
                        <div className="meter"><progress value={month.minutes} max={month.goal} aria-label="Monthly goal progress" /><span>{month.percent}%</span></div>
                        <p className="pg-goal"><Icon name="target" /> {month.met ? "Goal met this month. Lovely." : `Goal: read ${month.goal} minutes this month. ${month.left} to go.`}</p>
                        <button className="ghost" onClick={() => setEditing(true)}><Icon name="pencil" /> Edit Goal</button>
                    </section>
                    <section className="paper">
                        <h2>Reading Streak</h2>
                        <p className="pg-streak"><Icon name="flame" /> <b>{count(days, "day")}</b> <small>Best: {count(bestStreak(activity), "day")}</small></p>
                        <ol className="dots" aria-label="This week">
                            {week.map((d) => (
                                <li key={d.key} className={`${d.active ? "on" : ""}${d.today ? " today" : ""}${d.future ? " later" : ""}`}
                                    aria-label={`${d.key}${d.active ? ", active" : ""}`}>{d.active ? "✓" : d.label}</li>
                            ))}
                        </ol>
                        <p><small>Reading or listening on a day keeps your streak going.</small></p>
                    </section>
                </div>

                <section className="paper pg-chart-card">
                    <div className="pg-title">
                        <h2>Reading Activity</h2>
                        <div className="switch" role="group" aria-label="Chart shows">
                            {METRICS.map(([key, label]) => <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>{label}</button>)}
                        </div>
                    </div>
                    <div className="pg-chart">
                        <div className="axis" aria-hidden="true">{[...scale.ticks].reverse().map((t) => <span key={t}>{t}</span>)}</div>
                        <div className="plot">
                            <div className="pg-bars" style={{ gridTemplateColumns: `repeat(${s.bars.length}, minmax(0, 1fr))` }} aria-hidden="true">
                                {s.bars.map((b, i) => (
                                    <div key={b.key} title={`${b.title}: ${b[metric]} ${unit}`}>
                                        <span className="stem"><i className={b[metric] === peak && peak > 0 ? "peak" : ""} style={{ height: `${(b[metric] / scale.top) * 100}%` }} /></span>
                                        <small>{s.bars.length <= 12 || i === 0 || (i + 1) % 5 === 0 ? b.label : ""}</small>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <table className="sr-only">
                        <caption>{METRICS.find(([k]) => k === metric)[1]} for {PERIODS.find(([k]) => k === name)[1]}</caption>
                        <tbody>{s.bars.map((b) => <tr key={b.key}><th>{b.title}</th><td>{b[metric]} {unit}</td></tr>)}</tbody>
                    </table>
                </section>

                <section className="paper">
                    <h2>Reading Insights</h2>
                    <ul className="pg-insights">
                        <li><Icon name="clock" /><div><b>{s.average} min</b><small>Average per reading day</small></div></li>
                        <li><Icon name="calendar" /><div><b>{s.readDays}</b><small>{s.readDays === 1 ? "Day" : "Days"} read {inPeriod[name]}</small></div></li>
                        <li><Icon name="target" /><div><b>{count(s.goalDays, "day")}</b><small>Daily goal ({goal} min) met {inPeriod[name]}</small></div></li>
                        <li><Icon name="book" /><div><b>{s.booksRead}</b><small>{s.booksRead === 1 ? "Book" : "Books"} completed {inPeriod[name]}</small></div></li>
                    </ul>
                </section>
            </div>

            <section id="cards" className="pg-cards">
                <h2>Scratch cards</h2>
                {rewards.length === 0 ? (
                    <p className="paper note">Meet your daily goal ({goal} min) or your monthly goal ({month.goal} min) and a scratch card will turn up here, with a book to read next.</p>
                ) : (
                    <div className="scratch-grid">{rewards.map((card) => <ScratchCard key={card.id} card={card} />)}</div>
                )}
            </section>

            <section className="pg-recent">
                <div className="pg-title"><h2>Recently Read</h2></div>
                {recent.length === 0 && <p className="paper note">Start a reading session above and the book will show up here.</p>}
                {recent.map((b) => (
                    <div key={b.id} className="paper pg-book">
                        {b.coverId ? <img src={coverUrl(b.coverId, "S")} alt="" loading="lazy" onError={(e) => e.target.remove()} /> : <span className="mini" style={{ background: b.color }} aria-hidden="true" />}
                        <div><b>{b.title}</b><small>{b.author}</small></div>
                        <div className="meter"><progress value={b.page} max={b.pages} aria-label={`Progress through ${b.title}`} /><span>{percent(b)}%</span></div>
                        <button className="ghost" disabled={Boolean(tracker.session) || b.status === "done"}
                            onClick={() => { tracker.start(b.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                            {b.status === "done" ? "Finished" : "Continue Reading"}
                        </button>
                    </div>
                ))}
            </section>

            {editing && <GoalDialog goal={goal} monthlyGoal={monthlyGoal} onSave={setGoals} onClose={() => setEditing(false)} />}
        </>
    );
}
