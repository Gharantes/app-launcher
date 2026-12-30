# App Launcher

Installs, updates, opens and configures my desktop apps from one place, on Windows and Linux:

- [Obsidian Clone](../obsidian-clone)
- [Habit RPG](../habit-rpg)
- [Mochi Clone](../mochi-clone)

Download it from the [latest release](https://github.com/Gharantes/app-launcher/releases/latest): the `.exe` for Windows or the `.AppImage` for Linux.

## Run from source

Needs Node 24 or newer.

```sh
npm install
npm run dev      # run the app
npm test
npm run build    # an installer for this system, in release/
```

`APP_LAUNCHER_DIR` sets another folder for its files, to keep tests away from the real settings.

## Installing and updating

The launcher reads `latest.yml` (Windows) or `latest-linux.yml` from an app's `<id>-latest` release in this repository, downloads the installer and checks its SHA-512 hash. An app without that file shows "No release for this system yet".

On Windows it runs the installer silently. On Linux it keeps the AppImage in `~/.config/app-launcher/apps/`. An app that was installed another way shows up after it's opened once.

## Shared settings

They are in `shared.json`, in `%APPDATA%\app-launcher` (`~/.config/app-launcher` on Linux). **API keys are stored there as plain text.**

```jsonc
{
  "claude": { "via": "code", "path": "", "key": "" },              // via: "code" (subscription) or "api"
  "apis": { "groq": { "baseUrl": "", "model": "", "apiKey": "" } }, // by provider
  "cloudflare": { "accountId": "", "apiToken": "" },
  "apps": {
    "obsidian-clone": { "installed": { "version": "", "path": "" }, "claudeModel": "" /* … */ },
    "habit-rpg": { "installed": { "version": "", "path": "" }, "claudeModel": "" /* … */ },
    "mochi-clone": { "installed": { "version": "", "path": "" } }
  }
}
```

The launcher creates the file on its first start. Rules for an app that uses it:

- If the file is missing or broken, use your own settings and don't write it.
- On start, put the file's values over your own, add the ones it lacks, and write `installed`.
- When a setting changes in the app, write only that setting. Replace the file in one step (write another file, then rename it).

## Adding an app

Add it to `APPS` in `src/backend.js` and its settings to `src/page/fields.js`, and give it a release workflow like [release-habit-rpg.yml](../../.github/workflows/release-habit-rpg.yml). The names of its package and product must match `id` and `name`, as Windows installs it in `%LOCALAPPDATA%\Programs\<id>\<name>.exe`.

## Release

1. Raise `version` in `package.json` (`npm version 0.2.0 --no-git-tag-version`), commit and push `main`.
2. Run `gh workflow run release-launcher.yml`, or press *Run workflow* on GitHub → Actions → Release app-launcher.
