// What the pages of models share: the installed ones, others to browse, and their downloads.
import { useEffect, useState, type ReactNode } from "react";
import { errorText, invoke } from "./api.ts";
import { FitLabel } from "./FitLabel.tsx";
import { gigabytes, type ModelFile } from "./models.ts";

/** Something to download; `key` is what the backend reports its progress as. */
type Item = { key: string; name: string; size: number; link: string };
type Download = Item & { progress?: number; error?: string };
export type Downloads = Record<string, Download>;
export type Install = (item: Item, command: string, args: object) => void;

type Installed = { free: number; files: ModelFile[] };
type StoreProps<L> = {
  title: string;
  hidden: boolean;
  /** The command that lists the installed models. */
  list: string;
  about?: (list: L) => ReactNode;
  card: (file: ModelFile, hidden: boolean, refresh: () => Promise<void>) => ReactNode;
  browse: (props: { hidden: boolean; files: ModelFile[]; downloads: Downloads; install: Install }) => ReactNode;
};

export function Store<L extends Installed>({ title, hidden, list, about, card, browse }: StoreProps<L>) {
  const [tab, setTab] = useState<"installed" | "browse">("installed");
  const [installed, setInstalled] = useState<L>();
  const [error, setError] = useState("");
  // They are here so that they go on through other searches.
  const [downloads, setDownloads] = useState<Downloads>({});

  async function refresh() {
    try {
      setInstalled(await invoke<L>(list));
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

  const change = (key: string, to: Partial<Download>) => setDownloads((all) => (all[key] ? { ...all, [key]: { ...all[key], ...to } } : all));
  const remove = (key: string) => setDownloads(({ [key]: _, ...others }) => others);
  useEffect(() => window.backend.onProgress((key, progress) => change(key, { progress })), []);

  const install: Install = async (item, command, args) => {
    setDownloads((all) => ({ ...all, [item.key]: item }));
    try {
      await invoke(command, args);
      await refresh();
      remove(item.key);
    } catch (e) {
      change(item.key, { error: errorText(e) });
    }
  };

  const hide = (other: typeof tab) => hidden || tab !== other;
  return (
    <main className="store" hidden={hidden}>
      <header>
        <h1>{title}</h1>
        {installed && <span className="hint">{gigabytes(installed.free)} free</span>}
      </header>
      <p className="error" role="alert">{error}</p>
      {installed && (
        <>
          <DownloadList downloads={Object.values(downloads)} onClose={remove} />
          <div className="tabs">
            <button aria-pressed={tab === "installed"} onClick={() => setTab("installed")}>Installed</button>
            <button aria-pressed={tab === "browse"} onClick={() => setTab("browse")}>Browse</button>
          </div>
          <div hidden={hide("installed")}>
            {about?.(installed)}
            {!installed.files.length && <p className="hint">No models installed. Find some in Browse.</p>}
            <div className="found">{installed.files.map((file) => card(file, hide("installed"), refresh))}</div>
          </div>
          {browse({ hidden: hide("browse"), files: installed.files, downloads, install })}
        </>
      )}
    </main>
  );
}

function DownloadList({ downloads, onClose }: { downloads: Download[]; onClose: (key: string) => void }) {
  if (!downloads.length) return null;
  return (
    <ul className="models" aria-label="Downloads">
      {downloads.map(({ key, name, size, link, progress, error }) => (
        <li key={key}>
          <div>
            <strong>{name}</strong>
            {error ? (
              <p className="error" role="alert">{error} <a href={link} target="_blank">Open its page</a></p>
            ) : (
              <progress max={1} value={progress} aria-label={`Downloading ${name}`} />
            )}
          </div>
          {error ? (
            <button onClick={() => onClose(key)}>Dismiss</button>
          ) : (
            <>
              <span className="hint">{progress === undefined ? "Starting…" : `${Math.floor(progress * 100)}% of ${gigabytes(size)}`}</span>
              <button aria-label={`Cancel ${name}`} onClick={() => invoke("cancel_model", { key })}>Cancel</button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Without `noImage`, a card with no image has no place for one. `need` is the memory to run it, when known. */
type CardProps = { image?: string | null; noImage?: string; name: string; link?: string; about: string; details: string; need?: number; children: ReactNode };

export function ModelCard({ image, noImage, name, link, about, details, need, children }: CardProps) {
  return (
    <section className="card">
      {image ? <img src={image} alt="" loading="lazy" /> : noImage && <div className="no-image hint">{noImage}</div>}
      <div>
        <h2>{link ? <a href={link} target="_blank">{name}</a> : name}</h2>
        <p className="hint">{about}</p>
        <p className="hint">{details}</p>
        {need && <FitLabel need={need} />}
      </div>
      {children}
    </section>
  );
}

export function Uninstall({ command, path, name, refresh }: { command: string; path: string; name: string; refresh: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function uninstall() {
    setBusy(true);
    setError("");
    try {
      await invoke(command, { path });
    } catch (e) {
      setError(errorText(e));
    }
    await refresh();
    setAsking(false);
    setBusy(false);
  }
  return (
    <>
      <p className="error" role="alert">{error}</p>
      {asking && <p>Move it to the Recycle Bin?</p>}
      <div className="buttons">
        {asking ? (
          <>
            <button autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep</button>
            <button className="primary" disabled={busy} onClick={uninstall}>Uninstall</button>
          </>
        ) : (
          <button aria-label={`Uninstall ${name}`} onClick={() => setAsking(true)}>Uninstall</button>
        )}
      </div>
    </>
  );
}

type Found<M> = { models: M[]; cursor: string | null };
type BrowseProps<M> = {
  hidden: boolean;
  site: string;
  /** The command that searches; it gets the filter's value as `filter.name`. */
  command: string;
  filter: { name: string; label: string; all: string; options: Record<string, string> };
  card: (model: M) => ReactNode;
};

export function Browse<M extends { id: string | number }>({ hidden, site, command, filter, card }: BrowseProps<M>) {
  const [query, setQuery] = useState("");
  const [value, setValue] = useState("");
  // What to look for, and from where; a new object looks again.
  const [search, setSearch] = useState<{ query: string; value: string; cursor?: string }>();
  const [found, setFound] = useState<Found<M>>({ models: [], cursor: null });
  const [status, setStatus] = useState({ busy: false, error: "" });

  // Waits for a pause in the typing. Nothing is asked of the site until the tab is opened.
  useEffect(() => {
    if (hidden || (search?.query === query.trim() && search.value === value)) return;
    const timer = setTimeout(() => setSearch({ query: query.trim(), value }), search ? 400 : 0);
    return () => clearTimeout(timer);
  }, [hidden, query, value]);

  useEffect(() => {
    if (!search) return;
    let current = true;
    setStatus({ busy: true, error: "" });
    if (!search.cursor) setFound({ models: [], cursor: null });
    invoke<Found<M>>(command, { query: search.query, [filter.name]: search.value, cursor: search.cursor }).then(
      ({ models, cursor }) => {
        if (!current) return;
        // The next page can repeat a model.
        setFound((old) => ({ models: [...old.models, ...models.filter((m) => !old.models.some((o) => o.id === m.id))], cursor }));
        setStatus({ busy: false, error: "" });
      },
      (e) => current && setStatus({ busy: false, error: `Couldn't search ${site}: ${errorText(e)}` }),
    );
    return () => void (current = false);
  }, [search]);

  return (
    <div hidden={hidden}>
      <div className="search">
        <input type="search" aria-label="Search models" placeholder={`Search ${site}…`} value={query} onChange={(ev) => setQuery(ev.target.value)} />
        <select aria-label={filter.label} value={value} onChange={(ev) => setValue(ev.target.value)}>
          <option value="">{filter.all}</option>
          {Object.entries(filter.options).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <div className="found">{found.models.map(card)}</div>
      <p role="status" className={status.error ? "error" : "hint"}>{status.error || (status.busy ? "Searching…" : search && !found.models.length && !found.cursor ? "No models found" : "")}</p>
      {status.error && search && <button className="more" onClick={() => setSearch({ ...search })}>Try again</button>}
      {!status.busy && !status.error && found.cursor && search && <button className="more" onClick={() => setSearch({ ...search, cursor: found.cursor! })}>Show more</button>}
    </div>
  );
}
