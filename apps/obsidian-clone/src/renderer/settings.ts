import { PROVIDERS, type Provider } from '../../../../shared/providers.ts'
import type { ApiConfig, Settings } from './api.ts'
import { h } from './ui.ts'

const { api } = window

// A provider's saved settings over its defaults.
export const apiOf = (ai: Settings['ai'], a: Provider) =>
  ({ baseUrl: a.baseUrl, model: Object.keys(a.models ?? {})[0] ?? '', apiKey: '', ...(ai.apis[a.id] as ApiConfig | undefined) })

// Claude Code is a program on the computer.
const AI_SOURCES: Record<string, string> = { ...(!api.phone && { 'claude-code': 'Claude Code' }), ...Object.fromEntries(PROVIDERS.map((a) => [a.id, a.name])) }
// Why a text provider can't be used, or ''.
async function problem(ai: Settings['ai'], id: string): Promise<string> {
  if (id === 'claude-code') return ai.claudePath || (await api.ai.detectClaude()) ? '' : 'not installed'
  const a = PROVIDERS.find((a) => a.id === id)
  if (!a) return ''
  if (a.local) return (await api.ai.models(id, a.baseUrl)).length ? '' : 'no models found'
  return apiOf(ai, a).apiKey ? '' : 'no API key'
}
// Whether the selected text provider can be used.
export async function textReady(): Promise<boolean> {
  const { ai } = await api.settings.get()
  return !(await problem(ai, ai.provider))
}

const IMAGE_SOURCES = { pollinations: 'Pollinations', cloudflare: 'Cloudflare Workers AI', openai: 'OpenAI-compatible' }

// `claude --model` aliases (each is the latest version) and `--effort` levels; '' is Claude Code's default.
const CLAUDE_MODELS = { '': 'Default model', fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }
const EFFORTS = { '': 'Default effort', low: 'Low effort', medium: 'Medium effort', high: 'High effort', xhigh: 'Extra high effort', max: 'Max effort' }
const MODEL_TITLE = 'Claude model, always its latest version'
const EFFORT_TITLE = 'How hard Claude thinks: more is slower and uses more of your plan, but writes better'

// A value not in the list, like a full model id, is kept as its own option.
function setValue(sel: HTMLSelectElement, value: string) {
  if (![...sel.options].some((o) => o.value === value)) sel.append(h('option', { value, textContent: value }))
  sel.value = value
}
function select(options: Record<string, string>, value: string, title = '') {
  const sel = h('select', { title }, ...Object.entries(options).map(([value, textContent]) => h('option', { value, textContent })))
  setValue(sel, value)
  return sel
}

// Sidebar pickers for where text is generated and its model (and, with Claude Code, effort).
// Changes are saved to settings; they re-read settings on focus so the Settings dialog's changes show up.
// Providers that can't be used are disabled; `onReady` is told whether the selected one can.
export function textPickers(onReady: (ready: boolean) => void): HTMLElement[] {
  const source = select(AI_SOURCES, Object.keys(AI_SOURCES)[0], 'Where text is generated')
  const model = select(CLAUDE_MODELS, '', MODEL_TITLE)
  const effort = select(EFFORTS, '', EFFORT_TITLE)
  const apiModel = h('select', { class: 'model', title: 'Model' })
  const current = () => PROVIDERS.find((a) => a.id === source.value)
  // Models found on local servers, kept so the list shows right away next time.
  const found: Record<string, Record<string, string>> = {}
  const fill = (options: Record<string, string>, value: string) => {
    if (Object.keys(options).join('\n') !== [...apiModel.options].map((o) => o.value).join('\n'))
      apiModel.replaceChildren(...Object.entries(options).map(([value, textContent]) => h('option', { value, textContent })))
    if (value) setValue(apiModel, value)
  }
  const sync = (s: Settings) => {
    const a = current()
    model.hidden = effort.hidden = !!a
    apiModel.hidden = !a
    if (!a) return
    const saved = apiOf(s.ai, a).model
    if (a.models) {
      // A model dropped from the list (retired, or an old default) moves to the current default.
      fill(a.models, saved in a.models ? saved : Object.keys(a.models)[0])
      if (apiModel.value !== saved) apiModel.onchange?.(new Event('change'))
      return
    }
    fill(found[a.id] ?? {}, saved)
    api.ai.models(a.id).then((ids) => {
      if (current() !== a) return
      found[a.id] = ids.length ? Object.fromEntries(ids.map((id) => [id, id])) : { '': 'No models found. Is the server running?' }
      fill(found[a.id], saved)
      // Nothing picked yet (or it was removed from the server): use the first model it has.
      if (ids.length && !ids.includes(saved)) {
        apiModel.value = ids[0]
        apiModel.onchange?.(new Event('change'))
      }
    })
  }
  const ready = () => onReady(!source.selectedOptions[0]?.disabled)
  const check = (ai: Settings['ai']) => {
    for (const o of source.options)
      problem(ai, o.value).then((why) => {
        const text = (AI_SOURCES[o.value] ?? o.value) + (why && ` — ${why}`)
        if (o.textContent !== text) o.textContent = text
        o.disabled = !!why
        ready()
      })
  }
  const load = async () => {
    const s = await api.settings.get()
    setValue(source, s.ai.provider)
    setValue(model, s.ai.claudeModel)
    setValue(effort, s.ai.claudeEffort)
    sync(s)
    check(s.ai)
  }
  const save = async (change: (ai: Settings['ai']) => Partial<Settings['ai']>) => {
    const s = await api.settings.get()
    return api.settings.set({ ...s, ai: { ...s.ai, ...change(s.ai) } })
  }
  for (const el of [source, model, effort, apiModel]) el.onfocus = load
  // A key may have been added, or a local server started.
  window.addEventListener('focus', load)
  window.addEventListener('settings-closed', load)
  // Picking an API saves its defaults too, so it works without opening Settings (local servers need no key).
  source.onchange = async () => {
    ready()
    const a = current()
    sync(await save((ai) => ({ provider: source.value, apis: a ? { ...ai.apis, [a.id]: apiOf(ai, a) } : ai.apis })))
  }
  model.onchange = () => save(() => ({ claudeModel: model.value }))
  effort.onchange = () => save(() => ({ claudeEffort: effort.value }))
  apiModel.onchange = () => {
    const a = current()
    if (a) save((ai) => ({ apis: { ...ai.apis, [a.id]: { ...apiOf(ai, a), model: apiModel.value } } }))
  }
  load()
  return [source, model, effort, apiModel]
}

// Compact image provider dropdown; changing it saves the choice to settings.
export function imagePicker(): HTMLSelectElement {
  const sel = select(IMAGE_SOURCES, 'pollinations', 'Where images are generated')
  // Re-read on focus so changes made in the Settings dialog show up.
  const load = async () => {
    const { image } = await api.settings.get()
    sel.value = image.provider
    const o = [...sel.options].find((o) => o.value === 'cloudflare')!
    o.disabled = !image.cloudflare.accountId || !image.cloudflare.apiToken
    o.textContent = IMAGE_SOURCES.cloudflare + (o.disabled ? ' — not set up' : '')
  }
  sel.onfocus = load
  sel.onchange = async () => {
    const s = await api.settings.get()
    await api.settings.set({ ...s, image: { ...s.image, provider: sel.value as Settings['image']['provider'] } })
  }
  load()
  return sel
}
