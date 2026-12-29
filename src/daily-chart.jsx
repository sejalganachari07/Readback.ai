import { useState } from "react";
import { useStore } from "./store.jsx";
import { axis, duration, monthBars, monthName, weekBars, yearBars } from "./progress.js";

// Minutes read: every day of a month, or every month of a year. The arrows move back and forth in time.
export default function DailyChart() {
    const { log } = useStore();
    const now = new Date();
    const [view, setView] = useState("week");
    const [anchor, setAnchor] = useState(now);
    const [at, setAt] = useState({ year: now.getFullYear(), month: now.getMonth() });
    const s = view === "week" ? weekBars(log, anchor) : view === "days" ? monthBars(log, at.year, at.month) : yearBars(log, at.year);
    const scale = axis(Math.max(...s.bars.map((b) => b.minutes), 0));
    const peak = s.best?.minutes ?? 0;
    const atEnd = view === "week" ? weekBars(log, anchor).bars[0].key >= weekBars(log, now).bars[0].key
        : view === "days" ? at.year === now.getFullYear() && at.month === now.getMonth() : at.year === now.getFullYear();
    const unit = view === "months" ? "month" : "day";
    const what = view === "week" ? "week" : view === "days" ? "month" : "year";

    const move = (n) => {
        if (view === "week") {
            setAnchor(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * n));
        } else if (view === "days") {
            const d = new Date(at.year, at.month + n, 1);
            setAt({ year: d.getFullYear(), month: d.getMonth() });
        } else setAt({ ...at, year: at.year + n });
    };

    return (
        <section className="paper pg-chart-card home-chart" aria-labelledby="daily-title">
            <div className="pg-title">
                <h2 id="daily-title">Daily reading</h2>
                <div className="switch" role="group" aria-label="Chart shows">
                    <button aria-pressed={view === "week"} onClick={() => setView("week")}>This week</button>
                    <button aria-pressed={view === "days"} onClick={() => setView("days")}>By day</button>
                    <button aria-pressed={view === "months"} onClick={() => setView("months")}>By month</button>
                </div>
            </div>
            <div className="chart-nav">
                <button className="ghost" onClick={() => move(-1)} aria-label={`Previous ${what}`}>&#8249;</button>
                <strong aria-live="polite">{view === "days" ? `${monthName(at.month)} ${at.year}` : s.title}</strong>
                <button className="ghost" onClick={() => move(1)} disabled={atEnd} aria-label={`Next ${what}`}>&#8250;</button>
                {!atEnd && <button className="ghost" onClick={() => { setAt({ year: now.getFullYear(), month: now.getMonth() }); setAnchor(now); }}>Back to now</button>}
            </div>
            <p className="chart-sum">
                <span><b>{duration(s.total)}</b> read</span>
                <span><b>{s.active}</b> {unit}{s.active === 1 ? "" : "s"} with reading</span>
                <span><b>{duration(s.average)}</b> average</span>
                {s.best && <span>Best: <b>{s.best.title}</b>, {duration(s.best.minutes)}</span>}
            </p>
            <div className="pg-chart">
                <div className="axis" aria-hidden="true">{[...scale.ticks].reverse().map((t) => <span key={t}>{t}</span>)}</div>
                <div className="plot">
                    <div className="pg-bars" style={{ gridTemplateColumns: `repeat(${s.bars.length}, minmax(0, 1fr))` }} aria-hidden="true">
                        {s.bars.map((b, i) => (
                            <div key={b.key} title={`${b.title}: ${b.minutes} min`}>
                                <span className="stem"><i className={b.minutes === peak && peak > 0 ? "peak" : ""} style={{ height: `${(b.minutes / scale.top) * 100}%` }} /></span>
                                <small>{s.bars.length <= 12 || i === 0 || (i + 1) % 5 === 0 ? b.label : ""}</small>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
            <p className="hint">Minutes read each {unit}. Finish a session with the Reading time timer and it appears here.</p>
            <table className="sr-only">
                <caption>Minutes read, {s.title}</caption>
                <tbody>{s.bars.map((b) => <tr key={b.key}><th>{b.title}</th><td>{b.minutes} min</td></tr>)}</tbody>
            </table>
        </section>
    );
}
