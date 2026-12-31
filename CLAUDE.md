# My desktop apps

Each folder is its own npm project, with its own lockfile: run `npm` commands inside it. There are no npm workspaces. `apps/smartgit-clone` uses `pnpm` instead.

- `apps/launcher`: installs, updates and configures the other apps, and updates itself
- `apps/obsidian-clone`: Markdown notes and books, on the desktop and Android
- `apps/habit-rpg`: habit tracker with RPG progression
- `apps/mochi-clone`: flashcards with spaced repetition
- `apps/smartgit-clone`: Git client. It shares only `installed` in `shared.json` and the release setup with the others
- `apps/collection`: game collection organizer, in Portuguese. It shares only `installed` in `shared.json` and the release setup with the others
- `sync-server`: the Cloudflare Worker that Obsidian Clone and Habit RPG sync through
- `shared`: React settings pages that several apps bundle
- `scripts`: `npm run release`, which releases every app

## What the projects share

When you change one of these, change every side in the same commit:

- **`shared.json`**: its format and rules are in `apps/launcher/README.md`. Used by `apps/launcher/src/backend.js` and `src/page/fields.ts`, `apps/obsidian-clone/src/main/shared.ts`, `apps/mochi-clone/src/main/shared.ts`, `apps/collection/electron/shared.js`, `apps/smartgit-clone/electron/shared.js`, and `apps/habit-rpg/electron/shared.js` and `src/ai/shared.ts`.
- **Settings pages**: `shared/PixivSettings.tsx` and `shared/RedditSettings.tsx`, used by `apps/launcher/src/page/Settings.tsx` and `apps/obsidian-clone/src/renderer/SettingsDialog.tsx`. Change the page there, not in an app.
- **AI providers and models**: `apps/launcher/src/page/fields.ts` repeats those in `apps/obsidian-clone/src/renderer/settings.ts`.
- **The sync service**: `sync-server/worker.js`, used by `apps/obsidian-clone/src/main/syncRemote.ts` and `apps/habit-rpg/electron/sync.js`.
- **Releases**: see `scripts/README.md`. The apps are listed in `scripts/release.ts` and `.github/workflows/release.yml`. The launcher and the updaters of Obsidian Clone, Mochi Clone and Collection read the `<app>-latest` releases.

The ids `obsidian-clone`, `habit-rpg`, `mochi-clone`, `collection`, `smartgit-clone` and `app-launcher` name data folders, sync paths and installs, so don't rename them.

## Commit after every change

When you finish making changes and are about to stop, commit them before ending your turn.

- Commit only the changes you made in that turn. Leave out uncommitted work that was already in the tree when you started, and stage only your own hunks when a file holds both.
- Commit on the current branch, with a short message that says what changed.
- Don't commit files that likely contain secrets.
- Don't push unless asked.
