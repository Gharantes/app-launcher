export const REPO = 'Gharantes/app-launcher'

export interface App {
  name: string
  /** Its releases are tagged `<id>-v1.2.3`. The same as `name` in its package.json. */
  id: string
  /** What it can be released for. */
  platforms: string[]
}

/** The apps with releases, by folder in apps/. The options of release.yml repeat the folders. */
export const APPS: Record<string, App> = {
  bookmarks: { name: 'Bookmarks', id: 'bookmarks', platforms: ['both', 'linux', 'windows'] },
  collection: { name: 'Collection', id: 'collection', platforms: ['windows'] },
  'habit-rpg': { name: 'Habit RPG', id: 'habit-rpg', platforms: ['both', 'linux', 'windows'] },
  // Both, as its release is GitHub's "Latest" and must have every installer.
  launcher: { name: 'App Launcher', id: 'app-launcher', platforms: ['both'] },
  'mochi-clone': { name: 'Mochi Clone', id: 'mochi-clone', platforms: ['both', 'linux', 'windows'] },
  'obsidian-clone': { name: 'Obsidian Clone', id: 'obsidian-clone', platforms: ['both', 'linux', 'windows'] },
  'smartgit-clone': { name: 'SmartGit Clone', id: 'smartgit-clone', platforms: ['both', 'linux', 'windows'] },
}

export interface Job {
  name: string
  status: string
  conclusion: string | null
  steps?: { name: string; status: string; conclusion: string | null }[]
}

export interface Row {
  name: string
  state: 'waiting' | 'running' | 'done' | 'failed'
  detail: string
}

export const isVersion = (version: string) => /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/.test(version)

export function compareVersions(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** Why this version cannot be released, or null when it can. */
export function versionProblem(version: string, used: string[]): string | null {
  if (!isVersion(version)) return 'Use three numbers, like 1.2.3.'
  if (used.includes(version)) return `${version} was already released.`
  const highest = used.toSorted(compareVersions).at(-1)
  return highest && compareVersions(version, highest) < 0 ? `Must be higher than ${highest}.` : null
}

const fraction = (job?: Job) => {
  if (job?.status === 'completed') return 1
  const steps = job?.steps ?? []
  return steps.length ? steps.filter((s) => s.status === 'completed').length / steps.length : 0
}

function toRow(name: string, job?: Job): Row {
  if (!job) return { name, state: 'waiting', detail: 'Waiting' }
  const steps = job.steps ?? []
  if (job.status === 'completed') {
    if (job.conclusion === 'success') return { name, state: 'done', detail: 'Done' }
    const failed = steps.find((s) => s.conclusion === 'failure')
    return { name, state: 'failed', detail: failed ? `Failed at: ${failed.name}` : `Stopped (${job.conclusion})` }
  }
  const current = steps.findIndex((s) => s.status !== 'completed')
  if (job.status !== 'in_progress' || current < 0) {
    return { name, state: 'waiting', detail: 'Waiting for a GitHub machine' }
  }
  return { name, state: 'running', detail: `Step ${current + 1} of ${steps.length}: ${steps[current].name}` }
}

/** Progress of the GitHub run: the builds are 90% of it, publishing is the rest. */
export function summarize(jobs: Job[], builds: string[]): { value: number; rows: Row[] } {
  const find = (name: string) => jobs.find((j) => j.name === name)
  const built = builds.reduce((sum, name) => sum + fraction(find(name)), 0) / builds.length
  return {
    value: built * 0.9 + fraction(find('Publish')) * 0.1,
    rows: [...builds, 'Publish'].map((name) => toRow(name, find(name))),
  }
}

// What electron-builder writes for each system, and the apps' updaters read.
const UPDATE_FILES = ['latest.yml', 'latest-linux.yml']

/**
 * The update files of a release, from the ones just built and the previous release's. They point at
 * their own release, since a system that was not built keeps its previous file.
 */
export function updateFiles(tag: string, built: Record<string, string>, previous: Record<string, string>): Record<string, string> {
  if (!UPDATE_FILES.some((name) => built[name])) throw new Error('No update files (latest*.yml) were built.')
  const files: Record<string, string> = {}
  for (const name of UPDATE_FILES) {
    const text = built[name]?.replace(/^([\s-]*(?:url|path): )(\S+)$/gm, `$1https://github.com/${REPO}/releases/download/${tag}/$2`) ?? previous[name]
    if (text) files[name] = text
  }
  return files
}
