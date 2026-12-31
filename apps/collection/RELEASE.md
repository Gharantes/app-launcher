# Como fazer release

Na pasta [scripts](../../scripts) da raiz do repositório, rode `npm run release` e escolha **Collection** na página que abre. O passo a passo e o que fazer se der errado estão no [README](../../scripts/README.md) de lá.

Por enquanto só sai instalador de Windows (Linux e macOS estão desligados). O botão **Procurar atualizações** olha a release `collection-latest`: nunca apague ela.

Para testar a atualização, abra uma versão anterior instalada (feita com Electron) e clique em **Configurações → Procurar atualizações**.

## Vindo da 1.0.7 ou anterior

Essas versões foram feitas com Tauri e não atualizam para esta: o **Procurar atualizações** delas diz que não há versão nova. Uma vez, em cada computador:

1. Feche o Collection e desinstale. **Não marque a opção de apagar os dados do app**: ela apaga a coleção.
2. Instale a versão nova pelo App Launcher ou pela página da release.

A coleção, os backups de saves e as preferências continuam. Na primeira abertura o app guarda uma cópia do banco em `%APPDATA%\com.gharantes.collection\collection-antes-do-electron.db`.

## Build local (sem publicar)

`npm run bundle`; o instalador fica em `release/`.
