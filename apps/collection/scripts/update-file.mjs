// Escreve o latest.json que o "Procurar atualizações" lê.
// Uso: node scripts/update-file.mjs <pasta dos instaladores> <endereço da release>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, url] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));

// Falha se faltar um instalador ou a assinatura dele.
function installer(name) {
  readFileSync(join(dir, name));
  return { signature: readFileSync(join(dir, `${name}.sig`), "utf8").trim(), url: `${url}/${name}` };
}

const msi = installer(`collection_${version}_x64_en-US.msi`);
const nsis = installer(`collection_${version}_x64-setup.exe`);
const latest = {
  version,
  notes: "",
  pub_date: new Date().toISOString(),
  platforms: { "windows-x86_64": msi, "windows-x86_64-msi": msi, "windows-x86_64-nsis": nsis },
};
writeFileSync(join(dir, "latest.json"), JSON.stringify(latest, null, 2));
