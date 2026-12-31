// ComfyUI's models: the installed ones, and checkpoints to download from Civitai.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { saveChecked } from "./download.js";

/** The kinds of checkpoint that the apps know how to use (shared/images/profiles.ts), as Civitai names them. */
const BASES = ["SD 1.5", "SDXL 1.0", "Pony", "Illustrious", "NoobAI"];
const MODEL_FILE = /\.(safetensors|sft|ckpt|pt|pth|bin|gguf|onnx)$/i;
const PART = ".launcher-part";

/** The ComfyUI folder that a start script runs, or null. */
export function findComfy(script) {
  if (!script || !existsSync(script)) return null;
  const dir = dirname(resolve(script));
  const text = readFileSync(script, "utf8").replace(/%~dp0/gi, () => dir + sep);
  const visited = [...text.matchAll(/^\s*@?(?:cd|pushd)\s+(?:\/d\s+)?"?([^"&\r\n]+)/gim)].map((m) => resolve(dir, m[1].trim()));
  return [...visited, dir, join(dir, "ComfyUI")].find((d) => existsSync(join(d, "main.py")) && existsSync(join(d, "models"))) ?? null;
}

/** A small picture of a version that is fine for everyone, or null. */
const imageOf = (version) => version.images?.find((i) => i.type === "image" && i.nsfwLevel === 1)?.url.replace("/original=true/", "/width=450/") ?? null;

/** What to show and download of a model in Civitai's answer: its newest version that the apps can use, or null. */
export function parseModel(item, bases = BASES, versionId) {
  // Civitai lets some adult models through its own filter.
  if (item.nsfw || item.type !== "Checkpoint") return null;
  for (const v of item.modelVersions ?? []) {
    if (!bases.includes(v.baseModel) || (v.availability ?? "Public") !== "Public" || (versionId && v.id !== versionId)) continue;
    // Other formats can run code, and the apps don't draw with inpainting models or refiners.
    const usable = (v.files ?? []).filter((f) => f.type === "Model" && f.metadata?.format === "SafeTensor" && f.hashes?.SHA256 && f.virusScanResult === "Success" && !/inpaint|refiner/i.test(`${v.name} ${f.name}`));
    const file = usable.find((f) => f.primary) ?? usable[0];
    if (!file) continue;
    return {
      id: item.id,
      versionId: v.id,
      name: item.name,
      version: v.name,
      base: v.baseModel,
      size: Math.round(file.sizeKB * 1024),
      image: imageOf(v),
      file: file.name,
      url: file.downloadUrl,
      sha256: file.hashes.SHA256.toLowerCase(),
    };
  }
  return null;
}

