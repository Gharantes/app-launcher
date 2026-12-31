// How to prompt each family of ComfyUI model, and the size of each kind of picture. Picked from the
// checkpoint's file name, so any model dropped into ComfyUI's models/checkpoints folder shows up and works.
import type { Choice, Kind } from './types.ts'

export type Family = 'animagine' | 'illustrious' | 'pony' | 'sdxl' | 'sd15'
type Sizes = Record<Kind, { width: number; height: number }>

type Profile = {
  label: string
  // Added around every positive prompt.
  prefix: string
  suffix: string
  negative: string
  sizes: Sizes
  steps: number
  cfg: number
  sampler: string
  scheduler: string
  // "CLIP skip 2", which Pony models expect.
  clipSkip: boolean
  // Rough seconds per image on an 8 GB card.
  seconds: number
}

const BAD = 'lowres, bad anatomy, bad hands, extra fingers, missing fingers, extra limbs, text, error, cropped, signature, watermark, username, blurry, jpeg artifacts'

const size = (width: number, height: number) => ({ width, height })
const XL_SIZES: Sizes = { icon: size(1024, 1024), monster: size(1024, 1024), character: size(832, 1216), illustration: size(1152, 896), cover: size(896, 1152) }
const SD15_SIZES: Sizes = { icon: size(512, 512), monster: size(512, 512), character: size(512, 768), illustration: size(768, 576), cover: size(576, 768) }
const ONLINE_SIZES: Sizes = { ...XL_SIZES, illustration: size(1024, 768), cover: size(768, 1024) }

const XL = { prefix: '', suffix: '', sizes: XL_SIZES, steps: 26, cfg: 5.5, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: false, seconds: 50 }

const PROFILES: Record<Family, Profile> = {
  animagine: {
    ...XL,
    label: 'Animagine XL (anime)',
    suffix: 'masterpiece, high score, great score, absurdres',
    negative: `${BAD}, worst quality, low quality, low score, bad score, average score`
  },
  illustrious: {
    ...XL,
    label: 'Illustrious / NoobAI XL (anime)',
    suffix: 'masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest',
    negative: `${BAD}, worst quality, low quality, displeasing, very displeasing`
  },
  pony: {
    ...XL,
    label: 'Pony Diffusion V6 XL (anime/cartoon)',
    prefix: 'score_9, score_8_up, score_7_up, source_anime',
    negative: `${BAD}, score_4, score_5, score_6, 3d, realistic`,
    cfg: 7,
    clipSkip: true
  },
  sdxl: {
    ...XL,
    label: 'SDXL model',
    suffix: 'high quality, detailed',
    negative: `${BAD}, worst quality, low quality`,
    cfg: 6,
    sampler: 'dpmpp_2m',
    scheduler: 'karras'
  },
  sd15: {
    label: 'SD 1.5 model (fast, lower detail)',
    prefix: '',
    suffix: 'masterpiece, best quality',
    negative: `${BAD}, worst quality, low quality, deformed`,
    sizes: SD15_SIZES,
    steps: 24,
    cfg: 7,
    sampler: 'dpmpp_2m',
    scheduler: 'karras',
    clipSkip: false,
    seconds: 8
  }
}

export function familyOf(model: string): Family {
  const n = model.toLowerCase()
  if (n.includes('pony')) return 'pony'
  if (n.includes('animagine')) return 'animagine'
  if (n.includes('illustrious') || n.includes('noob')) return 'illustrious'
  return n.includes('xl') ? 'sdxl' : 'sd15'
}

export const profileFor = (model: string): Profile => PROFILES[familyOf(model)]

// "animagine-xl-4.0-opt.safetensors" -> "animagine-xl-4.0-opt"
export const modelName = (model: string) => model.replace(/\.(safetensors|ckpt)$/i, '').replace(/^.*[\\/]/, '')

// The model used until one is chosen: a fast one for small pictures, an anime one for the rest.
export function pickModel(kind: Kind, models: string[]): string {
  const wanted: Family = kind === 'icon' || kind === 'monster' ? 'sd15' : 'animagine'
  return models.find((m) => familyOf(m) === wanted) ?? models[0] ?? ''
}

export const sizeFor = (kind: Kind, { source, model }: Choice) => (source === 'comfyui' ? profileFor(model).sizes : ONLINE_SIZES)[kind]
