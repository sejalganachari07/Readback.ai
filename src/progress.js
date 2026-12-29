// Dates and totals for streaks and the Progress page. Plain functions, so they can be tested without a browser.
// Days are local calendar days written YYYY-MM-DD, the same keys the server stores.

export const dayKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysIn = (year, month) => new Date(year, month + 1, 0).getDate();

// Any reading, listening or pages read on a day counts as activity for streaks.
export function activityOf({ log = {}, listenLog = {}, pagesLog = {}, askLog = {} }) {
    const days = {};
    for (const map of [log, listenLog, pagesLog, askLog]) {
        for (const [d, n] of Object.entries(map)) if (n) days[d] = (days[d] || 0) + n;
    }
    return days;
}

// Days in a row up to today. Today can still be saved, so a quiet today doesn't break yesterday's streak.
export function streak(activity, now = new Date()) {
    let d = startOfDay(now);
    if (!activity[dayKey(d)]) d = addDays(d, -1);
    let n = 0;
    while (activity[dayKey(d)]) { n++; d = addDays(d, -1); }
    return n;
}

export function bestStreak(activity) {
    let best = 0, run = 0, last = 0;
    for (const day of Object.keys(activity).filter((d) => activity[d]).sort()) {
        const n = Date.parse(day) / 86400000;
        run = n - last === 1 ? run + 1 : 1;
        last = n;
        best = Math.max(best, run);
    }
    return best;
}

// This week, Sunday to Saturday, for the row of streak circles.
export function weekDots(activity, now = new Date()) {
    const today = startOfDay(now);
    const sunday = addDays(today, -today.getDay());
    return Array.from({ length: 7 }, (_, i) => {
        const d = addDays(sunday, i);
        return { label: "SMTWTFS"[i], key: dayKey(d), active: Boolean(activity[dayKey(d)]), today: d.getTime() === today.getTime(), future: d > today };
    });
}

const sum = (map, from, to) => Object.entries(map).reduce((total, [d, n]) => (d >= from && d <= to ? total + n : total), 0);

export const PERIODS = [["month", "This Month"], ["week", "Last 7 Days"], ["year", "This Year"]];