/** `dir` is the launcher's own folder, `settings` reads the shared settings, `trash` moves a file to the Recycle Bin and `installing` has what is being installed. */
export function modelCommands({ dir: own, settings, installing, trash, onProgress, civitai = "https://civitai.com" }) {
  const downloads = new Map(); // what cancels each one, by model id

  // What each installed file is, by its path, as finding out means reading all of it:
  // { size, mtime, sha256, info }. `info` is null for a file that Civitai doesn't have.
  const knownFile = join(own, "models.json");
  let known = {};
  try {
    known = JSON.parse(readFileSync(knownFile, "utf8")) ?? {};
    // Civitai may have it by now.
    for (const entry of Object.values(known)) if (!entry.info) delete entry.info;
  } catch {
    // Missing or damaged: they are looked up again.
  }
  let lookups = Promise.resolve();

  /** What is known of a file, unless it changed since. */
  function recall(dir, path) {
    const { size, mtimeMs } = statSync(join(dir, path));
    const entry = Object.hasOwn(known, path) ? known[path] : undefined;
    return entry?.size === size && entry.mtime === mtimeMs ? entry : { size, mtime: mtimeMs };
  }
  function remember(path, entry) {
    known[path] = entry;
    writeFileSync(knownFile, JSON.stringify(known, null, 2));
  }

  async function lookUp(path) {
    const dir = folder();
    if (!filesIn(dir).some((f) => f.path === path)) throw new Error(`Not an installed model: ${path}`);
    const entry = recall(dir, path);
    if (entry.info !== undefined) return;
    if (!entry.sha256) {
      const hash = createHash("sha256");
      await pipeline(createReadStream(join(dir, path), { highWaterMark: 1 << 20 }), hash);
      entry.sha256 = hash.digest("hex");
      remember(path, entry);
    }
    const v = await ask(`model-versions/by-hash/${entry.sha256}`, { missing: null });
    entry.info = v && { id: v.modelId, versionId: v.id, name: v.model.name, version: v.name, base: v.baseModel, image: imageOf(v) };
    remember(path, entry);
  }

  // shortcut: ignores folders added in extra_model_paths.yaml, read it if models are ever kept elsewhere
  function folder() {
    const comfy = findComfy(settings().apps?.["habit-rpg"]?.launcher);
    if (!comfy) throw new Error("ComfyUI wasn't found. Set its launcher in Settings, under ComfyUI.");
    return join(comfy, "models");
  }

  const filesIn = (dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => !f.isDirectory() && MODEL_FILE.test(f.name))
      .map((f) => join(f.parentPath, f.name))
      .filter((path) => existsSync(path)) // not a broken link
      .map((path) => ({ path: relative(dir, path), size: statSync(path).size }));

  const freeIn = (dir) => {
    const { bavail, bsize } = statfsSync(dir);
    return bavail * bsize;
  };

  /** `missing` is the answer when Civitai has no such thing; without it, that is an error. */
  async function ask(path, { signal, missing } = {}) {
    const timeout = AbortSignal.timeout(30000);
    const res = await fetch(`${civitai}/api/v1/${path}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (res.status === 404 && missing !== undefined) return missing;
    if (!res.ok) throw new Error(`Civitai answered ${res.status}`);
    return res.json();
  }

  return {
    models() {
      const dir = folder();
      const checkpoints = join(dir, "checkpoints");
      // Left by a launcher that was closed while downloading.
      if (!downloads.size && existsSync(checkpoints)) for (const name of readdirSync(checkpoints)) if (name.endsWith(PART)) rmSync(join(checkpoints, name), { force: true });
      return { free: freeIn(dir), files: filesIn(dir).map((f) => ({ ...f, info: recall(dir, f.path).info })) };
    },

    /** Finds out what an installed model is, for `models` to tell. One at a time, as it reads the whole file. */
    identify_model({ path }) {
      const lookup = lookups.then(() => lookUp(path));
      lookups = lookup.catch(() => {});
      return lookup;
    },

    async search_models({ query, base, cursor }) {
      const params = new URLSearchParams({ types: "Checkpoint", nsfw: "false", sort: "Most Downloaded", limit: "40" });
      const bases = base ? [base] : BASES;
      for (const b of bases) params.append("baseModels", b);
      if (query) params.set("query", query);
      if (cursor) params.set("cursor", cursor);
      const { items, metadata } = await ask(`models?${params}`);
      return { models: items.map((item) => parseModel(item, bases)).filter(Boolean), cursor: metadata?.nextCursor ?? null };
    },

    /** Downloads a checkpoint as `<name>.safetensors`. Resolves to false when it was cancelled. */
    async install_model({ id, versionId, name }) {
      const file = `${name}.safetensors`;
      if (basename(file) !== file || /^\.|[<>:"/\\|?*\x00-\x1f]/.test(file)) throw new Error(`Bad file name: ${file}`);
      if (downloads.has(id)) throw new Error("It's already being downloaded");
      if (installing.has("app-launcher")) throw new Error("Wait for the other installation to finish");
      const dir = join(folder(), "checkpoints");
      const path = join(dir, file);
      const part = join(dir, `${id}${PART}`);
      const cancel = new AbortController();
      const { signal } = cancel;
      const key = `model-${id}`;
      downloads.set(id, cancel);
      installing.add(key); // so that the launcher doesn't restart meanwhile
      try {
        mkdirSync(dir, { recursive: true });
        const checkNew = () => {
          if (existsSync(path)) throw new Error(`${file} is already installed`);
        };
        checkNew();
        const model = parseModel(await ask(`models/${Number(id)}`, { signal }), BASES, versionId);
        if (!model) throw new Error("Civitai no longer offers this version");
        if (!model.url?.startsWith(`${civitai}/api/download/`)) throw new Error("Civitai gave an unexpected download address");
        if (freeIn(dir) < model.size) throw new Error("There isn't enough free space on the disk");
        const apiKey = settings().civitai?.apiKey;
        // fetch drops the key when Civitai redirects to where the files are.
        const res = await fetch(model.url, { signal, headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} });
        // Without an account it's refused, or sent to the page to sign in.
        if (res.status === 401 || res.status === 403 || res.headers.get("content-type")?.startsWith("text/html")) {
          await res.body?.cancel();
          const why = apiKey ? "Civitai didn't let your API key download it. Check the key in Settings, under Civitai." : "Its author only lets people with a Civitai account download it. Add your API key in Settings, under Civitai.";
          throw new Error(`${why} Or download it from its page and put it in ${dir}`);
        }
        if (!res.ok) throw new Error(`The download failed: Civitai answered ${res.status}`);
        await saveChecked(res, part, { algorithm: "sha256", encoding: "hex", expected: model.sha256, onProgress: (value) => onProgress(key, value), signal });
        checkNew();
        renameSync(part, path);
        const { version, base, image, sha256 } = model;
        const { size, mtimeMs } = statSync(path);
        remember(join("checkpoints", file), { size, mtime: mtimeMs, sha256, info: { id, versionId, name: model.name, version, base, image } });
        return true;
      } catch (e) {
        if (signal.aborted) return false;
        throw e;
      } finally {
        rmSync(part, { force: true });
        downloads.delete(id);
        installing.delete(key);
      }
    },

    cancel_model: ({ id }) => downloads.get(id)?.abort(),

    async uninstall_model({ path }) {
      const dir = folder();
      if (!filesIn(dir).some((f) => f.path === path)) throw new Error(`Not an installed model: ${path}`);
      try {
        await trash(join(dir, path));
      } catch (e) {
        throw new Error(`Couldn't move it to the Recycle Bin. If ComfyUI is open, close it and try again. (${e.message})`);
      }
    },
  };
}
