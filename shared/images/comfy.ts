// Minimal ComfyUI API client: list models, queue a text-to-image workflow, follow its progress over
// the websocket and fetch the finished picture.
import { profileFor } from './profiles.ts'
import type { DrawRequest } from './types.ts'

const trim = (url: string) => url.replace(/\/+$/, '')

export async function comfyAlive(url: string): Promise<boolean> {
  try {
    return (await fetch(`${trim(url)}/system_stats`, { signal: AbortSignal.timeout(2500) })).ok
  } catch {
    return false
  }
}

// Checkpoint files installed in ComfyUI/models/checkpoints.
export async function listCheckpoints(url: string): Promise<string[]> {
  const r = await fetch(`${trim(url)}/object_info/CheckpointLoaderSimple`)
  if (!r.ok) throw new Error(`ComfyUI answered ${r.status}`)
  const j: any = await r.json()
  return j?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? []
}

// The API-format graph: checkpoint -> prompts -> sampler -> decode -> save.
export function workflow(req: DrawRequest) {
  const p = profileFor(req.model)
  const clip = p.clipSkip ? ['10', 0] : ['4', 1]
  const graph: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: req.model } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: req.prompt, clip } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: req.negative, clip } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: req.width, height: req.height, batch_size: 1 } },
    '3': {
      class_type: 'KSampler',
      inputs: { seed: req.seed, steps: p.steps, cfg: p.cfg, sampler_name: p.sampler, scheduler: p.scheduler, denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] }
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'app', images: ['8', 0] } }
  }
  if (p.clipSkip) graph['10'] = { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -2, clip: ['4', 1] } }
  return graph
}

// Runs one generation and returns the picture. `onProgress` gets 0..1 while sampling.
export async function drawWithComfy(url: string, req: DrawRequest, onProgress: (p: number) => void, signal: AbortSignal): Promise<Buffer> {
  const base = trim(url)
  const clientId = crypto.randomUUID()
  let ws: WebSocket | null = null
  try {
    ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?clientId=${clientId}`)
    ws.onerror = () => {}
  } catch {
    // Progress is optional: the result is polled for.
  }
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  let id = ''
  // Only this picture: another app may be using the same ComfyUI.
  const stop = () => {
    if (!id) return
    post('/queue', { delete: [id] }).catch(() => {})
    post('/interrupt', { prompt_id: id }).catch(() => {})
  }
  signal.addEventListener('abort', stop)
  try {
    const res = await post('/prompt', { prompt: workflow(req), client_id: clientId }).catch(() => {
      throw new Error(`ComfyUI isn't answering at ${url}`)
    })
    const queued: any = await res.json().catch(() => ({}))
    if (!res.ok || !queued.prompt_id) {
      const nodes = Object.keys(queued.node_errors ?? {}).length ? JSON.stringify(queued.node_errors) : ''
      throw new Error(`ComfyUI rejected the job: ${queued.error?.message || nodes || `HTTP ${res.status}`}`)
    }
    id = queued.prompt_id
    // Cancelled while it was being queued.
    if (signal.aborted) stop()
    if (ws)
      ws.onmessage = (ev) => {
        // The others are previews.
        if (typeof ev.data !== 'string') return
        const m = JSON.parse(ev.data)
        if (m.type === 'progress' && m.data?.prompt_id === id) onProgress(m.data.value / m.data.max)
      }
    for (;;) {
      if (signal.aborted) throw new Error('Stopped')
      await new Promise((r) => setTimeout(r, 1000))
      const history: any = await fetch(`${base}/history/${id}`).then((r) => r.json()).catch(() => null)
      const job = history?.[id]
      if (!job) continue
      if (signal.aborted) throw new Error('Stopped')
      if (job.status?.status_str === 'error') {
        const why = job.status.messages?.find(([type]: [string]) => type === 'execution_error')?.[1]?.exception_message
        throw new Error(`Generation failed: ${why ?? 'unknown error'}`)
      }
      const img = job.outputs?.['9']?.images?.[0]
      if (!img) continue
      const picture = await fetch(`${base}/view?${new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' })}`)
      if (!picture.ok) throw new Error(`ComfyUI answered ${picture.status}`)
      return Buffer.from(await picture.arrayBuffer())
    }
  } finally {
    signal.removeEventListener('abort', stop)
    ws?.close()
  }
}
