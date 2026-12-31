# My desktop apps

- [App Launcher](apps/launcher): installs, updates and configures the others, except SmartGit Clone and Collection
- [Obsidian Clone](apps/obsidian-clone): Markdown notes and books
- [Habit RPG](apps/habit-rpg): habit tracker and to-do list with RPG progression
- [Mochi Clone](apps/mochi-clone): flashcards with spaced repetition
- [SmartGit Clone](apps/smartgit-clone): Git client, run from source
- [Collection](apps/collection): organizes your game collection, in Portuguese
- [Sync service](sync-server): keeps Obsidian Clone and Habit RPG the same on all your computers

Each is its own npm project: run `npm install` and the commands in its README inside its folder. SmartGit Clone uses pnpm and Rust instead, and Collection also needs Rust; see their READMEs.

## Releases

Each app except SmartGit Clone, which has no releases, and Collection, whose releases are still in [its old repo](https://github.com/Gharantes/collection/releases), has its own version, its own workflow in [.github/workflows](.github/workflows) and its own tags:

- `<app>-v1.2.3` holds the installers of a version.
- `<app>-latest` holds only the update files (`latest.yml`, `latest-linux.yml`), which point at the newest version's installers. The launcher and the updaters of Obsidian Clone and Mochi Clone read them, so never delete it. The launcher itself has none.

GitHub's own "Latest" release is always the launcher's.
