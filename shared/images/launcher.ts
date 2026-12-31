// Apart from background.ts, as the phone app has no programs to start.
import { existsSync } from 'node:fs'
import { extname } from 'node:path'

// Starts ComfyUI through the user's script, in a window of its own. `open` opens a file as a
// double-click does and resolves to an error or ''.
export async function startLauncher(script: string, open: (path: string) => Promise<string>) {
  if (!/^\.(bat|cmd)$/i.test(extname(script)) || !existsSync(script)) throw new Error(`Launcher not found (needs a .bat): ${script}`)
  const error = await open(script)
  if (error) throw new Error(error)
}
