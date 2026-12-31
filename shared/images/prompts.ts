// How a description becomes a prompt: what the text AI is told, and what's added around its answer.
import { familyOf, profileFor, type Family } from './profiles.ts'
import type { Choice, Kind } from './types.ts'

export type Slot = 'head' | 'torso' | 'legs' | 'feet' | 'weapon' | 'offhand'
export type Outfit = { top: string; bottom: string; shoes: string }

// What stays the same between pictures of a character, to give back at the next one.
export type Memory = {
  // The person alone, without clothes; empty until first drawn.
  tags: string
  // What they wear where they have no gear; left out, the AI makes one up.
  base?: Outfit
  seed?: number
}

// What to draw. How is up to the kind and the source.
export type ImageRequest = {
  kind: Kind
  description: string
  // Facts the description may lack, like an item's name or a character's age.
  details?: string
  // What a character wears or holds, by slot.
  gear?: Partial<Record<Slot, string>>
  // Art style, added to the prompt.
  style?: string
  memory?: Memory
}

export type WriteText = (system: string, user: string) => Promise<string>

// ComfyUI models want tags, each family its own; the other sources want sentences.
type Target = Family | 'sentences'
export const targetOf = ({ source, model }: Choice): Target => (source === 'comfyui' ? familyOf(model) : 'sentences')

const TAGS = "Danbooru-style comma-separated tags (e.g. '1boy, white hair, blue eyes, black coat')"
const PHRASES = "short comma-separated descriptive phrases (e.g. 'young man, white spiky hair, blue eyes, black winter coat')"
const FORMAT: Record<Target, string> = { animagine: TAGS, illustrious: TAGS, pony: TAGS, sdxl: PHRASES, sd15: PHRASES, sentences: 'plain, concrete English sentences, at most 80 words' }

const SAFE = 'No NSFW content.'
const THING = `Describe only the thing itself: shape, material, colours, details. No person, background, framing or quality words. Under about 20 tags or 40 words. ${SAFE}`
type Rules = { what: string; write: string; ideas: string; framing: string; sentence: string; negative: string }
const KINDS: Record<Kind, Rules> = {
  icon: {
    what: "an RPG item's game icon",
    write: THING,
    ideas: `Each is 1-2 plain sentences about the object alone: shape, material, colours, small details. No person, no background. ${SAFE}`,
    framing: 'no humans, still life, object focus, single object, centered, simple background, white background, game item icon',
    sentence: 'A game item icon: one single object, centered, on a plain white background, with no people and no text.',
    negative: 'person, 1boy, 1girl, hands, multiple objects, text'
  },
  monster: {
    what: 'a monster or creature in an RPG',
    write: `Describe only the creature: body, face, colours, details. No background, framing or quality words. Under about 20 tags or 40 words. ${SAFE}`,
    ideas: `Each is 1-2 plain sentences about the creature alone: body, face, colours, small details. No background. ${SAFE}`,
    // Monsters can be people, so no "no humans".
    framing: 'solo, full body, centered, simple background, white background, game enemy',
    sentence: 'A game enemy: the creature alone, full body, centered, on a plain white background, with no text.',
    negative: 'multiple views, cropped, out of frame, text'
  },
  character: {
    what: 'a character in an RPG',
    write: '',
    ideas: `Each is 2-4 short sentences covering build, face, hair, eyes, skin, expression and vibe. Leave clothing out, as equipment is drawn on separately. ${SAFE}`,
    framing: 'solo, full body, standing, front view, looking at viewer, simple background, white background',
    sentence: 'One person, full body, standing, seen from the front and looking at the viewer, on a plain white background.',
    negative: 'multiple views, out of frame, cut off feet, close-up, portrait'
  },
  illustration: {
    what: 'an illustration',
    write: 'Cover the subject, setting, composition, lighting, mood and style.',
    ideas: 'Each is 1-3 plain sentences with the subject, the setting and the mood.',
    framing: '',
    sentence: '',
    negative: ''
  },
  cover: {
    what: 'a book cover',
    write: 'Cover the subject, setting, composition, lighting, mood and style.',
    ideas: 'Each is 1-3 plain sentences with the subject, the setting and the mood. No text in the picture.',
    framing: '',
    sentence: '',
    negative: 'text, title'
  }
}

const join = (...parts: (string | undefined)[]) => parts.map((s) => s?.trim()).filter(Boolean).join(', ')

// The whole prompt, from what was written of its subject.
export function wrap(kind: Kind, choice: Choice, subject: string, style = ''): string {
  if (choice.source !== 'comfyui') {
    const text = subject.trim()
    return [/[.!?]$/.test(text) ? text : `${text}.`, KINDS[kind].sentence, style.trim() && `Style: ${style.trim()}.`].filter(Boolean).join(' ')
  }
  const p = profileFor(choice.model)
  return join(p.prefix, subject, KINDS[kind].framing, style, p.suffix)
}

// Only ComfyUI takes a negative prompt.
export const negativeOf = (kind: Kind, { source, model }: Choice) => (source === 'comfyui' ? join(profileFor(model).negative, KINDS[kind].negative) : '')

