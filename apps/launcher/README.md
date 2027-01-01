# App Launcher

Installs, updates, opens and configures my desktop apps from one place, on Windows and Linux:

- [Obsidian Clone](../obsidian-clone)
- [Habit RPG](../habit-rpg)
- [Mochi Clone](../mochi-clone)
- [Bookmarks](../bookmarks)
- [Collection](../collection), only on Windows for now
- [SmartGit Clone](../smartgit-clone)

Download it from the [latest release](https://github.com/Gharantes/app-launcher/releases/latest): the `.exe` for Windows or the `.AppImage` for Linux.

## Run from source

Needs Node 24 or newer.

```sh
npm install
npm run dev      # build the page and run the app
npm test
npm run build    # an installer for this system, in release/
```

`APP_LAUNCHER_DIR` sets another folder for its files, to keep tests away from the real settings.

## Installing and updating

The launcher reads `latest.yml` (Windows) or `latest-linux.yml` from an app's `<id>-latest` release in this repository, downloads the installer and checks its SHA-512 hash. An app without that file shows "No release for this system yet".

On Windows it runs the installer silently. On Linux it keeps the AppImage in `~/.config/app-launcher/apps/`. An app that was installed another way shows up after it's opened once.

The launcher updates itself the same way, from `app-launcher-latest`, and restarts when it's done. Version 0.1.0 can't: install the next one by hand, over it.

## Image models

The Image models page lists the files in ComfyUI's `models` folder, which it finds from the launcher script set in Settings, under ComfyUI. Each file is looked up on [Civitai](https://civitai.com) by its hash, for its name and image, and kept in `models.json`, beside `shared.json`; the first time takes a while, as the whole file is read. Uninstalling moves a file to the Recycle Bin. Folders added in `extra_model_paths.yaml` aren't read.

Browse searches Civitai for the checkpoints that Obsidian Clone and Habit RPG can use. Many can only be downloaded with an account: its API key goes in Settings, under Civitai. A download goes to `models/checkpoints` once its SHA-256 hash is checked. Those apps tell a model's family from its file name, so the page picks a name that leads to the right one (`fileName` in `src/page/models.ts`). When you add a family to `shared/images/profiles.ts`, add it there and to `BASES` in `src/models.js`.

## Text models

The Text models page lists the `.gguf` files in [LM Studio](https://lmstudio.ai)'s models folder: `~/.lmstudio/models`, or the one chosen in LM Studio. LM Studio doesn't have to be installed yet. Uninstalling moves a file to the Recycle Bin.

Browse searches [Hugging Face](https://huggingface.co) for GGUF models that write text, the most downloaded first, without filtering adult ones. Each has versions at several levels of compression; Q4_K_M is suggested when there is one. A download goes to `<author>/<name>/` in that folder once its SHA-256 hash is checked. Models that need a Hugging Face account and versions split in several files aren't offered.

To write with them in Obsidian Clone, start LM Studio's local server and choose LM Studio in the AI sidebar.

## What this computer can run

Models are labelled **Fits your GPU**, **Slow** (partly in RAM) or **Too big**, by the memory of the graphics card and the RAM (`src/hardware.js`). They are estimates, made in `src/page/fit.ts`: by file size for text models, and by family for image ones. There are no labels when the graphics card's memory can't be read.

## Shared settings

They are in `shared.json`, in `%APPDATA%\app-launcher` (`~/.config/app-launcher` on Linux). **API keys are stored there as plain text.**

```jsonc
{
  "claude": { "via": "code", "path": "", "key": "" },              // via: "code" (subscription) or "api"
  "apis": { "groq": { "baseUrl": "", "model": "", "apiKey": "" } }, // by provider
  "cloudflare": { "accountId": "", "apiToken": "" },
  "sync": { "address": "", "key": "", "device": "" },              // the sync service; connecting in one app sets it
  "civitai": { "apiKey": "" },                                     // only the launcher uses it
  "apps": {
    "obsidian-clone": { "installed": { "version": "", "path": "" }, "claudeModel": "" /* … */ },
    "habit-rpg": { "installed": { "version": "", "path": "" }, "claudeModel": "" /* … */ },
    "mochi-clone": { "installed": { "version": "", "path": "" } },
    "bookmarks": { "installed": { "version": "", "path": "" } },
    "collection": { "installed": { "version": "", "path": "" } },
    "smartgit-clone": { "installed": { "version": "", "path": "" } }
  }
}
```

The launcher creates the file on its first start. Rules for an app that uses it:

- If the file is missing or broken, use your own settings and don't write it.
- On start, put the file's values over your own, add the ones it lacks, and write `installed`.
- When a setting changes in the app, write only that setting. Replace the file in one step (write another file, then rename it).

## Adding an app

Add it to `APPS` in `src/backend.js`, its icon to `src/page/icons/<id>.png` and its settings to `src/page/fields.ts`, and [to the release tool](../../scripts/README.md#adding-an-app). The names of its package and product must match `id` and `name`, as Windows installs it in `%LOCALAPPDATA%\Programs\<id>\<name>.exe`.

## Release

Run `npm run release` in [scripts](../../scripts) and choose App Launcher.
