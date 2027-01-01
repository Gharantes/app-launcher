# My desktop apps

Each folder is its own npm project, with its own lockfile: run `npm` commands inside it. There are no npm workspaces. `apps/smartgit-clone` uses `pnpm` instead.

- `apps/launcher`: installs, updates and configures the other apps, and updates itself
- `apps/obsidian-clone`: Markdown notes and books, on the desktop and Android
- `apps/habit-rpg`: habit tracker with RPG progression
- `apps/mochi-clone`: flashcards with spaced repetition
- `apps/bookmarks`: bookmark manager, with a browser extension
- `apps/smartgit-clone`: Git client. It shares only `installed` in `shared.json` and the release setup with the others
- `apps/collection`: game collection organizer, in Portuguese. It shares only `installed` in `shared.json` and the release setup with the others
- `sync-server`: the Cloudflare Worker that Obsidian Clone, Habit RPG and Bookmarks sync through
- `shared`: the image generator and the React settings pages that several apps bundle
- `scripts`: `npm run release`, which releases every app

## What the projects share

When you change one of these, change every side in the same commit:

- **`shared.json`**: its format and rules are in `apps/launcher/README.md`. Used by `apps/launcher/src/backend.js` and `src/page/fields.ts`, `apps/obsidian-clone/src/main/shared.ts`, `apps/mochi-clone/src/main/shared.ts`, `apps/bookmarks/src/main/shared.ts`, `apps/collection/electron/shared.js`, `apps/smartgit-clone/electron/shared.js`, and `apps/habit-rpg/electron/shared.js` and `src/ai/shared.ts`.
- **Settings pages**: the components and the list of AI providers and models in `shared`, used by `apps/launcher/src/page/Settings.tsx`, `apps/obsidian-clone/src/renderer/SettingsDialog.tsx` and `apps/habit-rpg/src/components/AiSettings.tsx`. Change them there, not in an app.
- **Image generator**: `shared/images`, the only place that generates images, used by Obsidian Clone and Habit RPG. See `shared/README.md`.
- **The sync service**: `sync-server/worker.js`, used by `apps/obsidian-clone/src/main/syncRemote.ts`, `apps/habit-rpg/electron/sync.js` and `apps/bookmarks/src/main/remote.ts` (whose tests run the worker).
- **Releases**: see `scripts/README.md`. The apps are listed in `scripts/release.ts` and `.github/workflows/release.yml`. The launcher and the updaters of Obsidian Clone, Mochi Clone, Bookmarks and Collection read the `<app>-latest` releases.

The ids `obsidian-clone`, `habit-rpg`, `mochi-clone`, `bookmarks`, `collection`, `smartgit-clone` and `app-launcher` name data folders, sync paths and installs, so don't rename them.

## Commit after every change

When you finish making changes and are about to stop, commit them before ending your turn.

- Commit only the changes you made in that turn. Leave out uncommitted work that was already in the tree when you started, and stage only your own hunks when a file holds both.
- Commit on the current branch, with a short message that says what changed.
- Don't commit files that likely contain secrets.
- Don't push unless asked.
