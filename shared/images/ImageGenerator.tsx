import { useEffect, useRef, useState, type ReactNode } from 'react'
import './images.css'
import { cancelJob, clearJob, connection, draw, errorText, keepsAll, randomSeed, running, suggest, useJob, useStatus, withModel, write, type GeneratedImage, type Job } from './engine.ts'
import { modelName, profileFor } from './profiles.ts'
import { negativeOf, targetOf, type ImageRequest, type Memory } from './prompts.ts'
import type { Choice, Source, Status } from './types.ts'

const SOURCES: Record<Source, string> = { comfyui: 'ComfyUI', pollinations: 'Pollinations', cloudflare: 'Cloudflare Workers AI', openai: 'OpenAI-compatible' }

type Props = ImageRequest & {
  // Shows what the new image replaces, beside it.
  showCurrent?: boolean
  // An image's address, or what to show instead of one.
  current?: ReactNode
  // Puts the image where it belongs; the generator closes once it's done, or shows its error.
  onSave: (image: GeneratedImage) => unknown
  onClose: () => void
}

// Generates an image: describes it, writes its prompt, draws it with the source picked, and tries again
// until it's saved. It has no dialog of its own, so it fits a tab as well.
export function ImageGenerator({ showCurrent, current, onSave, onClose, ...request }: Props) {
  const { kind } = request
  const status = useStatus()
  const job = useJob()
  const [description, setDescription] = useState(request.description)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const [prompt, setPrompt] = useState('')
  const [memory, setMemory] = useState<Memory>()
  const [ideas, setIdeas] = useState<string[]>([])
  const [canWrite, setCanWrite] = useState(true)
  const [step, setStep] = useState<'' | 'ideas' | 'prompt' | 'draw' | 'save'>('')
  const [error, setError] = useState('')
  const [image, setImage] = useState<GeneratedImage | null>(null)
  const preview = useUrl(image)
  const drawing = useRef(false)
  const closed = useRef<AbortController>(null)

  useEffect(() => {
    closed.current = new AbortController()
    Promise.resolve(connection().choice(kind)).then(setChosen, (e) => setError(errorText(e)))
    Promise.resolve(connection().canWrite()).then(setCanWrite, () => setCanWrite(false))
    return () => {
      closed.current?.abort()
      if (drawing.current) cancelJob()
    }
  }, [kind])

  const choice = chosen && status && withModel(kind, chosen, status)
  const comfy = chosen?.source === 'comfyui' ? status?.comfy : undefined
  const busy = step !== '' || running(job)
  const usable = !!choice && !!description.trim() && (choice.source !== 'comfyui' || !!choice.model)
  // Someone described anew isn't who was drawn before.
  const asked: ImageRequest = { ...request, description, memory: request.memory && description !== request.description ? { ...request.memory, tags: '' } : request.memory }

  const describe = (text: string) => {
    setDescription(text)
    setPrompt('')
  }
  const choose = (next: Choice) => {
    // Written for another kind of model.
    if (!choice || targetOf(next) !== targetOf(choice)) setPrompt('')
    setChosen(next)
    connection().saveChoice(kind, next)
  }
  const run = async (name: typeof step, work: () => Promise<void>) => {
    setStep(name)
    setError('')
    try {
      await work()
    } catch (e) {
      if (!closed.current?.signal.aborted) setError(errorText(e))
    }
    setStep('')
  }

  const help = () => run('ideas', async () => setIdeas(await suggest(asked, closed.current?.signal)))
  const writeIt = () =>
    run('prompt', async () => {
      const written = await write(asked, choice!, true, closed.current?.signal)
      setPrompt(written.prompt)
      setMemory(written.memory)
    })
  const generate = () =>
    run('draw', async () => {
      const written = prompt.trim() ? { prompt, memory } : await write(asked, choice!, false)
      drawing.current = true
      try {
        // Again means another picture, not the same one.
        setImage(await draw(asked, choice!, written.prompt, image ? randomSeed() : (written.memory?.seed ?? randomSeed()), written.memory))
      } catch (e) {
        // Cancelled from the progress bar: nothing went wrong.
        if (errorText(e) !== 'Stopped') throw e
      } finally {
        drawing.current = false
      }
    })
  const save = () =>
    run('save', async () => {
      await onSave(image!)
      onClose()
    })

  const canDraw = usable && !busy && (!comfy || comfy.alive)
  const discardTitle = image && keepsAll() ? 'The picture stays in your Gallery' : undefined
  return (
    <div className="image-generator" onKeyDown={(ev) => ev.key === 'Enter' && ev.ctrlKey && canDraw && generate()}>
      <div className="image-previews">
        {showCurrent && (
          <figure>
            <figcaption>Current</figcaption>
            {typeof current === 'string' ? <img src={current} alt="Current" /> : (current ?? <span className="hint">No picture yet</span>)}
          </figure>
        )}
        <figure>
          <figcaption>New</figcaption>
          {preview ? <img src={preview} alt="New" /> : <span className="hint">{step === 'draw' ? 'Drawing…' : 'Press Generate'}</span>}
        </figure>
      </div>

      <div className="image-field">
        <div className="image-label">
          <label htmlFor="image-description">Describe it</label>
          <button type="button" className="btn small ghost" disabled={busy || !canWrite || !description.trim()} title={canWrite ? 'Offers fuller descriptions to pick from' : 'Set up a text AI in Settings first'} onClick={help}>
            {step === 'ideas' ? 'Thinking…' : '✨ Help me write it'}
          </button>
        </div>
        <textarea id="image-description" autoFocus rows={4} value={description} disabled={step !== ''} placeholder="What should the picture show?" onChange={(ev) => describe(ev.target.value)} />
        {ideas.map((idea) => (
          <button type="button" key={idea} className="btn ghost image-idea" disabled={step !== ''} onClick={() => (describe(idea), setIdeas([]))}>{idea}</button>
        ))}
      </div>

      {chosen && (
        <label className="image-row">
          <span>Image source</span>
          <select value={chosen.source} disabled={busy} onChange={(ev) => choose({ source: ev.target.value as Source, model: '' })}>
            {Object.entries(SOURCES).filter(([id]) => id !== 'comfyui' || status?.comfy || chosen.source === id).map(([id, name]) => {
              const missing = id === 'cloudflare' && !!status && !status.cloudflare
              return <option key={id} value={id} disabled={missing}>{name + (missing ? ' — not set up' : '')}</option>
            })}
          </select>
        </label>
      )}
      {comfy && (
        <label className="image-row">
          <span>Model</span>
          <ComfyModels models={comfy.models} value={choice?.model ?? ''} disabled={busy} onChange={(model) => choose({ source: 'comfyui', model })} />
        </label>
      )}

      {prompt && choice && (
        <div className="image-field">
          <label htmlFor="image-prompt">Prompt</label>
          <textarea id="image-prompt" rows={6} value={prompt} disabled={step !== ''} onChange={(ev) => setPrompt(ev.target.value)} />
          {negativeOf(kind, choice) && <span className="hint">Negative prompt: <i>{negativeOf(kind, choice)}</i></span>}
        </div>
      )}
      <button type="button" className="btn image-write" disabled={busy || !usable} title="Turns the description into a detailed prompt you can edit" onClick={writeIt}>
        {step === 'prompt' ? 'Writing the prompt…' : prompt ? '✍️ Rewrite the prompt' : '✍️ Write the prompt'}
      </button>

      <JobBar job={job} />
      {/* The bar shows the errors of drawing. */}
      {error && error !== job?.error && <p className="image-error" role="alert">{error}</p>}
      {comfy && <ComfyOffline comfy={comfy} />}

      <div className="image-actions">
        <button type="button" className="btn ghost" disabled={step === 'save'} title={discardTitle} onClick={onClose}>{image ? 'Discard' : 'Cancel'}</button>
        <button type="button" className={`btn ${image ? '' : 'primary'}`} disabled={!canDraw} onClick={generate}>{step === 'draw' ? 'Drawing…' : image ? '🎲 Retry' : '🎨 Generate'}</button>
        {image && <button type="button" className="btn primary" disabled={busy} onClick={save}>{step === 'save' ? 'Saving…' : 'Save'}</button>}
      </div>
    </div>
  )
}

