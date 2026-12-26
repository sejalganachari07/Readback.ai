// Book details and cover ids from https://openlibrary.org. Only titles and authors are sent.
const BASE = "https://openlibrary.org";
const FIELDS = "key,title,author_name,cover_i,number_of_pages_median,first_publish_year,ebook_access";
const ARCHIVE = "https://archive.org";

async function getJson(path, base = BASE) {
    const res = await fetch(base + path, {
        headers: { "User-Agent": "ReadbackAI/1.0" },
        signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`${new URL(base).hostname} replied ${res.status}`);
    return res.json();
}

const toBook = (d) => ({
    olKey: d.key,
    title: String(d.title ?? "").slice(0, 200),
    author: String(d.author_name?.[0] ?? "Unknown author").slice(0, 200),
    pages: d.number_of_pages_median || null,
    year: d.first_publish_year || null,
    coverId: d.cover_i || null,
    free: d.ebook_access === "public",
});

// A PDF anyone may download from an archive.org item; null for lending copies and items without one.
function openPdf(id, item) {
    if (!item?.metadata || String(item.metadata["access-restricted-item"]) === "true") return null;
    const file = item.files?.find((f) => /\.pdf$/i.test(f.name) && String(f.private) !== "true");
    return file ? `${ARCHIVE}/download/${id}/${file.name.split("/").map(encodeURIComponent).join("/")}` : null;
}

export function createOpenLibrary({ get = getJson } = {}) {
    const search = async (params) => (await get(`/search.json?${new URLSearchParams({ ...params, fields: FIELDS })}`)).docs ?? [];
    return {
        async search(q) {
            return (await search({ q, limit: "8" })).map(toBook);
        },
        // Free PDF of a public-domain work, or null. Tries a few of its scans.
        async pdf(olKey) {
            const params = new URLSearchParams({ q: `key:${olKey}`, fields: "ebook_access,ia", limit: "1" });
            const doc = (await get(`/search.json?${params}`)).docs?.[0];
            if (doc?.ebook_access !== "public") return null;
            // Audio recordings have no book PDF.
            const ids = (doc.ia ?? []).filter((id) => /^[\w.-]+$/.test(id) && !/librivox/i.test(id)).slice(0, 12);
            for (const id of ids) {
                const url = openPdf(id, await get(`/metadata/${id}`, ARCHIVE).catch(() => null));
                if (url) return url;
            }
            return null;
        },
        // Best match for a book already on a shelf, with its description; null if there is none.
        async lookup({ title, author, olKey }) {
            const doc = olKey
                ? (await search({ q: `key:${olKey}`, limit: "1" }))[0]
                : (await search({ title, author, limit: "1" }))[0];
            if (!doc) return null;
            let about = "";
            if (/^\/works\/OL\d+W$/.test(doc.key)) {
                const work = await get(`${doc.key}.json`);
                about = String(work.description?.value ?? work.description ?? "");
            }
            // Drop the links and source notes that follow many descriptions.
            about = about.split(/\r?\n\s*(?:-{3,}|\(\[source|\[source|Contains:|See also)/i)[0]
                .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim().slice(0, 1500);
            return { ...toBook(doc), about };
        },
    };
}
