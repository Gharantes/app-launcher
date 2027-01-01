# My desktop apps

- [App Launcher](apps/launcher): installs, updates and configures the others, and itself
- [Obsidian Clone](apps/obsidian-clone): Markdown notes and books
- [Habit RPG](apps/habit-rpg): habit tracker and to-do list with RPG progression
- [Mochi Clone](apps/mochi-clone): flashcards with spaced repetition
- [Bookmarks](apps/bookmarks): saves and organizes web pages, and syncs them between computers
- [SmartGit Clone](apps/smartgit-clone): Git client
- [Collection](apps/collection): organizes your game collection, in Portuguese
- [Sync service](sync-server): keeps Obsidian Clone, Habit RPG and Bookmarks the same on all your computers
- [Shared](shared): settings pages used by several apps
- [Scripts](scripts): the tool that releases the apps

Each app is its own npm project: run `npm install` and the commands in its README inside its folder. SmartGit Clone uses pnpm instead; see its README.

## Releases

Each app has its own version and its own tags. To release any of them, run `npm run release` in [scripts](scripts); see its [README](scripts/README.md).

- `<app>-v1.2.3` holds the installers of a version.
- `<app>-latest` holds only the update files (`latest.yml`, `latest-linux.yml`), which point at the newest version's installers. The launcher and the updaters of Obsidian Clone, Mochi Clone, Bookmarks and Collection read them, so never delete it.

GitHub's own "Latest" release is always the launcher's.
