// Audiobook support: splitting pages into sentences, chapters, and Sarvam translation and speech.
import { getDocumentProxy } from "unpdf";
import { keyRing } from "./keys.js";

const API = "https://api.sarvam.ai";
const MAX_SENTENCE = 500; // well inside Sarvam's limits for both translation and speech
const MIN_SENTENCE = 40;

export const LANGUAGES = ["en-IN", "hi-IN", "bn-IN", "gu-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"];
export const VOICES = ["shubh", "ritu", "priya", "aditya", "neha", "rahul", "pooja", "rohan", "simran", "kavya", "ishita", "shreya"];

const fail = (status, message) => Object.assign(new Error(message), { status });

// One entry per spoken clip. Fragments such as "Mr." join their neighbour; very long sentences are cut.
export function splitSentences(text) {
    const pieces = [];
    for (const { segment } of new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)) {
        let rest = segment.trim();
        while (rest.length > MAX_SENTENCE) {
            const space = rest.lastIndexOf(" ", MAX_SENTENCE);
            const end = space > MAX_SENTENCE / 2 ? space : MAX_SENTENCE;
            pieces.push(rest.slice(0, end).trim());
            rest = rest.slice(end).trim();
        }
        if (rest) pieces.push(rest);
    }
    const sentences = [];
    for (const piece of pieces) {
        const last = sentences.at(-1);
        if (last && last.length < MIN_SENTENCE && last.length + piece.length < MAX_SENTENCE) sentences[sentences.length - 1] = `${last} ${piece}`;
        else sentences.push(piece);
    }
    return sentences;
}

// Chapters from the PDF's own table of contents.
async function outlineChapters(file) {
    let pdf;
    try {
        pdf = await getDocumentProxy(new Uint8Array(file));
        let items = (await pdf.getOutline()) ?? [];
        if (items.length === 1 && items[0].items?.length) items = items[0].items;
        const chapters = [];
        for (const item of items.slice(0, 300)) {
            try {
                const dest = typeof item.dest === "string" ? await pdf.getDestination(item.dest) : item.dest;
                const page = (await pdf.getPageIndex(dest[0])) + 1;
                chapters.push({ title: String(item.title).trim().slice(0, 100), page });
            } catch { /* a bookmark that points nowhere */ }
        }
        return chapters.filter((c) => c.title).sort((a, b) => a.page - b.page);
    } catch {
        return [];
    } finally {
        await pdf?.destroy?.();
    }
}

// Falls back to pages that open with a chapter heading, then to blocks of ten pages.
export async function findChapters(file, pages) {
    let chapters = await outlineChapters(file);
    if (chapters.length < 2) {
        chapters = pages.flatMap((p) => {
            const heading = p.text.match(/^(?:chapter|part)\s+(?:\d+|[ivxlc]+)\b/i);
            return heading ? [{ title: heading[0], page: p.page }] : [];
        });
    }
    if (chapters.length < 2) {
        return Array.from({ length: Math.ceil(pages.length / 10) }, (_, i) => {
            const first = i * 10 + 1, last = Math.min(pages.length, first + 9);
            return { title: first === last ? `Page ${first}` : `Pages ${first} to ${last}`, page: first };
        });
    }
    return chapters[0].page > 1 ? [{ title: "Opening", page: 1 }, ...chapters] : chapters;
}

const SCRIPTS = {
    "en-IN": "Latin", "hi-IN": "Devanagari", "mr-IN": "Devanagari", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada",
    "ml-IN": "Malayalam", "od-IN": "Oriya", "pa-IN": "Gurmukhi", "ta-IN": "Tamil", "te-IN": "Telugu",
};

// Text already written in the chosen language's script is read as it is.
export function needsTranslation(text, language) {
    const letters = text.match(/\p{L}/gu) ?? [];
    const script = new RegExp(`\\p{Script=${SCRIPTS[language]}}`, "u");
    return letters.length > 0 && letters.filter((l) => script.test(l)).length < letters.length / 2;
}

async function post(path, body, signal) {
    const keys = keyRing();
    if (!keys.count) throw fail(503, "Listening is not available right now. Please try again later.");
    for (let attempt = 0; ; attempt++) {
        let res, data;
        try {
            res = await fetch(API + path, {
                method: "POST",
                headers: { "Content-Type": "application/json", "api-subscription-key": keys.key },
                body: JSON.stringify(body),
                signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
            });
            data = await res.json().catch(() => null);
        } catch (e) {
            if (signal.aborted) throw e;
            throw fail(502, "Couldn't connect. Check your internet and try again.");
        }
        if (res.ok && data) { keys.worked(); return data; }
        if ([401, 402, 403, 429].includes(res.status) && keys.next()) continue;
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
            await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
            signal.throwIfAborted();
            continue;
        }
        console.error("Sarvam error", res.status, data?.error?.message ?? "");
        if (res.status === 401 || res.status === 403) throw fail(502, "Listening is not available right now. Please try again later.");
        if (res.status === 402) throw fail(502, "Listening is not available right now. Please try again later.");
        if (res.status === 429) throw fail(502, "Too many requests. Wait a minute and try again.");
        throw fail(502, "This passage couldn't be read. Try another voice or language.");
    }
}

export const sarvamSpeech = {
    async translate(text, language, signal) {
        const data = await post("/translate", { input: text, source_language_code: "auto", target_language_code: language, model: "mayura:v1" }, signal);
        if (!data.translated_text) throw fail(502, "The translation came back empty. Please try again.");
        return data.translated_text;
    },
    // Returns base64 MP3. Speed is changed in the browser, so it never needs a new request.
    async speak(text, { language, voice }, signal) {
        const data = await post("/text-to-speech", { text, language_code: language, speaker: voice, model: "bulbul:v3", output_audio_codec: "mp3" }, signal);
        if (!data.audios?.length) throw fail(502, "No audio came back. Please try again.");
        return data.audios[0];
    },
};
