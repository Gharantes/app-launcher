# Página de modelos do ComfyUI: plano

**Spec:** `../specs/2026-12-31-comfyui-models-design.md`. Execução direta, na mesma sessão, com testes por tarefa.

## Restrições

- Sem dependências novas. O formato de `shared.json` não muda.
- Só `.safetensors` com SHA-256 publicado e verificação de vírus aprovada. Sem versões de inpainting ou refiner, que o fluxo dos apps não usa.
- Só apaga o que está na lista de instalados e só escreve em `models/checkpoints`.

## Tarefas

1. **`src/download.js`**: `saveChecked(res, to, { algorithm, encoding, expected, onProgress, signal })`, extraído de `backend.js` e usado pelos dois.
2. **`src/models.js`**: `findComfy(script)` e os comandos `models`, `search_models`, `install_model`, `cancel_model` e `uninstall_model`, somados aos de `backend.js`. `main.js` passa `trash` (`shell.trashItem`).
3. **`src/page/models.ts`**: `fileName(model)`, que usa `familyOf` de `shared/images/profiles.ts`, e `isInstalled(model, files)`.
4. **`src/page/Models.tsx`**: a página, o botão em `App.tsx`, os estilos e `img-src` em `index.html`.
5. **READMEs** do launcher e de `shared`.

## Casos a testar

- Script com `cd`, com `%~dp0` ou ao lado de `ComfyUI/`; script ausente.
- Nome que levaria à família errada: Pony como `v6`, um SD 1.5 com "XL" no nome.
- Download corrompido, cancelado, que exige conta ou sem espaço: nada fica na pasta.
- Nome ou caminho que sai da pasta é recusado; modelo já existente não é sobrescrito.
- Conteúdo adulto, `.ckpt` e inpainting não aparecem na busca.
