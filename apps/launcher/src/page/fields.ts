import { PROVIDERS, type Provider } from "../../../../shared/providers.ts";

// The settings shown, each at its path in the shared file (see README.md).

const obsidian = (...path: string[]) => ["apps", "obsidian-clone", ...path];
const habit = (...path: string[]) => ["apps", "habit-rpg", ...path];

export type Field = {
  path: string[];
  label?: string;
  hint?: string;
  placeholder?: string;
  link?: string;
  secret?: boolean;
  /** The choices, by value. */
  options?: Record<string, string>;
  /** Saved along with any change to its section, as the app needs the whole provider. */
  initial?: string;
  /** A component from shared/ that draws the field instead; see Settings.tsx. */
  component?: "pixiv" | "reddit";
};
export type Section = {
  title: string;
  group: string;
  hint?: string;
  fields: Field[];
  /** A component from shared/ that draws all the fields instead, by the last part of their paths; see Settings.tsx. */
  component?: "claude" | "cloudflare" | "comfy" | "imageServer";
  /** Has ProviderSettings draw the fields, in the same way. */
  provider?: Provider;
  /** The section whose page this one is on, below it, instead of having its own. */
  under?: string;
};

/** What shared.json holds. */
export type Saved = Record<string, unknown>;

export const SECTIONS: Section[] = [
  {
    title: "Claude",
    group: "AI Providers",
    component: "claude",
    fields: [{ path: ["claude", "path"] }, { path: obsidian("claudeModel") }],
  },
  {
    title: "Habit RPG",
    group: "AI Providers",
    under: "Claude",
    fields: [
      { path: ["claude", "via"], label: "Reaches Claude with", options: { code: "My Claude subscription (Claude Code)", api: "API key" }, hint: "The subscription uses the executable above." },
      { path: ["claude", "key"], label: "API key", secret: true, placeholder: "sk-ant-…", link: "https://console.anthropic.com" },
      { path: habit("claudeModel"), label: "Model", options: { "claude-opus-5-5": "Claude Opus 5.5 (best)", "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-haiku-5-5": "Claude Haiku 5.5 (cheapest)" } },
    ],
  },
  ...PROVIDERS.map((p): Section => ({
    title: p.name,
    group: "AI Providers",
    provider: p,
    fields: [
      { path: ["apis", p.id, "baseUrl"], initial: p.baseUrl },
      { path: ["apis", p.id, "apiKey"], initial: "" },
      { path: ["apis", p.id, "model"], initial: Object.keys(p.models ?? {})[0] ?? "" },
    ],
  })),
  {
    title: "Cloudflare",
    group: "AI Image Generation",
    component: "cloudflare",
    fields: [{ path: ["cloudflare", "accountId"] }, { path: ["cloudflare", "apiToken"] }],
  },
  {
    title: "ComfyUI",
    group: "AI Image Generation",
    component: "comfy",
    fields: [{ path: habit("comfyUrl") }, { path: habit("launcher") }],
  },
  {
    title: "Civitai",
    group: "AI Image Generation",
    hint: "Where the Models page finds models for ComfyUI. Some can only be downloaded with an account, which is free.",
    fields: [{ path: ["civitai", "apiKey"], label: "API key", secret: true, link: "https://civitai.com/user/account" }],
  },
  {
    title: "Image server",
    group: "AI Image Generation",
    component: "imageServer",
    fields: [{ path: obsidian("imageServer", "baseUrl") }, { path: obsidian("imageServer", "apiKey") }, { path: obsidian("imageServer", "model") }],
  },
  {
    title: "pixiv",
    group: "Accounts",
    fields: [{ path: obsidian("pixiv", "session"), component: "pixiv" }],
  },
  {
    title: "Reddit",
    group: "Accounts",
    fields: [{ path: obsidian("reddit", "session"), component: "reddit" }],
  },
];

export const getAt = (object: Saved, path: string[]): string | undefined => path.reduce((value: any, key) => value?.[key], object);

/** What to save: `values` (one per field of a section, undefined when not set) that differ from the `saved` settings. */
export function changesOf(saved: Saved, sections: { fields: Field[]; values: (string | undefined)[] }[]): Saved {
  const changes: Saved = {};
  for (const { fields, values } of sections) {
    const differs = (f: Field, i: number) => values[i] !== undefined && values[i] !== (getAt(saved, f.path) ?? f.initial ?? "");
    const changed = fields.some(differs);
    fields.forEach((f, i) => {
      if (!differs(f, i) && !(changed && f.initial !== undefined)) return;
      const parent = f.path.slice(0, -1).reduce((o: any, key) => (o[key] ??= {}), changes);
      parent[f.path.at(-1)!] = values[i];
    });
  }
  return changes;
}
