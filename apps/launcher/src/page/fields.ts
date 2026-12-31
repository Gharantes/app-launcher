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
type Section = {
  title: string;
  group: string;
  hint?: string;
  fields: Field[];
  /** A component from shared/ that draws all the fields instead, by the last part of their paths; see Settings.tsx. */
  component?: "cloudflare" | "imageServer";
  /** Has ProviderSettings draw the fields, in the same way. */
  provider?: Provider;
};

/** What shared.json holds. */
export type Saved = Record<string, unknown>;

export const SECTIONS: Section[] = [
  {
    title: "Claude",
    group: "AI Providers",
    fields: [
      { path: ["claude", "via"], label: "Habit RPG reaches Claude with", options: { code: "My Claude subscription (Claude Code)", api: "API key" }, hint: "Obsidian Clone always uses the subscription." },
      { path: ["claude", "path"], label: "Claude Code executable", placeholder: "Found automatically" },
      { path: ["claude", "key"], label: "API key", secret: true, placeholder: "sk-ant-…", link: "https://console.anthropic.com" },
      { path: obsidian("claudeModel"), label: "Model in Obsidian Clone", options: { "": "Default model", fable: "Fable", opus: "Opus", sonnet: "Sonnet", haiku: "Haiku" } },
      { path: habit("claudeModel"), label: "Model in Habit RPG", options: { "claude-opus-5-5": "Claude Opus 5.5 (best)", "claude-sonnet-5-5": "Claude Sonnet 5.5", "claude-haiku-5-5": "Claude Haiku 5.5 (cheapest)" } },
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
    hint: "Habit RPG generates its pictures with it.",
    fields: [
      { path: habit("comfyUrl"), label: "Address", placeholder: "http://127.0.0.1:8188" },
      { path: habit("launcher"), label: "Launcher (.bat)" },
    ],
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
