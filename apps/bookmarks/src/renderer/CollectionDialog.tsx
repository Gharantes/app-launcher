import { useState } from 'react'
import { within } from '../core/library.ts'
import { COLORS, type Color } from '../core/types.ts'
import { useStore } from './store.ts'
import { CollectionSelect, Dialog } from './ui.tsx'

/** Creates a collection, or edits the one with `id`. */
export function CollectionDialog({ id, parentId, close }: { id?: string; parentId: string | null; close: () => void }) {
  const { library, nodes, collections, run, go } = useStore()
  const old = library.collections[id ?? '']
  const [name, setName] = useState(old?.name ?? '')
  const [parent, setParent] = useState(library.collections[parentId ?? ''] ? parentId : null)
  const [color, setColor] = useState<Color>(() => {
    const uses = (c: Color) => collections.filter((o) => o.color === c).length
    return old?.color ?? COLORS.toSorted((a, b) => uses(a) - uses(b))[0]
  })
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const values = { name: name.trim(), color, parentId: parent }
    if (!values.name) return
    close()
    if (old) return void run('changeCollection', old.id, values)
    const added = await run('addCollection', values)
    if (added) go({ name: 'collection', id: added })
  }
  return (
    <Dialog title={old ? 'Edit collection' : 'New collection'} close={close}>
      <form onSubmit={save}>
        <label className="field"><span>Name</span><input autoFocus required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <fieldset className="colors">
          <legend>Ribbon</legend>
          {COLORS.map((c) => (
            <label key={c} title={c}><input type="radio" name="color" aria-label={c} checked={c === color} onChange={() => setColor(c)} /><i className="ribbon" data-color={c} /></label>
          ))}
        </fieldset>
        <CollectionSelect label="Inside" none="Nothing (top level)" value={parent} choose={setParent} without={old && within(nodes, old.id)} />
        <footer><button type="button" onClick={close}>Cancel</button><button className="primary">{old ? 'Save' : 'Create'}</button></footer>
      </form>
    </Dialog>
  )
}
