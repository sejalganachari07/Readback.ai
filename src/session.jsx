import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "./store.jsx";
import { back, begin, DEFAULTS, pause, read, resume, skip, takeBreak, upgrade } from "./pomodoro.js";
import { Icon } from "./ui.jsx";

const SETTINGS = "readback.timer";
const loadSettings = () => {
    try { return { pomodoro: false, focus: 25, short: 5, ...JSON.parse(localStorage.getItem(SETTINGS)) }; } catch { return { pomodoro: false, focus: 25, short: 5 }; }
};

// A soft two-note chime when a pomodoro phase changes. Silent if the browser won't allow audio.
function chime() {
    try {
        const ctx = new AudioContext();
        [660, 880].forEach((hz, i) => {
            const osc = ctx.createOscillator(), gain = ctx.createGain();
            osc.frequency.value = hz;
            gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.25);
            gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.25 + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.25 + 0.5);
            osc.connect(gain).connect(ctx.destination);
            osc.start(ctx.currentTime + i * 0.25);
            osc.stop(ctx.currentTime + i * 0.25 + 0.55);
        });
        setTimeout(() => ctx.close(), 1500);
    } catch { /* no sound is fine */ }
}

// The running session is kept in this browser, so a reload or a closed tab doesn't lose it.
// All time comes from the clock (see pomodoro.js), so it stays exact when the tab sleeps.
function useTracker() {
    const { user, books, startTimer, cancelTimer } = useStore();
    const storeKey = `readback.session.${user}`;
    const [saved, setSaved] = useState(() => {
        try { return upgrade(JSON.parse(localStorage.getItem(storeKey))); } catch { return null; }
    });
    const [now, setNow] = useState(Date.now());

    const keep = (next) => {
        setSaved(next);
        setNow(Date.now());
        try { next ? localStorage.setItem(storeKey, JSON.stringify(next)) : localStorage.removeItem(storeKey); } catch { /* the timer still works, it just won't survive a reload */ }
    };

    useEffect(() => {
        if (!saved) return;
        const update = () => setNow(Date.now());
        update();
        const timer = setInterval(update, 500);
        document.addEventListener("visibilitychange", update);
        return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
    }, [Boolean(saved)]);

    const view = saved ? read(saved, now) : null;

    // A pomodoro phase ended: save the new phase and let the reader know.
    useEffect(() => {
        if (view && view.state.flips !== saved.flips) { keep(view.state); chime(); }
    }, [view?.state.flips]);

    const book = saved && books.find((b) => b.id === saved.bookId);
    const act = (fn) => () => saved && keep(fn(saved, Date.now()));
    return {
        session: book ? saved : null,
        book,
        seconds: view?.reading ?? 0,
        breakSeconds: view?.rest ?? 0,
        left: view?.left ?? null,
        phase: view?.state.phase ?? "focus",
        running: view?.state.running ?? false,
        pomodoro: Boolean(saved?.pomodoro),
        cycles: view?.state.cycles ?? 0,
        cfg: saved?.cfg ?? DEFAULTS,
        // Starts only once the server has started its own clock, which is what time is checked against.
        start: async (bookId, options) => { if (await startTimer(bookId)) keep(begin(bookId, options)); },
        pause: act(pause),
        resume: act(resume),
        takeBreak: act(takeBreak),
        back: act(back),
        skip: act(skip),
        stop: () => keep(null),
        discard: () => { cancelTimer(); keep(null); },
    };
}

const Tracker = createContext(null);

// One timer for the whole app, so Home, Library and Progress always agree about what is running.
export function SessionProvider({ children }) {
    const tracker = useTracker();
    return <Tracker.Provider value={tracker}>{children}</Tracker.Provider>;
}
export const useReadingSession = () => useContext(Tracker);

// "Saved 3 seconds" rather than "Saved 0 minutes" for a short session.
export function savedLine({ minutes, seconds = minutes * 60, pages, title }) {
    const time = seconds < 60 ? `${seconds} ${seconds === 1 ? "second" : "seconds"}` : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    return `Saved ${time} on ${title}${pages > 0 ? `, ${pages} ${pages === 1 ? "page" : "pages"}` : ""}.${minutes === 0 ? " Sessions under half a minute don't add minutes." : ""}`;
}

export const clock = (seconds) => {
    const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    const two = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
};

const phaseLabel = (t) => {
    if (!t.running && t.phase === "focus") return "Paused";
    if (t.phase === "short") return "Short break";
    if (t.phase === "long") return "Long break";
    if (t.phase === "break") return "On a break";
    return t.pomodoro ? `Focus ${(t.cycles % t.cfg.every) + 1} of ${t.cfg.every}` : "Reading";
};

