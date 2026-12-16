# gecko-search-shortcuts

Address-bar search shortcuts for Firefox, LibreWolf, and Zen. Type `!g`, press Tab, type your search, press Enter. 13,417 shortcuts (Helium/Kagi list), processed locally.

## Security

Privileged browser script: runs with full browser privileges and disables the autoconfig sandbox. Only install code you trust. The installer backs up touched files (`.bak-<timestamp>`).

## Install

Linux / macOS:
```sh
git clone https://github.com/ttobyn/gecko-search-shortcuts.git
cd gecko-search-shortcuts
./install.sh
```

Windows (PowerShell as Administrator):
```powershell
git clone https://github.com/ttobyn/gecko-search-shortcuts.git
cd gecko-search-shortcuts
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Restart the browser.

Already use fx-autoconfig or onemen/firefox-scripts? Copy `dist/bangs.uc.js` and `dist/bangs.json` into your profile `chrome/` folder (fx-autoconfig: `chrome/JS/`), then restart.

**Verify:** type `!g`, press Tab — a `Google` chip should appear. Or check `about:config` → `bangs.librewolf.loaded` = `ok triggers=13417`.

## Uninstall

```sh
./install.sh --uninstall
```
Windows: `.\install.ps1 -Uninstall`. Restart the browser.

## Update the shortcut list

Maintainers:
```sh
nix-shell -p nodejs --run "node tools/fetch-bangs.mjs && node tools/build.mjs"
git add dist && git commit -m "update shortcut list" && git push
```

Users: `git pull`, re-run the installer, restart the browser.

## Compatibility

- Tested on Firefox/LibreWolf 160. Uses browser-internal APIs that change between versions; breakage after updates is possible.
- Windows installer is best-effort (untested on real Windows). Zen detection is best-effort.
- No dropdown shortcut hints while typing. In chip mode, suggestions come from your default search engine.
- NixOS declarative setup: [docs/nixos.md](docs/nixos.md)

## License

MIT — see `LICENSE`. Shortcut data from Helium/Kagi — see `NOTICE`.
