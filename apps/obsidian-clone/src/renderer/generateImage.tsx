import { createRoot } from 'react-dom/client'
import { ImageGenerator } from '../../../../shared/images/ImageGenerator.tsx'
import { connectImages } from '../../../../shared/images/engine.ts'
import type { Kind } from '../../../../shared/images/types.ts'
import type { Settings } from './api.ts'
import { textReady } from './settings.ts'
import { modal } from './ui.ts'

const { api } = window

connectImages({
  async choice(kind) {
    const { image } = await api.settings.get()
    return image.choices[kind] ?? { source: image.provider, model: '' }
  },
  async saveChoice(kind, choice) {
    const s: Settings = await api.settings.get()
    await api.settings.set({ ...s, image: { ...s.image, choices: { ...s.image.choices, [kind]: choice } } })
  },
  canWrite: textReady,
  writeText: api.ai.write,
  background: api.images.background
})

// Generates an image in a dialog and saves it into `folder`; resolves to its path, or null when discarded.
export function generateImage(title: string, kind: Kind, description = '', folder = ''): Promise<string | null> {
  return new Promise((resolve) => {
    let path: string | null = null
    const dlg = modal(title, [], [], () => {
      root.unmount()
      resolve(path)
    })
    dlg.box.classList.add('generate')
    const body = document.createElement('div')
    dlg.box.querySelector('footer')!.replaceWith(body)
    const root = createRoot(body)
    root.render(
      <ImageGenerator
        kind={kind}
        description={description}
        onSave={async ({ data }) => {
          path = await api.images.drop(folder, new File([data], `AI image ${Date.now()}`))
        }}
        onClose={dlg.close}
      />
    )
  })
}
