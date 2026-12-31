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
  { id: "collection", name: "Collection", about: "Organizes your game collection, in Portuguese" },
  { id: "smartgit-clone", name: "SmartGit Clone", about: "Git client" },
];
const SELF = { id: "app-launcher", name: "App Launcher", about: "This app" };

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

/** Starts a program that goes on without this one. */
export async function start(path, args = []) {
  const child = spawn(path, args, { detached: true, stdio: "ignore" });
  await new Promise((done, fail) => child.once("spawn", done).once("error", fail));
  child.unref();
}

/**
 * `dir` holds the shared settings and, on Linux, the apps; `programs` is where Windows installers put them.
 * `self` is this launcher: its version and, in an installed copy, its path and `restart(path, args)`, which quits after starting a program.
 */
export function backend({ dir, programs, self, github = "https://github.com", onProgress = () => {} }) {
  const file = join(dir, "shared.json");
  const installing = new Set();
  const all = self ? [...APPS, SELF] : APPS;
  const setup = (id) => join(dir, `${id}-setup.exe`);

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
    const app = all.find((a) => a.id === id);
    if (!app) throw new Error(`Unknown app: ${id}`);
    return app;
  };
  const defaultPath = ({ id, name }) => (WIN ? join(programs, id, `${name}.exe`) : join(dir, "apps", `${id}.AppImage`));

  /** Where an app is and its version (null when unknown), or null when it's not installed. */
  function installed(app) {
    if (app === SELF) return { version: self.version, path: self.path };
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
    // Collection 1.0.7 and older is collection.exe.
    if (stdout.toLowerCase().includes(name.toLowerCase())) throw new Error(`Close ${name} first`);
  }

  // A first start creates the file, which turns on sharing in the apps.
  mkdirSync(dir, { recursive: true });
  if (!existsSync(file)) save({});
  try {
    rmSync(setup(SELF.id), { force: true });
  } catch {
    // Still in use when it has just updated this app; the next start removes it.
  }

  return {
    apps: () => all.map((app) => ({ id: app.id, name: app.name, about: app.about, self: app === SELF, fixed: app === SELF && !self.restart, installed: installed(app) })),
    latest: async ({ id }) => (await latest(appOf(id)))?.version ?? null,

    /** Installs or updates an app to its newest release. The launcher itself restarts at the end. */
    async install({ id }) {
      const app = appOf(id);
      if (app === SELF && !self.restart) throw new Error("Only the installed launcher can update itself");
      if (installing.has(id)) throw new Error(`${app.name} is already being installed`);
      // Restarting would cut another install short.
      if (installing.has(SELF.id) || (app === SELF && installing.size)) throw new Error("Wait for the other installation to finish");
      installing.add(id);
      const path = installed(app)?.path ?? defaultPath(app);
      let part = WIN ? setup(id) : `${path}.part`;
      try {
        if (app !== SELF) await checkClosed(app);
        const release = await latest(app);
        if (!release) throw new Error(`${app.name} has no release for this system yet`);
        mkdirSync(dirname(part), { recursive: true });
        await download(release, part, id);
        if (WIN && app === SELF) {
          // The installer waits for this app to close, and opens the new version.
          await self.restart(part, ["--updated", "/S", "--force-run"]);
          part = null;
          return;
        }
        if (WIN) {
          await checkClosed(app);
          await run(part, ["/S"]);
          if (!existsSync(path)) throw new Error(`The installer finished, but ${path} is missing`);
        } else {
          chmodSync(part, 0o755);
          renameSync(part, path);
        }
        if (app === SELF) return await self.restart(path, []);
        save({ apps: { [id]: { installed: { version: release.version, path } } } });
      } finally {
        if (part) rmSync(part, { force: true });
        installing.delete(id);
      }
    },

    async open({ id }) {
      const app = appOf(id);
      const path = installed(app)?.path;
      if (!path) throw new Error(`${app.name} is not installed`);
      await start(path);
    },

    settings: read,
    save_settings: ({ changes }) => save(changes),
  };
}
