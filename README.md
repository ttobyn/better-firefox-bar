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

### Nix / NixOS

On NixOS the browser program dir is in the read-only Nix store, so
`install.sh` cannot write there. This repo is also a flake providing a
wrapped browser package (bootstrap baked into `mozilla.cfg`/`config.js`
at build time) and a Home Manager module for the profile files —
for Firefox, LibreWolf or Zen:

One-liner on NixOS (with the home-manager NixOS module): overlay, wrapped
browser and profile files all handled, default profile auto-discovered —
no profile names to fill in:

```nix
# flake.nix inputs
gecko-search-shortcuts = {
  url = "github:ttobyn/gecko-search-shortcuts";
  inputs.nixpkgs.follows = "nixpkgs";
};

# NixOS config
imports = [ gecko-search-shortcuts.nixosModules.default ];
programs.gecko-search-shortcuts = {
  enable = true;
  browser = "firefox"; # "firefox" (default) | "librewolf" | "zen"; restart browser after switching
};
```

Home Manager only (bring your own wrapped browser package):

```nix
home-manager.users.you = {
  imports = [ gecko-search-shortcuts.homeManagerModules.default ];
  nixpkgs.overlays = [ gecko-search-shortcuts.overlays.default ]; # if not set at system level

  # Managed by Home Manager (profile auto-detected):
  programs.firefox = {
    enable = true;
    package = pkgs.firefoxWithSearchShortcuts; # or librewolf-/zenWithSearchShortcuts
    profiles.default = { id = 0; isDefault = true; };
  };
  programs.gecko-search-shortcuts.enable = true;

  # …or a plain package from home.packages — the default profile is found
  # from profiles.ini at activation, or name it explicitly:
  # programs.gecko-search-shortcuts = {
  #   enable = true;
  #   browser = "librewolf";
  #   # profiles = [ "7hnuyyed.default" ];
  # };
};
```

Optional extra: `extras/compact-urlbar/` — a compact one-line URL bar
theme (monochrome, square, URL bar hugs its text). Install with
`./install.sh --theme`, or Nix `theme = true;`. See its README.

(`zenWithSearchShortcuts` appears when your nixpkgs has a
`zen-browser` package; otherwise wrap any Zen package with
`gecko-search-shortcuts.lib.<system>.mkWrappedBrowser { package = …; }`.)

Without Home Manager, run a wrapped browser directly:
`nix run github:ttobyn/gecko-search-shortcuts#firefoxWithSearchShortcuts`
(profile files still need copying into `<profile>/chrome/` — see
`nix/home-module.nix`).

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
