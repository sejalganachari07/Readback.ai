import { useEffect, useState } from "react";
import { api, useStore } from "../store.jsx";
import { Meter } from "../upgrade.jsx";

const when = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
const amount = (p) => (p.price === null || p.price === undefined || p.price === "" ? "Price not set yet" : `${p.currency ? `${p.currency} ` : ""}${p.price}`);
const unlimited = (n, word) => (n === null ? "Unlimited" : `${n} ${word}`);

// Plans, what each one includes, your usage and your subscription. Prices come from the server's plans setup.
export default function Pricing() {
    const { account, merge, user } = useStore();
    const [info, setInfo] = useState(null);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState("");
    const [grant, setGrant] = useState({ name: "", plan: "monthly", days: "" });

    useEffect(() => { api("GET", "/plans").then(setInfo).catch((e) => setMessage(e.message)); }, []);

    async function act(label, task) {
        setBusy(label);
        setMessage("");
        try { await task(); } catch (e) { setMessage(e.message); }
        setBusy("");
    }

    const choose = (plan) => act(plan.id, async () => {
        const reply = await api("POST", "/subscription", { plan: plan.id });
        if (reply.checkoutUrl) { window.open(reply.checkoutUrl, "_blank", "noopener"); return; }
        merge(reply);
        setMessage(`You're on ${plan.name} now. Thank you!`);
    });
    const renewal = (cancelAtPeriodEnd) => act("renewal", async () => merge(await api("PATCH", "/subscription", { cancelAtPeriodEnd })));
    const give = (e) => {
        e.preventDefault();
        act("grant", async () => {
            const body = { name: grant.name, plan: grant.plan, ...(grant.days ? { days: Number(grant.days) } : {}) };
            const r = await api("POST", "/admin/grant", body);
            setMessage(`${grant.name} is now on ${r.account.planName}, until ${when(r.account.periodEnd)}.`);
        });
    };

    if (!info) return <p>{message || "Loading plans…"}</p>;
    const { free, plans, billingPortalUrl, admin } = info;
    const { limits, usage } = account;
    const paid = account.source === "subscription";

    return (
        <>
            <h1>Premium</h1>
            <p className="lede">Reading, your timer, progress, XP and rewards are free for everyone. Premium lifts the limits on books and on the AI Reader.</p>

            <section className="paper status-card" aria-label="Your plan">
                <h3>Your plan: {account.premium ? (paid ? `Premium, ${account.planName}` : "Premium (earned with a reward)") : "Free"}</h3>
                {paid && <p>Active until <b>{when(account.periodEnd)}</b>. {account.cancelAtPeriodEnd ? "It will not renew." : "It renews at the end of the period."}</p>}
                {!paid && account.premiumUntil && <p>Premium access from a reward runs until <b>{when(account.premiumUntil)}</b>.</p>}
                {account.expired && !account.premium && <p>Your last plan has ended. Your books, notes and progress are all still here.</p>}
                <div className="meters">
                    <Meter label="Books of your own" used={usage.books} max={limits.books} note="The four sample books don't count." />
                    <Meter label="Ask your Book" used={usage.ask} max={limits.ask} note={`${usage.queries} questions asked in all, ${usage.queriesMonth} this month`} />
                    <Meter label="The Listening Room" used={usage.listen} max={limits.listen} note={`${usage.listenMinutes} minutes listened in all, ${usage.listenMinutesMonth} this month`} />
                </div>
            </section>

            {message && <p className="note" role="status">{message}</p>}

            <div className="plans">
                {plans.map((p) => (
                    <article key={p.id} className={`paper plan${account.plan === p.id ? " current" : ""}`}>
                        <h3>{p.name}</h3>
                        <p className="price">{amount(p)}{p.price !== null && p.price !== undefined && p.interval ? <small> / {p.interval}</small> : null}</p>
                        <p><small>{p.days} days of Premium{p.checkoutUrl ? ", paid on the checkout page" : ""}</small></p>
                        <button disabled={Boolean(busy)} onClick={() => choose(p)}>
                            {account.plan === p.id ? "Renew" : account.premium && paid ? "Switch to this plan" : "Upgrade"}
                        </button>
                    </article>
                ))}
            </div>

            <section className="paper" aria-label="Free and Premium compared">
                <h3>Free and Premium</h3>
                <table className="compare">
                    <thead><tr><th scope="col">What you get</th><th scope="col">Free</th><th scope="col">Premium</th></tr></thead>
                    <tbody>
                        <tr><th scope="row">Books of your own</th><td>{unlimited(free.books, "books")}</td><td>Unlimited</td></tr>
                        <tr><th scope="row">Ask your Book</th><td>{unlimited(free.ask, "books")}</td><td>Unlimited</td></tr>
                        <tr><th scope="row">The Listening Room (PDFs)</th><td>{unlimited(free.listen, "PDFs")}</td><td>Unlimited</td></tr>
                        <tr><th scope="row">Reading timer, progress, streaks</th><td>Yes</td><td>Yes</td></tr>
                        <tr><th scope="row">XP, coins and Rewards</th><td>Yes</td><td>Yes</td></tr>
                        <tr><th scope="row">Exclusive AI voices</th><td>Unlock with a reward</td><td>All included</td></tr>
                    </tbody>
                </table>
            </section>

            <section className="paper" aria-label="Billing">
                <h3>Billing</h3>
                {billingPortalUrl && <p><a href={billingPortalUrl} target="_blank" rel="noopener noreferrer">Manage billing, invoices and payment method</a></p>}
                {paid ? (
                    <p>
                        {account.cancelAtPeriodEnd ? "Renewal is off." : "Renewal is on."}{" "}
                        <button className="ghost" disabled={busy === "renewal"} onClick={() => renewal(!account.cancelAtPeriodEnd)}>
                            {account.cancelAtPeriodEnd ? "Turn renewal back on" : "Stop renewal"}
                        </button>
                    </p>
                ) : <p>You have no paid plan. There is nothing to manage yet.</p>}
                <small>Premium from rewards is separate: it never renews and costs no money.</small>
            </section>

            {admin && (
                <form className="paper" onSubmit={give}>
                    <h3>Owner tools: give a plan</h3>
                    <p><small>Signed in as {user}. Use this after a payment has been received.</small></p>
                    <div className="row">
                        <label>Reader name<input required value={grant.name} onChange={(e) => setGrant({ ...grant, name: e.target.value })} /></label>
                        <label>Plan
                            <select value={grant.plan} onChange={(e) => setGrant({ ...grant, plan: e.target.value })}>
                                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </label>
                        <label>Days (optional)<input type="number" min="1" max="3650" value={grant.days} onChange={(e) => setGrant({ ...grant, days: e.target.value })} /></label>
                    </div>
                    <button disabled={busy === "grant"}>Give plan</button>
                </form>
            )}
        </>
    );
}
