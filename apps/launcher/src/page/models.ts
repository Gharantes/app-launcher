import { familyOf, type Family } from "../../../../shared/images/profiles.ts";

/** A checkpoint on Civitai; see parseModel in ../models.js. */
export type Model = { id: number; versionId: number; name: string; version: string; base: string; size: number; image: string | null; file: string };
/** An installed model; `path` is inside ComfyUI's models folder. `info` is null when Civitai doesn't have it, and undefined until it's looked up. */
export type ModelFile = { path: string; size: number; info?: Omit<Model, "size" | "file"> | null };

/** By Civitai's name: how to show it, and the family the apps must see in the file name. */
export const BASES: Record<string, { label: string; family: Family }> = {
  "SD 1.5": { label: "SD 1.5", family: "sd15" },
  "SDXL 1.0": { label: "SDXL", family: "sdxl" },
  Pony: { label: "Pony", family: "pony" },
  Illustrious: { label: "Illustrious", family: "illustrious" },
  NoobAI: { label: "NoobAI", family: "illustrious" },
};
export const FAMILIES: Record<Family, string> = { sd15: "SD 1.5", sdxl: "SDXL", pony: "Pony", illustrious: "Illustrious", animagine: "Animagine XL" };

const clean = (text: string) => text.replace(/[<>:"/\\|?*\x00-\x1f]|\p{Extended_Pictographic}|\ufe0f/gu, " ").replace(/\s+/g, " ").replace(/^[ .]+/, "").slice(0, 100).trim();

/** What to call a model's file, without the extension. The apps tell the family from it, so it must lead to the right one. */
export function fileName({ name, version, base }: Pick<Model, "name" | "version" | "base">): string {
  const { label, family } = BASES[base];
  // Animagine is an SDXL model with settings of its own.
  const fits = (text: string) => [family, family === "sdxl" && "animagine"].includes(familyOf(text));
  const plain = clean(`${name} ${version}`);
  const tagged = `${plain} ${label}`;
  // Else it names another family, like "Anything XL" for SD 1.5.
  return [plain, tagged].find(fits) ?? clean(`${plain.replace(/pony|animagine|illustrious|noob(ai)?|xl/gi, "")} ${label}`);
}

const plainName = (path: string) => path.replace(/^.*[\\/]/, "").replace(/\.\w+$/, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Whether a model is among the files. One not looked up yet is told by its name: the one given here or its original one. */
export const isInstalled = (model: Model, files: ModelFile[]) => files.some(({ path, info }) => info ? info.versionId === model.versionId : [`${fileName(model)}.safetensors`, model.file].some((name) => plainName(name) === plainName(path)));

export const gigabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);
