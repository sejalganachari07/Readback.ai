import { useEffect, useState } from "react";
import { useStore, dayKey, streak } from "../store.jsx";

export default function Progress() {
    const { books, log, goal, setGoal } = useStore();
    const [draft, setDraft] = useState(goal);
    useEffect(() => setDraft(goal), [goal]);

    const now = new Date();
    const month = dayKey(now).slice(0, 7);
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const blanks = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
    const minutes = Array.from({ length: days }, (_, i) => log[`${month}-${String(i + 1).padStart(2, "0")}`] || 0);
    const week = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - 6 + i);
        return { label: d.toLocaleString("en", { weekday: "short" }), minutes: log[dayKey(d)] || 0 };
    });
    const weekTotal = week.reduce((a, d) => a + d.minutes, 0);
    const active = minutes.filter(Boolean).length;
    const total = minutes.reduce((a, b) => a + b, 0);
    const top = Math.max(goal, ...week.map((d) => d.minutes));

    const count = (n) => `${n} ${n === 1 ? "day" : "days"}`;
    const stats = [
        ["Today", `${log[dayKey()] || 0} min`],
        ["Last 7 days", `${weekTotal} min`],
        ["This month", `${total} min`],
        ["Days read this month", active],
        ["Average on a reading day", `${active ? Math.round(total / active) : 0} min`],
        ["Streak", count(streak(log))],
        ["Goal met this month", count(minutes.filter((m) => m >= goal).length)],
        ["Books completed", books.filter((b) => b.status === "done").length],
    ];

    const tip = !log[dayKey()] ? "Leave your book where you'll see it tonight and read for five minutes."
        : weekTotal < goal * 3 ? "Try reading at the same time each day, even for 10 minutes."
            : "Your habit is taking root. Keep your next book ready.";

    function saveGoal(e) {
        e.preventDefault();
        const value = Math.trunc(Number(draft));
        if (value >= 1 && value <= 1440) setGoal(value);
        else setDraft(goal);
    }

    return (
        <>
            <h1>Your reading journey</h1>
            <p className="lede">{tip}</p>

            <div className="grid">
                <section className="paper">
                    <h3>{now.toLocaleString("en", { month: "long", year: "numeric" })}</h3>
                    <div className="calendar">
                        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <em key={i}>{d}</em>)}
                        {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
                        {minutes.map((m, i) => (
                            <span key={i} title={`${m} minutes`} aria-label={`Day ${i + 1}: ${m} minutes`}
                                className={`${m >= goal ? "met" : m ? "some" : "none"}${i + 1 === now.getDate() ? " today" : ""}`}>{i + 1}</span>
                        ))}
                    </div>
                    <p className="legend"><i className="none" />No reading <i className="some" />Some <i className="met" />Goal met</p>
                </section>

                <section className="paper">
                    <h3>The last seven days</h3>
                    <div className="bars">
                        {week.map((d) => (
                            <div key={d.label}>
                                <small>{d.minutes}</small>
                                <div><i style={{ height: `${(d.minutes / top) * 100}%` }} className={d.minutes >= goal ? "met" : "some"} /></div>
                                <small>{d.label}</small>
                            </div>
                        ))}
                    </div>
                    <form onSubmit={saveGoal}>
                        <label>Daily goal (minutes)
                            <input type="number" min="1" max="1440" value={draft} onChange={(e) => setDraft(e.target.value)} />
                        </label>
                        <button>Save goal</button>
                    </form>
                </section>

                <section className="paper">
                    <h3>Reading ledger</h3>
                    <dl>{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
                </section>
            </div>
        </>
    );
}
