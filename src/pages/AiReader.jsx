import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, dayKey, useStore } from "../store.jsx";
import { OFFLINE, useDocuments } from "../documents.jsx";
import { Reply, Viewer } from "../reader-ui.jsx";
import AudioPlayer from "./AudioPlayer.jsx";

const MAX_MB = 50;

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

export default function AiReader() {
    const { log, goal, logMinutes } = useStore();
    const { docs, setDocs, selected, setSelected, select, refresh, update, problem, loadError } = useDocuments();
    const location = useLocation();
    const navigate = useNavigate();
    const [files, setFiles] = useState([]);
    const [collection, setCollection] = useState("");
    const [busy, setBusy] = useState(""); // what is happening right now
    const [shown, setShown] = useState(null); // the summary on screen
    const [view, setView] = useState(null);
    const [listening, setListening] = useState(null); // { id, start, key }
    const [error, setError] = useState("");
    const job = useRef(null);
    const fileInput = useRef(null);
    const today = log[dayKey()] || 0;

    const fail = (e) => setError(problem(e));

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

    useEffect(() => {
        refresh();
        // "Listen from here" in Ask your Book sends you here with the player to start.
        const want = location.state?.listen;
        if (want) {
            setListening({ id: want.id, start: want.start, key: Date.now() });
            navigate(location.pathname, { replace: true, state: null });
        }
        return () => job.current?.abort();
    }, []);

    const chosen = (docs ?? []).filter((d) => selected.includes(d.id));
    const groups = [...new Set((docs ?? []).map((d) => d.collection))];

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

    const change = (doc, body) => update(doc, body).catch(fail);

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
    const askAbout = (id) => navigate("/ask", { state: { docId: id } });

    return (
        <>
            <h1>AI Reader</h1>
            <p className="lede">Your private documents. Listen to them, read a page, or get a summary. To chat with a book, use Ask your Book.</p>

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
            {(error || loadError) && <p className="reader-error" role="alert">{error || loadError}</p>}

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
                        {docs?.length > 1 && <p><small>Tick books to summarise them together, or to choose which ones Ask your Book reads.</small></p>}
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
                                                    <button className="ghost" onClick={() => askAbout(d.id)}>Ask</button>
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
                        <h3>Ask your Book</h3>
                        <p>Chat with your uploaded PDFs. Every answer links to the pages it came from.</p>
                        <button disabled={!docs?.length} onClick={() => navigate("/ask")}>Open the chat</button>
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
