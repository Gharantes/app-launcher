// ComfyUI's models: the installed ones, and checkpoints to download from Civitai.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { checkFileName, filesIn, freeIn } from "./modelFiles.js";

/** The kinds of checkpoint that the apps know how to use (shared/images/profiles.ts), as Civitai names them. */
const BASES = ["SD 1.5", "SDXL 1.0", "Pony", "Illustrious", "NoobAI"];
const MODEL_FILE = /\.(safetensors|sft|ckpt|pt|pth|bin|gguf|onnx)$/i;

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

/** `dir` is the launcher's own folder, `settings` reads the shared settings and `store` is from modelFiles.js. */
export function modelCommands({ dir: own, settings, store, civitai = "https://civitai.com" }) {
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
    if (!filesIn(dir, MODEL_FILE).some((f) => f.path === path)) throw new Error(`Not an installed model: ${path}`);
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
      store.clean(join(dir, "checkpoints"));
      return { free: freeIn(dir), files: filesIn(dir, MODEL_FILE).map((f) => ({ ...f, info: recall(dir, f.path).info })) };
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
      checkFileName(file);
      const dir = join(folder(), "checkpoints");
      const path = join(dir, file);
      const find = async (signal) => {
        const model = parseModel(await ask(`models/${Number(id)}`, { signal }), BASES, versionId);
        if (!model) throw new Error("Civitai no longer offers this version");
        if (!model.url?.startsWith(`${civitai}/api/download/`)) throw new Error("Civitai gave an unexpected download address");
        const get = async () => {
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
          return res;
        };
        return { ...model, get };
      };
      const model = await store.download({ key: `model-${id}`, path, name: String(id), find });
      if (!model) return false;
      const { version, base, image, sha256 } = model;
      const { size, mtimeMs } = statSync(path);
      remember(join("checkpoints", file), { size, mtime: mtimeMs, sha256, info: { id, versionId, name: model.name, version, base, image } });
      return true;
    },

    async uninstall_model({ path }) {
      const dir = folder();
      return store.uninstall({ dir, files: filesIn(dir, MODEL_FILE), path, user: "ComfyUI" });
    },
  };
}
