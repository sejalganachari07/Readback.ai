import { useEffect, useRef, useState } from "react";
import { api } from "./store.jsx";
import { OFFLINE } from "./documents.jsx";

// The server replies with one JSON message per line: progress, then the summary or an error.
export async function streamSummary(path, body, signal, onProgress) {
    const res = await fetch(`/api${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => null))?.error || OFFLINE), { status: res.status });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error("The connection closed before the summary was ready. Please try again.");
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const line of lines.filter(Boolean)) {
            const message = JSON.parse(line);
            if (message.error) throw new Error(message.error);
            if (message.summary) return message.summary;
            onProgress(message);
        }
    }
}

// Shows the small part of Markdown that replies use, with page citations as buttons.
export function Reply({ text, docs, onCite }) {
    const inline = (line) => line.split(/(\*\*.+?\*\*|\[D\d+ p\.\s?\d+\])/g).map((part, i) => {
        if (i % 2 === 0) return part;
        const cite = part.match(/^\[D(\d+) p\.\s?(\d+)\]$/);
        if (!cite) return <b key={i}>{inline(part.slice(2, -2))}</b>;
        const doc = docs.find((d) => d.id === Number(cite[1]));
        const page = Number(cite[2]);
        if (!doc || page < 1 || page > doc.pages) return <small key={i}>(removed document, p. {page})</small>;
        return (
            <button key={i} type="button" className="cite" title={`${doc.name}, page ${page}`} onClick={() => onCite(doc.id, page)}>
                {doc.name.length > 24 ? `${doc.name.slice(0, 22)}…` : doc.name}, p. {page}
            </button>
        );
    });

    const blocks = [];
    for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const heading = line.match(/^#{1,6}\s+(.*)/);
        const bullet = line.match(/^[-*]\s+(.*)/);
        if (heading) blocks.push({ type: "h", text: heading[1] });
        else if (!bullet) blocks.push({ type: "p", text: line });
        else if (blocks.at(-1)?.type === "ul") blocks.at(-1).items.push(bullet[1]);
        else blocks.push({ type: "ul", items: [bullet[1]] });
    }
    return blocks.map((b, i) => {
        if (b.type === "h") return <h3 key={i}>{inline(b.text)}</h3>;
        if (b.type === "p") return <p key={i}>{inline(b.text)}</p>;
        return <ul key={i}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>;
    });
}

// One page of a document. Looking at a page saves it as your place.
// "Listen from here" only shows when the page that opened this has a player to start.
export function Viewer({ doc, page, onPage, onListen, onClose }) {
    const ref = useRef(null);
    const [text, setText] = useState(null);

    useEffect(() => { ref.current?.showModal(); }, []);
    useEffect(() => {
        let current = true;
        setText(null);
        api("GET", `/documents/${doc.id}/pages/${page}`)
            .then((data) => current && setText(data.text || "This page has no selectable text."))
            .catch((e) => current && setText(e.message));
        return () => { current = false; };
    }, [doc.id, page]);

    return (
        <dialog ref={ref} className="modal" onClose={onClose} aria-label={doc.name}>
            <h2>{doc.name}</h2>
            <p className="tag">Page {page} of {doc.pages}</p>
            <progress value={page} max={doc.pages} aria-label="Reading progress" />
            <p className="page-text">{text ?? "Loading…"}</p>
            <div className="row">
                <button className="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous page</button>
                <button className="ghost" disabled={page >= doc.pages} onClick={() => onPage(page + 1)}>Next page</button>
                <a href={`/api/documents/${doc.id}/file#page=${page}`} target="_blank" rel="noreferrer">Open the PDF here</a>
                {onListen && <button className="ghost" onClick={() => { onListen(page); ref.current.close(); }}>Listen from here</button>}
                <button onClick={() => ref.current.close()}>Close</button>
            </div>
        </dialog>
    );
}
