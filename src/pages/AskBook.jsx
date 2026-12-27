import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../store.jsx";
import { OFFLINE, useDocuments } from "../documents.jsx";
import { Reply, Viewer } from "../reader-ui.jsx";

const IDEAS = ["Summarise the main ideas", "Who are the key people or characters?", "What are the most important takeaways?"];

// A full-height chat with the books you've uploaded. Every answer links to the pages it came from.
export default function AskBook() {
    const { docs, messages, setMessages, selected, setSelected, refresh, update, problem, loadError } = useDocuments();
    const location = useLocation();
    const navigate = useNavigate();
    const [text, setText] = useState("");
    const [pending, setPending] = useState(null); // the question being answered
    const [error, setError] = useState("");
    const [view, setView] = useState(null);
    const thread = useRef(null);
    const box = useRef(null);
    const job = useRef(null);

    useEffect(() => {
        const only = location.state?.docId; // "Ask" on a document in AI Reader
        if (only) setSelected([only]);
        refresh();
        box.current?.focus();
        return () => job.current?.abort();
    }, []);

    // Keep the newest message in view, and let the box grow with what is typed.
    useEffect(() => { thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "smooth" }); }, [messages, pending]);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
        el.style.overflowY = el.scrollHeight > 160 ? "auto" : "hidden";
    }, [text]);

    const all = docs ?? [];
    const picked = all.filter((d) => selected.includes(d.id));
    const asking = picked.length ? picked : all;
    const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

    async function send(e, preset) {
        e?.preventDefault();
        const question = (preset ?? text).trim();
        if (!question || pending || !asking.length) return;
        setError("");
        setText("");
        setPending(question);
        const control = new AbortController();
        job.current = control;
        try {
            const res = await fetch("/api/chat", {
                method: "POST", signal: control.signal, headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ question, documentIds: asking.slice(0, 100).map((d) => d.id) }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) throw Object.assign(new Error(data?.error || OFFLINE), { status: res.status });
            setMessages(data.messages);
        } catch (err) {
            setText(question); // so a failed or stopped question can be sent again
            if (!control.signal.aborted) setError(problem(err));
        }
        setPending(null);
    }

    function onKey(e) {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
    }

    function clear() {
        if (!confirm("Start a new chat? This clears the conversation.")) return;
        api("DELETE", "/chat").then(() => setMessages([])).catch((e) => setError(problem(e)));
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
                <h1>Ask your Book</h1>
                {messages.length > 0 && <button className="quiet" onClick={clear} disabled={Boolean(pending)}>New chat</button>}
            </header>

            {all.length > 0 && (
                <div className="scope" role="group" aria-label="Which books to ask">
                    <span>Asking</span>
                    <button type="button" aria-pressed={!picked.length} onClick={() => setSelected([])}>All my books</button>
                    {all.map((d) => (
                        <button key={d.id} type="button" aria-pressed={selected.includes(d.id)} title={d.name} onClick={() => toggle(d.id)}>
                            {d.name.length > 28 ? `${d.name.slice(0, 26)}…` : d.name}
                        </button>
                    ))}
                </div>
            )}

            <div className="thread" ref={thread} aria-live="polite">
                {docs === null && !loadError && <p className="welcome">Loading your books…</p>}
                {empty && (
                    <div className="welcome">
                        <h2>No books to ask about yet</h2>
                        <p>Upload a PDF in AI Reader and it will be ready to chat with here.</p>
                        <button onClick={() => navigate("/ai-reader")}>Go to AI Reader</button>
                    </div>
                )}
                {docs?.length > 0 && !messages.length && !pending && (
                    <div className="welcome">
                        <span className="avatar big" aria-hidden="true">❦</span>
                        <h2>What would you like to know?</h2>
                        <p>Ask about {picked.length === 1 ? <b>{picked[0].name}</b> : picked.length ? `${picked.length} chosen books` : "any of your books"}. Answers point to the pages they came from.</p>
                        <div className="ideas">{IDEAS.map((i) => <button key={i} className="ghost" onClick={() => send(null, i)}>{i}</button>)}</div>
                    </div>
                )}
                {messages.map((m) => (
                    <article key={m.id} className={`msg ${m.role === "user" ? "mine" : "bot"}`}>
                        {m.role !== "user" && <span className="avatar" aria-hidden="true">❦</span>}
                        <div className="bubble">{m.role === "user" ? m.content : <Reply text={m.content} docs={all} onCite={open} />}</div>
                    </article>
                ))}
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
                    : <button className="send" aria-label="Send" title="Send" disabled={!text.trim() || !asking.length}>➤</button>}
            </form>
            <p className="hint">Enter to send, Shift+Enter for a new line. Text from your books is sent to Sarvam AI. AI can make mistakes, so check the cited pages.</p>

            {viewing && (
                <Viewer doc={viewing} page={view.page} onPage={(page) => open(viewing.id, page)}
                    onListen={(page) => navigate("/ai-reader", { state: { listen: { id: viewing.id, start: page } } })}
                    onClose={() => setView(null)} />
            )}
        </section>
    );
}
