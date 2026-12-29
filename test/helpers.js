import { loadPlans } from "../server/account.js";
import { createApp } from "../server/app.js";

// Most tests aren't about plan limits, so by default nothing is limited. Limit tests pass their own `plans`.
export const roomy = { ...loadPlans({}), free: { books: null, ask: null, listen: null } };
import { openDb } from "../server/db.js";

// The server's clock in tests, so a "30 minute session" doesn't take 30 minutes.
export const fake = { now: 1_800_000_000_000 };

export async function start(options, db = openDb(":memory:")) {
    const server = createApp(db, { clock: () => fake.now, plans: roomy, ...options }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    return { server, base: `http://127.0.0.1:${server.address().port}/api` };
}

// A signed-in browser: keeps the session cookie between calls.
export async function signUp(base, name) {
    const res = await fetch(`${base}/register`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, password: "long enough" }),
    });
    const cookie = res.headers.get("set-cookie").split(";")[0];
    const request = (method, path, body, type = "application/json") => fetch(base + path, {
        method, headers: { "Content-Type": type, cookie },
        body: body === undefined ? undefined : type === "application/json" ? JSON.stringify(body) : body,
    });
    const call = async (method, path, body) => {
        const reply = await request(method, path, body);
        return [reply.status, await reply.json()];
    };
    return { request, call };
}

// A reading session as the app does it: start the timer, let time pass, finish with that many seconds.
export async function finish(call, { bookId, minutes, seconds = minutes * 60, endPage, date }) {
    const timer = await call("POST", "/timer", { bookId });
    if (timer[0] !== 200) return timer; // e.g. a book that is not yours
    fake.now += seconds * 1000;
    return call("POST", "/sessions", { bookId, seconds, endPage, date });
}
