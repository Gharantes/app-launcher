// Faz a release descrita em RELEASE.md.
// Uso: npm run release -- <patch|minor|major|x.y.z>
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const FILES = {
  pkg: "package.json",
  tauri: "src-tauri/tauri.conf.json",
  cargo: "src-tauri/Cargo.toml",
};

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: "inherit" });
}

function out(cmd) {
  return execSync(cmd, { encoding: "utf8" }).trim();
}

function fail(msg) {
  console.error(`\nErro: ${msg}`);
  process.exit(1);
}

function nextVersion(current, arg) {
  if (/^\d+\.\d+\.\d+$/.test(arg)) return arg;
  const [major, minor, patch] = current.split(".").map(Number);
  if (arg === "major") return `${major + 1}.0.0`;
  if (arg === "minor") return `${major}.${minor + 1}.0`;
  if (arg === "patch") return `${major}.${minor}.${patch + 1}`;
  fail("informe patch, minor, major ou uma versão x.y.z (ex.: npm run release -- minor)");
}

function replaceVersion(file, regex, version) {
  const text = readFileSync(file, "utf8");
  if (!regex.test(text)) fail(`versão não encontrada em ${file}`);
  writeFileSync(file, text.replace(regex, (_, before) => `${before}${version}"`));
}

// 1. Conferências
if (out("git rev-parse --abbrev-ref HEAD") !== "main") fail("mude para a branch main");
if (out("git status --porcelain")) fail("há mudanças sem commit");
run("git pull --ff-only");

const current = JSON.parse(readFileSync(FILES.tauri, "utf8")).version;
const version = nextVersion(current, process.argv[2]);
const tag = `collection-v${version}`;

run("gh auth status");
if (out(`git ls-remote --tags origin refs/tags/${tag}`)) fail(`a tag ${tag} já existe no GitHub`);

const rl = createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(`\nVersão atual ${current} -> publicar ${tag}? (s/N) `);
rl.close();
if (answer.trim().toLowerCase() !== "s") fail("cancelado");

run("npm test");
run("cargo test --manifest-path src-tauri/Cargo.toml");

// 2 e 3. Sobe a versão e faz o commit
if (version !== current) {
  replaceVersion(FILES.pkg, /("version":\s*")[^"]+"/, version);
  replaceVersion(FILES.tauri, /("version":\s*")[^"]+"/, version);
  replaceVersion(FILES.cargo, /(\[package\][^[]*?\nversion\s*=\s*")[^"]+"/, version);
  run("npm install --package-lock-only --silent");
  run("cargo check --manifest-path src-tauri/Cargo.toml");
  run(`git add ${Object.values(FILES).join(" ")} package-lock.json src-tauri/Cargo.lock`);
  run(`git commit -m "Versão ${version}"`);
}

// 4. Push e início do build
run("git push origin main");

let runId = "";
for (let i = 0; i < 5 && !runId; i++) {
  try {
    runId = out(
      `gh api -X POST "repos/{owner}/{repo}/actions/workflows/release-collection.yml/dispatches" -f ref=main -F return_run_details=true --jq .workflow_run_id`,
    );
  } catch {
    // O GitHub demora alguns segundos para notar um workflow recém-enviado.
    await new Promise((r) => setTimeout(r, 3000));
  }
}
if (!runId) fail("não deu para iniciar o workflow Release collection; confira a aba Actions");

// 5 e 6. Acompanha o build e confere a release
try {
  run(`gh run watch ${runId} --exit-status`);
} catch {
  fail(`o build falhou. Veja RELEASE.md, seção "Se der errado"`);
}

const assets = out(`gh release view ${tag} --json assets --jq ".assets[].name"`).split("\n");
console.log(`\nArquivos da release:\n  ${assets.join("\n  ")}`);
if (!assets.includes("latest.json")) fail("a release não tem latest.json");
if (!assets.some((a) => a.endsWith(".sig"))) fail("a release não tem arquivos .sig");

console.log(`\nRelease publicada: https://github.com/Gharantes/app-launcher/releases/tag/${tag}`);
console.log("Teste em Configurações -> Procurar atualizações numa versão anterior instalada.");