// An address for the image while it's shown.
function useUrl(image: GeneratedImage | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!image) return
    const made = URL.createObjectURL(new Blob([image.data]))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [image])
  return url
}

// Every checkpoint ComfyUI has, with its speed. One that's gone stays as an option of its own.
function ComfyModels({ models, value, disabled, onChange }: { models: string[]; value: string; disabled: boolean; onChange: (model: string) => void }) {
  const list = value && !models.includes(value) ? [value, ...models] : models
  return (
    <select value={value} disabled={disabled} onChange={(ev) => onChange(ev.target.value)}>
      {!value && <option value="">No models found</option>}
      {list.map((m) => <option key={m} value={m}>{modelName(m)} · ~{profileFor(m).seconds}s</option>)}
    </select>
  )
}

// How the drawing is going, or why it failed; also for screens that draw without the generator.
export function JobBar({ job }: { job: Job | null }) {
  if (!job) return null
  if (job.error)
    return (
      <div className="image-job image-error" role="alert">
        <span>⚠️ {job.error}</span>
        <button type="button" className="btn ghost small" onClick={clearJob}>OK</button>
      </div>
    )
  return (
    <div className="image-job">
      <span>{job.done ? '✓ Done' : `${job.label} ${Math.round((Date.now() - job.startedAt) / 1000)}s`}</span>
      <progress value={job.progress || undefined} />
      {!job.done && <button type="button" className="btn ghost small" onClick={cancelJob}>Cancel</button>}
    </div>
  )
}

// Says when ComfyUI isn't running, and starts it.
export function ComfyOffline({ comfy }: { comfy: NonNullable<Status['comfy']> }) {
  const [message, setMessage] = useState('')
  if (comfy.alive) return null
  const start = () =>
    connection()
      .background('images_start_comfy', {})
      .then(() => setMessage('Starting… this takes ~20 s.'))
      .catch((e) => setMessage(errorText(e)))
  return (
    <p className="hint image-offline">
      ComfyUI isn't answering at {comfy.url}. {comfy.canStart && <button type="button" className="btn small" onClick={start}>▶ Start ComfyUI</button>} {message}
    </p>
  )
}
