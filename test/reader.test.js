import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { start, signUp } from "./helpers.js";
import { findChapters, splitSentences } from "../server/speech.js";

// A minimal PDF with one string of text per page, wrapped to stay inside the page.
function makePdf(lines) {
    const kids = lines.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
    const objects = [
        "<</Type/Catalog/Pages 2 0 R>>",
        `<</Type/Pages/Count ${lines.length}/Kids[${kids}]>>`,
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ];
    lines.forEach((line, i) => {
        const stream = `BT /F1 8 Tf 10 TL 20 1980 Td ${(line.match(/.{1,80}/g) ?? []).map((l) => `(${l}) Tj T*`).join(" ")} ET`;
        objects.push(
            `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 2000]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`,
            `<</Length ${stream.length}>>stream\n${stream}\nendstream`,
        );
    });
    let pdf = "%PDF-1.4\n";
    const at = objects.map((o, i) => {
        const offset = pdf.length;
        pdf += `${i + 1} 0 obj${o}endobj\n`;
        return `${String(offset).padStart(10, "0")} 00000 n \n`;
    });
    const xref = pdf.length;
    const size = objects.length + 1;
    return `${pdf}xref\n0 ${size}\n0000000000 65535 f \n${at.join("")}trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}

let server, base, ask, me, other;
const asked = [], said = [];
const speech = {
    translate: async (text, language) => { said.push(["translate", text, language]); return "अनुवाद"; },
    speak: async (text, options) => { said.push(["speak", text, options]); return "QUJD"; },
};
before(async () => {
    const fake = (...args) => { asked.push(args); return ask(...args); };
    ({ server, base } = await start({ ask: fake, speech }));
    me = await signUp(base, "Asha");
    other = await signUp(base, "Ravi");
});
after(() => server.close());

const upload = (body, type = "application/pdf", user = me) => user.request("POST", "/documents?name=Whales&collection=Sea", body, type);
const add = async (pages) => (await (await upload(makePdf(pages))).json()).id;
const lines = async (path, body = {}) => {
    asked.length = 0;
    const res = await me.request("POST", path, body);
    return (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
};
const whale = "The whale surfaced near the boat. ".repeat(10);

test("stores a PDF page by page, privately", async () => {
    const id = await add([whale, "", "The harpoon broke. "]);
    const [, list] = await me.call("GET", "/documents");
    assert.deepEqual([list.documents[0].pages, list.documents[0].collection], [3, "Sea"]);
    assert.deepEqual((await me.call("GET", `/documents/${id}/pages/3`))[1], { text: "The harpoon broke." });
    assert.equal((await me.request("GET", `/documents/${id}/file`)).headers.get("content-type"), "application/pdf");

    for (const path of [`/documents/${id}/pages/1`, `/documents/${id}/file`]) assert.equal((await other.call("GET", path))[0], 404);
    assert.equal((await other.call("DELETE", `/documents/${id}`))[0], 404);
    assert.equal((await other.call("POST", "/chat", { question: "whale?", documentIds: [id] }))[0], 404);
    assert.deepEqual((await other.call("GET", "/documents"))[1].documents, []);
});

test("saves your place and collection", async () => {
    const id = await add([whale, "Two."]);
    const [, data] = await me.call("PATCH", `/documents/${id}`, { lastPage: 2, collection: "Read later" });
    const doc = data.documents.find((d) => d.id === id);
    assert.deepEqual([doc.lastPage, doc.collection], [2, "Read later"]);
    assert.equal((await me.call("PATCH", `/documents/${id}`, { lastPage: 9 }))[0], 400);
});

test("answers from the matching pages and drops made-up citations", async () => {
    const a = await add([whale, "A lighthouse stood on the cliff. "]);
    const b = await add([whale, "The lighthouse keeper slept. "]);
    ask = async () => `Lit [D${a} p.2; D${b} p.2]. Invented [D${a} p.99].`;
    asked.length = 0;
    const [status, data] = await me.call("POST", "/chat", { question: "Where is the lighthouse?", documentIds: [a, b] });
    assert.equal(status, 200);
    assert.equal(data.messages.at(-1).content, `Lit [D${a} p.2] [D${b} p.2]. Invented.`);
    for (const id of [a, b]) assert.ok(asked[0][1].includes(`[D${id} p.2]`));
    assert.doesNotMatch(asked[0][1], /whale surfaced/);
});

test("summarises once, keeps the result, and compares documents", async () => {
    const a = await add([whale]);
    const b = await add([whale]);
    ask = async (system, user) => `## Overview [${user.match(/D\d+ p\.1/)[0]}]`;
    assert.equal((await lines(`/documents/${a}/summary`)).at(-1).summary, `## Overview [D${a} p.1]`);
    await lines(`/documents/${a}/summary`);
    assert.equal(asked.length, 0);
    const across = await lines("/summary", { documentIds: [a, b] });
    assert.equal(asked.length, 2); // only b still needed its own summary
    assert.match(across.at(-1).summary, /Overview/);
});

