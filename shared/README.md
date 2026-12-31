# Shared settings pages

React components for settings that look and work the same in several apps. Each app's Vite bundles them from here, so there is nothing to install, and a change reaches an app with its next release.

- `PixivSettings.tsx`: the pixiv session, in App Launcher and Obsidian Clone
- `RedditSettings.tsx`: the Reddit session, in App Launcher and Obsidian Clone

A component takes the `value` and calls `onChange` with each edit. The app loads it, trims it and saves it. The styles are in `settings.css`, but for the color `--muted` and the look of inputs, which come from the app.

This folder has no packages of its own, so an app that uses it points React at its own copy: `resolve.dedupe` in its Vite config, and `paths` in its `tsconfig.json`.
