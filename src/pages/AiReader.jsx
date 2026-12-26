import { useEffect, useRef, useState } from "react";
import { api, dayKey, useStore } from "../store.jsx";
import AudioPlayer from "./AudioPlayer.jsx";

const MAX_MB = 50;
const OFFLINE = "Can't reach the library server. Check that it's running.";

// The server replies with one JSON message per line: progress, then the summary or an error.
async function streamSummary(path, body, signal, onProgress) {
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

async function upload(file, collection, signal) {
    const query = new URLSearchParams({ name: file.name.replace(/\.pdf$/i, "").slice(0, 200), collection });
    const res = await fetch(`/api/documents?${query}`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file, signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error(data?.error || OFFLINE), { status: res.status });
    return data;
}

// Shows the small part of Markdown that replies use, with page citations as buttons.
function Reply({ text, docs, onCite }) {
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
function Viewer({ doc, page, onPage, onListen, onClose }) {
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
                <button className="ghost" onClick={() => { onListen(page); ref.current.close(); }}>Listen from here</button>
                <button onClick={() => ref.current.close()}>Close</button>
            </div>
        </dialog>
    );
}

export default function AiReader() {
    const { log, goal, logMinutes, signedOut } = useStore();
    const [docs, setDocs] = useState(null);
    const [messages, setMessages] = useState([]);
    const [selected, setSelected] = useState([]);
    const [question, setQuestion] = useState("");
    const [files, setFiles] = useState([]);
    const [collection, setCollection] = useState("");
    const [busy, setBusy] = useState(""); // what is happening right now
    const [shown, setShown] = useState(null); // the summary on screen
    const [view, setView] = useState(null);
    const [listening, setListening] = useState(null); // { id, start, key }
    const questionBox = useRef(null);
    const [error, setError] = useState("");
    const job = useRef(null);
    const chat = useRef(null);
    const fileInput = useRef(null);
    const today = log[dayKey()] || 0;

    const fail = (e) => {
        if (e.status === 401) signedOut();
        else setError(e instanceof TypeError ? OFFLINE : e.message);
    };

    // Runs one slow task at a time, with a way to cancel it.
    async function run(label, task) {
        const control = new AbortController();
        job.current = control;
        setError("");
        setBusy(label);
        try { await task(control.signal); }
        catch (e) { if (!control.signal.aborted) fail(e); }
        setBusy("");
    }

    const refresh = () => api("GET", "/documents").then((data) => { setDocs(data.documents); setMessages(data.messages); }).catch(fail);

    useEffect(() => { refresh(); return () => job.current?.abort(); }, []);
    useEffect(() => { chat.current?.scrollTo(0, chat.current.scrollHeight); }, [messages]);

    const chosen = (docs ?? []).filter((d) => selected.includes(d.id));
    const asking = chosen.length ? chosen : docs ?? [];
    const groups = [...new Set((docs ?? []).map((d) => d.collection))];
    const select = (ids, on) => setSelected((s) => (on ? [...new Set([...s, ...ids])] : s.filter((id) => !ids.includes(id))));

    function choose(e) {
        const picked = [...e.target.files];
        const tooBig = picked.some((f) => f.size > MAX_MB * 1024 * 1024);
        setError(tooBig ? `Each PDF must be smaller than ${MAX_MB} MB.` : "");
        setFiles(tooBig ? [] : picked);
    }

    function submitUpload(e) {
        e.preventDefault();
        run("Reading your PDF…", async (signal) => {
            for (const [i, file] of files.entries()) {
                if (files.length > 1) setBusy(`Reading ${i + 1} of ${files.length}: ${file.name}`);
                const data = await upload(file, collection.trim(), signal);
                setDocs(data.documents);
                select([data.id], true);
            }
            setFiles([]);
            fileInput.current.value = "";
        });
    }

    function summarise(doc, again) {
        if (doc.summary && !again) return setShown({ title: doc.name, text: doc.summary, doc });
        run("Writing the summary…", async (signal) => {
            const text = await streamSummary(`/documents/${doc.id}/summary`, { again }, signal,
                (p) => p.total > 1 && setBusy(`Read ${p.done} of ${p.total} parts`));
            setShown({ title: doc.name, text, doc });
            await refresh();
        });
    }

    function summariseSelected() {
        run("Summarising your documents…", async (signal) => {
            const text = await streamSummary("/summary", { documentIds: chosen.map((d) => d.id) }, signal,
                (p) => p.total && setBusy(p.done < p.total ? `Summarised ${p.done} of ${p.total} documents` : "Comparing them…"));
            setShown({ title: `Across ${chosen.length} documents`, text });
            await refresh();
        });
    }

    function ask(e) {
        e.preventDefault();
        if (!question.trim()) return;
        run("Looking through the pages…", async (signal) => {
            const res = await fetch("/api/chat", {
                method: "POST", signal, headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ question: question.trim(), documentIds: asking.slice(0, 100).map((d) => d.id) }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) throw Object.assign(new Error(data?.error || OFFLINE), { status: res.status });
            setMessages(data.messages);
            setQuestion("");
        });
    }

    const change = (doc, body) => api("PATCH", `/documents/${doc.id}`, body).then((d) => setDocs(d.documents)).catch(fail);

    function open(id, page) {
        const doc = docs.find((d) => d.id === id);
        setView({ id, page });
        change(doc, { lastPage: page });
    }

    function move(doc) {
        const name = prompt(`Collection for "${doc.name}" (leave empty for none)`, doc.collection);
        if (name !== null) change(doc, { collection: name.slice(0, 60) });
    }

    function remove(doc) {
        if (!confirm(`Delete "${doc.name}" and its pages?`)) return;
        api("DELETE", `/documents/${doc.id}`).then((d) => {
            setDocs(d.documents);
            select([doc.id], false);
            if (shown?.doc?.id === doc.id) setShown(null);
        }).catch(fail);
    }

    const viewing = view && docs?.find((d) => d.id === view.id);
    const heard = listening && docs?.find((d) => d.id === listening.id);
    const listen = (id, start) => {
        setListening({ id, start, key: Date.now() });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    function askAbout(id) {
        setSelected([id]);
        questionBox.current.focus();
        questionBox.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    return (
        <>
            <h1>AI Reader</h1>
            <p className="lede">Your private documents. Ask questions, get summaries, and jump to the page behind each point, or sit back and listen.</p>

            {heard && (
                <AudioPlayer key={listening.key} doc={heard} start={listening.start} onClose={() => setListening(null)}
                    onSave={(body) => change(heard, body)} onRead={(page) => open(heard.id, page)} onAsk={() => askAbout(heard.id)} />
            )}

            <div className="paper goal-strip">
                <span>Today: <b>{today}</b> of {goal} minutes{today >= goal ? ", goal met" : ""}</span>
                <progress value={Math.min(today, goal)} max={goal} aria-label="Daily goal progress" />
                {[5, 10, 20].map((m) => <button key={m} onClick={() => logMinutes(m)}>Log {m} min</button>)}
            </div>

            {busy && (
                <div className="paper goal-strip" role="status">
                    <span>{busy}</span>
                    <button className="ghost" onClick={() => job.current.abort()}>Cancel</button>
                </div>
            )}
            {error && <p className="reader-error" role="alert">{error}</p>}

            <div className="grid">
                <div className="stack">
                    <form className="paper" onSubmit={submitUpload}>
                        <h3>Add documents</h3>
                        <label>PDFs, up to {MAX_MB} MB each
                            <input ref={fileInput} type="file" multiple accept="application/pdf,.pdf" onChange={choose} disabled={Boolean(busy)} />
                        </label>
                        <label>Collection (optional)
                            <input value={collection} maxLength="60" list="collections" onChange={(e) => setCollection(e.target.value)} />
                        </label>
                        <datalist id="collections">{groups.filter(Boolean).map((g) => <option key={g} value={g} />)}</datalist>
                        <button disabled={!files.length || Boolean(busy)}>Add to my documents</button>
                    </form>

                    <section className="paper">
                        <h3>My documents</h3>
                        {docs === null && <p>Loading…</p>}
                        {docs?.length === 0 && <p>Add a PDF to start.</p>}
                        {groups.map((group) => {
                            const list = docs.filter((d) => d.collection === group);
                            return (
                                <div key={group}>
                                    <p className="tag">
                                        {group || "Not in a collection"}{" "}
                                        <button type="button" className="cite" onClick={() => setSelected(list.map((d) => d.id))}>Select only these</button>
                                    </p>
                                    <ul className="docs">
                                        {list.map((d) => (
                                            <li key={d.id}>
                                                <label>
                                                    <input type="checkbox" checked={selected.includes(d.id)} onChange={(e) => select([d.id], e.target.checked)} />
                                                    {d.name}
                                                </label>
                                                <small>{d.pages} {d.pages === 1 ? "page" : "pages"}{d.lastPage ? `, on page ${d.lastPage} (${Math.round((d.lastPage / d.pages) * 100)}%)` : ", not started"}</small>
                                                <progress value={d.lastPage} max={d.pages} aria-label={`Progress through ${d.name}`} />
                                                {d.listenPage > 0 && <small>Listened up to page {d.listenPage}</small>}
                                                <div className="row">
                                                    <button onClick={() => open(d.id, d.lastPage || 1)}>{d.lastPage ? "Continue" : "Read"}</button>
                                                    <button className="listen" onClick={() => listen(d.id)}>🎧 Listen to Book</button>
                                                    <button className="ghost" disabled={Boolean(busy)} onClick={() => summarise(d)}>{d.summary ? "Show summary" : "Summarise"}</button>
                                                    <button className="ghost" onClick={() => move(d)}>Collection</button>
                                                    <button className="ghost" onClick={() => remove(d)}>Delete</button>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            );
                        })}
                        {docs?.length > 1 && (
                            <button disabled={chosen.length < 2 || chosen.length > 10 || Boolean(busy)} onClick={summariseSelected}>
                                Summarise selected together
                            </button>
                        )}
                    </section>
                </div>

                <div className="stack">
                    <section className="paper">
                        <h3>Ask your documents</h3>
                        <p><small>
                            {!docs?.length ? "Add a document first."
                                : chosen.length ? `Asking ${chosen.length} selected.` : "Asking all your documents. Tick some to narrow it."}
                            {" "}Text from them is sent to Sarvam AI.
                        </small></p>
                        {messages.length > 0 && (
                            <div className="chat" ref={chat} aria-live="polite">
                                {messages.map((m) => (
                                    <div key={m.id} className={m.role === "user" ? "mine" : ""}>
                                        {m.role === "user" ? m.content : <Reply text={m.content} docs={docs ?? []} onCite={open} />}
                                    </div>
                                ))}
                            </div>
                        )}
                        <form onSubmit={ask}>
                            <label>Your question
                                <textarea ref={questionBox} rows="3" value={question} maxLength="1000" onChange={(e) => setQuestion(e.target.value)} />
                            </label>
                            <div className="row">
                                <button disabled={!asking.length || !question.trim() || Boolean(busy)}>Ask</button>
                                {messages.length > 0 && (
                                    <button type="button" className="ghost" onClick={() => confirm("Clear this conversation?") && api("DELETE", "/chat").then(() => setMessages([])).catch(fail)}>Clear chat</button>
                                )}
                            </div>
                        </form>
                    </section>

                    {shown && (
                        <article className="paper reader-summary">
                            <h2>{shown.title}</h2>
                            <p className="tag">Written by AI, so check important details on the cited pages.</p>
                            <Reply text={shown.text} docs={docs ?? []} onCite={open} />
                            <div className="row">
                                {shown.doc && <button className="ghost" disabled={Boolean(busy)} onClick={() => summarise(shown.doc, true)}>Write it again</button>}
                                <button className="ghost" onClick={() => setShown(null)}>Close summary</button>
                            </div>
                        </article>
                    )}
                </div>
            </div>

            {viewing && <Viewer doc={viewing} page={view.page} onPage={(page) => open(viewing.id, page)} onListen={(page) => listen(viewing.id, page)} onClose={() => setView(null)} />}
        </>
    );
}