// The days a period covers so far, the same stretch of the one before it (to compare), and the bars of its chart.
export function period(name, now = new Date()) {
    const today = startOfDay(now);
    const y = today.getFullYear(), m = today.getMonth();
    const bar = (d) => ({ key: dayKey(d), from: dayKey(d), to: dayKey(d), title: d.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" }) });

    if (name === "week") {
        const from = addDays(today, -6);
        return {
            from, to: today, prevFrom: addDays(from, -7), prevTo: addDays(from, -1),
            bars: Array.from({ length: 7 }, (_, i) => ({ ...bar(addDays(from, i)), label: addDays(from, i).toLocaleDateString("en", { weekday: "short" }) })),
        };
    }
    if (name === "year") {
        return {
            from: new Date(y, 0, 1), to: today,
            prevFrom: new Date(y - 1, 0, 1), prevTo: new Date(y - 1, m, Math.min(today.getDate(), daysIn(y - 1, m))),
            bars: Array.from({ length: 12 }, (_, i) => {
                const first = new Date(y, i, 1);
                return {
                    key: dayKey(first), from: dayKey(first), to: dayKey(new Date(y, i, daysIn(y, i))),
                    label: first.toLocaleDateString("en", { month: "short" }), title: first.toLocaleDateString("en", { month: "long", year: "numeric" }),
                };
            }),
        };
    }
    // "month": the 1st to the last day of this month, compared with the same days of last month.
    return {
        from: new Date(y, m, 1), to: today,
        prevFrom: new Date(y, m - 1, 1), prevTo: new Date(y, m - 1, Math.min(today.getDate(), daysIn(y, m - 1))),
        bars: Array.from({ length: daysIn(y, m) }, (_, i) => ({ ...bar(new Date(y, m, i + 1)), label: String(i + 1) })),
    };
}

const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

// Everything the stat cards, insights and chart show for one period.
export function summary({ log = {}, listenLog = {}, pagesLog = {}, books = [], goal = 20 }, name, now = new Date()) {
    const p = period(name, now);
    const [from, to, prevFrom, prevTo] = [p.from, p.to, p.prevFrom, p.prevTo].map(dayKey);
    const days = Object.keys(log).filter((d) => d >= from && d <= to && log[d] > 0);
    const minutes = sum(log, from, to);
    const listenSeconds = sum(listenLog, from, to);
    return {
        minutes,
        listenSeconds,
        listenMinutes: Math.round(listenSeconds / 60),
        pages: sum(pagesLog, from, to),
        booksRead: books.filter((b) => b.status === "done" && b.finishedOn >= from && b.finishedOn <= to).length,
        readDays: days.length,
        goalDays: days.filter((d) => log[d] >= goal).length,
        average: days.length ? Math.round(minutes / days.length) : 0,
        readingChange: change(minutes, sum(log, prevFrom, prevTo)),
        listeningChange: change(listenSeconds, sum(listenLog, prevFrom, prevTo)),
        bars: p.bars.map((b) => ({
            ...b,
            minutes: sum(log, b.from, b.to),
            pages: sum(pagesLog, b.from, b.to),
            listen: Math.round(sum(listenLog, b.from, b.to) / 60),
        })),
    };
}

// How far through this month's reading goal you are.
export function monthGoal(log, monthlyGoal, now = new Date()) {
    const month = dayKey(now).slice(0, 7);
    const minutes = sum(log, `${month}-01`, `${month}-31`);
    return { minutes, goal: monthlyGoal, percent: Math.min(100, Math.round((minutes / monthlyGoal) * 100)), left: Math.max(0, monthlyGoal - minutes), met: minutes >= monthlyGoal };
}

// A round top and four steps for the chart's side scale.
export function axis(max) {
    const raw = Math.max(max, 1) / 4;
    const steps = [1, 2, 5, 10, 15, 20, 25, 30, 50, 60, 100, 120, 200, 250, 300, 500, 600, 1000, 1200, 2000, 2500, 5000, 10000];
    const step = steps.find((s) => s >= raw) ?? Math.ceil(raw / 1000) * 1000;
    return { step, top: step * 4, ticks: [0, 1, 2, 3, 4].map((i) => i * step) };
}

export function duration(minutes) {
    if (minutes < 180) return `${minutes} min`;
    const m = minutes % 60;
    return `${Math.floor(minutes / 60)} h${m ? ` ${m} min` : ""}`;
}

// "<1 min" rather than "0 min" for a little listening.
export const listened = (seconds) => (seconds > 0 && seconds < 60 ? "<1 min" : duration(Math.round(seconds / 60)));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m) => MONTHS[m];

// Minutes read on each day of one month (month is 0-11), for the Home chart.
export function monthBars(log = {}, year, month) {
    const count = new Date(year, month + 1, 0).getDate();
    const bars = Array.from({ length: count }, (_, i) => {
        const d = new Date(year, month, i + 1);
        const key = dayKey(d);
        return { key, label: String(i + 1), title: d.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" }), minutes: log[key] || 0 };
    });
    return finish(bars, `${MONTHS[month]} ${year}`);
}

// Minutes read in each month of one year.
export function yearBars(log = {}, year) {
    const bars = MONTHS.map((name, m) => {
        const prefix = `${year}-${String(m + 1).padStart(2, "0")}-`;
        const minutes = Object.entries(log).reduce((n, [k, v]) => (k.startsWith(prefix) ? n + v : n), 0);
        return { key: prefix, label: name.slice(0, 3), title: `${name} ${year}`, minutes };
    });
    return finish(bars, String(year));
}

function finish(bars, title) {
    const total = bars.reduce((n, b) => n + b.minutes, 0);
    const active = bars.filter((b) => b.minutes > 0);
    return { title, bars, total, active: active.length, average: active.length ? Math.round(total / active.length) : 0, best: active.length ? active.reduce((a, b) => (b.minutes > a.minutes ? b : a)) : null };
}

// Monday to Sunday of the week that holds `now`, with minutes read each day.
export function weekBars(log = {}, now = new Date()) {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const bars = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        const key = dayKey(d);
        return { key, label: d.toLocaleDateString("en", { weekday: "short" }), title: d.toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" }), minutes: log[key] || 0 };
    });
    const first = new Date(monday), last = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    const fmt = (d) => d.toLocaleDateString("en", { month: "short", day: "numeric" });
    return finish(bars, `${fmt(first)} to ${fmt(last)}`);
}

// Pages a day needed to finish by a date, for the "Finish by" line.
export function paceFor(book, now = new Date()) {
    if (!book?.targetOn || book.status === "done") return null;
    const left = book.pages - book.page;
    const days = Math.round((Date.parse(book.targetOn) - Date.parse(dayKey(now))) / 86400000) + 1;
    if (days < 1) return { late: true, left, days: 0, perDay: left };
    return { late: false, left, days, perDay: Math.ceil(left / days) };
}
