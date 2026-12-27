import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { markWelcome } from "./welcome.jsx";
import { activityOf, dayKey } from "./progress.js";

// Dates, streaks and totals live in progress.js so they can be tested without a browser.
export { bestStreak, dayKey, streak } from "./progress.js";

export async function api(method, path, body) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            headers: body && { "Content-Type": "application/json" },
            body: body && JSON.stringify(body),
        });
    } catch {
        throw new Error("Can't reach the library server. Check that it's running.");
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error(data?.error || "Can't reach the library server. Check that it's running."), { status: res.status });
    return data;
}

// Moves what the old browser-only version saved into the database, once.
async function importOldData() {
    let old;
    try {
        if (localStorage.getItem("readbackImported")) return;
        old = JSON.parse(localStorage.getItem("readback"));
    } catch { return; }
    if (!old) return;
    try { await api("POST", "/import", old); }
    catch (e) { if (e.status !== 409) return; }
    localStorage.setItem("readbackImported", "1");
}

const Ctx = createContext();
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }) {
    const [data, setData] = useState(null);
    const [user, setUser] = useState(undefined); // undefined while checking, null when signed out
    const [error, setError] = useState("");
    const queue = useRef(Promise.resolve());
    const enriching = useRef(false);

    // Asks the server to look up covers, a few books at a time. Only cover details are merged,
    // so a slow lookup never overwrites changes made in the meantime.
    const enrich = useCallback(async () => {
        if (enriching.current) return;
        enriching.current = true;
        try {
            for (let left = Infinity; ;) {
                const state = await api("POST", "/books/enrich", {});
                const found = new Map(state.books.map((b) => [b.id, b]));
                setData((d) => d && ({
                    ...d,
                    books: d.books.map((b) => {
                        const f = found.get(b.id);
                        return f ? { ...b, coverId: f.coverId, olKey: f.olKey, year: f.year, about: f.about, olChecked: f.olChecked } : b;
                    }),
                }));
                const now = state.books.filter((b) => !b.olChecked).length;
                if (!now || now >= left) break;
                left = now;
            }
        } catch { /* covers are extra; try again next visit */ }
        enriching.current = false;
    }, []);

    const load = useCallback(async () => {
        setError("");
        try {
            const me = await api("GET", "/me");
            await importOldData();
            const [state, discover] = await Promise.all([api("GET", "/state"), api("GET", "/discover")]);
            setData({ ...state, discover });
            setUser(me.name);
            enrich();
        } catch (e) {
            if (e.status === 401) setUser(null);
            else setError(e.message);
        }
    }, [enrich]);

    useEffect(() => { load(); }, [load]);

    // Changes run one at a time so a slow reply can't overwrite a newer one.
    const send = (method, path, body) => {
        const run = queue.current.then(async () => {
            try {
                const state = await api(method, path, body);
                setData((d) => ({ ...d, ...state }));
                setError("");
                return true;
            } catch (e) {
                if (e.status === 401) signedOut();
                else setError(e.message);
                return false;
            }
        });
        queue.current = run;
        return run;
    };

    function signedOut() {
        setData(null);
        setUser(null);
        setError("");
    }

    const actions = {
        addBook: async ({ title, author, pages, color, genre, olKey, coverId }) => {
            const ok = await send("POST", "/books", { title, author, pages, color, genre, olKey, coverId });
            if (ok) enrich();
            return ok;
        },
        updateBook: (id, changes) => send("PATCH", `/books/${id}`, { ...changes, date: dayKey() }),
        removeBook: (id) => send("DELETE", `/books/${id}`),
        logMinutes: (minutes) => send("POST", "/log", { minutes, date: dayKey() }),
        // A finished reading session: minutes read, and the page you reached.
        finishSession: (bookId, minutes, endPage) => send("POST", "/sessions", { bookId, minutes, endPage, date: dayKey() }),
        // Seconds of audiobook played. Kept apart from reading time.
        logListening: (seconds) => send("POST", "/listen", { seconds, date: dayKey() }),
        // Daily and/or monthly goal, in minutes.
        setGoals: (goals) => send("PUT", "/goal", { ...goals, date: dayKey() }),
        setGoal: (goal) => send("PUT", "/goal", { goal, date: dayKey() }),
        scratchCard: (id) => send("POST", `/rewards/${id}/scratch`, {}),
        signOut: async () => {
            try { await api("POST", "/logout", {}); signedOut(); }
            catch (e) { setError(e.message); }
        },
    };

    if (user === null) return <Login onDone={load} />;
    if (!data) {
        return (
            <div className="boot" role="status">
                <p>{error || "Opening your library…"}</p>
                {error && <button onClick={load}>Try again</button>}
            </div>
        );
    }

    return (
        <Ctx.Provider value={{ ...data, activity: activityOf(data), ...actions, user, signedOut }}>
            {children}
            {error && (
                <div className="toast" role="alert">
                    {error} <button className="ghost" onClick={() => setError("")}>Dismiss</button>
                </div>
            )}
        </Ctx.Provider>
    );
}

function Login({ onDone }) {
    const [joining, setJoining] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function submit(e) {
        e.preventDefault();
        const f = new FormData(e.target);
        setBusy(true);
        setError("");
        try {
            await api("POST", joining ? "/register" : "/login", { name: f.get("name"), password: f.get("password") });
            markWelcome();
            await onDone();
        } catch (err) {
            setError(err.message);
        }
        setBusy(false);
    }

    return (
        <div className="boot">
            <form className="paper login" onSubmit={submit}>
                <img className="logo big" src={`${import.meta.env.BASE_URL}logo.webp`} alt="" />
                <h1>READBACK AI</h1>
                <p>{joining ? "Create your private library." : "Sign in to your library."}</p>
                <label>Name<input name="name" autoComplete="username" required maxLength="40" /></label>
                <label>Password, 8 characters or more
                    <input name="password" type="password" autoComplete={joining ? "new-password" : "current-password"} required minLength="8" maxLength="200" />
                </label>
                {error && <p className="reader-error" role="alert">{error}</p>}
                <div className="row">
                    <button disabled={busy}>{joining ? "Create account" : "Sign in"}</button>
                    <button type="button" className="ghost" onClick={() => { setJoining(!joining); setError(""); }}>
                        {joining ? "I have an account" : "New here? Create one"}
                    </button>
                </div>
            </form>
        </div>
    );
}
