# Como fazer release

O workflow [release-collection.yml](../../.github/workflows/release-collection.yml) gera os instaladores de Windows (Linux e macOS estão desligados por enquanto), assina a atualização e publica tudo na release `collection-v<versão>` do `app-launcher`. Depois copia o `latest.json` para a release `collection-latest`, que é onde o botão **Procurar atualizações** olha. Nunca apague a `collection-latest`.

Ele reaproveita o cache do Rust da release anterior. O GitHub apaga caches sem uso há 7 dias, então uma release depois de um intervalo longo demora mais.

## Jeito automático

```sh
npm run release -- patch    # 0.4.0 -> 0.4.1 (também aceita minor, major ou 0.5.0)
```

O [scripts/release.mjs](scripts/release.mjs) faz os passos 1 a 5 abaixo. Ele precisa do `gh` (GitHub CLI) instalado e logado. Ele confere se você está na `main` sem mudanças pendentes, pede confirmação e roda os testes. Depois sobe a versão nos três arquivos, faz o commit, envia a `main` (com os commits dos outros apps que ainda não foram enviados), inicia o workflow, acompanha o build e confere se a release tem o `latest.json` e os `.sig`.

Se a versão dos arquivos ainda não foi publicada, passe ela mesma (ex.: `npm run release -- 0.4.0`): o script pula o commit de versão e só inicia o workflow.

## Pré-requisitos (uma vez só)

- Secret `TAURI_SIGNING_PRIVATE_KEY` cadastrado no `app-launcher`: `gh secret set TAURI_SIGNING_PRIVATE_KEY -R Gharantes/app-launcher < ~/.tauri/collection.key` (no Git Bash).
- A chave não tem senha (o workflow passa `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` vazio).
- A chave pública correspondente está em `plugins.updater.pubkey` no [tauri.conf.json](src-tauri/tauri.conf.json). Se trocar a chave, troque as duas; quem tem a versão antiga instalada não vai aceitar atualizações assinadas com a nova.

## Passo a passo

1. **Confirme que está tudo certo na `main`**

   ```sh
   git checkout main
   git pull
   npm test
   cargo test --manifest-path src-tauri/Cargo.toml
   ```

2. **Suba a versão nos três arquivos** (mesmo número, sem o `v`):

   - [package.json](package.json) → `"version"`
   - [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json) → `"version"`
   - [src-tauri/Cargo.toml](src-tauri/Cargo.toml) → `version` em `[package]`

   O updater compara a versão do `tauri.conf.json` instalada com a do `latest.json` da release. Se ela não subir, o app não enxerga a atualização.

   Depois rode `cargo check --manifest-path src-tauri/Cargo.toml` para atualizar o `Cargo.lock`.

3. **Faça o commit da versão**

   ```sh
   git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
   git commit -m "Versão 0.4.0"
   ```

4. **Envie a `main` e inicie o workflow**

   ```sh
   git push origin main
   gh workflow run release-collection.yml --ref main
   ```

   Acompanhe na aba Actions do GitHub (workflow *Release collection*).

5. **Confira a release** em https://github.com/Gharantes/app-launcher/releases:
   - tem os instaladores (`.msi` e `.exe`);
   - tem os arquivos `.sig` e o `latest.json`;
   - opcional: edite a descrição com o que mudou.

6. **Teste a atualização**: abra uma versão anterior instalada e clique em **Configurações → Procurar atualizações**.

## Se der errado

- **Build falhou**: a tag só é criada no fim, então a versão continua livre. Corrija na `main` e rode `npm run release` com a mesma versão.
- **App não encontra a atualização**: confira se a versão do `tauri.conf.json` subiu e se o `latest.json` da `collection-latest` mostra o número novo.

## Mudança do repositório antigo (uma vez só)

Até a 1.0.7, o app procura atualizações na última release de `Gharantes/collection`. Depois de publicar a primeira versão pelo `app-launcher`, publique lá o `latest.json` dela, que aponta para os instaladores novos:

```sh
gh release download collection-latest -R Gharantes/app-launcher -p latest.json
gh release create app-launcher latest.json -R Gharantes/collection --latest --title "Collection mudou para o app-launcher" --notes "Novas versões: https://github.com/Gharantes/app-launcher/releases"
```

A tag não pode começar com `v`: isso rodaria o workflow antigo, que trocaria o `latest.json`. Mantenha o repositório antigo público enquanto houver alguém na 1.0.7 ou anterior.

## Build local (sem publicar)

```sh
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/collection.key)"
npm run tauri build
```

Os instaladores ficam em `src-tauri/target/release/bundle/`.
