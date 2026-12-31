# Shared settings pages

React components for settings that look and work the same in several apps. Each app's Vite bundles them from here, so there is nothing to install, and a change reaches an app with its next release.

- `SettingsSidebar.tsx`: the list of settings pages, in groups that collapse, in App Launcher and Obsidian Clone
- `providers.ts`: the AI providers, their models, and those of Claude Code. Update them here
- `ProviderSettings.tsx`: the page of one of them, in App Launcher and Obsidian Clone
- `ClaudeSettings.tsx`: Claude Code, and the model Obsidian Clone uses with it, in App Launcher and Obsidian Clone. The launcher adds Habit RPG's settings below
- `CloudflareSettings.tsx` and `ImageServerSettings.tsx`: what generates images, in App Launcher and Obsidian Clone
- `PixivSettings.tsx`: the pixiv session, in App Launcher and Obsidian Clone
- `RedditSettings.tsx`: the Reddit session, in App Launcher and Obsidian Clone

A settings page takes the `value` and calls `onChange` with each edit. The app loads it, trims it and saves it. The styles are in `settings.css`, but for the colors `--muted` and `--accent` and the look of inputs, which come from the app.

This folder has no packages of its own, so an app that uses it points React at its own copy: `resolve.dedupe` in its Vite config, and `paths` in its `tsconfig.json`.
