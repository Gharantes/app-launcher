import { useEffect, useState } from "react";
import { errorText, invoke, type AppInfo, type Message } from "./api.ts";

const newer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true }) > 0;

type Props = { hidden: boolean; apps: AppInfo[]; error: string; unsaved: boolean; refreshApps: () => Promise<void> };

export function Library({ hidden, apps, error, unsaved, refreshApps }: Props) {
  // Each card looks for updates when it appears and when this changes.
  const [checks, setChecks] = useState(0);
  return (
    <main id="library" hidden={hidden}>
      <header>
        <h1>Library</h1>
        <button onClick={() => setChecks(checks + 1)}>Check for updates</button>
      </header>
      <p className="error" role="status">{error}</p>
      <div id="apps">
        {apps.map((app) => <Card key={app.id} app={app} checks={checks} unsaved={unsaved} refreshApps={refreshApps} />)}
      </div>
    </main>
  );
}

function Card({ app, checks, unsaved, refreshApps }: { app: AppInfo; checks: number; unsaved: boolean; refreshApps: () => Promise<void> }) {
  const { id, name, about, self, fixed, installed } = app;
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>({ text: "" });
  // Undefined until the download's size is known.
  const [progress, setProgress] = useState<number>();

  useEffect(() => {
    window.backend.onProgress((of, value) => {
      if (of === id) setProgress(value);
    });
  }, []);

  async function check() {
    if (busy) return;
    setMessage({ text: "Checking for updates…" });
    try {
      const version = await invoke<string | null>("latest", { id });
      setLatest(version);
      setMessage({ text: version ? "" : "No release for this system yet" });
    } catch (e) {
      setMessage({ text: `Couldn't check for updates: ${errorText(e)}`, error: true });
    }
  }
  useEffect(() => void check(), [checks]);

  async function install() {
    if (self && unsaved) return setMessage({ text: "Save your changes in Settings first: updating restarts the launcher.", error: true });
    setBusy(true);
    setProgress(undefined);
    setMessage({ text: "Downloading…" });
    let result: Message = { text: self ? "Restarting…" : "Installed. If the app is open, restart it." };
    try {
      // When the launcher updates itself, it closes before this ends.
      await invoke("install", { id });
    } catch (e) {
      result = { text: errorText(e), error: true };
    }
    await refreshApps();
    setBusy(false);
    setMessage(result);
  }

  async function open() {
    try {
      await invoke("open", { id });
      setMessage({ text: "" });
    } catch (e) {
      setMessage({ text: `Couldn't open it: ${errorText(e)}`, error: true });
    }
  }

  const upToDate = installed && latest && installed.version && !newer(latest, installed.version);
  const version = fixed ? `Running from source: ${installed?.version}` : installed ? `Installed: ${installed.version ?? "open it once to see the version"}` : "Not installed";
  return (
    <section className="card">
      <img src={new URL(`./icons/${id}.png`, import.meta.url).href} alt="" />
      <div>
        <h2>{name}</h2>
        <p className="hint">{fixed ? `${about}. Only an installed copy can update itself.` : self ? `${about}. Updating restarts it.` : about}</p>
        <p className="version">{latest ? `${version} · Latest: ${latest}` : version}</p>
        <progress max={1} value={progress} hidden={!busy} aria-label={`Downloading ${name}`} />
        <p role="status" className={message.error ? "error" : "hint"}>{message.text}</p>
      </div>
      <div className="buttons">
        {!fixed && latest && !upToDate && <button className="primary" disabled={busy} onClick={install}>{installed ? `Update to ${latest}` : "Install"}</button>}
        {installed && !self && <button disabled={busy} onClick={open}>Open</button>}
      </div>
    </section>
  );
}
