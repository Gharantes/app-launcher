import { useEffect, useState } from "react";
import { familyOf, modelName } from "../../../../shared/images/profiles.ts";
import { errorText, invoke } from "./api.ts";
import { BASES, FAMILIES, fileName, gigabytes, isInstalled, type Model, type ModelFile } from "./models.ts";

type Installed = { free: number; files: ModelFile[] };
type Download = { model: Model; progress?: number; error?: string };

const pageOf = (model: Model) => `https://civitai.com/models/${model.id}?modelVersionId=${model.versionId}`;

/** ComfyUI's models: the installed ones, and others to download. */
export function Models({ hidden }: { hidden: boolean }) {
  const [tab, setTab] = useState<"installed" | "browse">("installed");
  const [installed, setInstalled] = useState<Installed>();
  const [error, setError] = useState("");
  // By model id. They are here so that they go on through other searches.
  const [downloads, setDownloads] = useState<Record<number, Download>>({});

  async function refresh() {
    try {
      setInstalled(await invoke<Installed>("models"));
      setError("");
    } catch (e) {
      setInstalled(undefined);
      setError(errorText(e));
    }
  }
  // Files and settings may have changed meanwhile.
  useEffect(() => {
    if (hidden) return;
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [hidden]);

  const change = (id: number, to: Partial<Download>) => setDownloads((all) => (all[id] ? { ...all, [id]: { ...all[id], ...to } } : all));
  const remove = (id: number) => setDownloads(({ [id]: _, ...others }) => others);
  useEffect(() => window.backend.onProgress((key, progress) => key.startsWith("model-") && change(Number(key.slice(6)), { progress })), []);

  async function install(model: Model) {
    const { id, versionId } = model;
    setDownloads((all) => ({ ...all, [id]: { model } }));
    try {
      await invoke("install_model", { id, versionId, name: fileName(model) });
      await refresh();
      remove(id);
    } catch (e) {
      change(id, { error: errorText(e) });
    }
  }

  return (
    <main id="models" hidden={hidden}>
      <header>
        <h1>Models</h1>
        {installed && <span className="hint">{gigabytes(installed.free)} free</span>}
      </header>
      <p className="error" role="alert">{error}</p>
      {installed && (
        <>
          <Downloads downloads={Object.values(downloads)} onClose={remove} />
          <div className="tabs">
            <button aria-pressed={tab === "installed"} onClick={() => setTab("installed")}>Installed</button>
            <button aria-pressed={tab === "browse"} onClick={() => setTab("browse")}>Browse</button>
          </div>
          {tab === "installed" && <InstalledModels files={installed.files} refresh={refresh} />}
          <Browse hidden={hidden || tab !== "browse"} files={installed.files} downloads={downloads} install={install} />
        </>
      )}
    </main>
  );
}

function Downloads({ downloads, onClose }: { downloads: Download[]; onClose: (id: number) => void }) {
  if (!downloads.length) return null;
  return (
    <ul className="models" aria-label="Downloads">
      {downloads.map(({ model, progress, error }) => (
        <li key={model.id}>
          <div>
            <strong>{model.name}</strong>
            {error ? (
              <p className="error" role="alert">{error} <a href={pageOf(model)} target="_blank">Open its page</a></p>
            ) : (
              <progress max={1} value={progress} aria-label={`Downloading ${model.name}`} />
            )}
          </div>
          {error ? (
            <button onClick={() => onClose(model.id)}>Dismiss</button>
          ) : (
            <>
              <span className="hint">{progress === undefined ? "Starting…" : `${Math.floor(progress * 100)}% of ${gigabytes(model.size)}`}</span>
              <button aria-label={`Cancel ${model.name}`} onClick={() => invoke("cancel_model", { id: model.id })}>Cancel</button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function InstalledModels({ files, refresh }: { files: ModelFile[]; refresh: () => Promise<void> }) {
  const [asking, setAsking] = useState(""); // the path of the one to confirm
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function uninstall(path: string) {
    setBusy(true);
    setError("");
    try {
      await invoke("uninstall_model", { path });
    } catch (e) {
      setError(errorText(e));
    }
    await refresh();
    setAsking("");
    setBusy(false);
  }
  if (!files.length) return <p className="hint">No models installed. Find some in Browse.</p>;
  return (
    <>
      <p className="error" role="alert">{error}</p>
      <ul className="models">
        {files.map(({ path, size }) => {
          const kind = path.split(/[\\/]/)[0];
          return (
            <li key={path}>
              <div>
                <strong>{modelName(path)}</strong>
                <p className="hint">{kind === "checkpoints" ? FAMILIES[familyOf(path)] : kind} · {gigabytes(size)}</p>
              </div>
              {asking === path ? (
                <>
                  <span>Move it to the Recycle Bin?</span>
                  <button autoFocus disabled={busy} onClick={() => setAsking("")}>Keep</button>
                  <button className="primary" disabled={busy} onClick={() => uninstall(path)}>Uninstall</button>
                </>
              ) : (
                <button aria-label={`Uninstall ${modelName(path)}`} disabled={busy} onClick={() => setAsking(path)}>Uninstall</button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

type Found = { models: Model[]; cursor: string | null };
type BrowseProps = { hidden: boolean; files: ModelFile[]; downloads: Record<number, Download>; install: (model: Model) => void };

function Browse({ hidden, files, downloads, install }: BrowseProps) {
  const [query, setQuery] = useState("");
  const [base, setBase] = useState("");
  // What to look for, and from where; a new object looks again.
  const [search, setSearch] = useState<{ query: string; base: string; cursor?: string }>();
  const [found, setFound] = useState<Found>({ models: [], cursor: null });
  const [status, setStatus] = useState({ busy: false, error: "" });

  // Waits for a pause in the typing. Nothing is asked of Civitai until the tab is opened.
  useEffect(() => {
    if (hidden || (search?.query === query.trim() && search.base === base)) return;
    const timer = setTimeout(() => setSearch({ query: query.trim(), base }), search ? 400 : 0);
    return () => clearTimeout(timer);
  }, [hidden, query, base]);

  useEffect(() => {
    if (!search) return;
    let current = true;
    setStatus({ busy: true, error: "" });
    if (!search.cursor) setFound({ models: [], cursor: null });
    invoke<Found>("search_models", search).then(
      ({ models, cursor }) => {
        if (!current) return;
        // The next page can repeat a model.
        setFound((old) => ({ models: [...old.models, ...models.filter((m) => !old.models.some((o) => o.id === m.id))], cursor }));
        setStatus({ busy: false, error: "" });
      },
      (e) => current && setStatus({ busy: false, error: `Couldn't search Civitai: ${errorText(e)}` }),
    );
    return () => void (current = false);
  }, [search]);

  return (
    <div hidden={hidden}>
      <div className="search">
        <input type="search" aria-label="Search models" placeholder="Search Civitai…" value={query} onChange={(ev) => setQuery(ev.target.value)} />
        <select aria-label="Family" value={base} onChange={(ev) => setBase(ev.target.value)}>
          <option value="">All families</option>
          {Object.entries(BASES).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <div className="found">
        {found.models.map((model) => {
          const has = isInstalled(model, files);
          const download = downloads[model.id];
          const loading = !!download && !download.error;
          return (
            <section className="card" key={model.id}>
              {model.image ? <img src={model.image} alt="" loading="lazy" /> : <div className="no-image" />}
              <div>
                <h2><a href={pageOf(model)} target="_blank">{model.name}</a></h2>
                <p className="hint">{model.version}</p>
                <p className="hint">{BASES[model.base].label} · {gigabytes(model.size)}</p>
              </div>
              <div className="buttons">
                <button className={has ? undefined : "primary"} disabled={has || loading} aria-label={`${has ? "Installed" : "Install"}: ${model.name}`} onClick={() => install(model)}>
                  {has ? "Installed" : loading ? "Downloading…" : "Install"}
                </button>
              </div>
            </section>
          );
        })}
      </div>
      <p role="status" className={status.error ? "error" : "hint"}>{status.error || (status.busy ? "Searching…" : search && !found.models.length && !found.cursor ? "No models found" : "")}</p>
      {status.error && search && <button className="more" onClick={() => setSearch({ ...search })}>Try again</button>}
      {!status.busy && !status.error && found.cursor && search && <button className="more" onClick={() => setSearch({ ...search, cursor: found.cursor! })}>Show more</button>}
    </div>
  );
}
