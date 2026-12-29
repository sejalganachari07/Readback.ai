// Accounts with a password, and a cookie that keeps you signed in.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import express from "express";
import { setUpLibrary, transaction } from "./db.js";
import { check, text } from "./http.js";

const hashWith = promisify(scrypt);
const DAYS = 30;
const MAX_TRIES = 8;
const LOCK_MS = 15 * 60_000;

const hashPassword = async (password, salt = randomBytes(16)) =>
    `${salt.toString("hex")}:${(await hashWith(password, salt, 64)).toString("hex")}`;

async function matches(password, stored) {
    const [salt, hash] = stored.split(":");
    const again = (await hashPassword(password, Buffer.from(salt, "hex"))).split(":")[1];
    return timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(again, "hex"));
}

// Only a fingerprint of the cookie is stored, so a copied database can't be used to sign in.
const fingerprint = (token) => createHash("sha256").update(token).digest("hex");
const readToken = (req) => /(?:^|;\s*)session=([a-f0-9]{64})/.exec(req.headers.cookie ?? "")?.[1];

export function createAuth(db, clock = Date.now) {
    const router = express.Router();
    const failures = new Map();

    // Lax (not Strict) so the cookie still comes along when the site is opened from a link or a bookmark.
    const keep = (req, res, token) =>
        res.cookie("session", token, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: DAYS * 86400_000, path: "/" });

    const start = (req, res, user) => {
        const token = randomBytes(32).toString("hex");
        const now = clock();
        db.prepare("DELETE FROM sessions WHERE expires < ?").run(now);
        db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(fingerprint(token), user.id, now + DAYS * 86400_000);
        keep(req, res, token);
        res.json({ name: user.name });
    };

    const credentials = (body) => {
        const name = text(body?.name, "name", 40);
        const password = body?.password;
        check(typeof password === "string" && password.length >= 8 && password.length <= 200, "password must be at least 8 characters");
        return { name, password };
    };

    router.post("/register", async (req, res) => {
        const { name, password } = credentials(req.body);
        const hash = await hashPassword(password);
        const user = transaction(db, () => {
            check(!db.prepare("SELECT 1 FROM users WHERE name = ?").get(name), "That name is taken", 409);
            const id = Number(db.prepare("INSERT INTO users (name, password) VALUES (?,?)").run(name, hash).lastInsertRowid);
            setUpLibrary(db, id);
            return { id, name };
        });
        start(req, res, user);
    });

    router.post("/login", async (req, res) => {
        const { name, password } = credentials(req.body);
        const key = name.toLowerCase();
        const seen = failures.get(key);
        check(!(seen?.count >= MAX_TRIES && Date.now() - seen.at < LOCK_MS), "Too many tries. Wait 15 minutes and try again.", 429);
        // Names are unique ignoring case, so "Sejal" and "sejal" are the same reader.
        const user = db.prepare("SELECT * FROM users WHERE name = ? COLLATE NOCASE").get(name);
        if (!user || !(await matches(password, user.password))) {
            const count = seen && Date.now() - seen.at < LOCK_MS ? seen.count + 1 : 1;
            failures.set(key, { count, at: Date.now() });
            check(false, "Wrong name or password", 401);
        }
        failures.delete(key);
        start(req, res, user);
    });

    // Lets the page tell "signed out" from "server unreachable" without any side effects.
    router.get("/session", (req, res) => {
        const token = readToken(req);
        const row = token && db.prepare("SELECT users.name, sessions.expires FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?")
            .get(fingerprint(token), clock());
        res.json(row ? { signedIn: true, name: row.name, expires: row.expires } : { signedIn: false });
    });

    router.post("/logout", (req, res) => {
        const token = readToken(req);
        if (token) db.prepare("DELETE FROM sessions WHERE token = ?").run(fingerprint(token));
        res.clearCookie("session", { path: "/" }).json({});
    });

    // A session lasts 30 days from the last visit: it is renewed (and the cookie re-sent) once a day while you use the site.
    const requireUser = (req, res, next) => {
        const token = readToken(req);
        const now = clock();
        const user = token && db.prepare(`SELECT users.id, users.name, sessions.expires FROM sessions JOIN users ON users.id = sessions.user_id
                                          WHERE token = ? AND expires > ?`).get(fingerprint(token), now);
        check(user, "Your session ended. Please sign in again. Your books and progress are safe.", 401);
        if (user.expires - now < (DAYS - 1) * 86400_000) {
            db.prepare("UPDATE sessions SET expires = ? WHERE token = ?").run(now + DAYS * 86400_000, fingerprint(token));
            keep(req, res, token);
        }
        req.user = { id: user.id, name: user.name };
        next();
    };

    return { router, requireUser };
}
