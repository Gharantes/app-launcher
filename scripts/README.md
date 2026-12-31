# How to release

In this folder, with nothing to install first:

```sh
npm run release
```

This opens a page in the browser. Choose the app, type the new version, choose Linux, Windows or both, and press **Release**. Closing the page stops the tool; a build that already started on GitHub continues.

The page only allows a release from `main`, with no uncommitted changes, nothing missing from GitHub, and a version higher than the app's released ones. Collection is only released for Windows for now, and App Launcher always for both.

## What it does

1. Sets the version in the app's `package.json` and `package-lock.json` (SmartGit Clone, which uses pnpm, has only the first). Commits it as `<App name> x.y.z` and pushes `main`, with any other commits not pushed yet.
2. Starts the [release.yml](../.github/workflows/release.yml) workflow, which runs the app's tests and builds its installers: an `.AppImage` for Linux and an `.exe` for Windows.
3. If everything passed, the workflow creates the `<app>-vx.y.z` tag and its GitHub release, then updates the files in the `<app>-latest` release.

## Update files

Each release has one update file per system, `latest-linux.yml` and `latest.yml` (Windows). The launcher, for the apps and itself, and the apps' own updaters read them from the `<app>-latest` release, and check the installer they download against the hash in them. A release for only one system copies the other system's file from the release before it, so never delete a `<app>-latest` release.

## Prerequisites (once)

- The repository must stay public: the apps download their update files without logging in.
- Node 24 or newer, `git` and the GitHub CLI (`gh`) installed, with `gh` logged in (`gh auth login`).

The installers aren't signed, so Windows may warn about an unknown publisher the first time.

## If something goes wrong

- **The build failed**: no tag or release was created. Fix it on `main` and release the same version again.
- **The app doesn't find the update**: check that the `<app>-latest` release has the update file for that system and that it shows the new version.

## Adding an app

Add it to `APPS` in [release.ts](release.ts) and to the `app` options in [release.yml](../.github/workflows/release.yml). It needs a `package-lock.json`, `npm test`, and an `npm run bundle` that puts the installers in `release/`, with no spaces in their names, as GitHub changes them. `npm test` here checks that the two lists match.
