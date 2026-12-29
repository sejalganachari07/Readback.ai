import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sarvamKeys } from "../server/keys.js";
import { askSarvam } from "../server/reader.js";

const real = { fetch: globalThis.fetch, a: process.env.SARVAM_API_KEY, b: process.env.SARVAM_API_KEY_2 };
afterEach(() => {
    globalThis.fetch = real.fetch;
    for (const [name, v] of [["SARVAM_API_KEY", real.a], ["SARVAM_API_KEY_2", real.b]]) v === undefined ? delete process.env[name] : (process.env[name] = v);
});

const reply = (status, body = {}) => ({ ok: status === 200, status, json: async () => body });
const answer = { choices: [{ message: { content: "Hello." }, finish_reason: "stop" }] };

test("reads the main key and any backups", () => {
    assert.deepEqual(sarvamKeys({ SARVAM_API_KEY: "a", SARVAM_API_KEY_2: "b", SARVAM_API_KEY_10: "d", SARVAM_API_KEY_3: "c" }), ["a", "b", "c", "d"]);
    assert.deepEqual(sarvamKeys({ SARVAM_API_KEY: " a , b ,a" }), ["a", "b"]);
    assert.deepEqual(sarvamKeys({}), []);
});

test("when the first key is out of credit, the second takes over and is remembered", async () => {
    process.env.SARVAM_API_KEY = "first"; process.env.SARVAM_API_KEY_2 = "second";
    const used = [];
    globalThis.fetch = async (url, init) => {
        used.push(init.headers["api-subscription-key"]);
        return init.headers["api-subscription-key"] === "first" ? reply(402, { error: { message: "no credits" } }) : reply(200, answer);
    };
    assert.equal(await askSarvam("s", "u", new AbortController().signal), "Hello.");
    assert.deepEqual(used, ["first", "second"]);
    used.length = 0;
    await askSarvam("s", "u", new AbortController().signal);
    assert.deepEqual(used, ["second"], "keeps using the key that works");
});

test("with every key refused it gives a plain message", async () => {
    process.env.SARVAM_API_KEY = "first"; process.env.SARVAM_API_KEY_2 = "second";
    globalThis.fetch = async () => reply(402);
    await assert.rejects(askSarvam("s", "u", new AbortController().signal), /not available right now/);
});
