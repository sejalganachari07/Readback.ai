// Plans and subscriptions. No payment provider is built in: prices and checkout links come from the plans config,
// and an admin (ADMIN_USERS) can switch a plan on by hand once a payment has been received.
import express from "express";
import { accountOf, plansConfig } from "./account.js";
import { check, int, text } from "./http.js";

export const adminsOf = (env = process.env) => (env.ADMIN_USERS ?? "").split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
export const isAdmin = (user, admins) => admins.includes(user.name.toLowerCase());

export function billingRoutes(db, send, { clock = Date.now, admins = adminsOf() } = {}) {
    const router = express.Router();
    const planOf = (id) => {
        const plan = plansConfig().plans.find((p) => p.id === id);
        check(plan, "Unknown plan");
        return plan;
    };

    const activate = (userId, plan) => {
        const now = clock();
        const current = db.prepare("SELECT periodEnd FROM subscriptions WHERE user_id = ?").get(userId);
        const from = current && current.periodEnd > now ? current.periodEnd : now; // renewing early adds to what's left
        db.prepare(`INSERT INTO subscriptions (user_id, plan, startedAt, periodEnd, cancelAtPeriodEnd) VALUES (?,?,?,?,0)
                    ON CONFLICT(user_id) DO UPDATE SET plan = excluded.plan, periodEnd = excluded.periodEnd, cancelAtPeriodEnd = 0,
                    startedAt = CASE WHEN subscriptions.periodEnd > ? THEN subscriptions.startedAt ELSE excluded.startedAt END`)
            .run(userId, plan.id, now, from + plan.days * 86400_000, now);
    };

    router.get("/plans", (req, res) => {
        const { free, plans, billingPortalUrl, selfServe } = plansConfig();
        res.json({ free, plans, billingPortalUrl, selfServe, admin: isAdmin(req.user, admins), account: accountOf(db, req.user.id, clock()) });
    });

    // Starts (or renews) a plan. With a checkout link the reader is sent there and nothing changes here;
    // without one, only demo mode (selfServe) activates a plan directly.
    router.post("/subscription", (req, res) => {
        const plan = planOf(req.body?.plan);
        if (plan.checkoutUrl) return res.json({ checkoutUrl: plan.checkoutUrl });
        check(plansConfig().selfServe, "Payments aren't switched on yet, so plans can't be bought here. Ask the library owner to activate your plan.", 501);
        activate(req.user.id, plan);
        send(res);
    });

    // Without a billing portal, renewal can be stopped or resumed here; access runs to the end of the paid period.
    router.patch("/subscription", (req, res) => {
        const cancel = req.body?.cancelAtPeriodEnd;
        check(typeof cancel === "boolean", "cancelAtPeriodEnd must be true or false");
        const done = db.prepare("UPDATE subscriptions SET cancelAtPeriodEnd = ? WHERE user_id = ? AND periodEnd > ?").run(cancel ? 1 : 0, req.user.id, clock());
        check(done.changes, "You have no active plan", 404);
        send(res);
    });

    const requireAdmin = (req, res, next) => {
        check(isAdmin(req.user, admins), "Only the library owner can do that", 403);
        next();
    };

    // Owner tool: give a reader a plan for its normal length, or a number of days.
    router.post("/admin/grant", requireAdmin, (req, res) => {
        const target = db.prepare("SELECT id FROM users WHERE name = ? COLLATE NOCASE").get(text(req.body?.name, "name", 40));
        check(target, "No reader with that name", 404);
        if (req.body?.revoke) {
            db.prepare("DELETE FROM subscriptions WHERE user_id = ?").run(target.id);
            return res.json({ account: accountOf(db, target.id, clock()) });
        }
        const plan = planOf(req.body?.plan);
        activate(target.id, req.body?.days === undefined ? plan : { ...plan, days: int(req.body.days, "days", 1, 3650) });
        res.json({ account: accountOf(db, target.id, clock()) });
    });

    return router;
}
