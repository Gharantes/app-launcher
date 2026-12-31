// Checks of installing apps and of the shared settings. Run with `npm test`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backend, parseUpdate } from "../src/backend.js";
import { changesOf, SECTIONS } from "../src/page/fields.ts";

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "app-launcher-"));
  t.after(() => rmSync(dir, { recursive: true }));
  return dir;
}

test("every app has an icon", (t) => {
  for (const { id } of backend({ dir: tempDir(t), programs: "", self: { version: "1.0.0" } }).apps()) {
    assert.ok(existsSync(join(import.meta.dirname, `../src/page/icons/${id}.png`)), id);
  }
});

test("update files are read, with relative and full addresses", () => {
  const url = "https://github.com/a/b/releases/latest/download/latest.yml";
  const text = (path) => `version: 1.2.3\nfiles:\n  - url: x.exe\n    sha512: other\npath: ${path}\nsha512: abc+/==\nreleaseDate: '2026-01-01'\n`;
  assert.deepEqual(parseUpdate(text("x.exe"), url), { version: "1.2.3", url: "https://github.com/a/b/releases/latest/download/x.exe", sha512: "abc+/==" });
  assert.equal(parseUpdate(text("https://e.com/x.exe"), url).url, "https://e.com/x.exe");
  assert.throws(() => parseUpdate("Not found", url), /can't be read/);
});

test("an app is installed, updated in place, and kept when a download is damaged", { skip: process.platform === "win32" && "runs a real installer there" }, async (t) => {
  const dir = tempDir(t);
  let version = "1.0.0";
  let hash;
  const server = createServer((req, res) => {
    if (!req.url.startsWith("/Gharantes/app-launcher/releases/download/habit-rpg-latest/")) return res.writeHead(404).end();
    if (req.url.endsWith(".yml")) return res.end(`version: ${version}\npath: app.AppImage\nsha512: ${hash ?? createHash("sha512").update(version).digest("base64")}\n`);
    res.end(version);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const b = backend({ dir, github: `http://127.0.0.1:${server.address().port}` });
  const app = () => b.apps().find((a) => a.id === "habit-rpg").installed;

  assert.equal(await b.latest({ id: "obsidian-clone" }), null);
  await assert.rejects(b.install({ id: "obsidian-clone" }), /no release/);
  assert.equal(app(), null);
  await b.install({ id: "habit-rpg" });
  const { path } = app();
  assert.equal(app().version, "1.0.0");
  assert.ok(statSync(path).mode & 0o100);

  version = "1.1.0";
  hash = "wrong";
  await assert.rejects(b.install({ id: "habit-rpg" }), /damaged/);
  assert.equal(readFileSync(path, "utf8"), "1.0.0");
  hash = undefined;
  await b.install({ id: "habit-rpg" });
  assert.deepEqual([readFileSync(path, "utf8"), app().version], ["1.1.0", "1.1.0"]);
  assert.deepEqual(readdirSync(join(dir, "apps")), ["habit-rpg.AppImage"]);

  rmSync(path);
  assert.equal(app(), null);
  await assert.rejects(b.open({ id: "habit-rpg" }), /not installed/);
});

test("the launcher updates itself and restarts, and nothing else installs meanwhile", async (t) => {
  const dir = tempDir(t);
  const server = createServer((req, res) => {
    if (!req.url.startsWith("/Gharantes/app-launcher/releases/download/app-launcher-latest/")) return res.writeHead(404).end();
    res.end(req.url.endsWith(".yml") ? `version: 2.0.0\npath: app\nsha512: ${createHash("sha512").update("new").digest("base64")}\n` : "new");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const path = join(dir, "App Launcher.AppImage");
  writeFileSync(path, "old");
  const started = [];
  const self = { version: "1.0.0", path, restart: async (program, args) => started.push([program, args, readFileSync(program, "utf8")]) };
  const b = backend({ dir, programs: dir, self, github: `http://127.0.0.1:${server.address().port}` });

  assert.deepEqual(b.apps().at(-1).installed, { version: "1.0.0", path });
  assert.equal(await b.latest({ id: "app-launcher" }), "2.0.0");
  const update = b.install({ id: "app-launcher" });
  await assert.rejects(b.install({ id: "habit-rpg" }), /Wait/);
  await update;
  const setup = join(dir, "app-launcher-setup.exe");
  assert.deepEqual(started, [process.platform === "win32" ? [setup, ["--updated", "/S", "--force-run"], "new"] : [path, [], "new"]]);

  // The next start removes the installer, and a copy run from source can't update.
  const source = backend({ dir, programs: dir, self: { version: "1.0.0" } });
  assert.deepEqual([b, source].map((x) => x.apps().at(-1).fixed), [false, true]);
  await assert.rejects(source.install({ id: "app-launcher" }), /Only the installed/);
  assert.ok(!readdirSync(dir).some((name) => name.endsWith(".exe")));
});

test("saving keeps what others wrote, and a damaged file is left alone", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "shared.json");
  const b = backend({ dir });
  assert.deepEqual(b.settings(), {});
  writeFileSync(file, '{"claude":{"key":"k"},"other":1}');
  b.save_settings({ changes: { claude: { via: "api" } } });
  assert.deepEqual(b.settings(), { claude: { key: "k", via: "api" }, other: 1 });
  writeFileSync(file, "{broken");
  assert.throws(() => b.save_settings({ changes: {} }), /damaged/);
  assert.equal(readFileSync(file, "utf8"), "{broken");
});

test("only edited settings are saved, with the whole provider", () => {
  const section = (title) => SECTIONS.find((s) => s.title === title);
  const edit = (saved, title, values) => changesOf(saved, [{ fields: section(title).fields, values }]);
  const [url, , model] = section("Groq").fields.map((f) => f.initial);
  assert.deepEqual(edit({}, "Groq", [url, "", model]), {});
  assert.deepEqual(edit({}, "Groq", [url, "key", model]), { apis: { groq: { baseUrl: url, apiKey: "key", model } } });
  assert.deepEqual(edit({ cloudflare: { accountId: "a", apiToken: "t" } }, "Cloudflare", ["a", ""]), { cloudflare: { apiToken: "" } });
  assert.deepEqual(edit({}, "Claude", ["", ""]), {});
  assert.deepEqual(edit({}, "Habit RPG", [undefined, "", undefined]), {});
  assert.deepEqual(edit({}, "Habit RPG", ["code", "", undefined]), { claude: { via: "code" } });
});
