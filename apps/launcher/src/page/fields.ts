// The settings shown, each at its path in the shared file (see README.md).

// As in apps/obsidian-clone/src/renderer/settings.ts; the first model is the default. `local` servers have an address and models of their own.
type Provider = { id: string; name: string; baseUrl: string; link?: string; local?: boolean; models?: Record<string, string> };
const PROVIDERS: Provider[] = [
  {
    id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", link: "https://aistudio.google.com/apikey",
    models: {
      "gemini-3.8-flash": "Gemini 3.8 Flash",
      "gemini-3.6-flash": "Gemini 3.6 Flash",
      "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
      "gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite",
      "gemini-4-argon": "Gemini 4 Argon (paid)",
      "gemini-3.1-pro-preview": "Gemini 3.1 Pro preview (paid)",
    },
  },
  {
    id: "xai", name: "xAI Grok", baseUrl: "https://api.x.ai/v1", link: "https://console.x.ai",
    models: {
      "grok-4.7": "Grok 4.7",
      "grok-4.6": "Grok 4.6",
      "grok-4.5": "Grok 4.5",
      "grok-4.3": "Grok 4.3",
      "grok-4.20-0309-reasoning": "Grok 4.20 Reasoning",
      "grok-4.20-0309-non-reasoning": "Grok 4.20 (no reasoning)",
    },
  },
  {
    id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", link: "https://console.groq.com/keys",
    models: {
      "openai/gpt-oss-120b": "GPT-OSS 120B",
      "openai/gpt-oss-20b": "GPT-OSS 20B",
      "llama-3.3-70b-versatile": "Llama 3.3 70B",
      "llama-3.1-8b-instant": "Llama 3.1 8B Instant",
      "qwen/qwen3.8-27b": "Qwen 3.8 27B (preview)",
      "minimaxai/minimax-m2.7": "MiniMax M2.7 (preview)",
      "meta-models/muse-spark-open": "Muse Spark (preview)",
    },
  },
  {
    id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", link: "https://openrouter.ai/keys",
    models: {
      "openrouter/free": "Any free model (router)",
      "google/gemma-4-31b-it:free": "Gemma 4 31B (free)",
      "google/gemma-4-26b-a4b-it:free": "Gemma 4 26B A4B (free)",
      "nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 Ultra (free)",
      "nvidia/nemotron-3-super-120b-a12b:free": "Nemotron 3 Super (free)",
      "thinkingmachines/inkling:free": "Inkling (free)",
      "thinkingmachines/inkling-small:free": "Inkling Small (free)",
    },
  },
  {
    id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", link: "https://console.mistral.ai",
    models: {
      "mistral-small-latest": "Mistral Small",
      "mistral-medium-latest": "Mistral Medium",
      "mistral-large-latest": "Mistral Large",
      "ministral-14b-latest": "Ministral 14B",
      "ministral-8b-latest": "Ministral 8B",
      "ministral-3b-latest": "Ministral 3B",
    },
  },
  {
    id: "cerebras", name: "Cerebras", baseUrl: "https://api.cerebras.ai/v1", link: "https://cloud.cerebras.ai",
    models: { "gpt-oss-120b": "GPT-OSS 120B", "qwen-3.8-27b": "Qwen 3.8 27B" },
  },
  { id: "ollama", name: "Ollama (local)", baseUrl: "http://localhost:11434/v1", local: true },
  { id: "lmstudio", name: "LM Studio (local)", baseUrl: "http://localhost:1234/v1", local: true },
  { id: "openai", name: "Other OpenAI-compatible server", baseUrl: "http://localhost:8080/v1", local: true },
];

const obsidian = (...path: string[]) => ["apps", "obsidian-clone", ...path];
const habit = (...path: string[]) => ["apps", "habit-rpg", ...path];

export type Field = {
  path: string[];
  label?: string;
  hint?: string;
  placeholder?: string;
  link?: string;
  secret?: boolean;
  hidden?: boolean;
  /** The choices, by value. */
  options?: Record<string, string>;
  /** Saved along with any change to its section, as the app needs the whole provider. */
  initial?: string;
  /** A component from shared/ that draws the field instead; see Settings.tsx. */
  component?: "reddit";
};
type Section = { title: string; group: string; hint?: string; fields: Field[] };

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
  ...PROVIDERS.map((p) => ({
    title: p.name,
    group: "AI Providers",
    hint: "Used by Obsidian Clone.",
    fields: [
      { path: ["apis", p.id, "baseUrl"], label: "Address", initial: p.baseUrl, hidden: !p.local },
      { path: ["apis", p.id, "apiKey"], label: "API key", initial: "", secret: true, link: p.link, placeholder: p.local ? "Leave empty for local servers" : "" },
      { path: ["apis", p.id, "model"], label: "Model", initial: Object.keys(p.models ?? {})[0] ?? "", options: p.models, placeholder: "The first one the server has" },
    ],
  })),
  {
    title: "Cloudflare",
    group: "AI Image Generation",
    hint: "Obsidian Clone generates images with it.",
    fields: [
      { path: ["cloudflare", "accountId"], label: "Account ID", placeholder: "32-character ID", link: "https://dash.cloudflare.com" },
      { path: ["cloudflare", "apiToken"], label: "API token", secret: true },
    ],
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
    hint: "Your own image generator, like stable-diffusion.cpp. Obsidian Clone only uses it when you pick “OpenAI-compatible” to generate an image.",
    fields: [
      { path: obsidian("imageServer", "baseUrl"), label: "Address", placeholder: "http://127.0.0.1:8080/v1" },
      { path: obsidian("imageServer", "model"), label: "Model", placeholder: "Server's default" },
      { path: obsidian("imageServer", "apiKey"), label: "API key", secret: true, placeholder: "Leave empty for local servers" },
    ],
  },
  {
    title: "Pixiv",
    group: "Accounts",
    hint: "Obsidian Clone downloads R-18 works with it. Public ones don't need it.",
    fields: [{ path: obsidian("pixiv", "session"), label: "Session", secret: true, placeholder: "PHPSESSID cookie" }],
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
