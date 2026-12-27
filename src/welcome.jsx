import { useEffect, useRef, useState } from "react";

const base = import.meta.env.BASE_URL;
export const WELCOME_FLAG = "readback.welcome";

// Shown once, straight after signing in or creating an account.
export const wantsWelcome = () => {
    try { return sessionStorage.getItem(WELCOME_FLAG) === "1"; } catch { return false; }
};
export const markWelcome = () => {
    try { sessionStorage.setItem(WELCOME_FLAG, "1"); } catch { /* storage blocked */ }
};
const clearWelcome = () => {
    try { sessionStorage.removeItem(WELCOME_FLAG); } catch { /* storage blocked */ }
};

const steps = (name) => [
    {
        title: `Hello, ${name}, welcome to readback.ai`,
        body: ["A quiet, cozy corner of the internet for your books. Keep a shelf of everything you own or want to read, and let the pages, minutes and little wins add up.",
            "Here is a short walk around. It takes under a minute."],
        art: "stamp",
    },
    {
        title: "Your Library and Progress",
        body: ["Shelve books, rate them, add notes and start a reading session whenever you sit down with one. When you finish, your reading time and pages are saved.",
            "Progress shows your streak, your monthly goal (which you can edit) and charts for the week, month and year. Hit a goal and you win a scratch card with a book to read next."],
        art: "compass",
    },
    {
        title: "Ask your Book",
        body: ["Upload a PDF and chat with it like a friend who has read it twice. Ask questions, get answers with page citations, or have one book, or several, summarised for you."],
        art: "typewriter",
    },
    {
        title: "The Listening Room",
        body: ["Press play and your PDF is read aloud, with the sentence highlighted as it goes. Every book gets its own cassette, and the reels turn while you listen. Listening time is counted separately from reading time."],
        art: "camera",
    },
];

export default function Welcome({ name, onDone }) {
    const [i, setI] = useState(0);
    const list = steps(name);
    const last = i === list.length - 1;
    const next = useRef(null);
    const close = () => { clearWelcome(); onDone(); };

    useEffect(() => { next.current?.focus(); }, [i]);
    useEffect(() => {
        const onKey = (e) => { if (e.key === "Escape") close(); };
        addEventListener("keydown", onKey);
        return () => removeEventListener("keydown", onKey);
    });

    const step = list[i];
    return (
        <div className="tour" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
            <div className="parchment">
                <img className="stick" src={`${base}vintage/${step.art}.webp`} alt="" key={step.art} />
                <p className="eyebrow">Page {i + 1} of {list.length}</p>
                <h2 id="welcome-title">{step.title}</h2>
                {step.body.map((t) => <p key={t}>{t}</p>)}
                <div className="parchment-foot">
                    <span className="dots" aria-hidden="true">{list.map((_, n) => <i key={n} className={n === i ? "on" : ""} />)}</span>
                    <span className="row">
                        {!last && <button className="ghost" onClick={close}>Skip</button>}
                        {i > 0 && <button className="ghost" onClick={() => setI(i - 1)}>Back</button>}
                        {last
                            ? <button ref={next} onClick={close}>Start reading</button>
                            : <button ref={next} onClick={() => setI(i + 1)}>Next</button>}
                    </span>
                </div>
            </div>
        </div>
    );
}
