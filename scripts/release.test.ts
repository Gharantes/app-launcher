import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { APPS, summarize, updateFiles, versionProblem, type Job } from './release.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('the app list matches the apps and the workflow', () => {
  for (const [folder, { id }] of Object.entries(APPS)) {
    assert.equal(JSON.parse(read(`apps/${folder}/package.json`)).name, id)
    // The one app that release.yml installs with pnpm.
    const lockfile = folder === 'smartgit-clone' ? 'pnpm-lock.yaml' : 'package-lock.json'
    assert.ok(existsSync(new URL(`../apps/${folder}/${lockfile}`, import.meta.url)), folder)
  }
  const options = read('.github/workflows/release.yml').match(/type: choice\s+options: \[(.*)\]/)![1]
  assert.deepEqual(options.split(', '), Object.keys(APPS))
})

test('only versions above the highest released one are allowed', () => {
  const used = ['0.9.0', '0.10.0', '0.2.0']
  assert.equal(versionProblem('0.10.1', used), null)
  assert.equal(versionProblem('1.0.0', used), null)
  assert.equal(versionProblem('0.1.0', []), null)
  assert.match(versionProblem('0.2.0', used)!, /already released/)
  assert.match(versionProblem('0.9.5', used)!, /higher than 0\.10\.0/)
  for (const bad of ['', '1', '1.2', 'v1.2.3', '1.2.3-beta', '01.2.3', '1.2.3; ls']) {
    assert.match(versionProblem(bad, used)!, /three numbers/, bad)
  }
})

test('progress follows the GitHub jobs', () => {
  const step = (name: string, status: string, conclusion: string | null = null) => ({ name, status, conclusion })
  const builds = ['Build linux', 'Build windows']
  assert.equal(summarize([], builds).value, 0)

  const jobs: Job[] = [
    { name: 'Build linux', status: 'completed', conclusion: 'success', steps: [] },
    {
      name: 'Build windows',
      status: 'in_progress',
      conclusion: null,
      steps: [step('Test', 'completed', 'success'), step('Package', 'in_progress')],
    },
  ]
  const half = summarize(jobs, builds)
  assert.ok(Math.abs(half.value - 0.675) < 1e-9)
  assert.deepEqual(half.rows.map((r) => r.detail), ['Done', 'Step 2 of 2: Package', 'Waiting'])

  const failed: Job = {
    name: 'Build linux',
    status: 'completed',
    conclusion: 'failure',
    steps: [step('Test', 'completed', 'failure')],
  }
  assert.deepEqual(summarize([failed], ['Build linux']).rows[0], {
    name: 'Build linux',
    state: 'failed',
    detail: 'Failed at: Test',
  })
})

const yml = (file: string) => `version: 0.1.0
files:
  - url: ${file}
    sha512: abc/url==
    size: 5
path: ${file}
sha512: abc/url==
releaseDate: '2026-01-01T00:00:00.000Z'
`
const TAG = 'obsidian-clone-v0.1.0'
const url = (file: string) => `https://github.com/Gharantes/app-launcher/releases/download/${TAG}/${file}`
const WINDOWS = { 'latest.yml': yml('app-setup.exe') }
const LINUX = { 'latest-linux.yml': yml('app.AppImage') }

test('update files point at the installers of their release', () => {
  assert.deepEqual(updateFiles(TAG, { ...LINUX, ...WINDOWS }, {}), {
    'latest.yml': yml(url('app-setup.exe')),
    'latest-linux.yml': yml(url('app.AppImage')),
  })
})

test('a release for one system keeps the update file of the other', () => {
  const previous = { 'latest.yml': 'windows', 'latest-linux.yml': 'linux' }
  assert.deepEqual(updateFiles(TAG, LINUX, previous), { 'latest.yml': 'windows', 'latest-linux.yml': yml(url('app.AppImage')) })
  assert.deepEqual(updateFiles(TAG, WINDOWS, previous), { 'latest.yml': yml(url('app-setup.exe')), 'latest-linux.yml': 'linux' })
  assert.deepEqual(Object.keys(updateFiles(TAG, LINUX, {})), ['latest-linux.yml'])
})

test('a release without update files is refused', () => {
  assert.throws(() => updateFiles(TAG, {}, { 'latest.yml': 'windows' }), /update files/)
})
