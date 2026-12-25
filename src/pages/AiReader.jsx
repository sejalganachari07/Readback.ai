import { useEffect, useRef, useState } from "react";

const MAX_MB = 50;
const OFFLINE = "Can't reach the library server. Check that it's running.";

// The server replies with one JSON message per line: progress, then the summary or an error.
async function summarise(file, signal, onProgress) {
    const res = await fetch("/api/ai-reader", { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file, signal });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || OFFLINE);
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
            if (message.summary) return message;
            onProgress(message);
        }
    }
}

const inline = (text) => text.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t));

// Shows the small part of Markdown the summary uses.
function Summary({ text }) {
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

export default function AiReader() {
    const [file, setFile] = useState(null);
    const [progress, setProgress] = useState(null);
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const job = useRef(null);
    const busy = progress !== null;

    useEffect(() => () => job.current?.abort(), []);

    function choose(e) {
        const picked = e.target.files[0] ?? null;
        const tooBig = picked && picked.size > MAX_MB * 1024 * 1024;
        setError(tooBig ? `Choose a PDF smaller than ${MAX_MB} MB.` : "");
        setFile(tooBig ? null : picked);
    }

    async function submit(e) {
        e.preventDefault();
        const run = new AbortController();
        job.current = run;
        setError("");
        setResult(null);
        setProgress({});
        try {
            const message = await summarise(file, run.signal, setProgress);
            setResult({ ...message, name: file.name.replace(/\.pdf$/i, "") });
        } catch (err) {
            if (!run.signal.aborted) setError(err instanceof TypeError ? OFFLINE : err.message);
        }
        setProgress(null);
    }

    return (
        <>
            <h1>AI Reader</h1>
            <p className="lede">Upload a book as a PDF and get a summary.</p>

            <form className="paper reader" onSubmit={submit}>
                <label>Book PDF, up to {MAX_MB} MB
                    <input type="file" accept="application/pdf,.pdf" onChange={choose} disabled={busy} />
                </label>
                <p><small>The book's text is sent to Sarvam AI to write the summary.</small></p>
                <div className="row">
                    <button disabled={!file || busy}>{busy ? "Summarising…" : "Summarise book"}</button>
                    {busy && <button type="button" className="ghost" onClick={() => job.current.abort()}>Cancel</button>}
                </div>
                {busy && (
                    <div className="reader-status" role="status">
                        <p>{!progress.total ? "Reading your PDF…"
                            : progress.total > 1 && progress.done < progress.total ? `Read ${progress.done} of ${progress.total} parts`
                                : "Writing the summary…"}</p>
                        {progress.total > 1 && <progress value={progress.done} max={progress.total} aria-label="Summary progress" />}
                    </div>
                )}
                {error && <p className="reader-error" role="alert">{error}</p>}
            </form>

            {result && (
                <article className="paper reader-summary">
                    <h2>{result.name}</h2>
                    <p className="tag">{result.pages} {result.pages === 1 ? "page" : "pages"}. Written by AI, so check important details in the book.</p>
                    <Summary text={result.summary} />
                </article>
            )}
        </>
    );
}
