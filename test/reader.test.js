import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";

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

let server, url, ask;
const asked = [];
before(async () => {
    const fake = (...args) => { asked.push(args); return ask(...args); };
    server = createApp(openDb(":memory:"), { ask: fake }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    url = `http://127.0.0.1:${server.address().port}/api/ai-reader`;
});
after(() => server.close());

const upload = async (body, type = "application/pdf") => {
    asked.length = 0;
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body });
    return [res.status, (await res.text()).trim().split("\n").map((l) => JSON.parse(l))];
};

test("summarises a short PDF in one request", async () => {
    ask = async () => "## Overview";
    const [status, messages] = await upload(makePdf(["The whale surfaced. ".repeat(20), "The end."]));
    assert.equal(status, 200);
    assert.deepEqual(messages.at(-1), { summary: "## Overview", pages: 2 });
    assert.equal(asked.length, 1);
    assert.match(asked[0][1], /The whale surfaced[^]*The end/);
});

test("reads a long PDF in parts and combines them in order", async () => {
    ask = async (system, user) => user.match(/^Part \d+/)?.[0] ?? "combined";
    const [, messages] = await upload(makePdf(Array.from({ length: 15 }, () => "word ".repeat(2000))));
    const { total } = messages[0];
    assert.ok(total > 1);
    assert.equal(asked.length, total + 1);
    assert.deepEqual(messages.at(-2), { done: total, total });
    assert.equal(messages.at(-1).summary, "combined");
    assert.match(asked.at(-1)[1], /Notes on part 1:\nPart 1\n\nNotes on part 2:\nPart 2/);
});

test("explains files it can't use, without calling the AI", async () => {
    assert.equal((await upload("hello"))[0], 400);
    assert.equal((await upload("hello", "text/plain"))[0], 400);
    assert.equal((await upload("%PDF-1.4 broken"))[0], 422);
    assert.equal((await upload(makePdf([""])))[0], 422);
    assert.equal(asked.length, 0);
});

test("passes on AI failures", async () => {
    ask = async () => { throw Object.assign(new Error("out of credits"), { status: 502 }); };
    const [, messages] = await upload(makePdf(["Some readable text. ".repeat(20)]));
    assert.deepEqual(messages.at(-1), { error: "out of credits" });
});
