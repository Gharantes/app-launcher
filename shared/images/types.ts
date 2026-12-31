// What the page and the background process say to each other about images.

export type Kind = 'icon' | 'monster' | 'character' | 'illustration' | 'cover'
export type Source = 'comfyui' | 'pollinations' | 'cloudflare' | 'openai'
// `model` is a ComfyUI checkpoint; empty picks one that suits what's drawn.
export type Choice = { source: Source; model: string }

export type DrawRequest = { source: Source; model: string; prompt: string; negative: string; width: number; height: number; seed: number }

export type ImageConfig = {
  comfyUrl: string
  // The .bat that starts ComfyUI.
  launcher: string
  openai: { baseUrl: string; model: string; apiKey: string }
  cloudflare: { accountId: string; apiToken: string }
}

// `comfy` is null where ComfyUI can't run, like on a phone.
export type Status = { comfy: { url: string; alive: boolean; models: string[]; canStart: boolean } | null; cloudflare: boolean }
