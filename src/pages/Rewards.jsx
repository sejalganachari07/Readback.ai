import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useStore } from "../store.jsx";

const GROUPS = [
    ["shelf", "Bookshelf themes", "📚"], ["room", "Reading rooms", "🕯️"], ["avatar", "Avatars", "🦊"], ["badge", "Reading badges", "🏅"],
    ["cover", "Book covers", "📖"], ["voice", "AI voices", "🎧"], ["premium", "Premium access", "⭐"], ["certificate", "Certificates", "📜"],
];
const HINTS = {
    shelf: "walnut or sage", room: "candle or evergreen", avatar: "one emoji, e.g. 🦊", badge: "text shown by your name, e.g. 🏅 Page turner",
    cover: "gilt", premium: "number of days, e.g. 3", voice: "voice names, comma separated, e.g. kavya,ishita", certificate: "reader",
};
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function Certificate({ onClose }) {
    const ref = useRef(null);
    const [sheet, setSheet] = useState(null);
    const [error, setError] = useState("");
    useEffect(() => {
        ref.current?.showModal();
        api("GET", "/certificate").then(setSheet).catch((e) => setError(e.message));
    }, []);

    // Printed from its own small page so the rest of the site stays out of it.
    function print() {
        const w = window.open("", "_blank");
        if (!w) return setError("Allow pop-ups to print the certificate.");
        w.document.write(`<!doctype html><title>Reading certificate</title><body style="font-family:Georgia,serif;text-align:center;margin:0;padding:48px;background:#fbf4e8;color:#2E1F14">
            <div style="border:6px double #7A2632;padding:48px"><p style="letter-spacing:.3em;color:#7A2632">READBACK AI</p>
            <h1 style="font-size:2.4rem;margin:.2em 0">Certificate of Reading Achievement</h1><p>awarded to</p>
            <h2 style="font-size:2.2rem;color:#7A2632;margin:.2em 0">${escape(sheet.name)}</h2>
            <p>Level ${sheet.level} reader with ${sheet.xp} XP, who has finished <b>${sheet.booksFinished}</b> ${sheet.booksFinished === 1 ? "book" : "books"},
            read <b>${sheet.pages}</b> pages and spent <b>${sheet.hours}</b> hours with a book in hand.</p><p style="margin-top:2em">${sheet.date}</p></div></body>`);
        w.document.close();
        w.focus();
        w.print();
    }

    return (
        <dialog ref={ref} className="modal" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label="Reading certificate">
            <div className="modal-body certificate">
                {error && <p className="reader-error" role="alert">{error}</p>}
                {sheet && (
                    <>
                        <p className="tag">READBACK AI</p>
                        <h2>Certificate of Reading Achievement</h2>
                        <p>awarded to</p>
                        <h3>{sheet.name}</h3>
                        <p>Level {sheet.level} reader, {sheet.xp} XP. Finished <b>{sheet.booksFinished}</b> {sheet.booksFinished === 1 ? "book" : "books"}, read <b>{sheet.pages}</b> pages and spent <b>{sheet.hours}</b> hours reading.</p>
                        <p><small>{sheet.date}</small></p>
                    </>
                )}
                <div className="row">
                    {sheet && <button onClick={print}>Print</button>}
                    <button className="ghost" onClick={() => ref.current.close()}>Close</button>
                </div>
            </div>
        </dialog>
    );
}

const blank = { kind: "badge", title: "", description: "", xp: 0, coins: 0, effect: "", repeatable: false, active: true };

