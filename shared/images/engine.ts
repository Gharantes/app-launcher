// Everything about making an image but the screen (ImageGenerator.tsx), which generateImage does without.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ideasFor, negativeOf, writePrompt, type ImageRequest, type Memory } from './prompts.ts'
import { pickModel, sizeFor } from './profiles.ts'
import type { Choice, DrawRequest, Kind, Status } from './types.ts'

export type GeneratedImage = {
  data: Uint8Array<ArrayBuffer>
  description: string
  prompt: string
  // Of a character, to pass back at the next picture.
  memory?: Memory
  // What the app's `store` returned.
  name?: string
}

// What an app tells once, as it starts.
export type Connection = {
  // The source and model last chosen for a kind of image, or the app's default.
  choice(kind: Kind): Choice | Promise<Choice>
  saveChoice(kind: Kind, choice: Choice): unknown
  // Whether the app has a text AI set up, and asking it.
  canWrite(): boolean | Promise<boolean>
  writeText(system: string, user: string, signal: AbortSignal): Promise<string>
  // Calls one of background.ts's commands.
  background(command: string, args: object): Promise<any>
  // Keeps every picture drawn, even those not saved, and returns its name.
  store?(data: Uint8Array<ArrayBuffer>, kind: Kind): Promise<string>
}

let app: Connection
export const connectImages = (connection: Connection) => void (app = connection)
export const connection = () => app
// Whether pictures that aren't saved are kept anyway.
export const keepsAll = () => !!app.store

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const randomSeed = () => Math.floor(Math.random() * 1e9)

// --- The job: one picture at a time, shown by every screen ---

export type Job = { kind: Kind; label: string; progress: number; startedAt: number; error?: string; done?: boolean }

let job: Job | null = null
let abort = new AbortController()
const watchers = new Set<() => void>()
function set(next: Job | null) {
  job = next
  watchers.forEach((f) => f())
}
const subscribe = (f: () => void) => (watchers.add(f), () => void watchers.delete(f))

export const useJob = () => useSyncExternalStore(subscribe, () => job)
export const running = (j: Job | null) => !!j && !j.done && !j.error
export const isBusy = () => running(job)
export const clearJob = () => set(null)
export const cancelJob = () => abort.abort()

const LABELS: Record<Kind, string> = { icon: 'Drawing the icon…', monster: 'Drawing the monster…', character: 'Drawing the character…', illustration: 'Drawing…', cover: 'Drawing the cover…' }

// --- Steps ---

const loadStatus = (): Promise<Status> => app.background('images_status', {})

// The choice for a kind, with a model picked if none was chosen.
export function withModel(kind: Kind, choice: Choice, status: Status): Choice {
  return choice.source === 'comfyui' && !choice.model ? { ...choice, model: pickModel(kind, status.comfy?.models ?? []) } : choice
}

const noSignal = new AbortController().signal

// The prompt a request makes. With `ai`, the text AI writes it, if there is one.
export async function write(request: ImageRequest, choice: Choice, ai = true, signal = noSignal) {
  const ready = ai && (await app.canWrite())
  return writePrompt(request, choice, ready ? (system, user) => app.writeText(system, user, signal) : undefined)
}

export const suggest = (request: ImageRequest, signal = noSignal) => ideasFor(request, (system, user) => app.writeText(system, user, signal))

export async function draw(request: ImageRequest, choice: Choice, prompt: string, seed: number, memory = request.memory): Promise<GeneratedImage> {
  if (isBusy()) throw new Error('Another picture is still being drawn.')
  if (choice.source === 'comfyui' && !choice.model) throw new Error('No ComfyUI model found.')
  const { kind, description } = request
  const { signal } = (abort = new AbortController())
  const id = crypto.randomUUID()
  const mine: Job = { kind, label: LABELS[kind], progress: 0, startedAt: Date.now() }
  let current = mine
  const patch = (change: Partial<Job>) => set((current = { ...current, ...change }))
  set(mine)
  const cancel = () => void app.background('images_cancel', { id }).catch(() => {})
  signal.addEventListener('abort', cancel)
  // Also counts the seconds, for sources that don't tell their progress.
  const timer = setInterval(async () => {
    const progress = await app.background('images_progress', { id }).catch(() => 0)
    if (running(current)) patch({ progress })
  }, 1000)
  try {
    const drawing: DrawRequest = { ...choice, prompt, negative: negativeOf(kind, choice), ...sizeFor(kind, choice), seed }
    const data = await app.background('images_draw', { id, request: drawing })
    if (signal.aborted) throw new Error('Stopped')
    const name = await app.store?.(data, kind)
    patch({ done: true, progress: 1 })
    const last = current
    setTimeout(() => job === last && set(null), 1500)
    return { data, description, prompt, name, ...(memory && { memory: { ...memory, seed } }) }
  } catch (e) {
    if (signal.aborted) {
      set(null)
      throw new Error('Stopped')
    }
    patch({ error: errorText(e) })
    throw e
  } finally {
    clearInterval(timer)
    signal.removeEventListener('abort', cancel)
  }
}

// Draws without a screen, with the source last chosen for the kind. `written` is for descriptions
// that are a prompt already, which the text AI needn't write.
export async function generateImage({ written, ...request }: ImageRequest & { written?: boolean }): Promise<GeneratedImage> {
  let choice = await app.choice(request.kind)
  if (choice.source === 'comfyui' && !choice.model) choice = withModel(request.kind, choice, await loadStatus())
  const { prompt, memory } = await write(request, choice, !written)
  return draw(request, choice, prompt, memory?.seed ?? randomSeed(), memory)
}

// --- What the sources are up to ---

const NOTHING: Status = { comfy: null, cloudflare: false }

// Null until known. Checked every few seconds, as ComfyUI may be started meanwhile.
export function useStatus(): Status | null {
  const [status, setStatus] = useState<Status | null>(null)
  useEffect(() => {
    let live = true
    const check = () =>
      loadStatus()
        .catch(() => NOTHING)
        .then((s) => live && setStatus(s))
    check()
    const timer = setInterval(check, 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  return status
}
