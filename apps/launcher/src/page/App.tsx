import { useEffect, useState } from "react";
import { errorText, invoke, type AppInfo } from "./api.ts";
import { Library } from "./Library.tsx";
import { Models } from "./Models.tsx";
import { Settings, useSettings } from "./Settings.tsx";
import { TextModels } from "./TextModels.tsx";

export function App() {
  const [page, setPage] = useState<"library" | "text-models" | "models" | "settings">("library");
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [appsError, setAppsError] = useState("");
  const settings = useSettings();

  async function refreshApps() {
    try {
      setApps(await invoke<AppInfo[]>("apps"));
      setAppsError("");
    } catch (e) {
      setAppsError(errorText(e));
    }
  }

  // The apps may have changed the settings or updated themselves meanwhile.
  useEffect(() => {
    const refresh = async () => {
      await refreshApps();
      await settings.refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => void scrollTo(0, 0), [page]);

  return (
    <>
      <nav>
        <button title="Library" aria-label="Library" aria-current={page === "library" ? "page" : undefined} onClick={() => setPage("library")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
        </button>
        <button title="Text models" aria-label="Text models" aria-current={page === "text-models" ? "page" : undefined} onClick={() => setPage("text-models")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12h-9l-5 4v-4H4zM8 8.5h8M8 12h5" strokeLinejoin="round" /></svg>
        </button>
        <button title="Image models" aria-label="Image models" aria-current={page === "models" ? "page" : undefined} onClick={() => setPage("models")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" /></svg>
        </button>
        <button title="Settings" aria-label="Settings" aria-current={page === "settings" ? "page" : undefined} onClick={() => setPage("settings")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h8M17 6h4M3 12h2M11 12h10M3 18h10M19 18h2" /><circle cx="14" cy="6" r="3" /><circle cx="8" cy="12" r="3" /><circle cx="16" cy="18" r="3" /></svg>
        </button>
      </nav>
      {/* They all stay in the page, so that switching keeps downloads and collapsed groups. */}
      <Library hidden={page !== "library"} apps={apps} error={appsError} unsaved={settings.unsaved} refreshApps={refreshApps} />
      <TextModels hidden={page !== "text-models"} />
      <Models hidden={page !== "models"} />
      <Settings hidden={page !== "settings"} settings={settings} />
    </>
  );
}
