// The private document library: uploads, page text, summaries and chat.
import express from "express";
import { accountOf, canUseVoice } from "./account.js";
import { awardChapters, awardMilestones } from "./game.js";
import { transaction } from "./db.js";
import { check, int, optional, text } from "./http.js";
import { answer, citationsIn, ftsQuery, keepCitations, planParts, readPdf, summarise, summariseAcross, tagPages } from "./reader.js";
import { findChapters, LANGUAGES, needsTranslation, splitSentences, VOICES } from "./speech.js";

const MAX_SOURCES = 8;
const MAX_ACROSS = 10;
const oneOf = (value, allowed, name) => {
    check(allowed.includes(value), `Unknown ${name}`);
    return value;
};
const LIST = "SELECT id, name, pages, collection, lastPage, summary, listenPage, listenSentence, voice, language, speed, askUsed, listenUsed FROM documents";

export function documentRoutes(db, { ask, speech, clock = Date.now }) {
    const router = express.Router();

    // The free plan allows Ask your Book and the Listening Room on a couple of books each. A book takes its place the
    // first time it is used. Returns the function that records it once the request has worked.
    const WORDS = { ask: "Ask your Book", listen: "The Listening Room" };
    const slots = (req, kind, docs) => {
        const account = accountOf(db, req.user.id, clock());
        const max = account.limits[kind];
        const col = kind === "ask" ? "askUsed" : "listenUsed";
        const fresh = docs.filter((d) => !db.prepare(`SELECT ${col} AS used FROM documents WHERE id = ?`).get(d.id).used);
        check(max === null || account.usage[kind] + fresh.length <= max,
            `The free plan includes ${WORDS[kind]} for ${max} books, and you're using ${account.usage[kind]}. Upgrade to Premium to use it with more.`, 402, "limit");
        return () => fresh.forEach((d) => db.prepare(`UPDATE documents SET ${col} = 1 WHERE id = ?`).run(d.id));
    };

    const list = (userId) => db.prepare(`${LIST} WHERE user_id = ? ORDER BY collection, id`).all(userId).map((d) => ({ ...d }));
    const messages = (userId) => db.prepare("SELECT id, role, content FROM messages WHERE user_id = ? ORDER BY id").all(userId).map((m) => ({ ...m }));
    // Every lookup goes through the signed-in user, so one account can't open another's files.
    const own = (req, id = req.params.id) => {
        const doc = db.prepare(`${LIST} WHERE id = ? AND user_id = ?`).get(Number(id), req.user.id);
        check(doc, "No such document", 404);
        return { ...doc };
    };
    const chosen = (req, max) => {
        const ids = req.body?.documentIds;
        check(Array.isArray(ids) && ids.length && ids.length <= max, `Choose 1 to ${max} documents`);
        return [...new Set(ids)].map((id) => own(req, id));
    };
    const pagesOf = (id) => db.prepare("SELECT page, text FROM doc_pages WHERE doc = ? ORDER BY page").all(id);

    router.get("/documents", (req, res) => res.json({ documents: list(req.user.id), messages: messages(req.user.id) }));

    router.post("/documents", express.raw({ type: "application/pdf", limit: "50mb" }), async (req, res) => {
        check(Buffer.isBuffer(req.body) && req.body.length, "Upload a PDF file");
        const account = accountOf(db, req.user.id, clock());
        check(account.limits.pdfs === null || account.usage.pdfs < account.limits.pdfs,
            `The free plan holds ${account.limits.pdfs} PDFs. Remove one, or upgrade to Premium to add more.`, 402, "limit");
        const name = text(req.query.name, "name");
        const collection = optional(req.query.collection ?? "", "collection", 60);
        const pages = await readPdf(req.body);
        planParts(pages.filter(Boolean).join("\n")); // rejects scans and books too long to summarise
        const id = transaction(db, () => {
            const added = db.prepare("INSERT INTO documents (user_id, name, pages, collection, file) VALUES (?,?,?,?,?)")
                .run(req.user.id, name, pages.length, collection, req.body);
            const id = Number(added.lastInsertRowid);
            const insert = db.prepare("INSERT INTO doc_pages (text, doc, page) VALUES (?,?,?)");
            pages.forEach((pageText, i) => insert.run(pageText, id, i + 1));
            return id;
        });
        res.status(201).json({ id, documents: list(req.user.id) });
    });

    router.patch("/documents/:id", (req, res) => {
        const doc = own(req);
        const body = req.body ?? {};
        const rules = {
            collection: (v) => optional(v, "collection", 60),
            lastPage: (v) => int(v, "lastPage", 0, doc.pages),
            listenPage: (v) => int(v, "listenPage", 0, doc.pages),
            listenSentence: (v) => int(v, "listenSentence", 0, 100000),
            voice: (v) => oneOf(v, VOICES, "voice"),
            language: (v) => oneOf(v, LANGUAGES, "language"),
            speed: (v) => { check(typeof v === "number" && v >= 0.5 && v <= 2, "speed must be from 0.5 to 2"); return v; },
        };
        const names = Object.keys(rules).filter((name) => body[name] !== undefined);
        check(names.length, "Nothing to change");
        const values = names.map((name) => rules[name](body[name]));
        db.prepare(`UPDATE documents SET ${names.map((n) => `${n} = ?`).join(", ")} WHERE id = ?`).run(...values, doc.id);
        if (body.listenPage !== undefined) { // checked on every save, so credit catches up as listening time is logged
            const saved = db.prepare("SELECT chapters FROM documents WHERE id = ?").get(doc.id).chapters;
            if (saved) awardChapters(db, req.user.id, doc, body.listenPage, JSON.parse(saved), new Date(clock()).toISOString());
        }
        res.json({ documents: list(req.user.id) });
    });

    router.delete("/documents/:id", (req, res) => {
        const doc = own(req);
        transaction(db, () => {
            db.prepare("DELETE FROM doc_pages WHERE doc = ?").run(doc.id);
            db.prepare("DELETE FROM clips WHERE doc = ?").run(doc.id);
            db.prepare("DELETE FROM documents WHERE id = ?").run(doc.id);
        });
        res.json({ documents: list(req.user.id) });
    });

    router.get("/documents/:id/pages/:page", (req, res) => {
        const doc = own(req);
        const page = int(Number(req.params.page), "page", 1, doc.pages);
        const row = db.prepare("SELECT text FROM doc_pages WHERE doc = ? AND page = ?").get(doc.id, page);
        res.json({ text: row?.text ?? "" });
    });

    const sentencesOf = (doc, value) => {
        const page = int(value, "page", 1, doc.pages);
        const row = db.prepare("SELECT text FROM doc_pages WHERE doc = ? AND page = ?").get(doc.id, page);
        return { page, sentences: splitSentences(row?.text ?? "") };
    };

    router.get("/documents/:id/pages/:page/sentences", (req, res) => {
        res.json({ sentences: sentencesOf(own(req), Number(req.params.page)).sentences });
    });

    router.get("/documents/:id/chapters", async (req, res) => {
        const doc = own(req);
        const saved = db.prepare("SELECT chapters FROM documents WHERE id = ?").get(doc.id).chapters;
        if (saved) return res.json({ chapters: JSON.parse(saved) });
        const { file } = db.prepare("SELECT file FROM documents WHERE id = ?").get(doc.id);
        const chapters = await findChapters(file, pagesOf(doc.id));
        db.prepare("UPDATE documents SET chapters = ? WHERE id = ?").run(JSON.stringify(chapters), doc.id);
        res.json({ chapters });
    });

    // One sentence of the audiobook. Each is made once, then replayed from the library.
    router.post("/documents/:id/audio", async (req, res) => {
        const doc = own(req);
        const voice = oneOf(req.body?.voice, VOICES, "voice");
        check(canUseVoice(db, req.user.id, voice, clock()), "That voice is a reward. Unlock it in Rewards, or upgrade to Premium.", 403, "voice");
        const claim = slots(req, "listen", [doc]);
        const language = oneOf(req.body?.language, LANGUAGES, "language");
        const { page, sentences } = sentencesOf(doc, req.body?.page);
        const sentence = int(req.body?.sentence, "sentence", 0, sentences.length - 1);
        const find = () => db.prepare("SELECT spoken, audio FROM clips WHERE doc = ? AND page = ? AND sentence = ? AND language = ? AND voice = ?")
            .get(doc.id, page, sentence, language, voice);
        let clip = find();
        if (!clip) {
            // Not tied to the request: once Sarvam is asked, keep the result for next time.
            const signal = AbortSignal.timeout(90_000);
            const original = sentences[sentence];
            const spoken = needsTranslation(original, language) ? await speech.translate(original, language, signal) : original;
            const audio = await speech.speak(spoken, { language, voice }, signal);
            own(req); // the document may have been deleted while we waited
            db.prepare("INSERT OR REPLACE INTO clips VALUES (?,?,?,?,?,?,?)").run(doc.id, page, sentence, language, voice, spoken, audio);
            clip = { spoken, audio };
        }
        claim();
        res.json({ spoken: clip.spoken, audio: clip.audio });
    });

    router.get("/documents/:id/file", (req, res) => {
        const doc = own(req);
        const { file } = db.prepare("SELECT file FROM documents WHERE id = ?").get(doc.id);
        res.type("application/pdf").set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).send(Buffer.from(file));
    });

    // Long books take a while, so progress is streamed as one JSON message per line.
    async function stream(res, work) {
        const gone = new AbortController();
        res.on("close", () => gone.abort());
        const write = (message) => res.write(`${JSON.stringify(message)}\n`);
        res.type("application/x-ndjson");
        write({ done: 0 });
        try {
            write(await work(gone.signal, write));
        } catch (e) {
            if (gone.signal.aborted) return;
            if (!e.status) console.error(e);
            write({ error: e.status ? e.message : "Something went wrong on the server" });
        }
        res.end();
    }

    async function summaryOf(doc, signal, onProgress) {
        if (doc.summary) return doc.summary;
        const pages = pagesOf(doc.id);
        const parts = planParts(tagPages(doc.id, pages));
        const written = await summarise(parts, { ask, signal, onProgress });
        const summary = keepCitations(written, new Set(pages.map((p) => `${doc.id}:${p.page}`)));
        db.prepare("UPDATE documents SET summary = ? WHERE id = ?").run(summary, doc.id);
        return summary;
    }

    router.post("/documents/:id/summary", async (req, res) => {
        const doc = own(req);
        const claim = slots(req, "ask", [doc]);
        if (req.body?.again) doc.summary = "";
        await stream(res, async (signal, write) => (claim(), {
            summary: await summaryOf(doc, signal, (done, total) => write({ done, total })),
        }));
    });

    router.post("/summary", async (req, res) => {
        const docs = chosen(req, MAX_ACROSS);
        check(docs.length > 1, "Choose at least two documents");
        const claim = slots(req, "ask", docs);
        await stream(res, async (signal, write) => {
            const summaries = [];
            for (const [i, doc] of docs.entries()) {
                summaries.push({ id: doc.id, name: doc.name, summary: await summaryOf(doc, signal, () => { }) });
                write({ done: i + 1, total: docs.length });
            }
            const combined = await summariseAcross(summaries, { ask, signal });
            claim();
            return { summary: keepCitations(combined, citationsIn(summaries.map((s) => s.summary).join(" "))) };
        });
    });

    // The pages most likely to hold the answer, or the opening pages for vague questions.
    function findSources(docs, question) {
        const ids = docs.map((d) => d.id);
        const marks = ids.map(() => "?").join(",");
        const query = ftsQuery(question);
        let rows = query
            ? db.prepare(`SELECT doc, page, text FROM doc_pages WHERE doc_pages MATCH ? AND doc IN (${marks}) ORDER BY rank LIMIT 40`).all(query, ...ids)
            : [];
        if (!rows.length) {
            rows = db.prepare(`SELECT doc, page, text FROM doc_pages WHERE doc IN (${marks}) AND text != '' AND page <= ? ORDER BY page, doc`)
                .all(...ids, MAX_SOURCES);
        }
        // Take the best page of each document first, so comparisons see all of them.
        const best = new Map();
        for (const row of rows) if (!best.has(row.doc)) best.set(row.doc, row);
        const picked = [...best.values()];
        for (const row of rows) if (!picked.includes(row)) picked.push(row);
        const names = new Map(docs.map((d) => [d.id, d.name]));
        return picked.slice(0, MAX_SOURCES).map((r) => ({ ...r, name: names.get(r.doc) }));
    }

    router.post("/chat", async (req, res) => {
        const question = text(req.body?.question, "question", 1000);
        const docs = chosen(req, 100);
        const claim = slots(req, "ask", docs);
        const gone = new AbortController();
        res.on("close", () => gone.abort());
        const history = messages(req.user.id).slice(-4);
        const reply = await answer(question, findSources(docs, question), { ask, history, signal: gone.signal });
        const save = db.prepare("INSERT INTO messages (user_id, role, content) VALUES (?,?,?)");
        transaction(db, () => {
            save.run(req.user.id, "user", question);
            save.run(req.user.id, "assistant", reply);
            // AI questions are counted on their own, apart from reading and listening time.
            const when = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.date ?? "") ? req.body.date : new Date(clock()).toISOString().slice(0, 10);
            db.prepare(`INSERT INTO log (user_id, day, minutes, queries) VALUES (?, ?, 0, 1)
                        ON CONFLICT(user_id, day) DO UPDATE SET queries = queries + 1`).run(req.user.id, when);
            claim();
            awardMilestones(db, req.user.id, new Date(clock()).toISOString());
        });
        res.json({ messages: messages(req.user.id) });
    });

    router.delete("/chat", (req, res) => {
        db.prepare("DELETE FROM messages WHERE user_id = ?").run(req.user.id);
        res.json({ messages: [] });
    });

    return router;
}
