# Gecko Search Shortcuts

`!bang` search shortcuts for the address bar of Firefox and other Gecko browsers (installer supports Firefox, LibreWolf, Zen). 13,417 shortcuts (Helium/Kagi list).

**Note:** this installs a privileged browser script and disables Firefox's autoconfig sandbox. Only install code you trust.

## Install

Linux/macOS:

```sh
git clone https://github.com/ttobyn/gecko-search-shortcuts.git
cd gecko-search-shortcuts
./install.sh
```

No Git: download the ZIP from GitHub, unzip, and run `./install.sh` in that folder. You may be prompted for your password (the browser program folder requires it).

Windows (PowerShell as Administrator):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Restart the browser.

## Use

- `!g cats` + Enter — Google search
- `!g` + Tab — chip appears; type the search, then Enter. Esc cancels.
- `cats !w` + Enter — shortcut at the end also works

Common: `!g` Google · `!w` Wikipedia · `!yt` YouTube · `!gh` GitHub · `!r` Reddit · `!a` Amazon

Verify: type `!g` and press Tab — a Google chip should appear.

## Update / uninstall

```sh
git pull && ./install.sh          # update
./install.sh --uninstall          # uninstall
```

Windows uninstall: `.\install.ps1 -Uninstall`. Restart the browser after either.

MIT — see `LICENSE`. Shortcut data: Helium/Kagi — see `NOTICE`.
