// Models that write text: the ones in LM Studio's folder, and others to download from Hugging Face.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix } from "node:path";
import { checkFileName, filesIn, freeIn } from "./modelFiles.js";

const GGUF = /\.gguf$/i;
/** Hugging Face's names for what writes text; many models don't have one. */
const TASKS = ["text-generation", "image-text-to-text", "any-to-any"];

/** Where LM Studio keeps its models, even before it's installed. */
export function lmStudioFolder(home = homedir()) {
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8").trim() : "");
  const own = read(join(home, ".lmstudio-home-pointer")) || join(home, ".lmstudio");
  try {
    const { downloadsFolder } = JSON.parse(read(join(own, "settings.json")));
    if (downloadsFolder) return downloadsFolder;
  } catch {
    // No settings yet.
  }
  return join(own, "models");
}

/** What to show of a repository in Hugging Face's answer, or null when it can't be used. */
export function parseTextModel({ id, pipeline_tag: task, gguf, gated, downloads }, sized = false) {
  // Without it, `gguf` is about another file of the repository, like the part that reads images.
  const known = !!gguf?.context_length;
  if (gated || (task ? !TASKS.includes(task) : !known) || (sized && !known)) return null;
  const [author, name] = id.split("/");
  return { id, author, name, downloads, parameters: known ? gguf.total : null };
}

/** The files of a repository that are a whole model, smallest first. */
// shortcut: leaves out models split in several files (about 50 GB and up), join their downloads if one is ever wanted
export const parseFiles = ({ siblings = [] }) =>
  siblings
    .filter(({ rfilename: file, lfs }) => GGUF.test(file) && lfs?.sha256 && !/-\d{5}-of-\d{5}\.|mmproj|imatrix/i.test(file))
    .map(({ rfilename: file, lfs }) => ({ file, size: lfs.size, sha256: lfs.sha256 }))
    .sort((a, b) => a.size - b.size);

/** `store` is from modelFiles.js, and `home` is the user's folder. */
export function textModelCommands({ store, home, huggingFace = "https://huggingface.co" }) {
  const installed = (dir) => (existsSync(dir) ? filesIn(dir, GGUF) : []);

  async function ask(path, signal) {
    const timeout = AbortSignal.timeout(30000);
    const res = await fetch(`${huggingFace}/api/models${path}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok) throw new Error(`Hugging Face answered ${res.status}`);
    return res;
  }

  async function repository(repo, signal) {
    if (!/^\w[\w.-]*\/\w[\w.-]*$/.test(repo)) throw new Error(`Bad model name: ${repo}`);
    return (await ask(`/${repo}?blobs=true`, signal)).json();
  }

  return {
    text_models() {
      const dir = lmStudioFolder(home);
      store.clean(dir);
      return { dir, free: freeIn(existsSync(dir) ? dir : (home ?? homedir())), files: installed(dir) };
    },

    /** `size` is a range of parameters, like "min:4B,max:10B". */
    async search_text_models({ query, size, cursor }) {
      const params = new URLSearchParams({ filter: "gguf", sort: "downloads", direction: "-1", limit: "40" });
      for (const field of ["gguf", "downloads", "gated", "pipeline_tag"]) params.append("expand[]", field);
      if (query) params.set("search", query);
      if (size) params.set("num_parameters", size);
      if (cursor) params.set("cursor", cursor);
      const res = await ask(`?${params}`);
      const next = /<([^>]+)>; *rel="next"/.exec(res.headers.get("link") ?? "")?.[1];
      return { models: (await res.json()).map((m) => parseTextModel(m, !!size)).filter(Boolean), cursor: next ? new URL(next).searchParams.get("cursor") : null };
    },

    text_model_files: async ({ repo }) => parseFiles(await repository(repo)).map(({ file, size }) => ({ file, size })),

    /** Downloads one file of a repository to where LM Studio looks for it. Resolves to false when it was cancelled. */
    async install_text_model({ repo, file }) {
      const name = posix.basename(file);
      checkFileName(name);
      const find = async (signal) => {
        const found = await repository(repo, signal);
        const model = parseFiles(found).find((f) => f.file === file);
        if (!model) throw new Error("Hugging Face no longer offers this file");
        const get = async () => {
          const res = await fetch(`${huggingFace}/${repo}/resolve/${found.sha}/${file.split("/").map(encodeURIComponent).join("/")}`, { signal });
          if (!res.ok) throw new Error(`The download failed: Hugging Face answered ${res.status}`);
          return res;
        };
        return { ...model, get };
      };
      // The path is only used once `find` has checked the repository's name.
      return !!(await store.download({ key: `text-${repo}/${file}`, path: join(lmStudioFolder(home), ...repo.split("/"), name), find }));
    },

    async uninstall_text_model({ path }) {
      const dir = lmStudioFolder(home);
      return store.uninstall({ dir, files: installed(dir), path, user: "LM Studio" });
    },
  };
}
