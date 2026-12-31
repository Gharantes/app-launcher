// Asking Claude, and what it writes about items. Image prompts are written by shared/images.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { jsonFrom } from "../../../../shared/images/prompts.ts";
import { inApp, invoke } from "../storage";
import type { AiSettings, Slot } from "../types";

export const CLAUDE_MODELS: [string, string][] = [
  ["claude-opus-5-5", "Claude Opus 5.5 (best)"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5"],
  ["claude-haiku-5-5", "Claude Haiku 5.5 (cheapest)"],
];

/** Can Claude be asked at all with these settings? (Subscription mode is checked when it runs.) */
export const claudeReady = (ai: AiSettings) => (ai.claudeVia ?? "code") === "code" || !!ai.claudeKey;

/** Claude Code headless (your Claude subscription), via the desktop app. */
async function askViaClaudeCode<T extends z.ZodType>(ai: AiSettings, system: string, user: string, schema: T): Promise<z.infer<T>> {
  if (!inApp) throw new Error("Using your Claude subscription only works in the desktop app.");
  const shape = JSON.stringify(z.toJSONSchema(schema));
  const reply = await invoke<string>("claude_code", {
    system: `${system}\n\nReply with ONLY a JSON object matching this JSON Schema, no other text:\n${shape}`,
    prompt: user,
    model: ai.claudeModel || "",
  });
  const parsed = schema.safeParse(jsonFrom(reply));
  if (!parsed.success) throw new Error("Claude's answer didn't have the expected fields. Try again.");
  return parsed.data;
}

/** Asks for plain text. */
export async function askText(ai: AiSettings, system: string, user: string): Promise<string> {
  if ((ai.claudeVia ?? "code") === "code") {
    if (!inApp) throw new Error("Using your Claude subscription only works in the desktop app.");
    return invoke<string>("claude_code", { system, prompt: user, model: ai.claudeModel || "" });
  }
  const res = await apiClient(ai).beta.messages.create({ ...apiOptions(ai), max_tokens: 4000, system, messages: [{ role: "user", content: user }], output_config: { effort: "low" } });
  if (res.stop_reason === "refusal") throw new Error(REFUSED);
  return res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
}

const REFUSED = "Claude declined to write this. Try rewording the description.";

function apiClient(ai: AiSettings) {
  if (!ai.claudeKey) throw new Error("Add your Claude API key in Settings → AI generation.");
  return new Anthropic({ apiKey: ai.claudeKey, dangerouslyAllowBrowser: true });
}

function apiOptions(ai: AiSettings) {
  const model = ai.claudeModel || "claude-opus-5-5";
  // Server-side refusal fallback exists for Opus/Sonnet 5.5, not Haiku 5.5.
  return { model, ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }) };
}

export async function ask<T extends z.ZodType>(ai: AiSettings, system: string, user: string, schema: T, maxTokens = 4000): Promise<z.infer<T>> {
  if ((ai.claudeVia ?? "code") === "code") return askViaClaudeCode(ai, system, user, schema);
  const res = await apiClient(ai).beta.messages.parse({
    ...apiOptions(ai),
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { effort: "low", format: zodOutputFormat(schema) },
  });
  if (res.stop_reason === "refusal") throw new Error(REFUSED);
  if (!res.parsed_output) throw new Error("Claude's answer couldn't be read. Try again.");
  return res.parsed_output as z.infer<T>;
}

// ------------------------------------------------------------ items

const Item = z.object({
  name: z.string().describe("a short name"),
  look: z.string().describe("for equipment, how it looks while worn or held by the hero, as short comma-separated phrases, e.g. 'holding a crystal sword' or 'black leather jacket with silver buckles'; empty for anything else"),
  emoji: z.string().describe("one emoji that fits it, Windows 10 compatible"),
});

const SLOT_HINT: Record<Slot, string> = {
  head: "headwear (hat, helmet, hood, crown, hair accessory)",
  torso: "upper-body clothing or armor",
  legs: "trousers, skirt or leg armor",
  feet: "shoes or boots",
  weapon: "a weapon held in the main hand",
  offhand: "something held or worn on the off hand (shield, book, lantern, orb)",
};

const KIND_HINT = {
  consumable: "a consumable item (potion, food, scroll, charm) that is used up",
  material: "a crafting material (ore, cloth, gem, monster part)",
  monster: "a monster or creature the hero fights",
};

/** What a thing is, in words. `what` is the equipment slot, or "consumable" / "material" / "monster" for other things. */
export const hintOf = (what: Slot | keyof typeof KIND_HINT) => ({ ...SLOT_HINT, ...KIND_HINT })[what];

/** A name, look and emoji for something the player described for its picture. */
export function nameItem(ai: AiSettings, what: Slot | keyof typeof KIND_HINT, name: string, description: string) {
  return ask(
    ai,
    `You fill in the details of an item in an RPG. It is ${hintOf(what)}. Keep the player's idea, and keep each field under ~20 words. No NSFW content.`,
    `Name (may be empty): ${name || "(none)"}\nPlayer's description of its picture:\n${description}`,
    Item,
  );
}

const Descriptions = z.object({
  options: z
    .array(
      z.object({
        flavour: z.string().describe("one-line flavour text, under ~90 characters"),
        looks: z.string().describe("one plain sentence on what the item itself looks like: shape, material, colours, details"),
        worn: z.string().describe("one plain sentence on how it looks on the hero (worn or held); empty for non-equipment"),
      }),
    )
    .describe("4 options"),
});
export type DescriptionOption = z.infer<typeof Descriptions>["options"][number];

/** Description options for an item, from the player's idea. */
export async function suggestDescriptions(ai: AiSettings, it: { name: string; kind: string; slot?: string; rarity: string }, idea: string) {
  const r = await ask(
    ai,
    `You write item descriptions for a light-hearted RPG habit tracker. Give 4 options whose flavour lines differ in tone (witty, epic, cosy, mysterious), each with a matching sentence on how the item looks and, for equipment, how it looks on the hero. Plain text, no quotes, no emoji. Follow the player's idea.`,
    `Item: ${it.name || "(unnamed)"}, ${it.kind}${it.slot ? ` (${it.slot})` : ""}, ${it.rarity}.\nWhat the player wants:\n${idea}`,
    Descriptions,
  );
  return r.options;
}
