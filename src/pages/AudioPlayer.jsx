import { useCallback, useEffect, useRef, useState } from "react";
import { api, useStore } from "../store.jsx";
import { Cassette } from "../ui.jsx";

const LANGUAGES = {
    "en-IN": "English", "hi-IN": "Hindi", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada", "ml-IN": "Malayalam",
    "mr-IN": "Marathi", "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
};
const VOICES = ["shubh", "ritu", "priya", "aditya", "neha", "rahul", "pooja", "rohan", "simran", "kavya", "ishita", "shreya"];
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const capital = (s) => s[0].toUpperCase() + s.slice(1);

export default function AudioPlayer({ doc, start, onSave, onClose, onRead, onAsk, onSpin }) {
    const { logListening, signedOut, showLimit, game, refreshAccount } = useStore();
    const locked = game?.lockedVoices ?? [];
    const [page, setPage] = useState(start ?? (doc.listenPage || doc.lastPage || 1));
    const [index, setIndex] = useState(start && start !== doc.listenPage ? 0 : doc.listenSentence);
    const [loaded, setLoaded] = useState({ page: 0, sentences: [] });
    const [chapters, setChapters] = useState([]);
    const [voice, setVoice] = useState(doc.voice || "shubh");
    const [language, setLanguage] = useState(doc.language || "en-IN");
    const [speed, setSpeed] = useState(doc.speed || 1);
    const [playing, setPlaying] = useState(false);
    const [waiting, setWaiting] = useState(false);
    const [spoken, setSpoken] = useState(null);
    const [heard, setHeard] = useState(0); // seconds played while this player has been open
    const unsent = useRef(0); // seconds played and not yet sent to your listening time
    const report = useRef(logListening);
    report.current = logListening;
    const [error, setError] = useState("");
    const audio = useRef(null);
    audio.current ??= new Audio();
    const clips = useRef(new Map());
    const current = useRef(null);
    const panel = useRef(null);
    const moved = useRef(false); // only save once the listener has played or skipped

    const sentences = loaded.page === page ? loaded.sentences : [];
    const at = Math.min(index, Math.max(0, sentences.length - 1));
    const key = `${page}:${at}:${language}:${voice}`;
    const chapter = chapters.findLastIndex((c) => c.page <= page);

    const fail = useCallback((e) => {
        setPlaying(false);
        setWaiting(false);
        if (e.status === 401) signedOut(true);
        else if (e.status === 402) showLimit(e.message);
        else setError(e.message);
    }, []);

    const clip = useCallback((p, i) => {
        const id = `${p}:${i}:${language}:${voice}`;
        if (!clips.current.has(id)) {
            const request = api("POST", `/documents/${doc.id}/audio`, { page: p, sentence: i, language, voice });
            request.catch(() => clips.current.delete(id));
            clips.current.set(id, request);
        }
        return clips.current.get(id);
    }, [doc.id, language, voice]);

    const goTo = (p, i = 0) => {
        moved.current = true;
        setError("");
        audio.current.pause();
        audio.current.dataset.key = "";
        setPage(Math.min(doc.pages, Math.max(1, p)));
        setIndex(i);
    };

    function step(by) {
        if (at + by >= 0 && at + by < sentences.length) goTo(page, at + by);
        else if (by > 0 && page < doc.pages) goTo(page + 1);
        else if (by < 0 && page > 1) goTo(page - 1);
        else setPlaying(false);
    }

    useEffect(() => {
        api("GET", `/documents/${doc.id}/chapters`).then((d) => setChapters(d.chapters)).catch(fail);
        return () => audio.current.pause();
    }, [doc.id]);

    useEffect(() => {
        let live = true;
        api("GET", `/documents/${doc.id}/pages/${page}/sentences`)
            .then((d) => live && setLoaded({ page, sentences: d.sentences }))
            .catch((e) => live && fail(e));
        return () => { live = false; };
    }, [doc.id, page]);

    // Plays the current sentence, and fetches the next one early so there's no long gap.
    useEffect(() => {
        const player = audio.current;
        if (!playing) return player.pause();
        if (loaded.page !== page) return;
        if (!sentences.length) return step(1); // blank page
        let live = true;
        const play = () => {
            player.playbackRate = speed;
            player.play().catch((e) => {
                if (e.name === "AbortError") return;
                fail(new Error("Your browser blocked playback. Press play again."));
            });
        };
        if (player.dataset.key === key && !player.ended) play();
        else {
            player.pause();
            setWaiting(true);
            clip(page, at).then((data) => {
                if (!live) return;
                player.src = `data:audio/mpeg;base64,${data.audio}`;
                player.dataset.key = key;
                setSpoken({ key, text: data.spoken });
                setWaiting(false);
                play();
                if (at + 1 < sentences.length) clip(page, at + 1).catch(() => { });
            }).catch((e) => live && fail(e));
        }
        return () => { live = false; setWaiting(false); };
    }, [playing, key, loaded]);

    // Lets the page header turn its record while this one plays.
    const turning = playing && !waiting;
    useEffect(() => { onSpin?.(turning); return () => onSpin?.(false); }, [turning]);

    useEffect(() => {
        audio.current.onended = () => step(1);
        audio.current.playbackRate = speed;
    });

    useEffect(() => {
        if (!playing || waiting) return;
        const timer = setInterval(() => {
            setHeard((s) => s + 1);
            if (++unsent.current >= 20) sendListening();
        }, 1000);
        return () => clearInterval(timer);
    }, [playing, waiting]);

    // Listening time is counted from audio that was really playing, and tracked apart from reading.
    // It goes to the server every 20 seconds, when you pause, and when the player closes.
    function sendListening() {
        const seconds = unsent.current;
        unsent.current = 0;
        if (seconds > 0) report.current(seconds);
    }
    useEffect(() => { if (!playing) sendListening(); }, [playing]);
    useEffect(() => sendListening, []);

    useEffect(() => {
        if (moved.current && loaded.page === page) onSave({ listenPage: page, listenSentence: at, voice, language, speed });
    }, [loaded.page, page, at, voice, language, speed]);

    // Keeps the highlighted sentence in view without scrolling the whole page.
    useEffect(() => {
        const box = panel.current, line = current.current;
        if (box && line) box.scrollTo({ top: line.offsetTop - box.clientHeight / 3, behavior: "smooth" });
    }, [at, loaded]);

    const change = (set) => (value) => {
        moved.current = true;
        setError("");
        set(value);
    };
    const toggle = () => {
        moved.current = true;
        setError("");
        setPlaying(!playing);
    };
    const percent = Math.round(((page - 1 + (sentences.length ? at / sentences.length : 0)) / doc.pages) * 100);

    return (
        <section className="player" aria-label={`Audiobook: ${doc.name}`}>
            <header>
                <Cassette doc={doc} spinning={playing && !waiting} />
                <div>
                    <p className="eyebrow">Listening</p>
                    <h2>{doc.name}</h2>
                    <p>{/^Pages? \d/.test(chapters[chapter]?.title ?? "Page 1") ? "" : `${chapters[chapter].title} · `}Page {page} of {doc.pages}</p>
                </div>
                <button className="quiet" onClick={onClose}>Close player</button>
            </header>

            <div className="player-body">
                <div>
                    <div className="leaf" ref={panel}>
                        {loaded.page !== page ? <p>Turning the page…</p>
                            : !sentences.length ? <p>This page has no selectable text.</p>
                                : sentences.map((s, i) => (
                                    <button key={i} ref={i === at ? current : null} className={i === at ? "now" : ""}
                                        aria-current={i === at} onClick={() => { goTo(page, i); setPlaying(true); }}>{s}</button>
                                ))}
                    </div>
                    {spoken?.key === key && spoken.text !== sentences[at] && <p className="caption" lang={language}>{spoken.text}</p>}

                    <progress value={percent} max="100" aria-label="Listening progress" />
                    <div className="transport">
                        <button className="quiet" onClick={() => goTo(chapters[chapter - 1].page)} disabled={chapter < 1} aria-label="Previous chapter">⏮</button>
                        <button className="quiet" onClick={() => step(-1)} disabled={page === 1 && at === 0} aria-label="Previous sentence">‹</button>
                        <button className="play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
                        <button className="quiet" onClick={() => step(1)} disabled={page === doc.pages && at >= sentences.length - 1} aria-label="Next sentence">›</button>
                        <button className="quiet" onClick={() => goTo(chapters[chapter + 1].page)} disabled={chapter >= chapters.length - 1} aria-label="Next chapter">⏭</button>
                    </div>
                    <p className="status" role="status">{error || (waiting ? "Preparing the next line…" : `${percent}% of the way through`)}</p>
                </div>

                <div className="controls">
                    <label>Chapter
                        <select value={chapter} onChange={(e) => goTo(chapters[e.target.value].page)}>
                            {chapters.map((c, i) => <option key={i} value={i}>{c.title}</option>)}
                        </select>
                    </label>
                    <label>Voice
                        <select value={voice} onChange={(e) => (locked.includes(e.target.value)
                            ? showLimit(`${capital(e.target.value)} is an exclusive voice. Unlock the voice pack in Rewards, or upgrade to Premium.`)
                            : change(setVoice)(e.target.value))}>
                            {VOICES.map((v) => <option key={v} value={v}>{capital(v)}{locked.includes(v) ? " 🔒" : ""}</option>)}
                        </select>
                    </label>
                    <label>Language
                        <select value={language} onChange={(e) => change(setLanguage)(e.target.value)}>
                            {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                        </select>
                    </label>
                    <div className="speeds" role="group" aria-label="Playback speed">
                        {SPEEDS.map((s) => <button key={s} className="quiet" aria-pressed={speed === s} onClick={() => change(setSpeed)(s)}>{s}×</button>)}
                    </div>
                    <div className="row">
                        <button className="quiet" onClick={() => { setPlaying(false); onRead(page); }}>Read this page</button>
                        <button className="quiet" onClick={onAsk}>Ask about this book</button>
                    </div>
                    <p className="heard"><small>Listening time is tracked for you{heard >= 60 ? `: ${Math.floor(heard / 60)} min this time` : ""}. See it on Progress.</small></p>
                    <p><small>Lines you've already heard replay instantly.</small></p>
                </div>
            </div>
        </section>
    );
}
