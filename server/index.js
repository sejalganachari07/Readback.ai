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

createApp(openDb(file)).listen(port, host, (error) => {
    if (error) throw error;
    console.log(`READBACK AI server on http://${host}:${port}`);
});
