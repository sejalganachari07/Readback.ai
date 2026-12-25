import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

export const dayKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function bestStreak(log) {
    let best = 0, run = 0, last = 0;
    for (const day of Object.keys(log).filter((d) => log[d]).sort()) {
        const n = Date.parse(day) / 86400000;
        run = n - last === 1 ? run + 1 : 1;
        last = n;
        best = Math.max(best, run);
    }
    return best;
}

export function streak(log) {
    const d = new Date();
    if (!log[dayKey(d)]) d.setDate(d.getDate() - 1); // today can still be saved
    let n = 0;
    while (log[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
}

async function api(method, path, body) {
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
    const [error, setError] = useState("");
    const queue = useRef(Promise.resolve());

    const load = useCallback(async () => {
        setError("");
        try {
            await importOldData();
            const [state, discover] = await Promise.all([api("GET", "/state"), api("GET", "/discover")]);
            setData({ ...state, discover });
        } catch (e) { setError(e.message); }
    }, []);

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
                setError(e.message);
                return false;
            }
        });
        queue.current = run;
        return run;
    };

    const actions = {
        addBook: ({ title, author, pages, color, genre }) => send("POST", "/books", { title, author, pages, color, genre }),
        updateBook: (id, changes) => send("PATCH", `/books/${id}`, { ...changes, date: dayKey() }),
        removeBook: (id) => send("DELETE", `/books/${id}`),
        logMinutes: (minutes) => send("POST", "/log", { minutes, date: dayKey() }),
        setGoal: (goal) => send("PUT", "/goal", { goal }),
    };

    if (!data) {
        return (
            <div className="boot" role="status">
                <p>{error || "Opening your library…"}</p>
                {error && <button onClick={load}>Try again</button>}
            </div>
        );
    }

    return (
        <Ctx.Provider value={{ ...data, ...actions }}>
            {children}
            {error && (
                <div className="toast" role="alert">
                    {error} <button className="ghost" onClick={() => setError("")}>Dismiss</button>
                </div>
            )}
        </Ctx.Provider>
    );
}