// Pick a book and start the timer, or run it: pause, break, pomodoro, finish.
export function SessionCard({ tracker, onFinished, note }) {
    const { books, finishSession } = useStore();
    const { session, book, seconds, breakSeconds, left, phase, running, pomodoro, cfg } = tracker;
    const open = books.filter((b) => b.status !== "done");
    const recent = [...open].sort((a, b) => (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "") || (b.status === "reading") - (a.status === "reading"));
    const [choice, setChoice] = useState("");
    const [settings, setSettings] = useState(loadSettings);
    const [finishing, setFinishing] = useState(false);
    const [big, setBig] = useState(false);
    const chosen = open.find((b) => String(b.id) === choice) ?? recent[0];

    const change = (patch) => {
        const next = { ...settings, ...patch };
        setSettings(next);
        try { localStorage.setItem(SETTINGS, JSON.stringify(next)); } catch { /* not saved */ }
    };

    const maximize = async () => {
        setBig(true);
        try { await document.documentElement.requestFullscreen(); } catch { /* the overlay still fills the window */ }
    };
    const minimize = () => {
        setBig(false);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    };
    useEffect(() => {
        if (!big) return;
        const onKey = (e) => { if (e.key === "Escape") minimize(); };
        const onFullscreen = () => { if (!document.fullscreenElement) setBig(false); };
        addEventListener("keydown", onKey);
        document.addEventListener("fullscreenchange", onFullscreen);
        return () => { removeEventListener("keydown", onKey); document.removeEventListener("fullscreenchange", onFullscreen); };
    }, [big]);
    useEffect(() => { if (!session && big) minimize(); }, [Boolean(session)]);
    useEffect(() => {
        if (!big) return;
        const before = document.body.style.overflow;
        document.body.style.overflow = "hidden"; // no page scrollbar behind the full screen timer
        return () => { document.body.style.overflow = before; };
    }, [big]);

    // The tab title shows the time, so it can be glanced at from another tab.
    const shown = pomodoro ? left : seconds;
    useEffect(() => {
        if (!session) return;
        const before = document.title;
        document.title = `${clock(shown ?? 0)} · ${phaseLabel(tracker)}`;
        return () => { document.title = before; };
    }, [session, shown, phase, running]);

    if (!session) {
        const cfgNow = { ...DEFAULTS, focus: settings.focus, short: settings.short };
        return (
            <section className="paper timer-card idle" aria-labelledby="timer-title">
                <div className="timer-head">
                    <h3 id="timer-title">Reading time</h3>
                    <div className="switch" role="group" aria-label="Timer type">
                        <button aria-pressed={!settings.pomodoro} onClick={() => change({ pomodoro: false })}>Free timer</button>
                        <button aria-pressed={settings.pomodoro} onClick={() => change({ pomodoro: true })}>Pomodoro</button>
                    </div>
                </div>
                <p className="timer big-clock" aria-hidden="true">{clock(settings.pomodoro ? settings.focus * 60 : 0)}</p>
                <p><small>{settings.pomodoro
                    ? `Read in focused stretches with short breaks between. A long break comes after every ${DEFAULTS.every} focus sessions.`
                    : "Start the timer when you open your book. Pause or take a break whenever you need to; only time spent reading is counted."}</small></p>
                {note}
                {settings.pomodoro && (
                    <div className="row">
                        <label>Focus
                            <select value={settings.focus} onChange={(e) => change({ focus: Number(e.target.value) })}>
                                {[15, 20, 25, 30, 45, 50].map((m) => <option key={m} value={m}>{m} min</option>)}
                            </select>
                        </label>
                        <label>Break
                            <select value={settings.short} onChange={(e) => change({ short: Number(e.target.value) })}>
                                {[3, 5, 10].map((m) => <option key={m} value={m}>{m} min</option>)}
                            </select>
                        </label>
                    </div>
                )}
                {open.length === 0 ? <p>Add a book to your library to start a session.</p> : (
                    <div className="row">
                        <label className="sr-only" htmlFor="session-book">Book to read</label>
                        <select id="session-book" value={chosen.id} onChange={(e) => setChoice(e.target.value)}>
                            {recent.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
                        </select>
                        <button onClick={() => tracker.start(chosen.id, { pomodoro: settings.pomodoro, cfg: cfgNow })}>Start reading</button>
                    </div>
                )}
            </section>
        );
    }

    const onBreak = phase !== "focus";
    const length = pomodoro ? cfg[phase] * 60 : null;
    const card = (
            <section className={`paper timer-card running ${running ? "go" : "halt"} ${onBreak ? "rest" : ""} ${big ? "focus-screen" : ""}`} aria-labelledby="timer-title"
                {...(big ? { role: "dialog", "aria-modal": "true" } : {})}>
                <div className="timer-head">
                    <h3 id="timer-title">Reading time <span className="state">{phaseLabel(tracker)}</span></h3>
                    <button className="ghost icon-btn" onClick={big ? minimize : maximize} aria-label={big ? "Minimize timer" : "Maximize timer to fill the screen"} title={big ? "Minimize" : "Fill screen"}>
                        <Icon name={big ? "shrink" : "expand"} />
                    </button>
                </div>
                <p className="timer-book"><small>{book.title}</small></p>
                <p className="timer big-clock" role="timer" aria-label={`${Math.floor((pomodoro ? left : seconds) / 60)} minutes ${pomodoro ? "left" : "reading"}`}>{clock(pomodoro ? left : seconds)}</p>
                {pomodoro && <progress value={length - left} max={length} aria-label="This stretch" />}
                <p className="timer-meta">
                    <span>Read so far <b>{clock(seconds)}</b></span>
                    {breakSeconds > 0 && <span>Rest <b>{clock(breakSeconds)}</b></span>}
                    {pomodoro && <span>Sessions done <b>{tracker.cycles}</b></span>}
                </p>
                <div className="row">
                    {running ? <button onClick={tracker.pause}>Pause</button> : <button onClick={tracker.resume}>Resume</button>}
                    {pomodoro
                        ? <button className="ghost" onClick={tracker.skip}>{onBreak ? "Skip break" : "Start break now"}</button>
                        : <button className="ghost" onClick={onBreak ? tracker.back : tracker.takeBreak}>{onBreak ? "Back to reading" : "Take a break"}</button>}
                    <button className="ghost" onClick={() => { tracker.pause(); setFinishing(true); }}>Finish session</button>
                    <button className="ghost" onClick={() => confirm("Throw away this session without saving it?") && tracker.discard()}>Discard</button>
                </div>
                {finishing && <FinishDialog book={book} seconds={seconds} onClose={() => setFinishing(false)} onKeepReading={tracker.resume} onDiscard={tracker.discard}
                    onSave={async (page) => {
                        if (!(await finishSession(book.id, seconds, page))) return false;
                        tracker.stop();
                        const minutes = Math.round(seconds / 60);
                        onFinished?.({ minutes, seconds, pages: Math.max(0, page - book.page), title: book.title });
                        return true;
                    }} />}
            </section>
    );
    // Full screen is drawn on the page itself, above the menu and everything else.
    return big ? createPortal(card, document.body) : card;
}

// `auto` is for digital reading: the page was tracked as the pages were turned, so it is shown, not typed.
export function FinishDialog({ book, seconds, onClose, onKeepReading, onSave, onDiscard, auto = false, reached = book.page }) {
    const { error, dismissError } = useStore();
    const ref = useRef(null);
    const [page, setPage] = useState(reached);
    const [busy, setBusy] = useState(false);
    const minutes = Math.round(seconds / 60);
    useEffect(() => { dismissError(); ref.current?.showModal(); }, []);

    async function submit(e) {
        e.preventDefault();
        setBusy(true);
        dismissError();
        const ok = await onSave(page);
        setBusy(false);
        if (ok) ref.current?.close(); // the session has ended by now, so this dialog may already be gone
    }

    return (
        <dialog ref={ref} className="modal" onClose={() => { onClose(); }} aria-label="Finish reading session">
            <form onSubmit={submit}>
                <h2>Nice reading</h2>
                <p>{book.title}</p>
                <p className="timed">
                    <span>Reading time</span>
                    <b>{clock(seconds)}</b>
                    <small>{minutes === 0 ? "Under 30 seconds, so no minutes are added." : `${minutes} ${minutes === 1 ? "minute" : "minutes"} will be added.`} The timer decides this, and breaks and pauses are not counted.</small>
                </p>
                {auto
                    ? <p className="timed"><span>Page reached</span><b>{page}</b><small>of {book.pages}. Tracked automatically as you turned the pages.</small></p>
                    : (
                        <label>Page you reached (of {book.pages})
                            <input type="number" min="0" max={book.pages} required value={page} onChange={(e) => setPage(Math.min(book.pages, Math.max(0, Math.trunc(Number(e.target.value)) || 0)))} />
                        </label>
                    )}
                {error && <p className="reader-error" role="alert">{error}</p>}
                {error && onDiscard && <p><small>If the timer was started before the app was updated, discard it and start a new one.</small> <button type="button" className="ghost" onClick={() => { ref.current?.close(); onDiscard(); }}>Discard this timer</button></p>}
                {page >= book.pages && <p className="tag">That's the last page. The book will be marked as read.</p>}
                <div className="row">
                    <button disabled={busy}>Save session</button>
                    <button type="button" className="ghost" onClick={() => { onKeepReading(); ref.current.close(); }}>Keep reading</button>
                </div>
            </form>
        </dialog>
    );
}
