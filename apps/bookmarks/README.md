# Bookmarks

Saves web pages with their picture and description, organizes them in collections and tags, and keeps them the same on all your computers.

- Collections inside collections, each with the color of its ribbon. Tags, notes and favorites.
- Search in titles, addresses, notes, descriptions and tags, ignoring accents. `#design` looks only at tags, `site:github.com` only at a site.
- Finds duplicates, broken links and pages without tags.
- Imports and exports the `.html` file of every browser and of Raindrop.
- Everything is on your computer and works offline. Deleted pages go to a trash first.

App Launcher installs it, after its first release.

## Saving from a browser

Copy an address and press Ctrl+V in the app, drag a link to it, or set up one of these in **Settings → Browsers**:

- **A button for any browser**: a bookmark that saves the page and opens the app. Only for the installed app; on Linux, the system must also know the AppImage opens `bookmarks-app:` links.
- **The extension** ([extension](extension)): lets you choose the collection, the tags and a note. What you save while the app is closed waits in the browser. The app asks once before it lets a browser in.

The extension isn't in any store. Chrome, Edge and Brave load its folder in developer mode. Firefox Developer Edition takes the `.xpi` once `xpinstall.signatures.required` is false in `about:config`. The regular Firefox needs it signed, with a free [Mozilla account and API key](https://addons.mozilla.org/developers/addon/api/key/):

```sh
npx web-ext sign --channel=unlisted --source-dir=extension --api-key=… --api-secret=…
```

The installed app copies the extension to its data folder at each start. After an update that changes it, reload it in the browser.

## Sync

**Settings → Sync** connects to the small service in [sync-server](../../sync-server), on your own Cloudflare account. With App Launcher on the computer, the connection is the one Obsidian Clone and Habit RPG use, so it may already be on.

- It syncs when the app starts or gets the focus, 2 seconds after a change, every 5 minutes, and as you quit: the app may keep running for up to 20 seconds without a window.
- Changes made on two computers before they sync are combined field by field (`src/core/merge.ts`). Only when both changed the same field does the latest one win; tags added on both are all kept.
- Deleting a bookmark forever deletes it on the other computers, unless it was changed there since.
- The library is one compressed document. Pictures aren't copied: each computer loads them from their sites.

## Run from source

Needs Node 24 or newer.

```sh
npm install
npm run dev
npm test         # also runs the code of ../../sync-server/worker.js
npm run bundle   # an installer for this system, in release/
```

Set `BOOKMARKS_DIR` to an empty folder to keep tests away from your library and the shared settings, and `BOOKMARKS_PORT` to run a second copy.

## Release

Run `npm run release` in [scripts](../../scripts) and choose Bookmarks.
