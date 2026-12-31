# smartgit-clone

An open-source Git client inspired by SmartGit.

Built with [Electron](https://www.electronjs.org) (JavaScript backend in `electron/` calling the `git` CLI, TypeScript UI in `src/`).
See [docs/smartgit-analysis.md](docs/smartgit-analysis.md) for scope and milestones.

## Development

Requires Node 24+, pnpm and `git`.

```sh
pnpm install
pnpm app      # run the app; restart it after changing electron/
pnpm test     # graph layout, file status and diff parsing, and the git commands on temporary repos
pnpm bundle   # make the installer, in release/
```

## Install

Install and update it with the [App Launcher](../launcher). To publish a version, see [scripts/README.md](../../scripts/README.md).

## Passwords

The app asks for passwords and SSH passphrases when git needs them, but does not store them.
To avoid being asked again, let git and ssh keep them: set a credential helper
(for example `git config --global credential.helper libsecret`) and load SSH keys into `ssh-agent`.
On Windows, the app can ask for SSH passphrases with the ssh that comes with Git, but not with the
OpenSSH that comes with Windows: with that one, use `ssh-agent`.
