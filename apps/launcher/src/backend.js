// What the page can ask of the computer: the apps' versions, installing and opening them, and the shared settings.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const WIN = process.platform === "win32";
const run = promisify(execFile);

export const APPS = [
  { id: "obsidian-clone", name: "Obsidian Clone", about: "Markdown notes and books" },
  { id: "habit-rpg", name: "Habit RPG", about: "Habit tracker and to-do list with RPG progression" },
  { id: "mochi-clone", name: "Mochi Clone", about: "Flashcards with spaced repetition" },
];

const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** `over` on top of `base`, key by key. */
export function merge(base, over) {
  if (!isObject(base) || !isObject(over)) return over;
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = merge(out[key], value);
  return out;
}

/** The version, installer and hash in an electron-builder update file (latest*.yml), found at `url`. */
export function parseUpdate(text, url) {
  const get = (key) => new RegExp(`^${key}: *['"]?([^'"\\s]+)`, "m").exec(text)?.[1];
  const [version, path, sha512] = ["version", "path", "sha512"].map(get);
  if (!version || !path || !sha512) throw new Error("The release's update file can't be read");
  return { version, url: new URL(path, url).href, sha512 };
}

/** `dir` holds the shared settings and, on Linux, the apps; `programs` is where Windows installers put them. */
export function backend({ dir, programs, github = "https://github.com", onProgress = () => {} }) {
  const file = join(dir, "shared.json");
  const installing = new Set();

  function read() {
    let shared;
    try {
      shared = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return {};
    }
    if (!isObject(shared)) throw new Error(`The settings file is damaged. Fix or delete it: ${file}`);
    return shared;
  }

  function save(changes) {
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(merge(read(), changes), null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  }

  const appOf = (id) => {
    const app = APPS.find((a) => a.id === id);
    if (!app) throw new Error(`Unknown app: ${id}`);
    return app;
  };
  const defaultPath = ({ id, name }) => (WIN ? join(programs, id, `${name}.exe`) : join(dir, "apps", `${id}.AppImage`));

  /** Where an app is and its version (null when unknown), or null when it's not installed. */
  function installed(app) {
    const known = read().apps?.[app.id]?.installed;
    if (known?.path && existsSync(known.path)) return known;
    const path = defaultPath(app);
    return existsSync(path) ? { version: null, path } : null;
  }

  /** The newest release for this system, or null when there is none. */
  async function latest({ id }) {
    const url = `${github}/Gharantes/app-launcher/releases/download/${id}-latest/${WIN ? "latest.yml" : "latest-linux.yml"}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return parseUpdate(await res.text(), url);
  }

  /** Downloads a release's installer to `to`, checking its hash. */
  async function download(release, to, id) {
    const res = await fetch(release.url);
    if (!res.ok) throw new Error(`The download failed: GitHub answered ${res.status}`);
    const total = Number(res.headers.get("content-length"));
    const hash = createHash("sha512");
    let done = 0;
    await pipeline(
      Readable.fromWeb(res.body),
      async function* (chunks) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          done += chunk.length;
          if (total) onProgress(id, done / total);
          yield chunk;
        }
      },
      createWriteStream(to),
    );
    if (hash.digest("base64") !== release.sha512) throw new Error("The download is damaged. Try again.");
  }

  /** The Windows installer would close the app, losing unsaved work. */
  async function checkClosed({ name }) {
    if (!WIN) return;
    const { stdout } = await run("tasklist", ["/FI", `IMAGENAME eq ${name}.exe`, "/NH"], { windowsHide: true });
    if (stdout.includes(name)) throw new Error(`Close ${name} first`);
  }

  // A first start creates the file, which turns on sharing in the apps.
  mkdirSync(dir, { recursive: true });
  if (!existsSync(file)) save({});

  return {
    apps: () => APPS.map((app) => ({ id: app.id, name: app.name, about: app.about, installed: installed(app) })),
    latest: async ({ id }) => (await latest(appOf(id)))?.version ?? null,

    /** Installs or updates an app to its newest release. */
    async install({ id }) {
      const app = appOf(id);
      if (installing.has(id)) throw new Error(`${app.name} is already being installed`);
      installing.add(id);
      const path = installed(app)?.path ?? defaultPath(app);
      const part = WIN ? join(dir, `${id}-setup.exe`) : `${path}.part`;
      try {
        await checkClosed(app);
        const release = await latest(app);
        if (!release) throw new Error(`${app.name} has no release for this system yet`);
        mkdirSync(dirname(part), { recursive: true });
        await download(release, part, id);
        if (WIN) {
          await checkClosed(app);
          await run(part, ["/S"]);
          if (!existsSync(path)) throw new Error(`The installer finished, but ${path} is missing`);
        } else {
          chmodSync(part, 0o755);
          renameSync(part, path);
        }
        save({ apps: { [id]: { installed: { version: release.version, path } } } });
      } finally {
        rmSync(part, { force: true });
        installing.delete(id);
      }
    },

    async open({ id }) {
      const app = appOf(id);
      const path = installed(app)?.path;
      if (!path) throw new Error(`${app.name} is not installed`);
      const child = spawn(path, [], { detached: true, stdio: "ignore" });
      await new Promise((done, fail) => child.once("spawn", done).once("error", fail));
      child.unref();
    },

    settings: read,
    save_settings: ({ changes }) => save(changes),
  };
}