function Manage({ rewards, onChange, fail }) {
    const [form, setForm] = useState(blank);
    const [editing, setEditing] = useState(null);
    const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

    async function save(e) {
        e.preventDefault();
        const body = { ...form, xp: Number(form.xp) || 0, coins: Number(form.coins) || 0 };
        try {
            onChange(editing ? await api("PATCH", `/admin/shop/${editing}`, body) : await api("POST", "/admin/shop", body));
            setForm(blank);
            setEditing(null);
        } catch (err) { fail(err.message); }
    }
    const edit = (r) => { setEditing(r.id); setForm({ kind: r.kind, title: r.title, description: r.description, xp: r.xp, coins: r.coins, effect: r.effect, repeatable: r.repeatable, active: r.active }); };
    const remove = async (r) => {
        if (!confirm(`Remove "${r.title}"? Readers who already unlocked it keep it.`)) return;
        try { onChange(await api("DELETE", `/admin/shop/${r.id}`)); } catch (err) { fail(err.message); }
    };

    return (
        <section className="paper manage" aria-label="Manage rewards">
            <h3>Owner tools: manage rewards</h3>
            <form onSubmit={save}>
                <div className="row">
                    <label>Kind<select value={form.kind} onChange={set("kind")}>{GROUPS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
                    <label>Title<input required maxLength="80" value={form.title} onChange={set("title")} /></label>
                    <label>XP needed<input type="number" min="0" value={form.xp} onChange={set("xp")} /></label>
                    <label>Coin price<input type="number" min="0" value={form.coins} onChange={set("coins")} /></label>
                </div>
                <label>Description<input maxLength="300" value={form.description} onChange={set("description")} /></label>
                <label>What it does ({HINTS[form.kind]})<input maxLength="120" value={form.effect} onChange={set("effect")} /></label>
                <div className="row">
                    <label className="inline"><input type="checkbox" checked={form.repeatable} onChange={set("repeatable")} /> Can be bought again</label>
                    <label className="inline"><input type="checkbox" checked={form.active} onChange={set("active")} /> Offered</label>
                    <button>{editing ? "Save changes" : "Add reward"}</button>
                    {editing && <button type="button" className="ghost" onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button>}
                </div>
            </form>
            <ul className="docs">
                {rewards.map((r) => (
                    <li key={r.id}>
                        <strong>{r.title}</strong> <small>{r.kind}, {r.xp ? `${r.xp} XP` : "no XP route"}, {r.coins ? `${r.coins} coins` : "no coin price"}{r.active ? "" : ", hidden"}</small>
                        <div className="row"><button className="ghost" onClick={() => edit(r)}>Edit</button><button className="ghost" onClick={() => remove(r)}>Remove</button></div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

export default function Rewards() {
    const { game: stateGame, merge, account } = useStore();
    const [shop, setShop] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(0);
    const [cert, setCert] = useState(false);

    useEffect(() => { api("GET", "/shop").then(setShop).catch((e) => setError(e.message)); }, []);

    // Every change returns the whole shop, and the app's state when it changed what you have.
    const apply = (reply) => {
        const { state, ...rest } = reply;
        setShop(rest);
        if (state) merge(state);
        setError("");
    };
    async function act(id, path, body) {
        setBusy(id);
        try { apply(await api("POST", `/shop/${id}/${path}`, body)); } catch (e) { setError(e.message); }
        setBusy(0);
    }

    if (!shop) return <p>{error || "Opening Rewards…"}</p>;
    const g = shop.game ?? stateGame;
    const span = g.nextLevelAt - g.levelStart;
    const into = g.xp - g.levelStart;

    return (
        <>
            <h1>Rewards</h1>
            <p className="lede">Reading earns XP and coins. XP only ever grows and unlocks rewards when you reach their level of XP. Coins are spent when you buy.</p>

            <section className="paper level-card" aria-label="Your level">
                <div className="level-badge" aria-hidden="true">{g.level}</div>
                <div className="level-body">
                    <h3>Level {g.level}</h3>
                    <progress value={into} max={span} aria-label={`${into} of ${span} XP towards level ${g.level + 1}`} />
                    <small>{g.xp} XP in all. {g.nextLevelAt - g.xp} to level {g.level + 1}.</small>
                    {shop.next && <p><small>Next reward: <b>{shop.next.title}</b> at {shop.next.xp} XP ({shop.next.xp - g.xp} to go).</small></p>}
                </div>
                <div className="coins"><b>{g.coins}</b><span>coins</span></div>
            </section>

            <section className="paper" aria-label="How to earn">
                <h3>How to earn</h3>
                <p><small>2 XP for every minute on the reading timer and 1 coin for every 5 minutes. Finishing a book: 100 XP and 25 coins. Meeting your daily goal: 30 XP and 10 coins; your monthly goal: 150 XP and 50 coins. Streaks of 3, 7, 14, 30 days and more pay bonuses. Big milestones: every 100 pages read pays 1000 XP, every 5 chapters heard in The Listening Room pays 1000 XP, and every 10 questions asked pays 999 XP. Only the timer counts for reading, so time can't be typed in.</small></p>
                <p><small>Perks: reaching 2000 XP adds 5 books to your free plan{account.perks.extraBooks ? " (you have it)" : ""}. Your first 7-day streak pays a bonus and adds 2 PDFs to each AI Reader tab{account.perks.extraAi ? " (you have it)" : ""}.</small></p>
                {shop.events.length > 0 && (
                    <ul className="events">{shop.events.map((e, i) => <li key={i}><span>{e.label}</span><b>+{e.xp} XP{e.coins ? `, +${e.coins} coins` : ""}</b></li>)}</ul>
                )}
            </section>

            {error && <p className="reader-error" role="alert">{error}</p>}

            {GROUPS.map(([kind, name, icon]) => {
                const list = shop.rewards.filter((r) => r.kind === kind);
                if (!list.length) return null;
                return (
                    <section key={kind} className="reward-group" aria-label={name}>
                        <h2>{icon} {name}</h2>
                        <div className="reward-grid">
                            {list.map((r) => (
                                <article key={r.id} className={`paper reward-card${r.owned ? " owned" : ""}`}>
                                    <h3>{r.title}</h3>
                                    <p>{r.description}</p>
                                    <p className="cost">
                                        {r.xp > 0 && !r.repeatable && <span className={g.xp >= r.xp ? "ok" : ""}>{r.xp} XP</span>}
                                        {r.coins > 0 && <span className={g.coins >= r.coins ? "ok" : ""}>{r.coins} coins</span>}
                                    </p>
                                    <div className="row">
                                        {r.canXp && <button disabled={busy === r.id} onClick={() => act(r.id, "redeem", { method: "xp" })}>Unlock with XP</button>}
                                        {r.canCoins && <button className={r.canXp ? "ghost" : ""} disabled={busy === r.id} onClick={() => act(r.id, "redeem", { method: "coins" })}>{r.owned ? "Buy again" : `Buy with ${r.coins} coins`}</button>}
                                        {!r.owned && !r.canXp && !r.canCoins && <button disabled>Locked</button>}
                                        {r.owned && r.equippable && (r.equipped
                                            ? <button className="ghost" disabled={busy === r.id} onClick={() => act(r.id, "equip", { off: true })}>Take off</button>
                                            : <button disabled={busy === r.id} onClick={() => act(r.id, "equip", {})}>Use it</button>)}
                                        {r.owned && r.kind === "certificate" && <button onClick={() => setCert(true)}>View certificate</button>}
                                    </div>
                                    <small>{r.owned ? (r.equipped ? "Unlocked, in use" : `Unlocked${r.times > 1 ? ` ${r.times} times` : ""}`) : "Locked"}</small>
                                </article>
                            ))}
                        </div>
                    </section>
                );
            })}

            <section className="paper" aria-label="Unlocked rewards">
                <h3>Redemption history</h3>
                {shop.history.length === 0 ? <p>Nothing unlocked yet.</p> : (
                    <ul className="events">{shop.history.map((h) => <li key={h.id}><span>{h.title}</span><b>{h.method === "xp" ? "unlocked with XP" : `${h.spentCoins} coins`}, {day(h.at)}</b></li>)}</ul>
                )}
            </section>

            {shop.admin && <AdminLoader onChange={apply} fail={setError} />}
            {cert && <Certificate onClose={() => setCert(false)} />}
            <p><Link to="/pricing">Premium plans</Link></p>
        </>
    );
}

// The owner's list includes hidden rewards, so it is fetched on its own.
function AdminLoader({ onChange, fail }) {
    const [rewards, setRewards] = useState(null);
    const load = () => api("GET", "/admin/shop").then((s) => setRewards(s.rewards));
    useEffect(() => { load(); }, []);
    if (!rewards) return null;
    return <Manage rewards={rewards} fail={fail} onChange={(reply) => { onChange(reply); load(); }} />;
}