test("reads a long PDF in parts and combines them in order", async () => {
    const id = await add(Array.from({ length: 15 }, () => "word ".repeat(2000)));
    ask = async (system, user) => user.match(/^Part \d+/)?.[0] ?? "combined";
    const messages = await lines(`/documents/${id}/summary`);
    assert.ok(asked.length > 2);
    assert.equal(messages.at(-1).summary, "combined");
    assert.match(asked.at(-1)[1], /Notes on part 1:\nPart 1\n\nNotes on part 2:\nPart 2/);
});

test("explains files it can't use, without calling the AI", async () => {
    asked.length = 0;
    assert.equal((await upload("hello")).status, 400);
    assert.equal((await upload("hello", "text/plain")).status, 400);
    assert.equal((await upload("%PDF-1.4 broken")).status, 422);
    assert.equal((await upload(makePdf([""]))).status, 422);
    assert.equal(asked.length, 0);
});

test("passes on AI failures", async () => {
    const id = await add([whale]);
    ask = async () => { throw Object.assign(new Error("out of credits"), { status: 502 }); };
    assert.deepEqual((await lines(`/documents/${id}/summary`)).at(-1), { error: "out of credits" });
});

test("makes each audiobook sentence once, translating when needed", async () => {
    const id = await add(["The whale surfaced beside the little boat. The crew watched it in silence for an hour.", whale]);
    const clip = (body, user = me) => user.call("POST", `/documents/${id}/audio`, { page: 1, sentence: 0, language: "en-IN", voice: "ritu", ...body });
    const [, { sentences }] = await me.call("GET", `/documents/${id}/pages/1/sentences`);
    assert.equal(sentences.length, 2);

    said.length = 0;
    assert.deepEqual((await clip())[1], { spoken: sentences[0], audio: "QUJD" });
    await clip();
    assert.equal(said.length, 1);
    assert.equal((await clip({ language: "hi-IN" }))[1].spoken, "अनुवाद");
    assert.deepEqual(said.map((s) => s[0]), ["speak", "translate", "speak"]);

    assert.equal((await clip({ voice: "nobody" }))[0], 400);
    assert.equal((await clip({ sentence: 2 }))[0], 400);
    assert.equal((await clip({}, other))[0], 404);
    assert.equal((await other.call("GET", `/documents/${id}/chapters`))[0], 404);
    assert.deepEqual((await me.call("GET", `/documents/${id}/chapters`))[1].chapters, [{ title: "Pages 1 to 2", page: 1 }]);
});

test("saves listening progress without moving your reading place", async () => {
    const id = await add([whale, "Two."]);
    const [, data] = await me.call("PATCH", `/documents/${id}`, { listenPage: 2, listenSentence: 1, voice: "priya", language: "ta-IN", speed: 1.5 });
    const doc = data.documents.find((d) => d.id === id);
    assert.deepEqual([doc.listenPage, doc.listenSentence, doc.voice, doc.language, doc.speed, doc.lastPage], [2, 1, "priya", "ta-IN", 1.5, 0]);
    assert.equal((await me.call("PATCH", `/documents/${id}`, { speed: 9 }))[0], 400);
});

test("splits sentences and finds chapter headings", async () => {
    assert.deepEqual(splitSentences("Mr. Bennet was among the earliest of those who waited. " + "x".repeat(1200)).map((s) => s.length <= 500), [true, true, true, true]);
    const chapters = await findChapters(Buffer.from("not a pdf"), [{ page: 1, text: "Preface" }, { page: 2, text: "Chapter 1 Dawn" }, { page: 3, text: "Chapter 2 Dusk" }]);
    assert.deepEqual(chapters.map((c) => [c.title, c.page]), [["Opening", 1], ["Chapter 1", 2], ["Chapter 2", 3]]);
});
