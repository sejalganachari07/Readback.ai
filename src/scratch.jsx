import { useEffect, useRef, useState } from "react";
import { useStore } from "./store.jsx";
import { Cover } from "./ui.jsx";

const W = 240, H = 330, BRUSH = 22;

// Gold foil over the book. Drag across it to scratch it away; once about half is clear the rest goes.
function Foil({ onDone }) {
    const canvas = useRef(null);
    const drawing = useRef(false);
    const moves = useRef(0);

    useEffect(() => {
        const ctx = canvas.current.getContext("2d");
        const gold = ctx.createLinearGradient(0, 0, W, H);
        gold.addColorStop(0, "#d6ae52");
        gold.addColorStop(0.5, "#f4dfa0");
        gold.addColorStop(1, "#b5852b");
        ctx.fillStyle = gold;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#ffffff59";
        for (let i = 0; i < 70; i++) {
            ctx.beginPath();
            ctx.arc(Math.random() * W, Math.random() * H, Math.random() * 2 + 0.5, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = "#8a5a3688";
        ctx.lineWidth = 3;
        ctx.strokeRect(10, 10, W - 20, H - 20);
        ctx.fillStyle = "#6b4526";
        ctx.textAlign = "center";
        ctx.font = "600 24px 'Playfair Display', Georgia, serif";
        ctx.fillText("Scratch here", W / 2, H / 2 - 8);
        ctx.font = "40px Georgia, serif";
        ctx.fillText("❦", W / 2, H / 2 + 44);
    }, []);

    const clearShare = () => {
        const data = canvas.current.getContext("2d").getImageData(0, 0, W, H).data;
        let clear = 0, seen = 0;
        for (let i = 3; i < data.length; i += 64) { seen++; if (data[i] === 0) clear++; }
        return clear / seen;
    };

    function scratch(e) {
        const box = canvas.current.getBoundingClientRect();
        const ctx = canvas.current.getContext("2d");
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        ctx.arc((e.clientX - box.left) * (W / box.width), (e.clientY - box.top) * (H / box.height), BRUSH, 0, Math.PI * 2);
        ctx.fill();
        if (++moves.current % 6 === 0 && clearShare() > 0.5) onDone();
    }

    return (
        <canvas ref={canvas} className="foil" width={W} height={H} aria-hidden="true"
            onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); scratch(e); }}
            onPointerMove={(e) => drawing.current && scratch(e)}
            onPointerUp={() => { drawing.current = false; if (clearShare() > 0.5) onDone(); }}
            onPointerCancel={() => { drawing.current = false; }} />
    );
}

const when = (card) => (card.kind === "month"
    ? new Date(`${card.period}-01T00:00`).toLocaleDateString("en", { month: "long", year: "numeric" })
    : new Date(`${card.period}T00:00`).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "long" }));

// A reward for meeting a goal: a book to read next, hidden until it is scratched.
export function ScratchCard({ card }) {
    const { books, addBook, scratchCard } = useStore();
    const [shown, setShown] = useState(Boolean(card.scratched));
    const owned = books.some((b) => b.title.toLowerCase() === card.title.toLowerCase());
    const monthly = card.kind === "month";

    function reveal() {
        if (shown) return;
        setShown(true);
        scratchCard(card.id);
    }

    return (
        <article className={`scratch${monthly ? " month" : ""}${shown ? " open" : ""}`} aria-label={`${monthly ? "Monthly" : "Daily"} goal scratch card, ${shown ? card.title : "not scratched yet"}`}>
            <header><b>{monthly ? "Monthly goal met" : "Daily goal met"}</b><small>{when(card)}</small></header>
            <div className="face">
                <div className="prize" aria-hidden={!shown}>
                    <Cover book={{ title: card.title, author: card.author, coverId: card.coverId, color: card.color }} />
                    <strong>{card.title}</strong>
                    <span>{card.author}</span>
                    <small>{card.pages} pages{card.genre ? `, ${card.genre}` : ""}</small>
                </div>
                {!shown && <Foil onDone={reveal} />}
            </div>
            {shown ? (
                <div className="row">
                    <button className="gold" disabled={owned}
                        onClick={() => addBook({ title: card.title, author: card.author, pages: card.pages, color: card.color, genre: card.genre, olKey: card.olKey, coverId: card.coverId })}>
                        {owned ? "On your shelf" : "Want to read"}
                    </button>
                    {card.olKey && <a href={`https://openlibrary.org${card.olKey}`} target="_blank" rel="noreferrer">Open Library</a>}
                </div>
            ) : (
                <>
                    <p>Scratch the gold to find your next book.</p>
                    <button className="ghost" onClick={reveal}>Reveal</button>
                </>
            )}
        </article>
    );
}
