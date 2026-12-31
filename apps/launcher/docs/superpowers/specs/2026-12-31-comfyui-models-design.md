# Página de modelos do ComfyUI no App Launcher

Aprovado em 2026-12-31.

## Objetivo

Ver os modelos instalados no ComfyUI, procurar outros, baixá-los no lugar certo e desinstalar os que não servem mais, sem mexer em pastas. Leitura minha do motivo: ter mais opções de modelo ao gerar imagens no Obsidian Clone e no Habit RPG.

## O que a página faz

- Botão "Models" na barra lateral, logo acima de Settings. Textos em inglês, como no resto do launcher.
- **Installed**: todos os arquivos de modelo da pasta `models` do ComfyUI, inclusive de outros tipos, com tamanho e, nos checkpoints, a família. "Uninstall" pede confirmação e manda para a Lixeira.
- **Browse**: checkpoints do Civitai, os mais baixados primeiro, com busca e filtro de família. Só SD 1.5, SDXL, Pony, Illustrious e NoobAI, que são as que os apps sabem usar. Sem conteúdo adulto. O nome abre a página do modelo.
- **Install**: confere o espaço livre, mostra o progresso, pode ser cancelado e verifica o SHA-256 antes de pôr o arquivo em `checkpoints`. Se o autor exigir conta, avisa e dá o link.
- Mostra o espaço livre no disco.

## Restrições

- Os apps escolhem os ajustes pelo nome do arquivo (`familyOf` em `shared/images/profiles.ts`). O nome salvo precisa resultar na família certa: o Pony vem como `v6.safetensors`, que passaria por SD 1.5.
- A pasta vem do script de início já configurado (`apps.habit-rpg.launcher` em `shared.json`), então funciona com o ComfyUI fechado e não muda o formato de `shared.json`.
- Nada fora da pasta de modelos pode ser apagado ou escrito, e os downloads só vêm do Civitai.

## Alternativas

- **Civitai (escolhida)**: busca sem conta, imagens de exemplo, família e hash de cada arquivo. Alguns autores exigem conta para baixar.
- **Hugging Face**: sem conta na maioria, mas os repositórios não dizem qual arquivo é o checkpoint nem têm imagens padronizadas.
- **Lista do ComfyUI-Manager**: curada e simples, mas pequena e sem imagens.

## Fora do escopo

LoRAs e outros tipos em Browse (talvez depois, se pedido), atualização de modelos.

## Mudanças pedidas depois de ver a página

- **Chave de API do Civitai** em Settings (`civitai.apiKey` em `shared.json`), porque 14 dos 39 primeiros modelos em Browse exigem conta. Só vai para o Civitai.
- **Installed em cards**, como Browse, com imagem e link. O modelo é achado pelo SHA-256 do arquivo, calculado uma vez e guardado em `models.json`.
