import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";

export async function start(options, db = openDb(":memory:")) {
    const server = createApp(db, options).listen(0, "127.0.0.1");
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
