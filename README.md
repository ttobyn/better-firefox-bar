# Gecko Search Shortcuts

Search specific sites from your browser's address bar. Type a short code,
your search words, and press Enter:

- `!g cats` → search Google for "cats"
- `!w cats` → search Wikipedia for "cats"
- `cats !w` → same thing, code at the end also works

Works in Firefox, LibreWolf, and Zen. There are 13,417 shortcuts included
(the Helium/Kagi list). Everything runs locally in your browser.

## Before you install — please read

This is not a normal browser extension. To work, it installs a small script
that runs inside the browser with full browser privileges, and it turns off
Firefox's autoconfig sandbox. That means: only install it if you trust this
code, and only download it from this repository.

The installer backs up every file it changes (it adds `.bak-<date>` to the
filename), so you can undo an install.

## Install

### Linux / macOS

You need a terminal. Open one, then:

```sh
git clone https://github.com/ttobyn/gecko-search-shortcuts.git
cd gecko-search-shortcuts
./install.sh
```

No Git? On this repo's GitHub page, click the green **Code** button →
**Download ZIP**, unzip it, open a terminal in that folder, and run
`./install.sh` the same way.

The installer may ask for your password. That is normal: it needs permission
to write into the browser's program folder. It installs into every
Firefox-family browser it finds (Firefox, LibreWolf, Zen).

### Windows

1. Download the repo (clone it, or **Code → Download ZIP** and unzip), as above.
2. Open PowerShell **as Administrator** (right-click the Start button →
   "Windows PowerShell (Admin)").
3. In that window, go to the folder you downloaded, then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

(Admin rights are needed because browsers live under `Program Files`.)

### Then

Fully quit and restart your browser. Then check it worked (next section).

Already use fx-autoconfig or a similar userscript setup? You only need the
two files in `dist/`: copy `dist/bangs.uc.js` and `dist/bangs.json` into your
profile's `chrome/` folder (fx-autoconfig: `chrome/JS/`), restart, done.

## Check it works

1. Click the address bar and type `!g`, then press **Tab** (or Space).
   A small "Google" label with the Google icon should appear in the bar.
2. Type your search and press Enter — you should land on Google results.

If that doesn't happen, see [Troubleshooting](#troubleshooting).

## How to use it

Three ways to search a specific site:

| Type this | Result |
| --- | --- |
| `!w cats` + Enter | Wikipedia search for "cats" |
| `!w` + Tab, then `cats` + Enter | Same, with a "Wikipedia" label in the bar first |
| `cats !w` + Enter | Same, shortcut at the end |

In the bar-labelled way (after Tab), press **Esc**, or Backspace on an empty
bar, to cancel and get your `!w` text back.

When you press Enter after a search: plain Enter opens it in the current tab;
**Ctrl** / **Cmd** / **Shift** + Enter opens a new tab; **Alt** + Enter opens
it in a background tab.

Some common shortcuts: `!g` Google · `!w` Wikipedia · `!yt` YouTube ·
`!gh` GitHub · `!r` Reddit · `!a` Amazon · `!gi` Google Images ·
`!gm` Google Maps. Shortcuts are case-insensitive (`!G` works too). If a
shortcut doesn't exist, the browser just does a normal search with your
default search engine.

## Update

```sh
git pull
./install.sh
```

If you used the ZIP instead, download the new ZIP, unzip it, and run the
installer again. Then restart the browser.

## Uninstall / remove

```sh
./install.sh --uninstall
```

Windows (in the admin PowerShell): `.\install.ps1 -Uninstall`. Restart the
browser afterwards.

If you no longer have the folder, remove these by hand — from your browser
profile: `chrome/JS/bangs.uc.js` and `chrome/bangs.json`; from the browser's
program folder: the marked `bangs-librewolf bootstrap` block in `config.js`
(or `mozilla.cfg` on LibreWolf) and the `general.config.sandbox_enabled` line
in `defaults/pref/`. The installer's `.bak-<date>` backups are the originals.

## Troubleshooting

- **No label appears after `!g` + Tab:** fully quit the browser (not just
  close the window) and relaunch it, then try again.
- **Still nothing:** in the address bar type `about:config`, press Enter,
  accept the warning, and search for `bangs.librewolf.loaded`. It should say
  `ok triggers=13417`. If it is missing or says otherwise, the installer
  probably didn't find your browser/profile — re-run it and read what it
  prints, or install manually as described above.
- **It worked before, then stopped:** browser updates can break this kind of
  script, because it uses browser-internal features. That is expected
  sometimes; check for an updated version of this repo.
- **Windows says you are not allowed:** PowerShell must be run as
  Administrator (see Install above).

## Good to know / limits

- Tested on Firefox and LibreWolf version 160. Zen and the Windows installer
  are best-effort and may not work everywhere yet.
- There is no suggestion dropdown while you type — you need to roughly know
  the shortcut. The common ones are listed above.
- In label mode (after Tab), the suggestions you see while typing come from
  your default search engine, not from this tool.

## License

MIT — see `LICENSE`. The shortcut list comes from Helium/Kagi — see `NOTICE`.