// The JSON object in a reply, which may have a code fence or a sentence around it.
export function jsonFrom(text: string): any {
  const body = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error("The AI didn't answer with JSON. Try again.")
  return JSON.parse(body.slice(start, end + 1))
}

const facts = (r: ImageRequest) => [r.details && `Known facts: ${r.details}`, `Description:\n${r.description}`].filter(Boolean).join('\n')
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

// Without a text AI: a plain merge that follows the same rules.
function dress(person: string, gear: NonNullable<ImageRequest['gear']>, base?: Outfit): string {
  if (/great helm|covering (the )?face|full helm|mask/i.test(gear.head ?? '')) person = person.split(',').filter((t) => !/hair|eyes?\b/i.test(t)).join(',')
  return join(person, gear.head, gear.torso ?? base?.top, gear.legs ?? base?.bottom, gear.feet ?? base?.shoes, gear.weapon, gear.offhand)
}

const PLAIN: Outfit = { top: 'simple shirt', bottom: 'trousers', shoes: 'boots' }

async function character(r: ImageRequest, target: Target, write?: WriteText): Promise<{ subject: string; memory: Memory }> {
  let { tags, base, seed } = r.memory ?? { tags: '' }
  if (!tags && write) {
    const x = jsonFrom(
      await write(
        `You write prompts for an anime/cartoon image model that draws a character of an RPG. Write in ${FORMAT[target]}.
Expand the description faithfully: keep everything asked for, fill in only what's missing with choices that fit, never contradict it. ${SAFE}
Reply with ONLY a JSON object of four strings, no other text:
{"person": "the person only: gender presentation, apparent age, build, face, hair, eyes, skin, expression, notable features; about 12-25 tags, no clothing", "top": "simple upper-body clothing worn when nothing is equipped", "bottom": "simple lower-body clothing", "shoes": "footwear, or 'barefoot'"}`,
        facts(r)
      )
    )
    tags = text(x.person)
    if (!tags) throw new Error("The AI's answer didn't describe the character. Try again.")
    if (text(x.top)) base ??= { top: text(x.top), bottom: text(x.bottom), shoes: text(x.shoes) }
  }
  tags ||= join(...r.description.split('\n'))
  base ??= PLAIN
  const person = join(r.details, tags)
  const gear = r.gear ?? {}
  let subject = dress(person, gear, base)
  if (write)
    try {
      subject =
        (await write(
          `You merge an RPG character's description and their equipped gear into one image prompt. Write in ${FORMAT[target]}.
Rules:
- An item in a slot replaces the base clothing of that slot: torso replaces the base top, legs the base bottom, feet the base shoes.
- Head items: a helmet or mask that covers the face hides the hair and eyes (drop them); hats, hoods, bandanas and crowns keep the hair.
- Torso armor worn over clothing may keep a hint of the base top only if it makes sense (e.g. a vest over a shirt).
- The weapon is held in the right hand; an off-hand item is on or in the left arm. Two-handed weapons (staff, spear, polearm, greatsword) with an off-hand item: hold the weapon in one hand.
- Order: the person first, then clothing from head to feet, then held items.
- Keep it concise (at most about 70 tags or 80 words), no duplicates, nothing contradictory. ${SAFE}
- Leave out framing, background, art style and quality words; the app adds those.
Reply with the prompt only.`,
          JSON.stringify({ person, base_outfit: base, equipped: gear }, null, 2)
        )).trim() || subject
    } catch {
      // The plain merge will do.
    }
  return { subject, memory: { tags, base, seed } }
}

// The prompt for a request, and what to remember of it. Without `write`, the description is used as it is.
export async function writePrompt(r: ImageRequest, choice: Choice, write?: WriteText): Promise<{ prompt: string; memory?: Memory }> {
  const target = targetOf(choice)
  if (r.kind === 'character') {
    const { subject, memory } = await character(r, target, write)
    return { prompt: wrap(r.kind, choice, subject, r.style), memory }
  }
  let subject = r.description
  if (write) {
    const rules = KINDS[r.kind]
    subject = (await write(`You write prompts for an image generator. The user describes ${rules.what}. Reply with one prompt in English, written in ${FORMAT[target]}. Keep everything the user asked for and add useful visual detail. ${rules.write} Reply with the prompt only, without quotes or comments.`, facts(r))).trim()
    if (!subject) throw new Error('The AI returned nothing.')
  }
  return { prompt: wrap(r.kind, choice, subject, r.style), memory: r.memory }
}

// Fuller descriptions to pick from.
export async function ideasFor(r: ImageRequest, write: WriteText): Promise<string[]> {
  const reply = await write(
    `You help someone describe ${KINDS[r.kind].what}, which an image model then draws. Give 4 options in the language they wrote in. ${KINDS[r.kind].ideas} Keep everything they asked for; the options differ in the details you add. Plain text, no emoji.
Reply with ONLY a JSON object, no other text: {"options": ["…", "…", "…", "…"]}`,
    facts(r)
  )
  const { options } = jsonFrom(reply)
  const ideas = (Array.isArray(options) ? options : []).map(text).filter(Boolean)
  if (!ideas.length) throw new Error("The AI's answer couldn't be read. Try again.")
  return ideas
}
