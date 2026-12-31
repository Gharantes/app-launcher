import { useEffect, useState } from "react";
import { familyOf, modelName } from "../../../../shared/images/profiles.ts";
import { errorText, invoke } from "./api.ts";
import { imageNeed } from "./fit.ts";
import { BASES, FAMILIES, fileName, gigabytes, isInstalled, type Model, type ModelFile } from "./models.ts";
import { Browse, ModelCard, Store, Uninstall } from "./Store.tsx";

const pageOf = (model: Pick<Model, "id" | "versionId">) => `https://civitai.com/models/${model.id}?modelVersionId=${model.versionId}`;
const FILTER = { name: "base", label: "Family", all: "All families", options: Object.fromEntries(Object.entries(BASES).map(([id, { label }]) => [id, label])) };

/** ComfyUI's models: the installed ones, and others to download. */
export function Models({ hidden }: { hidden: boolean }) {
  return (
    <Store
      title="Image models"
      hidden={hidden}
      list="models"
      card={(file, hidden, refresh) => <InstalledModel key={file.path} hidden={hidden} file={file} refresh={refresh} />}
      browse={({ hidden, files, downloads, install }) => (
        <Browse<Model>
          hidden={hidden}
          site="Civitai"
          command="search_models"
          filter={FILTER}
          card={(model) => {
            const { id, versionId, name, size } = model;
            const has = isInstalled(model, files);
            const key = `model-${id}`;
            const loading = !!downloads[key] && !downloads[key].error;
            return (
              <ModelCard key={id} image={model.image} noImage="No image" name={name} link={pageOf(model)} about={model.version} details={`${BASES[model.base].label} · ${gigabytes(size)}`} need={imageNeed(BASES[model.base].family)}>
                <div className="buttons">
                  <button className={has ? undefined : "primary"} disabled={has || loading} aria-label={`${has ? "Installed" : "Install"}: ${name}`} onClick={() => install({ key, name, size, link: pageOf(model) }, "install_model", { id, versionId, name: fileName(model) })}>
                    {has ? "Installed" : loading ? "Downloading…" : "Install"}
                  </button>
                </div>
              </ModelCard>
            );
          }}
        />
      )}
    />
  );
}

function InstalledModel({ hidden, file: { path, size, info }, refresh }: { hidden: boolean; file: ModelFile; refresh: () => Promise<void> }) {
  const [lookupError, setLookupError] = useState("");
  const unknown = info === undefined;

  // Tries again when the page is opened again.
  useEffect(() => {
    if (hidden || !unknown) return;
    setLookupError("");
    invoke("identify_model", { path }).then(refresh, (e) => setLookupError(errorText(e)));
  }, [hidden, unknown, path]);

  const file = modelName(path);
  const kind = path.split(/[\\/]/)[0];
  return (
    <ModelCard
      image={info?.image}
      noImage={info ? "No image" : !unknown ? "Not on Civitai" : lookupError ? `Couldn't look it up: ${lookupError}` : "Looking it up on Civitai…"}
      name={info?.name ?? file}
      link={info ? pageOf(info) : undefined}
      about={info ? file : ""}
      details={`${kind === "checkpoints" ? FAMILIES[familyOf(path)] : kind} · ${gigabytes(size)}`}
      need={kind === "checkpoints" ? imageNeed(familyOf(path)) : undefined}
    >
      <Uninstall command="uninstall_model" path={path} name={file} refresh={refresh} />
    </ModelCard>
  );
}
