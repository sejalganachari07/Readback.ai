import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { openDb } from "./db.js";

// Holds SARVAM_API_KEY. The project root is the usual place; src/.env works too.
for (const path of ["../.env", "../src/.env"]) {
    const env = fileURLToPath(new URL(path, import.meta.url));
    if (existsSync(env)) process.loadEnvFile(env);
}

const file = process.env.DB_FILE || fileURLToPath(new URL("./data/readback.db", import.meta.url));
const port = Number(process.env.PORT) || 3001;
// Local only by default. On Render (it sets RENDER=true) listen on every address so Render can reach the server.
const host = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");

// Accounts live in this one file. On a host whose disk is wiped on every deploy or restart, everyone would
// have to register again, so say so loudly when a hosted server isn't pointed at a mounted disk.
if (process.env.RENDER && !(process.env.DB_FILE || "").startsWith("/var/data")) {
    console.warn("WARNING: DB_FILE is not on a persistent disk. Accounts and books will be lost on the next deploy or restart. Mount a disk and set DB_FILE=/var/data/readback.db.");
}
console.log(`Database: ${file}`);

createApp(openDb(file)).listen(port, host, (error) => {
    if (error) throw error;
    console.log(`READBACK AI server on http://${host}:${port}`);
});
