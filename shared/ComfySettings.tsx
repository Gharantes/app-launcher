import './settings.css'

type Config = { comfyUrl: string; launcher: string }

// The ComfyUI that draws images on this computer.
export function ComfySettings({ value, onChange }: { value: Config; onChange: (change: Partial<Config>) => void }) {
  return (
    <div className="shared-settings">
      <p>Obsidian Clone and Habit RPG can generate images with ComfyUI, on your own graphics card. Choose it and its model when you generate an image.</p>
      <label>
        <span>Address</span>
        <input value={value.comfyUrl} placeholder="http://127.0.0.1:8188" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ comfyUrl: ev.target.value })} />
      </label>
      <label>
        <span>Launcher (.bat)</span>
        <input value={value.launcher} placeholder="C:\ComfyUI\start.bat" autoComplete="off" spellCheck={false} onChange={(ev) => onChange({ launcher: ev.target.value })} />
      </label>
      <p>The launcher is the script that starts ComfyUI, for when it isn't running.</p>
    </div>
  )
}
