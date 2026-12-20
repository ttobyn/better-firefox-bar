# Better Firefox Bar

A better address bar for Firefox, LibreWolf and Zen — two parts, use either or both:

1. **`!bang` search shortcuts** — 13,417 triggers (10,708 entries, Helium/Kagi list) in the address bar, via a privileged bootstrap script.
2. **Compact URL bar theme** — an opinionated, monochrome, square-cornered `userChrome.css`/`userContent.css` theme (`theme/compact-urlbar/`): one-line tab + URL bar, URL bar hugs its text when unfocused, nav-button/page-action clutter hidden. See [`theme/compact-urlbar/README.md`](theme/compact-urlbar/README.md); the 2026-12-17 iteration backups it was tuned from live in `theme/compact-urlbar/archive/`.

Formerly known as **gecko-search-shortcuts**. Installs from the old name are migrated automatically (old bootstrap markers are recognised and replaced on reinstall/uninstall; Nix `*WithSearchShortcuts` package names remain as aliases).

**Note:** the bang shortcuts install a privileged browser script and disable Firefox's autoconfig sandbox. Only install code you trust. The theme is plain CSS (requires `toolkit.legacyUserProfileCustomizations.stylesheets`, which the installers set).

## Install

Linux/macOS:

```
git clone https://github.com/ttobyn/better-firefox-bar.git
cd better-firefox-bar
./install.sh            # bang shortcuts
./install.sh --theme    # shortcuts + compact URL bar theme (backs up existing CSS)
```

No Git: download the ZIP from GitHub, unzip, and run `./install.sh` in that folder. You may be prompted for your password (the browser program folder requires it).

Windows (PowerShell as Administrator):

```
powershell -ExecutionPolicy Bypass -File .\install.ps1            # bang shortcuts
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Theme    # + compact theme
```

Restart the browser.

### Nix / NixOS

On NixOS the browser program dir is in the read-only Nix store, so `install.sh` cannot write there. This repo is also a flake providing a wrapped browser package (bootstrap baked into `mozilla.cfg`/`config.js` at build time) and a Home Manager module for the profile files — for Firefox, LibreWolf or Zen:

One-liner on NixOS (with the home-manager NixOS module): overlay, wrapped browser and profile files all handled, default profile auto-discovered — no profile names to fill in:

```
# flake.nix inputs
better-firefox-bar = {
  url = "github:ttobyn/better-firefox-bar";
  inputs.nixpkgs.follows = "nixpkgs";
};

# NixOS config
imports = [ better-firefox-bar.nixosModules.default ];
programs.better-firefox-bar = {
  enable = true;
  browser = "firefox"; # "firefox" (default) | "librewolf" | "zen"; restart browser after switching
  theme = true;        # optional: also install the compact URL bar theme
};
```

Home Manager only (bring your own wrapped browser package):

```
home-manager.users.you = {
  imports = [ better-firefox-bar.homeManagerModules.default ];
  nixpkgs.overlays = [ better-firefox-bar.overlays.default ]; # if not set at system level

  # Managed by Home Manager (profile auto-detected):
  programs.firefox = {
    enable = true;
    package = pkgs.firefoxWithBetterFirefoxBar; # or librewolf-/zenWithBetterFirefoxBar
    profiles.default = { id = 0; isDefault = true; };
  };
  programs.better-firefox-bar.enable = true;
  # programs.better-firefox-bar.theme.enable = true;  # compact theme

  # …or a plain package from home.packages — the default profile is found
  # from profiles.ini at activation, or name it explicitly:
  # programs.better-firefox-bar = {
  #   enable = true;
  #   browser = "librewolf";
  #   # profiles = [ "7hnuyyed.default" ];
  # };
};
```

(`zenWithBetterFirefoxBar` appears when your nixpkgs has a `zen-browser` package; otherwise wrap any Zen package with `better-firefox-bar.lib.<system>.mkWrappedBrowser { package = …; }`. The old `*WithSearchShortcuts` names still work as aliases.)

Without Home Manager, run a wrapped browser directly: `nix run github:ttobyn/better-firefox-bar#firefoxWithBetterFirefoxBar` (profile files still need copying into `<profile>/chrome/` — see `nix/home-module.nix`).

## Use

- `!g cats` + Enter — Google search
- `!g` + Tab — chip appears; type the search, then Enter. Esc cancels.
- `cats !w` + Enter — shortcut at the end also works

Common: `!g` Google · `!w` Wikipedia · `!yt` YouTube · `!gh` GitHub · `!r` Reddit · `!a` Amazon

Verify: type `!g` and press Tab — a Google chip should appear (or check `about:config` → `bangs.loaded`).

The bang list auto-updates daily via `.github/workflows/update-bangs.yml` (Helium's list, validated, committed to `dist/bangs.json` only on change).

## Update / uninstall

```
git pull && ./install.sh          # update
./install.sh --uninstall          # uninstall (also removes old gecko-search-shortcuts / bangs-librewolf bootstraps)
```

Windows: `.\install.ps1 -Uninstall`. Restart the browser after either.

MIT — see `LICENSE`. Shortcut data: Helium/Kagi — see `NOTICE`.
