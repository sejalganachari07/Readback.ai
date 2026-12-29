import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, dayKey, useStore } from "../store.jsx";
import { listened, streak } from "../progress.js";
import { OFFLINE, useDocuments } from "../documents.jsx";
import { Viewer } from "../reader-ui.jsx";
import AudioPlayer from "./AudioPlayer.jsx";
import { Cassette } from "../ui.jsx";
import { allowedFor } from "../upgrade.jsx";

const MAX_MB = 50;

async function upload(file, collection, signal) {
    const query = new URLSearchParams({ name: file.name.replace(/\.pdf$/i, "").slice(0, 200), collection });
    const res = await fetch(`/api/documents?${query}`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: file, signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error(data?.error || OFFLINE), { status: res.status });
    return data;
}

// Listening only: add a PDF, press Listen to Book. Summaries and questions are in Ask your Book.
export default function AiReader() {
    const { listenLog, activity, account, showLimit, refreshAccount } = useStore();
    const { docs, setDocs, select, refresh, update, problem, loadError } = useDocuments();
    const location = useLocation();
    const navigate = useNavigate();
    const [files, setFiles] = useState([]);
    const [collection, setCollection] = useState("");
    const [busy, setBusy] = useState(""); // what is happening right now
    const [view, setView] = useState(null);
    const [listening, setListening] = useState(null); // { id, start, key }
    const [error, setError] = useState("");
    const [over, setOver] = useState(false); // a file is being dragged over the drop zone
    const [spinning, setSpinning] = useState(false); // the player is making sound
    const job = useRef(null);
    const fileInput = useRef(null);
    const today = listenLog[dayKey()] || 0;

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

    const groups = [...new Set((docs ?? []).map((d) => d.collection))];

    function choose(e) { pick([...e.target.files]); }

    function pick(picked) {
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

    const change = (doc, body) => update(doc, body).catch(fail);

    // "Read this page" in the player opens the page; looking at a page saves it as your place.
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
            if (listening?.id === doc.id) setListening(null);
        }).catch(fail);
    }

    const viewing = view && docs?.find((d) => d.id === view.id);
    const heard = listening && docs?.find((d) => d.id === listening.id);
    const mayListen = allowedFor("listen", docs ?? [], account);
    const listen = (id, start) => {
        if (!mayListen.has(id)) return showLimit(`The free plan includes The Listening Room for ${account.limits.listen} books, and you're using ${account.usage.listen}. Upgrade to Premium to listen to more.`);
        refreshAccount(); // the first line played takes a place
        setListening({ id, start, key: Date.now() });
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    return (
        <>
            <h2 className="room-title">The Listening Room <Cassette doc={heard} spinning={spinning} className="small" /></h2>
            <p className="lede">Your private documents, read aloud. Add a PDF and press Listen to Book. For summaries and questions, use the Ask your Book tab.</p>

            {heard && (
                <AudioPlayer key={listening.key} doc={heard} start={listening.start} onSpin={setSpinning} onClose={() => setListening(null)}
                    onSave={(body) => change(heard, body)} onRead={(page) => open(heard.id, page)}
                    onAsk={() => navigate("/ask", { state: { docId: heard.id } })} />
            )}

            <div className="paper goal-strip">
                <span>Listened today: <b>{listened(today)}</b>. Streak: <b>{streak(activity)} {streak(activity) === 1 ? "day" : "days"}</b>.</span>
                <span><small>Tracked automatically while audio plays, and kept apart from your reading time.</small></span>
                <Link to="/progress">See Progress</Link>
            </div>

            {busy && (
                <div className="paper goal-strip" role="status">
                    <span>{busy}</span>
                    <button className="ghost" onClick={() => job.current.abort()}>Cancel</button>
                </div>
            )}
            {(error || loadError) && <p className="reader-error" role="alert">{error || loadError}</p>}

            <div className="grid">
                <form className="paper" onSubmit={submitUpload}>
                    <h3>Add documents</h3>
                    <label className={`drop${over ? " over" : ""}`}
                        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                        onDrop={(e) => { e.preventDefault(); setOver(false); pick([...e.dataTransfer.files].filter((f) => /\.pdf$/i.test(f.name))); }}>
                        <input ref={fileInput} type="file" multiple accept="application/pdf,.pdf" onChange={choose} disabled={Boolean(busy)} />
                        <b>{files.length ? `${files.length} ${files.length === 1 ? "PDF" : "PDFs"} ready` : "Drop PDFs here, or click to choose"}</b>
                        <small>{files.length ? files.map((f) => f.name).join(", ") : `Up to ${MAX_MB} MB each`}</small>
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
                                <p className="tag">{group || "Not in a collection"}</p>
                                <ul className="docs">
                                    {list.map((d) => (
                                        <li key={d.id}>
                                            <div className="doc-head"><Cassette doc={d} className="tiny" /><strong>{d.name}</strong></div>
                                            <small>{d.pages} {d.pages === 1 ? "page" : "pages"}{d.listenPage ? `, listened up to page ${d.listenPage} (${Math.round((d.listenPage / d.pages) * 100)}%)` : ", not listened to yet"}</small>
                                            <progress value={d.listenPage} max={d.pages} aria-label={`Listening progress through ${d.name}`} />
                                            <div className="row">
                                                <button className="listen" onClick={() => listen(d.id)}>🎧 Listen to Book{mayListen.has(d.id) ? "" : " 🔒"}</button>
                                                <button className="ghost" onClick={() => move(d)}>Collection</button>
                                                <button className="ghost" onClick={() => remove(d)}>Delete</button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        );
                    })}
                </section>
            </div>

            {viewing && <Viewer doc={viewing} page={view.page} onPage={(page) => open(viewing.id, page)} onListen={(page) => listen(viewing.id, page)} onClose={() => setView(null)} />}
        </>
    );
}
