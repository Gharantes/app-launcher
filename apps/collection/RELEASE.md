# Como fazer release

O workflow [release-collection.yml](../../.github/workflows/release-collection.yml) gera o instalador de Windows (Linux e macOS estão desligados por enquanto) e publica na release `collection-v<versão>` do `app-launcher`. Depois copia o `latest.yml` para a release `collection-latest`, que é onde o botão **Procurar atualizações** olha. Nunca apague a `collection-latest`.

O app confere o instalador baixado com o hash do `latest.yml`. O instalador não é assinado, então o Windows pode avisar que o editor é desconhecido.

## Jeito automático

```sh
npm run release -- patch    # 0.4.0 -> 0.4.1 (também aceita minor, major ou 0.5.0)
```

O [scripts/release.mjs](scripts/release.mjs) faz os passos 1 a 5 abaixo. Ele precisa do `gh` (GitHub CLI) instalado e logado. Ele confere se você está na `main` sem mudanças pendentes, pede confirmação e roda os testes. Depois sobe a versão, faz o commit, envia a `main` (com os commits dos outros apps que ainda não foram enviados), inicia o workflow, acompanha o build e confere se a release tem o `latest.yml`.

Se a versão do `package.json` ainda não foi publicada, passe ela mesma (ex.: `npm run release -- 0.4.0`): o script pula o commit de versão e só inicia o workflow.

## Passo a passo

1. **Confirme que está tudo certo na `main`**: `git checkout main`, `git pull` e `npm test`.

2. **Suba a versão** (sem o `v`): `npm version 1.1.0 --no-git-tag-version`. Se ela não subir, o app não enxerga a atualização.

3. **Faça o commit da versão**

   ```sh
   git add package.json package-lock.json
   git commit -m "Versão 1.1.0"
   ```

4. **Envie a `main` e inicie o workflow**

   ```sh
   git push origin main
   gh workflow run release-collection.yml --ref main
   ```

   Acompanhe na aba Actions do GitHub (workflow *Release collection*).

5. **Confira a release** em https://github.com/Gharantes/app-launcher/releases: ela tem o instalador (`.exe`) e o `latest.yml`. Opcional: edite a descrição com o que mudou.

6. **Teste a atualização**: abra uma versão anterior instalada (feita com Electron) e clique em **Configurações → Procurar atualizações**.

## Se der errado

- **Build falhou**: a tag só é criada no fim, então a versão continua livre. Corrija na `main` e rode `npm run release` com a mesma versão.
- **App não encontra a atualização**: confira se o `latest.yml` da `collection-latest` mostra o número novo.

## Vindo da 1.0.7 ou anterior

Essas versões foram feitas com Tauri e não atualizam para esta: o **Procurar atualizações** delas diz que não há versão nova. Uma vez, em cada computador:

1. Feche o Collection e desinstale. **Não marque a opção de apagar os dados do app**: ela apaga a coleção.
2. Instale a versão nova pela página da release.

A coleção, os backups de saves e as preferências continuam. Na primeira abertura o app guarda uma cópia do banco em `%APPDATA%\com.gharantes.collection\collection-antes-do-electron.db`.

## Build local (sem publicar)

`npm run bundle`; o instalador fica em `release/`.
