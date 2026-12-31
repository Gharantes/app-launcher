// The game's side of the shared image generator: its settings, and what it draws.
import { connectImages, generateImage } from "../../../../shared/images/engine.ts";
import type { ImageRequest } from "../../../../shared/images/prompts.ts";
import type { Choice, Kind } from "../../../../shared/images/types.ts";
import { ITEMS } from "../data/items";
import { MONSTERS } from "../data/monsters";
import type { Action } from "../game";
import { inApp, invoke } from "../storage";
import type { AiSettings, Companion, GameState, Slot } from "../types";
import { askText, claudeReady } from "./claude";
import { newImageName, saveAiImage, toBase64 } from "./images";
import { LOOKS } from "./looks";

export const DEFAULT_AI: AiSettings = {
  comfyUrl: "http://127.0.0.1:8188",
  launcher: "C:\\local-ai\\start-comfyui.bat",
  claudeVia: "code",
  claudeKey: "",
  claudeModel: "claude-opus-5-5",
  style: "anime, cartoon style, clean lineart, flat colors",
  questTone: "grounded low fantasy: a believable, lived-in world with real stakes and a bit of an edge. Serious, plain-spoken narration. No jokes, puns, whimsy or cute names. Danger is real but never gory. No NSFW content.",
  questNoticePrompt: `You write quest notices for the guild board of a habit-tracker RPG, in the style of {style}
Write 3 varied notices (different kinds of jobs: hunting, investigating, escorting, retrieving, odd requests). Ranks go from F (easy errands) to S (legendary). Use ranks from F up to {maxRank}, mostly around the hero's own rank.
Titles are short and plain ("The Locked Library", "The Mossford Road"). Each summary is 2-3 plain sentences: start with the concrete problem, then who wants it dealt with. Leave a little unexplained. No asides in parentheses, no comic details.`,
  questStepPrompt: `You are the narrator of a text-adventure quest in a habit-tracker RPG, in the style of {style}
Each reply is ONE step: narrate what happens, apply effects, and offer 2-4 choices. A quest lasts 5-{maxSteps} steps and ends in success ("won") or failure ("failed").
- Choices may carry a check on one of the listed attribute/skill ids. The game rolls it; you get the result next step. Make outcomes matter: a failed sneak can start a fight that could have been avoided, a failed climb can cost HP, a sharp investigation can find extra gold or an item.
- To start a fight, add a "fight" effect and no choices; you'll get the result next step. Prefer monsters from the list; create a new one only when the story needs it.
- Rewards should fit what happened and stay within the stated budget and rarity. You may give listed items, create new equipment or items, or let the hero find a recipe (createItem with give=false and a recipe of listed ingredients).
- Every new item or monster needs an iconPrompt.
- Companions listed in the context travel with the hero: give them lines and reactions that fit their personality. They never fight, help in fights or affect checks.
- When it fits the story, a character the hero meets may offer to join (recruit effect: a person, never an animal). At most one per quest.
- Keep it moving; don't repeat earlier narration.`,
  autoOnEquip: true,
  iconModel: "",
  cloudflare: { accountId: "", apiToken: "" },
  imageServer: { baseUrl: "http://127.0.0.1:8080/v1", model: "", apiKey: "" },
};

export const aiSettings = (s: GameState): AiSettings => ({ ...DEFAULT_AI, ...s.settings.ai });

const SLOTS: Slot[] = ["head", "torso", "legs", "feet", "weapon", "offhand"];

/** Identifies an outfit (and the hero description it was drawn for). */
export function outfitKey(s: GameState): string {
  const eq = s.character.equipment;
  return SLOTS.map((k) => eq[k] ?? "-").join("|");
}

export function gearLooks(s: GameState, equipment = s.character.equipment): Partial<Record<Slot, string>> {
  const out: Partial<Record<Slot, string>> = {};
  for (const k of SLOTS) {
    const id = equipment[k];
    if (!id) continue;
    const it = ITEMS[id];
    out[k] = (it?.look?.trim() || LOOKS[id]) ?? it?.name ?? id;
  }
  return out;
}

