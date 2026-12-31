// Checks of finding, downloading and removing ComfyUI's models.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { familyOf } from "../../../shared/images/profiles.ts";
import { backend } from "../src/backend.js";
import { findComfy, parseModel } from "../src/models.js";
import { BASES, fileName, isInstalled } from "../src/page/models.ts";

/** A ComfyUI with one model, and its start script. */
function comfy(t) {
  const dir = mkdtempSync(join(tmpdir(), "app-launcher-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const checkpoints = join(dir, "ComfyUI", "models", "checkpoints");
  mkdirSync(checkpoints, { recursive: true });
  writeFileSync(join(dir, "ComfyUI", "main.py"), "");
  writeFileSync(join(checkpoints, "old.safetensors"), "old");
  writeFileSync(join(checkpoints, "put_checkpoints_here"), "");
  const script = join(dir, "start.bat");
  writeFileSync(script, "");
  return { dir, checkpoints, script };
}

const sha256 = (text) => createHash("sha256").update(text).digest("hex").toUpperCase();
const file = (over) => ({ name: "v6.safetensors", type: "Model", sizeKB: 1, primary: true, metadata: { format: "SafeTensor" }, hashes: { SHA256: sha256("new") }, virusScanResult: "Success", downloadUrl: "", ...over });
const version = (over) => ({ id: 10, name: "V6", baseModel: "Pony", availability: "Public", images: [], files: [file()], ...over });
const item = (over) => ({ id: 1, name: "Some model", type: "Checkpoint", nsfw: false, modelVersions: [version()], ...over });

test("ComfyUI is found from its start script", (t) => {
  const { dir, script } = comfy(t);
  const root = join(dir, "ComfyUI");
  const elsewhere = join(dir, "scripts");
  mkdirSync(elsewhere);
  const other = join(elsewhere, "run.bat");
  assert.equal(findComfy(script), root);
  for (const line of [`cd /d ${root}`, `@cd /d "${root}" && python main.py`, 'cd "%~dp0../ComfyUI"']) {
    writeFileSync(other, `@echo off\r\n${line}\r\npause\r\n`);
    assert.equal(findComfy(other), root, line);
  }
  writeFileSync(other, "echo hi");
  assert.equal(findComfy(other), null);
  assert.equal(findComfy(join(dir, "missing.bat")), null);
  assert.equal(findComfy(undefined), null);
});

test("only checkpoints that the apps can use are offered", () => {
  assert.equal(parseModel(item()).versionId, 10);
  assert.equal(parseModel(item({ nsfw: true })), null);
  assert.equal(parseModel(item({ type: "LORA" })), null);
  for (const bad of [{ metadata: { format: "PickleTensor" } }, { name: "x-inpainting.safetensors" }, { type: "VAE" }, { hashes: {} }, { virusScanResult: "Danger" }]) {
    assert.equal(parseModel(item({ modelVersions: [version({ files: [file(bad)] })] })), null, JSON.stringify(bad));
  }
  assert.equal(parseModel(item({ modelVersions: [version({ baseModel: "Flux.1 D" }), version({ id: 11 })] })).versionId, 11);
  assert.equal(parseModel(item({ modelVersions: [version({ availability: "EarlyAccess" })] })), null);
  const images = [{ type: "image", nsfwLevel: 8, url: "a" }, { type: "video", nsfwLevel: 1, url: "b" }, { type: "image", nsfwLevel: 1, url: "https://i/original=true/c.jpeg" }];
  assert.equal(parseModel(item({ modelVersions: [version({ images })] })).image, "https://i/width=450/c.jpeg");
});

test("a file's name leads the apps to the model's family", () => {
  const names = ["Pony Diffusion V6 XL", "Anything XL", "DreamShaper", "Nova Anime XL", "Animagine XL V3.1", "Illustrious x Pony", "Pony Realism 🔮", "a/b: c?", "万象熔炉 | Anything", "x".repeat(300), "XL"];
  for (const name of names) {
    for (const [base, { family }] of Object.entries(BASES)) {
      const result = fileName({ name, version: "v1.0", base });
      assert.ok(familyOf(result) === family || (family === "sdxl" && familyOf(result) === "animagine"), `${name}, ${base}: ${result}`);
      assert.doesNotMatch(result, /^[ .]|[<>:"/\\|?*]/);
    }
  }
  assert.equal(fileName({ name: "Pony Diffusion V6 XL", version: "V6", base: "Pony" }), "Pony Diffusion V6 XL V6");
  const model = { ...parseModel(item()), name: "DreamShaper", version: "8", base: "SD 1.5", file: "DreamShaper8_pruned.safetensors" };
  assert.ok(isInstalled(model, [{ path: "checkpoints\\DreamShaper_8_pruned.safetensors", size: 1 }]));
  assert.ok(isInstalled(model, [{ path: `checkpoints/${fileName(model)}.safetensors`, size: 1 }]));
  assert.ok(isInstalled(model, [{ path: "checkpoints/renamed.safetensors", size: 1, info: model }]));
  assert.ok(!isInstalled(model, [{ path: "checkpoints/other.safetensors", size: 1 }]));
});

test("models are searched, installed, cancelled and uninstalled", async (t) => {
  const { dir, checkpoints, script } = comfy(t);
  let change = {};
  let byHash = null;
  let answer = (res) => res.end("new");
  const keys = [];
  let asked;
  const lookups = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, civitai);
    if (url.pathname.startsWith("/api/download/")) {
      keys.push(req.headers.authorization);
      return answer(res);
    }
    const found = item({ modelVersions: [version({ files: [file({ downloadUrl: `${civitai}/api/download/models/10`, ...change })] })] });
    if (url.pathname === "/api/v1/models/1") return res.end(JSON.stringify(found));
    if (url.pathname.startsWith("/api/v1/model-versions/by-hash/")) {
      lookups.push(url.pathname.split("/").at(-1));
      return byHash ? res.end(JSON.stringify(byHash)) : res.writeHead(404).end();
    }
    asked = url.searchParams;
    res.end(JSON.stringify({ items: [found, item({ nsfw: true })], metadata: { nextCursor: "5" } }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const civitai = `http://127.0.0.1:${server.address().port}`;
  const trashed = [];
  let onProgress = () => {};
  const trash = async (path) => {
    trashed.push(path);
    rmSync(path);
  };
  const b = backend({ dir, civitai, trash, onProgress: (...args) => onProgress(...args) });
  assert.throws(() => b.models(), /Settings/);
  b.save_settings({ changes: { apps: { "habit-rpg": { launcher: script } } } });

  const old = join("checkpoints", "old.safetensors");
  assert.deepEqual(b.models().files, [{ path: old, size: 3, info: undefined }]);
  assert.ok(b.models().free > 0);

  const { models, cursor } = await b.search_models({ query: "some", base: "Pony", cursor: "2" });
  assert.deepEqual([models.map((m) => m.id), cursor], [[1], "5"]);
  assert.deepEqual([asked.get("query"), asked.getAll("baseModels"), asked.get("cursor")], ["some", ["Pony"], "2"]);

  const install = (name = "Some Pony") => b.install_model({ id: 1, versionId: 10, name });
  const before = readdirSync(checkpoints);
  const refused = async (pattern, name) => {
    await assert.rejects(install(name), pattern);
    assert.deepEqual(readdirSync(checkpoints), before);
  };
  await refused(/Bad file name/, "../evil");
  await refused(/Bad file name/, "a\\b");
  await refused(/already installed/, "old");
  assert.equal(readFileSync(join(checkpoints, "old.safetensors"), "utf8"), "old");
  change = { sizeKB: 1e15 };
  await refused(/free space/);
  change = { downloadUrl: "https://example.com/x" };
  await refused(/unexpected/);
  change = {};
  answer = (res) => res.end("bad");
  await refused(/damaged/);
  answer = (res) => res.writeHead(401).end();
  await refused(/account/);
  assert.equal(keys.at(-1), undefined);
  b.save_settings({ changes: { civitai: { apiKey: "secret" } } });
  await refused(/didn't let your API key/);
  assert.equal(keys.at(-1), "Bearer secret");
  answer = (res) => res.writeHead(200, { "content-type": "text/html" }).end("<p>Sign in");
  await refused(/API key/);

  answer = (res) => res.writeHead(200, { "content-length": 100 }).write("n");
  onProgress = (key) => {
    assert.equal(key, "model-1");
    b.models(); // keeps the unfinished file of a running download
    assert.ok(existsSync(join(checkpoints, "1.launcher-part")));
    b.cancel_model({ id: 1 });
  };
  assert.equal(await install(), false);
  assert.deepEqual(readdirSync(checkpoints), before);

  // The files are on another server, which must not get the key.
  const files = createServer((req, res) => {
    keys.push(req.headers.authorization);
    res.end("new");
  });
  await new Promise((done) => files.listen(0, "127.0.0.1", done));
  t.after(() => files.close());
  answer = (res) => res.writeHead(307, { location: `http://127.0.0.1:${files.address().port}/` }).end();
  onProgress = () => {};
  assert.equal(await install(), true);
  assert.equal(readFileSync(join(checkpoints, "Some Pony.safetensors"), "utf8"), "new");
  assert.deepEqual(keys.slice(-2), ["Bearer secret", undefined]);

  // A download is already known; other files are looked up once, by their hash, and again after a restart when Civitai lacked them.
  const infoOf = (of, path) => of.models().files.find((f) => f.path === path).info;
  assert.deepEqual(infoOf(b, join("checkpoints", "Some Pony.safetensors")), { id: 1, versionId: 10, name: "Some model", version: "V6", base: "Pony", image: null });
  await Promise.all([b.identify_model({ path: old }), b.identify_model({ path: old })]);
  assert.deepEqual([infoOf(b, old), lookups], [null, [sha256("old").toLowerCase()]]);
  await assert.rejects(b.identify_model({ path: join("..", "main.py") }), /Not an installed/);
  byHash = { id: 20, modelId: 2, name: "8", baseModel: "SD 1.5", model: { name: "Old one" }, images: [] };
  const restarted = backend({ dir, civitai });
  assert.equal(infoOf(restarted, old), undefined);
  await restarted.identify_model({ path: old });
  assert.deepEqual(infoOf(restarted, old), { id: 2, versionId: 20, name: "Old one", version: "8", base: "SD 1.5", image: null });
  writeFileSync(join(checkpoints, "old.safetensors"), "changed");
  assert.equal(infoOf(restarted, old), undefined);

  writeFileSync(join(checkpoints, "9.launcher-part"), "");
  b.models();
  assert.ok(!existsSync(join(checkpoints, "9.launcher-part")));

  for (const path of [join("..", "main.py"), "checkpoints", join("checkpoints", "put_checkpoints_here")]) await assert.rejects(b.uninstall_model({ path }), /Not an installed/);
  await b.uninstall_model({ path: old });
  assert.deepEqual(trashed, [join(checkpoints, "old.safetensors")]);
});
