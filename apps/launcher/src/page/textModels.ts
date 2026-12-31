import type { ModelFile } from "./models.ts";

/** A repository of models on Hugging Face; see parseTextModel in ../textModels.js. */
export type TextModel = { id: string; author: string; name: string; downloads: number; parameters: number | null };
/** A file of a repository: the model at one level of compression. */
export type Choice = { file: string; size: number };

/** Ranges of parameters, as Hugging Face takes them. */
export const SIZES = { "max:4B": "Up to 4B", "min:4B,max:10B": "4B to 10B", "min:10B,max:16B": "10B to 16B", "min:16B": "Over 16B" };

/** The file to suggest: the usual balance of size and quality. */
export const preferred = (choices: Choice[]) => (choices.find((c) => /Q4_K_M/i.test(c.file)) ?? choices.find((c) => /Q4/i.test(c.file)) ?? choices[0])?.file;

export const baseName = (path: string) => path.replace(/^.*[\\/]/, "");

/** What to call each file: its level of compression, or its name when that doesn't tell them apart. */
export function labels(choices: Pick<Choice, "file">[]): string[] {
  const names = choices.map((c) => baseName(c.file).replace(/\.gguf$/i, ""));
  const levels = names.map((name) => /(?:^|[-_.])((?:I?Q|BF|F)\d+(?:_\w+)?)$/i.exec(name)?.[1]);
  return names.map((name, i) => (levels[i] && levels.filter((l) => l === levels[i]).length === 1 ? levels[i] : name));
}

/** Whether a repository's file is among the installed ones. */
export const hasFile = (repo: string, file: string, files: ModelFile[]) => files.some(({ path }) => path.replaceAll("\\", "/") === `${repo}/${baseName(file)}`);