// ------------------------------------------------------------ connection to shared/images

/** What the background process needs to draw with any source. */
const imageConfig = ({ comfyUrl, launcher, cloudflare, imageServer }: AiSettings) => ({ comfyUrl, launcher, cloudflare, openai: imageServer });

/** The source and model last chosen; ComfyUI until then, with the model older saves had. */
export function imageChoice(s: GameState, kind: Kind): Choice {
  const cfg = aiSettings(s);
  return cfg.images?.[kind] ?? { source: "comfyui", model: (kind === "character" ? s.character.ai?.model : cfg.iconModel) ?? "" };
}

/** Connects the shared image generator to the game; `live` gives its current state. */
export function connectGame(live: () => GameState, dispatch: (a: Action) => void) {
  connectImages({
    choice: (kind) => imageChoice(live(), kind),
    saveChoice(kind, choice) {
      const cfg = aiSettings(live());
      dispatch({ type: "updateSettings", patch: { ai: { ...cfg, images: { ...cfg.images, [kind]: choice } } } });
    },
    canWrite: () => claudeReady(aiSettings(live())),
    writeText: (system, user) => askText(aiSettings(live()), system, user),
    async background(command, args) {
      if (!inApp) throw new Error("Pictures are only drawn in the desktop app.");
      return invoke(command, { ...args, config: imageConfig(aiSettings(live())) });
    },
    async store(data, kind) {
      const name = newImageName(kind === "character" ? "hero" : "icon");
      await saveAiImage(name, await toBase64(data));
      return name;
    },
  });
}

// ------------------------------------------------------------ what to draw

/** The hero in their current gear. */
export function heroRequest(s: GameState): ImageRequest {
  const ai = s.character.ai;
  return {
    kind: "character",
    description: ai?.description ?? "",
    details: [ai?.gender, ai?.age && `${ai.age} years old`].filter(Boolean).join(", "),
    gear: gearLooks(s),
    style: aiSettings(s).style,
    memory: { tags: ai?.tags ?? "", base: ai?.base ?? { top: "", bottom: "", shoes: "" }, seed: ai?.seed },
  };
}

/** A companion in their current gear; their base outfit is made up at the first picture. */
export function companionRequest(s: GameState, comp: Companion): ImageRequest {
  return {
    kind: "character",
    description: comp.looks,
    details: [comp.gender, comp.age && `${comp.age} years old`].filter(Boolean).join(", "),
    gear: gearLooks(s, comp.equipment),
    style: aiSettings(s).style,
    memory: { tags: comp.tags, base: comp.base.top ? comp.base : undefined, seed: comp.seed },
  };
}

/** Automatic redraw on equip: draws the hero and puts the picture on them. */
export async function redrawHero(s: GameState, dispatch: (a: Action) => void) {
  const key = outfitKey(s);
  const { name, prompt } = await generateImage(heroRequest(s));
  dispatch({ type: "aiImage", outfitKey: key, image: name!, prompt });
}

/** Draws an item or monster a quest created, from the look Claude wrote, and stores the picture on it. */
export async function drawCreation(s: GameState, dispatch: (a: Action) => void, kind: "item" | "monster", id: string) {
  const target = kind === "item" ? ITEMS[id] : MONSTERS[id];
  if (target?.img) return; // already drawn (or the player picked a picture)
  if (!target?.iconPrompt) throw new Error("Nothing to draw from.");
  const { name: img } = await generateImage({ kind: kind === "item" ? "icon" : "monster", description: target.iconPrompt, style: aiSettings(s).style, written: true });
  // re-read: the player may have edited it while it was drawing
  if (kind === "item" && ITEMS[id]) dispatch({ type: "saveItem", item: { ...ITEMS[id], img } });
  if (kind === "monster" && MONSTERS[id]) dispatch({ type: "saveMonster", monster: { ...MONSTERS[id], img } });
}
