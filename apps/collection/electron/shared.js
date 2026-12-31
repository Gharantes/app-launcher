// Arquivo de configurações do app-launcher, que existe depois que ele é aberto. As regras estão em apps/launcher/README.md.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const APP = "collection";
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Conta ao launcher a versão deste app e onde ele está. Se o arquivo falta ou está quebrado, não mexe nele. */
export function shareInstalled(file, installed) {
  try {
    const shared = JSON.parse(readFileSync(file, "utf8"));
    if (!isObject(shared) || isDeepStrictEqual(shared.apps?.[APP]?.installed, installed)) return;
    shared.apps = { ...shared.apps, [APP]: { ...shared.apps?.[APP], installed } };
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(shared, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) {
    if (e.code !== "ENOENT") console.error("Não consegui gravar as configurações do launcher", e);
  }
}
