// The sources that aren't ComfyUI: Pollinations, Cloudflare Workers AI and OpenAI-compatible servers.
import type { DrawRequest, ImageConfig } from './types.ts'

const bearer = (key: string): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {})

function parseJson(text: string): any {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// Sends a request, giving up when cancelled; returns the body of a successful response.
async function request(url: string | URL, init: RequestInit, signal: AbortSignal): Promise<Buffer> {
  let res, body
  try {
    res = await fetch(url, { ...init, headers: { 'user-agent': 'image-generator', ...init.headers }, signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]) })
    body = Buffer.from(await res.arrayBuffer())
  } catch (e) {
    throw new Error(signal.aborted ? 'Stopped' : `Could not reach the image server (${(e as any)?.cause?.message || (e as Error).message})`)
  }
  if (res.ok) return body
  const json = parseJson(body.toString())
  // OpenAI-style {"error": {...}}, or Cloudflare's {"errors": [...]}.
  throw new Error(json?.error?.message ?? json?.errors?.[0]?.message ?? `${res.status} ${res.statusText}: ${body.toString().slice(0, 500)}`)
}

// Reads `data[0].b64_json` from an OpenAI-style images response.
export function parseB64(body: string): Buffer {
  const json = parseJson(body)
  if (!json) throw new Error('The image server did not return JSON')
  if (json.error) throw new Error(json.error.message ?? JSON.stringify(json.error))
  const b64 = json.data?.[0]?.b64_json
  if (typeof b64 !== 'string') throw new Error('The image server returned no b64_json image')
  return Buffer.from(b64, 'base64')
}

// Reads `result.image` (base64) from a Workers AI response.
export function parseCloudflare(body: string): Buffer {
  const json = parseJson(body)
  if (!json) throw new Error('Cloudflare did not return JSON')
  if (typeof json.result?.image !== 'string') throw new Error('Cloudflare returned no image')
  return Buffer.from(json.result.image, 'base64')
}

// Draws with the request's source and returns the picture.
export async function drawOnline(cfg: ImageConfig, { source, prompt, width, height, seed }: DrawRequest, signal: AbortSignal): Promise<Buffer> {
  if (source === 'openai') {
    const { baseUrl, model, apiKey } = cfg.openai
    const body = JSON.stringify({ prompt, n: 1, size: `${width}x${height}`, response_format: 'b64_json', ...(model && { model }) })
    const headers = { 'content-type': 'application/json', ...bearer(apiKey) }
    return parseB64((await request(`${baseUrl.replace(/\/+$/, '')}/images/generations`, { method: 'POST', headers, body }, signal)).toString())
  }
  if (source === 'cloudflare') {
    const { accountId, apiToken } = cfg.cloudflare
    if (!accountId || !apiToken) throw new Error('Add your Cloudflare account ID and API token in Settings')
    // FLUX.2 [klein] takes form fields; sides must be 256-1920.
    const side = (n: number) => String(Math.min(Math.max(n, 256), 1920))
    const body = new FormData()
    for (const [name, value] of [['prompt', prompt], ['width', side(width)], ['height', side(height)]]) body.set(name, value)
    const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`
    return parseCloudflare((await request(url, { method: 'POST', headers: bearer(apiToken), body }, signal)).toString())
  }
  // Pollinations' anonymous endpoint.
  const url = new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}`)
  url.search = String(new URLSearchParams({ width: String(width), height: String(height), nologo: 'true', seed: String(seed) }))
  return request(url, {}, signal)
}
