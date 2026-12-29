import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, dayKey, useStore } from "../store.jsx";
import { allowedFor } from "../upgrade.jsx";
import { OFFLINE, useDocuments } from "../documents.jsx";
import { Reply, Viewer, streamSummary } from "../reader-ui.jsx";

const IDEAS = ["Summarise the main ideas", "Who are the key people or characters?", "What are the most important takeaways?"];

// A full-height chat with the books you've uploaded. Every answer links to the pages it came from.
export default function AskBook() {
    const { askTime, account, refreshAccount } = useStore();
    // Time spent in the chat, counted while the tab is in view. Kept apart from reading, and never pages.
    useEffect(() => {
        let seconds = 0;
        const count = setInterval(() => { if (!document.hidden && document.hasFocus()) seconds++; }, 1000);
        const flush = () => { if (seconds > 0) { const n = Math.min(seconds, 3600); seconds -= n; askTime(n); } };
        const sync = setInterval(flush, 30000);
        return () => { clearInterval(count); clearInterval(sync); flush(); };
    }, []);
    const { docs, messages, setMessages, selected, setSelected, refresh, update, problem, loadError } = useDocuments();
    const location = useLocation();
    const navigate = useNavigate();
    const [text, setText] = useState("");
    const [pending, setPending] = useState(null); // the question being answered
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(""); // what a summary is doing right now
    const [shown, setShown] = useState(null); // the summary on screen
    const [view, setView] = useState(null);
    const thread = useRef(null);
    const box = useRef(null);
    const job = useRef(null);

    useEffect(() => {
        const only = location.state?.docId; // "Ask" on a document in The Listening Room
        if (only) setSelected([only]);
        refresh();
        box.current?.focus();
        return () => job.current?.abort();
    }, []);

    // Keep the newest message in view, and let the box grow with what is typed.
    useEffect(() => { thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" }); }, [messages, pending, shown, busy]);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
        el.style.overflowY = el.scrollHeight > 160 ? "auto" : "hidden";
    }, [text]);

    const all = docs ?? [];
    const picked = all.filter((d) => selected.includes(d.id));
    const mayAsk = allowedFor("ask", all, account);
    const asking = picked.length ? picked : all.filter((d) => mayAsk.has(d.id)); // on the free plan "all" means the books you can ask about
    const one = asking.length === 1 ? asking[0] : null;
    const working = Boolean(pending || busy);
    const canSummarise = asking.length > 0 && asking.length <= 10;
    const summaryLabel = one ? (one.summary ? "Show summary" : "Summarise this book") : `Summarise ${asking.length} books together`;
    const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

    async function send(e, preset) {
        e?.preventDefault();
        const question = (preset ?? text).trim();
        if (!question || working || !asking.length) return;
        setError("");
        setText("");
        setPending(question);
        const control = new AbortController();
        job.current = control;
        try {
            const res = await fetch("/api/chat", {
                method: "POST", signal: control.signal, headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ question, documentIds: asking.slice(0, 100).map((d) => d.id), date: dayKey() }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) throw Object.assign(new Error(data?.error || OFFLINE), { status: res.status });
            setMessages(data.messages);
            refreshAccount();
        } catch (err) {
            setText(question); // so a failed or stopped question can be sent again
            if (!control.signal.aborted) setError(problem(err));
        }
        setPending(null);
    }

    // Runs one summary, with a way to cancel it.
    async function summarise(task) {
        const control = new AbortController();
        job.current = control;
        setError("");
        try { await task(control.signal); }
        catch (err) { if (!control.signal.aborted) setError(problem(err)); }
        setBusy("");
    }

    function summariseBook(doc, again) {
        if (doc.summary && !again) return setShown({ title: doc.name, text: doc.summary, doc });
        setShown(null);
        setBusy("Writing the summary…");
        summarise(async (signal) => {
            const text = await streamSummary(`/documents/${doc.id}/summary`, { again }, signal,
                (p) => p.total > 1 && setBusy(`Read ${p.done} of ${p.total} parts`));
            setShown({ title: doc.name, text, doc });
            await refresh();
            refreshAccount();
        });
    }

    function summariseTogether(list) {
        setShown(null);
        setBusy("Summarising your books…");
        summarise(async (signal) => {
            const text = await streamSummary("/summary", { documentIds: list.map((d) => d.id) }, signal,
                (p) => p.total && setBusy(p.done < p.total ? `Summarised ${p.done} of ${p.total} books` : "Comparing them…"));
            setShown({ title: `Across ${list.length} books`, text });
            await refresh();
            refreshAccount();
        });
    }

    function onKey(e) {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
    }

    function clear() {
        if (!confirm("Start a new chat? This clears the conversation.")) return;
        api("DELETE", "/chat").then(() => { setMessages([]); setShown(null); }).catch((e) => setError(problem(e)));
    }

    function open(id, page) {
        setView({ id, page });
        update(all.find((d) => d.id === id), { lastPage: page }).catch((e) => setError(problem(e)));
    }

    const viewing = view && all.find((d) => d.id === view.id);
    const empty = docs && !docs.length;

    return (
        <section className="ask" aria-label="Ask your Book">
            <header className="ask-head">
                <h2>Ask your Book</h2>
                <div className="row">
                    {asking.length > 0 && (
                        <button className="quiet" disabled={working || !canSummarise} title={canSummarise ? undefined : "Pick up to 10 books to summarise together"}
                            onClick={() => (one ? summariseBook(one) : summariseTogether(asking))}>{summaryLabel}</button>
                    )}
                    {messages.length > 0 && <button className="quiet" onClick={clear} disabled={working}>New chat</button>}
                </div>
            </header>

            {all.length > 0 && (
                <div className="scope" role="group" aria-label="Which books to ask">
                    <span>Asking</span>
                    <button type="button" aria-pressed={!picked.length} onClick={() => setSelected([])}>{account.premium || all.every((d) => mayAsk.has(d.id)) ? "All my books" : `My ${asking.length} open books`}</button>
                    {all.map((d) => (
                        <button key={d.id} type="button" aria-pressed={selected.includes(d.id)} title={d.name} onClick={() => toggle(d.id)}>
                            {mayAsk.has(d.id) ? "" : "🔒 "}{d.name.length > 28 ? `${d.name.slice(0, 26)}…` : d.name}
                        </button>
                    ))}
                </div>
            )}

            <div className="thread" ref={thread} aria-live="polite">
                {docs === null && !loadError && <p className="welcome">Loading your books…</p>}
                {empty && (
                    <div className="welcome">
                        <h2>No books to ask about yet</h2>
                        <p>Upload a PDF in The Listening Room and it will be ready to chat with here.</p>
                        <button onClick={() => navigate("/ai-reader")}>Go to The Listening Room</button>
                    </div>
                )}
                {docs?.length > 0 && !messages.length && !pending && (
                    <div className="welcome">
                        <span className="avatar big" aria-hidden="true">❦</span>
                        <h2>What would you like to know?</h2>
                        <p>Ask about, or summarise, {picked.length === 1 ? <b>{picked[0].name}</b> : picked.length ? `${picked.length} chosen books` : "any of your books"}. Answers point to the pages they came from.</p>
                        <div className="ideas">{IDEAS.map((i) => <button key={i} className="ghost" onClick={() => send(null, i)}>{i}</button>)}</div>
                    </div>
                )}
                {messages.map((m) => (
                    <article key={m.id} className={`msg ${m.role === "user" ? "mine" : "bot"}`}>
                        {m.role !== "user" && <span className="avatar" aria-hidden="true">❦</span>}
                        <div className="bubble">{m.role === "user" ? m.content : <Reply text={m.content} docs={all} onCite={open} />}</div>
                    </article>
                ))}
                {busy && (
                    <article className="msg bot">
                        <span className="avatar" aria-hidden="true">❦</span>
                        <div className="bubble" role="status">{busy} <button type="button" className="cite" onClick={() => job.current.abort()}>Cancel</button></div>
                    </article>
                )}
                {shown && (
                    <article className="msg bot summary">
                        <span className="avatar" aria-hidden="true">❦</span>
                        <div className="bubble">
                            <h2>{shown.title}</h2>
                            <p className="tag">Written by AI, so check important details on the cited pages.</p>
                            <Reply text={shown.text} docs={all} onCite={open} />
                            <div className="row">
                                {shown.doc && <button className="ghost" disabled={working} onClick={() => summariseBook(shown.doc, true)}>Write it again</button>}
                                <button className="ghost" onClick={() => setShown(null)}>Close summary</button>
                            </div>
                        </div>
                    </article>
                )}
                {pending && (
                    <>
                        <article className="msg mine"><div className="bubble">{pending}</div></article>
                        <article className="msg bot">
                            <span className="avatar" aria-hidden="true">❦</span>
                            <div className="bubble typing" role="status" aria-label="Looking through the pages"><i /><i /><i /></div>
                        </article>
                    </>
                )}
            </div>

            {(error || loadError) && <p className="reader-error" role="alert">{error || loadError}</p>}

            <form className="composer" onSubmit={send}>
                <textarea ref={box} rows="1" value={text} maxLength="1000" aria-label="Your question" disabled={empty}
                    placeholder={empty ? "Add a book first" : "Ask anything about your books…"}
                    onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
                {pending
                    ? <button type="button" className="send" aria-label="Stop" title="Stop" onClick={() => job.current.abort()}>■</button>
                    : <button className="send" aria-label="Send" title="Send" disabled={!text.trim() || !asking.length || Boolean(busy)}>➤</button>}
            </form>
            <p className="hint">Enter to send, Shift+Enter for a new line. AI can make mistakes, so check the cited pages.</p>

            {viewing && (
                <Viewer doc={viewing} page={view.page} onPage={(page) => open(viewing.id, page)}
                    onListen={(page) => navigate("/ai-reader", { state: { listen: { id: viewing.id, start: page } } })}
                    onClose={() => setView(null)} />
            )}
        </section>
    );
}
