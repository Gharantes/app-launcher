// Runs in an app's background process, as pages can't reach every source and shouldn't hold its keys.
// The commands engine.ts calls, for the app to offer to its page.
import { comfyAlive, drawWithComfy, listCheckpoints } from './comfy.ts'
import { drawOnline } from './online.ts'
import type { DrawRequest, ImageConfig, Status } from './types.ts'

// PNG, JPEG, WebP or GIF, by its first bytes.
const isImage = (data: Buffer) => ['89504e47', 'ffd8ff', '52494646', '47494638'].some((start) => data.toString('hex', 0, 4).startsWith(start))

// `config` gets the command's arguments, for apps whose page holds the settings. `startComfy` runs
// ComfyUI's launcher; without it, ComfyUI isn't offered.
export function imageCommands<A = unknown>(config: (args: A) => ImageConfig, startComfy?: (launcher: string) => Promise<void>) {
  const jobs = new Map<string, { abort: AbortController; progress: number }>()
  return {
    async images_status(args: A): Promise<Status> {
      const cfg = config(args)
      const alive = !!startComfy && (await comfyAlive(cfg.comfyUrl))
      const models = alive ? await listCheckpoints(cfg.comfyUrl).catch(() => []) : []
      return { comfy: startComfy ? { url: cfg.comfyUrl, alive, models, canStart: !!cfg.launcher } : null, cloudflare: !!cfg.cloudflare.accountId && !!cfg.cloudflare.apiToken }
    },
    images_start_comfy: async (args: A) => startComfy?.(config(args).launcher),
    async images_draw(args: A & { id: string; request: DrawRequest }): Promise<Buffer> {
      const job = { abort: new AbortController(), progress: 0 }
      jobs.set(args.id, job)
      try {
        const cfg = config(args)
        const { signal } = job.abort
        const data = await (args.request.source === 'comfyui' ? drawWithComfy(cfg.comfyUrl, args.request, (p) => void (job.progress = p), signal) : drawOnline(cfg, args.request, signal))
        if (!isImage(data)) throw new Error('The image server did not return an image')
        return data
      } finally {
        jobs.delete(args.id)
      }
    },
    // 0..1; stays at 0 with sources that don't tell.
    images_progress: ({ id }: { id: string }) => jobs.get(id)?.progress ?? 0,
    images_cancel: ({ id }: { id: string }) => jobs.get(id)?.abort.abort()
  }
}
