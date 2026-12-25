// Runs the API (port 3001) and the Vite dev server together.
import { spawn } from "node:child_process";

const run = (args) => spawn(process.execPath, args, { stdio: "inherit" });
const children = [run(["--watch", "server/index.js"]), run(["node_modules/vite/bin/vite.js"])];

const stop = (code = 0) => { children.forEach((c) => c.kill()); process.exit(code); };
children.forEach((c) => c.on("exit", (code) => stop(code ?? 0)));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
