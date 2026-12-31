# Um componente para toda imagem de IA

Construído em 2026-12-31. Substitui a primeira proposta, em que cada app trazia suas próprias funções de escrever o prompt, desenhar e salvar.

## Objetivo

- Existe **um** componente, `<ImageGenerator>`, com toda a lógica de gerar imagens.
- Ele serve em **qualquer lugar** que precise de uma imagem: ícone, monstro, herói, companheiro, capa, imagem de nota.
- Quem usa diz só **o que** desenhar. O componente decide **como**.
- Uma fonte nova ou uma correção é feita uma vez e chega a todos os lugares.

## Hoje e depois

```
HOJE                                        DEPOIS

Ícone do item ──► lógica A ─► ComfyUI       Ícone do item ───┐
Monstro ────────► lógica A ─► ComfyUI       Monstro ─────────┤
Herói ──────────► lógica B ─► ComfyUI       Herói ───────────┤                      ┌► ComfyUI
Companheiro ────► lógica B ─► ComfyUI       Companheiro ─────┼─► <ImageGenerator> ──┼► Pollinations
Missões ────────► lógica C ─► ComfyUI       Imagem de nota ──┤                      ├► Cloudflare
Imagem de nota ─► lógica D ─► as outras 3   Assets ──────────┤                      └► OpenAI-compatible
Capa ───────────► lógica D ─► as outras 3   Capa ────────────┘
```

## Como se usa

Ícone de item, no Habit RPG:

```tsx
<ImageGenerator
  kind="icon"
  description={item.iconPrompt}
  showCurrent
  current={currentIcon}
  onSave={(image) => ...}
  onClose={close}
/>
```

Capa de livro, no Obsidian Clone:

```tsx
<ImageGenerator
  kind="cover"
  description={`Book cover illustration for "${book.title}", no text`}
  onSave={(image) => ...}
  onClose={close}
/>
```

Em termos de Angular:

| Aqui | Angular | Para que serve |
|---|---|---|
| `kind` | `@Input()` | `icon`, `monster`, `character`, `illustration` ou `cover`. Define tamanho, enquadramento e regras do prompt |
| `description` | `@Input()` | Texto inicial, que a pessoa pode editar |
| `details` | `@Input()` | Fatos extras, como o nome do item ou a idade do herói |
| `gear` | `@Input()` | O que um personagem veste e segura |
| `style` | `@Input()` | Estilo de arte configurado no app |
| `memory` | `@Input()` | Aparência e seed da última imagem, para o personagem continuar parecido |
| `showCurrent`, `current` | `@Input()` | Mostra o bloco "Current": `{showCurrent && <Current />}` equivale a `@if (showCurrent)` |
| `onSave`, `onClose` | `@Output()` | Avisam que a pessoa salvou ou fechou |

`onSave` não gera nada: entrega a imagem pronta, com a descrição, o prompt e a `memory` nova. Só quem abriu o componente sabe se ela vai para um item, um herói ou um livro.

## A tela, igual em todo lugar

```
┌──────────────────────────────────────────┐
│ ┌─ CURRENT ──────┐  ┌─ NEW ────────────┐ │
│ │   só com       │  │   prévia ou      │ │
│ │   showCurrent  │  │   progresso      │ │
│ └────────────────┘  └──────────────────┘ │
│ Describe it          [✨ Help me write it]│
│ ┌──────────────────────────────────────┐ │
│ │ um moletom preto com uma lua prateada│ │
│ └──────────────────────────────────────┘ │
│ Image source  [ ComfyUI               ▾] │
│ Model         [ animagine-xl          ▾] │ ◄ só com ComfyUI
│ [✍️ Write the prompt]                     │
│ Prompt (editável, depois de escrito)     │
│                                          │
│              [Cancel]  [Generate]        │ ◄ antes de gerar
│              [Discard] [Retry] [Save]    │ ◄ depois de gerar
└──────────────────────────────────────────┘
```

O componente é só o conteúdo. Por isso cabe na aba "Draw with AI", ao lado de "Picture" e "Emoji", ou numa janela própria. Escrever o prompt é opcional: sem ele, "Generate" usa a descrição.

## O que acontece dentro

```
 descrição + details + kind
            │
            ▼
 ┌──────────────────────┐   ComfyUI: tags e prompt negativo do modelo
 │ 1. Escreve o prompt  │
 └──────────┬───────────┘   Outras: frases comuns, sem prompt negativo
            ▼
 ┌──────────────────────┐
 │ 2. Desenha na fonte  │   uma imagem por vez, com progresso e cancelar
 └──────────┬───────────┘
            ▼
 ┌──────────────────────┐
 │ 3. Mostra a prévia   │──► Retry volta ao passo 2
 └──────────┬───────────┘
            ▼
         onSave(imagem)
```

Também ficam dentro dele: lista de modelos, fontes não configuradas, ComfyUI desligado, erros e a última fonte escolhida para cada `kind`.

## Imagens automáticas, sem tela

O Habit RPG redesenha o herói quando ele troca de equipamento e desenha o que as missões criam. Ali não há janela. Esses casos chamam o mesmo motor que o componente usa:

```ts
const image = await generateImage({ kind: 'monster', description: monster.iconPrompt })
```

