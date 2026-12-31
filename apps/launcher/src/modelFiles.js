// The files of models: listing, downloading and removing them. Used by models.js and textModels.js.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { saveChecked } from "./download.js";

const PART = ".launcher-part";

/** The files in a folder and the ones inside it whose names match, by their paths in it. */
export const filesIn = (dir, pattern) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => !f.isDirectory() && pattern.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((path) => existsSync(path)) // not a broken link
    .map((path) => ({ path: relative(dir, path), size: statSync(path).size }));

export function freeIn(dir) {
  const { bavail, bsize } = statfsSync(dir);
  return bavail * bsize;
}

export function checkFileName(file) {
  if (basename(file) !== file || /^\.|[<>:"/\\|?*\x00-\x1f]/.test(file)) throw new Error(`Bad file name: ${file}`);
}

/** `installing` has what is being installed, and `trash` moves a file to the Recycle Bin. */
export function modelFiles({ installing, trash, onProgress }) {
  const downloads = new Map(); // what cancels each one, by its key

  return {
    cancel: (key) => downloads.get(key)?.abort(),

    /** Removes what was left by a launcher that was closed while downloading. */
    clean(dir) {
      if (!downloads.size && existsSync(dir)) for (const { path } of filesIn(dir, /\.launcher-part$/)) rmSync(join(dir, path), { force: true });
    },

    /**
     * Downloads a model to `path`. `find(signal)` tells its `size` and `sha256`, and `get()` asks for the file.
     * Resolves to what `find` gave, or to false when it was cancelled. `name` is for the unfinished file.
     */
    async download({ key, path, name = basename(path), find }) {
      if (downloads.has(key)) throw new Error("It's already being downloaded");
      if (installing.has("app-launcher")) throw new Error("Wait for the other installation to finish");
      const dir = dirname(path);
      const part = join(dir, `${name}${PART}`);
      const cancel = new AbortController();
      const { signal } = cancel;
      downloads.set(key, cancel);
      installing.add(key); // so that the launcher doesn't restart meanwhile
      try {
        const checkNew = () => {
          if (existsSync(path)) throw new Error(`${basename(path)} is already installed`);
        };
        checkNew();
        const model = await find(signal);
        mkdirSync(dir, { recursive: true });
        if (freeIn(dir) < model.size) throw new Error("There isn't enough free space on the disk");
        await saveChecked(await model.get(), part, { algorithm: "sha256", encoding: "hex", expected: model.sha256, onProgress: (value) => onProgress(key, value), signal });
        checkNew();
        renameSync(part, path);
        return model;
      } catch (e) {
        if (signal.aborted) return false;
        throw e;
      } finally {
        rmSync(part, { force: true });
        downloads.delete(key);
        installing.delete(key);
      }
    },

    /** `files` are the ones that may be removed, and `user` is the program that may have them open. */
    async uninstall({ dir, files, path, user }) {
      if (!files.some((f) => f.path === path)) throw new Error(`Not an installed model: ${path}`);
      try {
        await trash(join(dir, path));
      } catch (e) {
        throw new Error(`Couldn't move it to the Recycle Bin. If ${user} is open, close it and try again. (${e.message})`);
      }
    },
  };
}
