// Runs the app with hot reload of the page; restart it after changing electron/. Usage: pnpm app
import { spawn } from "node:child_process";
import electron from "electron";
import { createServer } from "vite";

const server = await createServer();
await server.listen();
const env = { ...process.env, DEV_URL: "http://localhost:1420/" };
spawn(electron, ["."], { stdio: "inherit", env }).on("exit", (code) => process.exit(code ?? 0));