```
<ImageGenerator>  (com tela) ───┐
                                ├──► o mesmo motor ──► fontes
generateImage()   (sem tela) ───┘
```

## A única coisa que cada app fornece

Os apps são programas separados: guardam as configurações em lugares diferentes e falam com a IA de texto de formas diferentes. Cada um se conecta **uma vez**, ao iniciar, e nunca em cada uso:

```ts
connectImages({ choice, saveChoice, canWrite, writeText, background, store })
```

| Conexão | O que faz |
|---|---|
| `choice`, `saveChoice` | Lê e guarda a última fonte e o modelo |
| `store` | Opcional: guarda toda imagem desenhada, como a Galeria do Habit RPG |
| `canWrite`, `writeText` | Diz se há IA de texto configurada e manda um texto à IA que o app já usa. As instruções enviadas vêm do componente |
| `background` | Repassa pedidos ao processo de fundo do app, que roda o código compartilhado das quatro fontes: desenhar, progresso, cancelar e listar modelos. A página do Obsidian Clone é proibida de acessar outros endereços, até o ComfyUI, e não vê a chave do servidor de imagens |

É como um `provideImages(...)` no `app.config.ts`: configura uma vez, e o componente funciona em qualquer tela.

## Arquivos

```
shared/images/
├── ImageGenerator.tsx   a tela
├── images.css           usa as cores de cada app
├── engine.ts            passos, fila, progresso, generateImage(), connectImages()
├── prompts.ts           instruções para a IA, por kind e por fonte
├── profiles.ts          ajustes de cada modelo do ComfyUI (vem do Habit RPG)
├── comfy.ts             ComfyUI, no processo de fundo (vem do Habit RPG)
└── online.ts            as fontes online, no processo de fundo: Pollinations, Cloudflare e OpenAI-compatible (vem do Obsidian Clone)
```

Somem dos apps:

- **Habit RPG:** `AiDraw`, a lógica de `RedrawModal`, `drawHero`, `generateIcon`, `comfy.ts`, `profiles.ts` e as instruções de imagem de `claude.ts`.
- **Obsidian Clone:** a janela feita à mão em `assets.ts`, `imageApi.ts`, `imagePicker` e a instrução de imagem de `api.ts`.

## Onde será usado

| App | Lugar | `kind` | `showCurrent` |
|---|---|---|---|
| Habit RPG | Ícone de item | `icon` | sim |
| Habit RPG | Imagem de monstro | `monster` | sim |
| Habit RPG | Herói, também na criação do personagem | `character` | sim |
| Habit RPG | Companheiros | `character` | sim |
| Habit RPG | Troca de equipamento e criações de missões | sem tela | – |
| Obsidian Clone | Imagem na nota e em Assets | `illustration` | não |
| Obsidian Clone | Capa do livro | `cover` | não |

As telas do Obsidian Clone que abrem a janela não são React. Uma função pequena, `openImageGenerator(...)`, abre o componente numa janela para elas, como já é feito com Configurações.

## Configurações

- O Habit RPG ganha as páginas de Cloudflare e do servidor de imagens, que já existem em `shared/`.
- O Obsidian Clone ganha o endereço do ComfyUI e o botão de iniciá-lo.
- Os dados continuam onde estão no `shared.json`, e cada app passa a ler também os do outro. Nada precisa ser migrado.
- Os textos dessas páginas deixam de citar só um app.

## O que muda para quem usa

- **Herói e companheiros:** nas fontes online, o rosto pode variar mais entre imagens, porque nem todas aceitam seed. O ComfyUI continua sendo o padrão do Habit RPG.
- **Imagens automáticas:** usam a última fonte escolhida para aquele `kind`. Se for online, a descrição vai para esse serviço sem perguntar de novo. O Pollinations aceita cerca de uma imagem a cada 45 segundos.
- **Itens:** hoje a IA preenche nome, emoji e aparência em uso ao escrever o prompt. Isso é dado do item, não da imagem, então passa a acontecer no formulário do item depois de "Save".
- **Android:** o ComfyUI não aparece, pois roda no computador.

## Ordem de construção

1. **Motor:** mover ComfyUI, perfis e fontes online para `shared/images`, com os testes que já existem.
2. **Componente:** criar a tela e trocar o ícone de item e o de monstro.
3. **Obsidian Clone:** trocar notas, Assets e capa.
4. **Personagens:** trocar herói, companheiros e imagens automáticas.
5. **Limpeza:** apagar o código antigo e atualizar os READMEs e o `CLAUDE.md`.

Os apps continuam funcionando ao fim de cada etapa.

**A conferir na etapa 1:** o processo de fundo do Habit RPG é JavaScript sem build e não enxerga `shared/`. O plano é empacotá-lo com o Vite, como o do Obsidian Clone. O ComfyUI, que hoje é chamado pela página do Habit RPG, também passa para o processo de fundo.

## Alternativas

| Opção | Problema |
|---|---|
| Compartilhar só a tela, com funções de cada app | É a proposta recusada: a lógica continua espalhada |
| Um serviço separado, usado pelos dois apps | Mais um programa para instalar e manter ligado, e não resolve o Android |
| **Componente e motor em `shared/`** | **Escolhida:** um só lugar, sem nada novo para instalar |
