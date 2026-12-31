import { useState } from "react";
import { errorText, invoke } from "./api.ts";
import { FITS, textNeed } from "./fit.ts";
import { useFit } from "./FitLabel.tsx";
import { gigabytes, type ModelFile } from "./models.ts";
import { Browse, ModelCard, Store, Uninstall, type Downloads, type Install } from "./Store.tsx";
import { baseName, hasFile, labels, preferred, SIZES, type Choice, type TextModel } from "./textModels.ts";

const pageOf = (repo: string) => `https://huggingface.co/${repo}`;
const FILTER = { name: "size", label: "Size", all: "All sizes", options: SIZES };
const short = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 0 });

/** The models that LM Studio writes with: the installed ones, and others to download. */
export function TextModels({ hidden }: { hidden: boolean }) {
  return (
    <Store<{ free: number; files: ModelFile[]; dir: string }>
      title="Text models"
      hidden={hidden}
      list="text_models"
      about={({ dir }) => <p className="hint about">For <a href="https://lmstudio.ai/download" target="_blank">LM Studio</a>, which finds them in {dir}</p>}
      card={(file, _, refresh) => <InstalledTextModel key={file.path} file={file} refresh={refresh} />}
      browse={({ hidden, files, downloads, install }) => (
        <Browse<TextModel>
          hidden={hidden}
          site="Hugging Face"
          command="search_text_models"
          filter={FILTER}
          card={(model) => <FoundTextModel key={model.id} model={model} files={files} downloads={downloads} install={install} />}
        />
      )}
    />
  );
}

function InstalledTextModel({ file: { path, size }, refresh }: { file: ModelFile; refresh: () => Promise<void> }) {
  const folders = path.split(/[\\/]/).slice(0, -1);
  const name = baseName(path).replace(/\.gguf$/i, "");
  return (
    <ModelCard name={name} link={folders.length === 2 ? pageOf(folders.join("/")) : undefined} about={folders[0] ?? ""} details={gigabytes(size)} need={textNeed(size)}>
      <Uninstall command="uninstall_text_model" path={path} name={name} refresh={refresh} />
    </ModelCard>
  );
}

function FoundTextModel({ model: { id, author, name, downloads: count, parameters }, files, downloads, install }: { model: TextModel; files: ModelFile[]; downloads: Downloads; install: Install }) {
  const [choices, setChoices] = useState<Choice[]>();
  const [file, setFile] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fitOf = useFit();

  async function choose() {
    setBusy(true);
    setError("");
    try {
      const found = await invoke<Choice[]>("text_model_files", { repo: id });
      if (!found.length) throw new Error("It has no file that can be installed from here");
      setChoices(found);
      setFile(preferred(found));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  const key = `text-${id}/${file}`;
  const has = hasFile(id, file, files);
  const loading = !!downloads[key] && !downloads[key].error;
  const names = choices && labels(choices);
  const chosen = choices?.find((c) => c.file === file);
  const fitText = ({ size }: Choice) => {
    const fit = fitOf(textNeed(size));
    return fit ? ` · ${FITS[fit].label}` : "";
  };
  return (
    <ModelCard name={name} link={pageOf(id)} about={author} details={`${parameters ? `${short.format(parameters)} · ` : ""}${short.format(count)} downloads`} need={chosen && textNeed(chosen.size)}>
      <p className="error" role="alert">{error}</p>
      <div className="buttons">
        {choices && names ? (
          <>
            <select autoFocus aria-label={`Version of ${name}`} value={file} onChange={(ev) => setFile(ev.target.value)}>
              {choices.map((c, i) => <option key={c.file} value={c.file}>{names[i]} · {gigabytes(c.size)}{fitText(c)}</option>)}
            </select>
            <button
              className={has ? undefined : "primary"}
              disabled={has || loading}
              aria-label={`${has ? "Installed" : "Install"}: ${name}`}
              onClick={() => install({ key, name: baseName(file), size: chosen!.size, link: pageOf(id) }, "install_text_model", { repo: id, file })}
            >
              {has ? "Installed" : loading ? "Downloading…" : "Install"}
            </button>
          </>
        ) : (
          <button className="primary" disabled={busy} aria-label={`Choose a version of ${name}`} onClick={choose}>{busy ? "Loading…" : "Choose version"}</button>
        )}
      </div>
    </ModelCard>
  );
}
