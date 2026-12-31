# Shared settings pages

Settings that look and work the same in several apps. Each app's Vite bundles them from here, so there is nothing to install, and a change reaches an app with its next release.

- `reddit-settings.ts`: the Reddit session, in App Launcher and Obsidian Clone

A component takes the saved value, and returns its element (`el`) and what reads the edited value (`value`). The app loads and saves it. Its styles are its own, but for the colors `--muted` and those of inputs, which come from the app.
