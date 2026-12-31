// Checks of shared/images, which has no tests of its own to run.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { imageCommands } from '../../../../shared/images/background.ts'
import { parseB64, parseCloudflare } from '../../../../shared/images/online.ts'
import { ideasFor, negativeOf, writePrompt, type ImageRequest } from '../../../../shared/images/prompts.ts'
import type { Choice, DrawRequest } from '../../../../shared/images/types.ts'
import { PNG } from './testing.ts'

const COMFY: Choice = { source: 'comfyui', model: 'animagine-xl.safetensors' }
const ONLINE: Choice = { source: 'pollinations', model: '' }

test("reads image servers' answers", () => {
  const png = Buffer.from(PNG)
  assert.deepEqual(parseB64(JSON.stringify({ data: [{ b64_json: 'iVBORw==' }] })), png)
  assert.throws(() => parseB64(JSON.stringify({ error: { message: 'no model loaded' } })), /^Error: no model loaded$/)
  assert.deepEqual(parseCloudflare(JSON.stringify({ result: { image: 'iVBORw==' }, success: true, errors: [] })), png)
})

test('draws with ComfyUI, and cancels only its own picture', async (t) => {
  let done = true
  const posted: [string, any][] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const piece of req) body += piece
    if (req.method === 'POST') posted.push([req.url!, JSON.parse(body)])
    if (req.url!.startsWith('/view')) return res.end(Buffer.from(PNG))
    const checkpoints = { CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors']] } } } }
    const history = done ? { p1: { outputs: { '9': { images: [{ filename: 'x.png' }] } } } } : {}
    res.end(JSON.stringify(req.url === '/prompt' ? { prompt_id: 'p1' } : req.url!.startsWith('/history') ? history : checkpoints))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => (server.closeAllConnections(), server.close()))
  const comfyUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const config = { comfyUrl, launcher: 'x.bat', openai: { baseUrl: '', model: '', apiKey: '' }, cloudflare: { accountId: 'a', apiToken: '' } }
  const commands = imageCommands(() => config, async () => {})
  assert.deepEqual(await commands.images_status(null), { comfy: { url: comfyUrl, alive: true, models: ['a.safetensors'], canStart: true }, cloudflare: false })
  assert.equal((await imageCommands(() => config).images_status(null)).comfy, null, 'not where it cannot run')

  const request: DrawRequest = { ...COMFY, prompt: 'a cat', negative: 'text', width: 64, height: 64, seed: 7 }
  assert.deepEqual(await commands.images_draw({ id: '1', request }), Buffer.from(PNG))
  assert.equal(posted[0][1].prompt['6'].inputs.text, 'a cat')

  done = false
  const drawing = assert.rejects(commands.images_draw({ id: '2', request }), /^Error: Stopped$/)
  await new Promise((r) => setTimeout(r, 300))
  commands.images_cancel({ id: '2' })
  await drawing
  assert.deepEqual(posted.find(([url]) => url === '/interrupt')?.[1], { prompt_id: 'p1' })
})

test('prompts suit their source', async () => {
  const hoodie: ImageRequest = { kind: 'icon', description: 'a black hoodie', style: 'flat colors' }
  const tags = (await writePrompt(hoodie, COMFY)).prompt
  assert.match(tags, /^a black hoodie, no humans, .*, flat colors, masterpiece/)
  assert.match(negativeOf('icon', COMFY), /lowres.*multiple objects/)
  const sentences = (await writePrompt(hoodie, ONLINE)).prompt
  assert.match(sentences, /^a black hoodie\. A game item icon: .* Style: flat colors\.$/)
  assert.equal(negativeOf('icon', ONLINE), '')

  const asked: string[] = []
  const write = async (system: string) => (asked.push(system), 'written')
  await writePrompt(hoodie, COMFY, write)
  await writePrompt(hoodie, ONLINE, write)
  assert.match(asked[0], /Danbooru/)
  assert.match(asked[1], /English sentences/)
  assert.equal((await writePrompt({ kind: 'cover', description: 'x' }, ONLINE, write)).prompt, 'written.')
})

test('a character is described once, then dressed in their gear', async () => {
  const calls: string[] = []
  const write = async (system: string, user: string) => {
    calls.push(user)
    return system.includes('JSON object') ? '```json\n{"person":"red hair","top":"shirt","bottom":"skirt","shoes":"boots"}\n```' : 'dressed'
  }
  const hero: ImageRequest = { kind: 'character', description: 'a redhead', gear: { torso: 'steel armor' }, memory: { tags: '', seed: 3 } }
  const first = await writePrompt(hero, COMFY, write)
  assert.deepEqual(first.memory, { tags: 'red hair', base: { top: 'shirt', bottom: 'skirt', shoes: 'boots' }, seed: 3 })
  await writePrompt({ ...hero, memory: first.memory }, ONLINE, write)
  assert.equal(calls.length, 3, 'not described again')
  const plain = (await writePrompt({ ...hero, gear: { ...hero.gear, head: 'great helm' }, memory: first.memory }, COMFY)).prompt
  assert.match(plain, /^great helm, steel armor, skirt, boots, solo/, 'gear replaces clothes, and a helm hides the hair')
})

test('ideas are read, or refused', async () => {
  const request: ImageRequest = { kind: 'icon', description: 'x' }
  assert.deepEqual(await ideasFor(request, async () => 'Sure: {"options":["a"," b ",""]}'), ['a', 'b'])
  await assert.rejects(ideasFor(request, async () => 'no'), /JSON/)
  await assert.rejects(ideasFor(request, async () => '{"options":[]}'), /couldn't be read/)
})
