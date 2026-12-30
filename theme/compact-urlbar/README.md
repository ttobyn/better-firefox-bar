# Compact URL bar theme (Better Firefox Bar)

An opinionated, monochrome, square-cornered Firefox/LibreWolf/Zen theme:
one-line tab + URL bar, compact sizing, the URL bar hugs its text when
unfocused/Ctrl+L'd, nav buttons and page-action clutter hidden.

Stripped 2026-12-17 from FoxOne 4.1.5 (the full sheet is archived in
`archive/userChrome.css.bak-foxone-full-compact1-20261217`); everything
except the one-line layout, compact sizing, monochrome palette, square
corners and the element hides was removed — menus, popups, findbar etc.
are native Firefox again.

## Install

With the main installer (backs up any existing CSS first):

```sh
./install.sh --theme
```

Or on NixOS / Home Manager:

```nix
# system module
programs.better-firefox-bar = { enable = true; theme = true; };

# or Home Manager module directly
programs.better-firefox-bar = { enable = true; theme.enable = true; };
```

Requires `toolkit.legacyUserProfileCustomizations.stylesheets = true`
(both installers set it for you) and a browser restart.

Files: `userChrome.css` (browser chrome: layout, tabs, URL bar, hides),
`userContent.css` (about: pages + square corners everywhere),
`domainbar.uc.js` (hostname-width companion for the URL hug, installed
to `chrome/JS/` by `--theme` and loaded by the bootstrap when present).

## Notes

- Tab close buttons show the tab's position number instead of `×`
  (Ctrl+1..8 select tabs 1-8, Ctrl+9 the last tab; past 9 it's plain
  position), in horizontal and vertical (Zen/Firefox sidebar) tab
  strips. Hovering a tab brings the `×` back and the button still
  closes; pinned tabs keep their hidden close button but still count.
- The URL hug: `domainbar.uc.js` measures the current hostname and
  sets `--bb-domain-width` (+ `.bb-domainbar-active`) on `#nav-bar`,
  so the unfocused bar hugs the domain exactly (path clipped) within
  the 200–300px clamp. Without the script — or without
  `field-sizing: content`, where the class rule carries the sizing —
  the clamped hug/fixed base applies as before.
- Rice your palette: colours are variables with the shipped
  black/white/monochrome as defaults — `--bb-bg`, `--bb-fg`,
  `--bb-fg-dim`, `--bb-border` in `userChrome.css` (defaults #000 /
  #fff / #bbb / #444, unchanged). Override by appending e.g.
  `:root { --bb-bg: #111418 !important; --bb-fg: #e6e6e6 !important; --bb-fg-dim: #9aa3ad !important; --bb-border: #3a3a3a !important; }`
  to your installed `userChrome.css`, plus `--bb-bg`/`--bb-fg` in
  `userContent.css` to match about: pages. Re-append after reinstall
  (the installer replaces both files, backing yours up first).
- Tune the base URL bar width (`260px` in `userChrome.css`, `#nav-bar`
  width) to taste; the hug caps are documented inline in the CSS.
- Optional urlbar behaviour prefs this setup was photographed with
  (not set by the installers — set them in `about:config` if wanted):
  `browser.urlbar.suggest.history/bookmark/openpage/topsites/engines/
  quickactions/quicksuggest.all/recentsearches/searches = false`,
  `browser.search.suggest.enabled = false`.
- `archive/` holds the 2026-12-17 iteration backups of `userChrome.css`
  from when the hug/clamp behaviour was being tuned.
