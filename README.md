# Better Firefox Bar

Address-bar `!bang` search shortcuts (13,417 triggers, Helium/Kagi list) and an optional compact URL-bar theme for Firefox, LibreWolf and Zen.

**Warning:** the bang script is privileged and disables Firefox's autoconfig sandbox (`general.config.sandbox_enabled=false`). Only install code you trust.

## Install

```sh
git clone https://github.com/ttobyn/better-firefox-bar.git
cd better-firefox-bar
./install.sh            # shortcuts
./install.sh --theme    # shortcuts + theme (backs up existing CSS)
```

Windows (Administrator PowerShell): `.\install.ps1 [-Theme]`

Restart the browser. Detects Firefox/LibreWolf/Zen automatically (`--browser`, `--program-dir`, `--profile-dir` to override).

### Nix/NixOS

```nix
better-firefox-bar = { url = "github:ttobyn/better-firefox-bar"; inputs.nixpkgs.follows = "nixpkgs"; };

imports = [ better-firefox-bar.nixosModules.default ];
programs.better-firefox-bar = {
  enable = true;
  browser = "firefox"; # firefox | librewolf | zen
  theme = true;        # optional
};
```

Home Manager: import `better-firefox-bar.homeManagerModules.default`, enable `programs.better-firefox-bar`, use `pkgs.firefoxWithBetterFirefoxBar` (or `librewolf-/zenWithBetterFirefoxBar`) as the browser package. Without HM: `nix run github:ttobyn/better-firefox-bar#firefoxWithBetterFirefoxBar` plus copy `dist/bangs.uc.js`/`dist/bangs.json` into `<profile>/chrome/` (see `nix/home-module.nix`).

## Use

- `!g cats` + Enter — search
- `!g` + Tab — chip, type query, Enter (Esc cancels, click chip edits trigger); chip + query survive switching tabs and back
- `cats !w` + Enter — trailing bang works too
- type query first, then prepend `!r ` at the start + Tab — chip shows Reddit with the query kept (same for `cats !w` + Tab)
- type an incomplete bang (`!yo`, `cats !yo`) — completion popup; ↑/↓ + Enter/Tab or click to chip. Bare `!` lists recent/common bangs
- inside a chip, type another bang (`!yt `) to retarget keeping the query; Alt+↑/↓ cycles recent bangs; Tab submits
- `!!g cats` — literal search for that text; a URL-shaped query navigates directly; a mistyped bang (`!githb cats`) chips the closest known bang

`!g` Google · `!w` Wikipedia · `!yt` YouTube · `!gh` GitHub · `!r` Reddit · `!a` Amazon. Verify: `!g`+Tab shows a chip, or `about:config` → `bangs.loaded` / `bangs.version` (1.2.0). Prefs: `bangs.favicons=false` = text-only chips (non-seeded bangs use Firefox's cached favicon only and never fetch one).

## Theme

Monochrome, square, one-line compact URL bar that hugs its text when unfocused. Details and tuning notes: [`theme/compact-urlbar/README.md`](theme/compact-urlbar/README.md).

## Update/uninstall

```sh
git pull && ./install.sh   # update (daily bang-list updates via .github/workflows)
./install.sh --uninstall   # Windows: .\install.ps1 -Uninstall
```

MIT — `LICENSE`. Bang data: Helium/Kagi — `NOTICE`.
