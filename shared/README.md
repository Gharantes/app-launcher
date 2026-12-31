# Shared components

React components that look and work the same in several apps. Each app's Vite bundles them from here, so there is nothing to install, and a change reaches an app with its next release.

- `SettingsSidebar.tsx`: the list of settings pages, in groups that collapse, in App Launcher and Obsidian Clone
- `providers.ts`: the AI providers, their models, and those of Claude Code. Update them here
- `ProviderSettings.tsx`: the page of one of them, in App Launcher and Obsidian Clone
- `ClaudeSettings.tsx`: Claude Code, and the model Obsidian Clone uses with it, in App Launcher and Obsidian Clone. The launcher adds Habit RPG's settings below
- `CloudflareSettings.tsx` and `ImageServerSettings.tsx`: what generates images, in App Launcher, Obsidian Clone and Habit RPG
- `ComfySettings.tsx`: ComfyUI, in App Launcher and Obsidian Clone
- `images/`: the image generator, in Obsidian Clone and Habit RPG. See below. App Launcher uses `profiles.ts` to name the ComfyUI models it downloads
- `PixivSettings.tsx`: the pixiv session, in App Launcher and Obsidian Clone
- `RedditSettings.tsx`: the Reddit session, in App Launcher and Obsidian Clone

A settings page takes the `value` and calls `onChange` with each edit. The app loads it, trims it and saves it. The styles are in `settings.css`, but for the colors `--muted` and `--accent` and the look of inputs, which come from the app.

This folder has no packages of its own, so an app that uses it points React at its own copy: `resolve.dedupe` in its Vite config, and `paths` in its `tsconfig.json`.

## Generating images

`images/ImageGenerator.tsx` has everything that generating an image takes: describing it, writing the prompt, picking the source and model, drawing, trying again and saving. Use it wherever an image is needed:

```tsx
<ImageGenerator kind="icon" description="a silver key" showCurrent current={url} onSave={(image) => …} onClose={close} />
```

- `kind` sets the size, the framing and how the prompt is written: `icon`, `monster`, `character`, `illustration` or `cover`. Add one in `types.ts`, and the compiler shows what else it needs.
- `details`, `gear` and `style` say more about what to draw. `memory` keeps a character alike: pass back the one that came with the last image.
- `onSave` gets the finished image. Only its caller knows where it belongs.
- `generateImage()` in `engine.ts` does the same without a screen, with the source last chosen for that kind.

An app connects once, as it starts: its page calls `connectImages()` (`engine.ts`), and its background process offers `imageCommands()` (`background.ts`), which reaches the sources. See `apps/habit-rpg/src/ai/jobs.ts` and `apps/obsidian-clone/src/renderer/generateImage.tsx`. The tests are in `apps/obsidian-clone/src/main/generating.test.ts`.
