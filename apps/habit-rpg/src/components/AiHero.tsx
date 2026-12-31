import { useEffect, useRef, useState, type ReactNode } from "react";
import { ImageGenerator } from "../../../../shared/images/ImageGenerator.tsx";
import { isBusy, running, suggest, useJob, type GeneratedImage } from "../../../../shared/images/engine.ts";
import { claudeReady } from "../ai/claude";
import { useAiImage } from "../ai/images";
import { aiSettings, companionRequest, heroRequest, outfitKey, redrawHero } from "../ai/jobs";
import { companionOutfitKey } from "../game";
import type { Companion } from "../types";
import { useGame } from "../context";
import type { AiSettings } from "../types";
import { Modal } from "./ui";

/** Keeps the AI picture in step with the equipment: reuse a picture for a known outfit, or (if allowed in Settings) draw a new one. */
export function AiWatcher() {
  const { state, dispatch } = useGame();
  const ref = useRef(state);
  ref.current = state;
  const cfg = aiSettings(state);
  const ai = state.character.ai;
  const key = outfitKey(state);

  useEffect(() => {
    if (!ai?.tags || ai.outfitKey === key) return;
    if (ai.gallery[key]) {
      dispatch({ type: "aiShow", outfitKey: key });
      return;
    }
    if (!cfg.autoOnEquip || isBusy()) return;
    redrawHero(ref.current, dispatch).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ai?.outfitKey, ai?.tags]);

  return null;
}

/** The AI hero picture (Hero tab); the brush opens the redraw dialog. */
export function AiHeroPanel() {
  const { state } = useGame();
  const ai = state.character.ai;
  const job = useJob();
  const img = useAiImage(ai?.image);
  const [redraw, setRedraw] = useState(false);
  const busy = job?.kind === "character" && running(job);
  const key = outfitKey(state);

  return (
    <div className="doll-stage ai-stage">
      {img ? (
        <img src={img} className={`ai-hero ${ai?.outfitKey !== key ? "stale" : ""}`} alt="Your hero" />
      ) : (
        <div className="ai-empty">
          <div style={{ fontSize: 40 }}>✍️</div>
          <b>{ai?.description ? "No picture for this outfit yet" : "Describe your hero"}</b>
          <span className="hint">
            {ai?.description ? "Press 🖌️ to draw your hero in this outfit." : "Open “About your hero” and press Edit to describe them, then press 🖌️ to draw them."}
          </span>
        </div>
      )}
      <button className={`brush-btn ${busy ? "busy" : ""}`} title={busy ? "Drawing…" : "Redraw your hero"} onClick={() => setRedraw(true)}>
        🖌️
      </button>
      {redraw && <RedrawModal onClose={() => setRedraw(false)} />}
    </div>
  );
}

/** Draws a new picture of the hero or, with `comp`, of that companion. */
export function RedrawModal({ onClose, comp }: { onClose: () => void; comp?: Companion }) {
  const { state, dispatch } = useGame();
  const current = useAiImage(comp ? comp.image : state.character.ai?.image);

  const save = ({ name, prompt, description, memory }: GeneratedImage) => {
    const { tags, base, seed = 1 } = memory!;
    if (comp) dispatch({ type: "companionImage", id: comp.id, outfitKey: companionOutfitKey(comp), image: name!, prompt, looks: description, tags, base });
    else {
      dispatch({ type: "aiImage", outfitKey: outfitKey(state), image: name!, prompt });
      dispatch({ type: "setAi", patch: { description, seed, tags } });
    }
  };

  return (
    <Modal title={comp ? `Draw ${comp.name}` : "Redraw your hero"} onClose={onClose} wide>
      <ImageGenerator {...(comp ? companionRequest(state, comp) : heroRequest(state))} showCurrent current={current} onSave={save} onClose={onClose} />
    </Modal>
  );
}

/** Edit the hero's description; saving never redraws. */
export function DescribeHeroModal({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useGame();
  const ai = state.character.ai;
  const [desc, setDesc] = useState(ai?.description ?? "");
  const [helping, setHelping] = useState(false);
  return (
    <Modal
      title="Describe your hero"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => (dispatch({ type: "setAi", patch: { description: desc } }), onClose())}>
            Save
          </button>
        </>
      }
    >
      <div className="field">
        <label>
          In your own words{" "}
          <button className="btn small ghost" onClick={() => setHelping(true)}>
            ✨ Help me write it
          </button>
        </label>
        <textarea autoFocus rows={7} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. a slim, cheeky young guy with messy white hair, sleepy blue eyes, a little smug" />
      </div>
      <p className="hint">Saving doesn't change the picture. Press 🖌️ on your hero to redraw them.</p>
      {helping && <HeroDescriptionHelper current={desc} onPick={setDesc} onClose={() => setHelping(false)} />}
    </Modal>
  );
}

function HeroDescriptionHelper({ current, onPick, onClose }: { current: string; onPick: (d: string) => void; onClose: () => void }) {
  const { state } = useGame();
  return (
    <WriteHelper
      label="What should Claude expand?"
      initial={current}
      placeholder="e.g. a cute boy with white fluffy hair, very huggable"
      suggest={(_, idea) => suggest({ ...heroRequest(state), description: idea })}
      onPick={onPick}
      onClose={onClose}
    />
  );
}

/** "Help me write it": the player says what they want, Claude offers options, clicking one picks it. */
export function WriteHelper<T>({
  title = "Help me write it",
  label,
  initial = "",
  placeholder,
  suggest,
  render = (o) => String(o),
  onPick,
  onClose,
}: {
  title?: string;
  label: string;
  initial?: string;
  placeholder: string;
  suggest: (cfg: AiSettings, idea: string) => Promise<T[]>;
  render?: (o: T) => ReactNode;
  onPick: (o: T) => void;
  onClose: () => void;
}) {
  const { state } = useGame();
  const cfg = aiSettings(state);
  const [idea, setIdea] = useState(initial);
  const [options, setOptions] = useState<T[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      setOptions(await suggest(cfg, idea));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Modal title={title} onClose={onClose}>
      <div className="field">
        <label>{label}</label>
        <textarea autoFocus rows={4} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder={placeholder} />
      </div>
      <button className="btn primary" disabled={busy || !idea.trim() || !claudeReady(cfg)} onClick={go}>
        {busy ? "Claude is thinking…" : options.length ? "Try again" : "OK"}
      </button>
      {!claudeReady(cfg) && <p className="hint warn">Set up Claude in Settings → AI generation first.</p>}
      {err && <p className="hint warn">{err}</p>}
      {options.map((o, i) => (
        <button key={i} className="btn ghost" style={{ display: "block", width: "100%", textAlign: "left", marginTop: 8, whiteSpace: "normal" }} onClick={() => (onPick(o), onClose())}>
          {render(o)}
        </button>
      ))}
    </Modal>
  );
}
