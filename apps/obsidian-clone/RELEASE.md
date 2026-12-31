# Releases

To publish a version, see [scripts/README.md](../../scripts/README.md).

To test the update, open an older installed version and click **Settings → About → Check for updates**.

## Coming from 0.0.10 or older

Those versions were made with Tauri and can't update to this one: their **Check for updates** fails. On each computer,
once: quit the app, uninstall it, then install the new version from the release page. Books and settings stay, as they're in
`%APPDATA%\obsidian-clone` (`~/.config/obsidian-clone` on Linux). Open tabs and panel sizes start afresh.

## Local build (without publishing)

```sh
npm run build
```

The installer ends up in `release/`.
