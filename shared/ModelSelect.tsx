import { useState } from 'react'

// A model not in the list, like a full model id or one that was retired, stays as an option of its own.
export function ModelSelect({ models, value, onChange }: { models: Record<string, string>; value: string; onChange: (model: string) => void }) {
  const [first] = useState(value)
  const others = [...new Set([first, value])].filter((model) => !(model in models))
  return (
    <select value={value} onChange={(ev) => onChange(ev.target.value)}>
      {Object.entries(models).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      {others.map((id) => <option key={id} value={id}>{id}</option>)}
    </select>
  )
}
