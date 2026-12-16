# TODO — learning exercises (the working code does not depend on these)

Ordered roughly by learning value. Each is self-contained; ping me for
hints, then try to derive the rest yourself. Tick off as you go.

## 0. Get your hands dirty (30 min)

- [ ] Run the tests: `cd ~/bangs-librewolf && nix-shell -p nodejs --run "node --test tests/bangcore.test.mjs"`.
- [ ] Break one test on purpose (change `DEFAULT_FLAGS` handling in
      `src/bangcore.js`), watch it fail, fix it. This is the loop professionals use.
- [ ] In LibreWolf's Browser Console: play with `__bangsLibreWolf.parse(...)`,
      `.expand("g", "a b&c")`, `.prefixMatches("!g")`. Find a bang whose
      expansion surprises you.

## 1. Verify the 58 flagged bangs against real Helium

Helium's BangManager source isn't in the public patches, so flag semantics
were taken from Kagi's docs. Pick entries with `f` set
(`node -e` over `dist/bangs.json`), e.g. `!ia` (f=1, Wayback), `!hn` (f=14),
`!gai` (f=12, AI). On a machine with Helium installed, compare:
empty-query behavior and queries containing spaces/slashes/`&`.
Report back discrepancies; adjust `expand()` in `src/bangcore.js`.

## 2. Single-source the bootstrap

`bootstrap.js` is duplicated between this repo and the Nix string in
`/etc/nixos/packages.nix` (flake can't read files outside its tree).
Move it to a git-tracked file under `/etc/nixos/pkgs/`, `git add` it,
reference it with `builtins.readFile ./pkgs/librewolf-bangs-bootstrap.js`,
and delete the inline copy. Bonus: make `install.sh` assert both copies match.

## 3. Manage profile files with home-manager

Replace `install.sh` copies with `xdg.configFile` entries pointing at
`dist/` outputs, so a rebuild also refreshes script+data atomically.
Mind: the profile path contains a random component (`z0c6tct9.default`) —
find a robust way to reference "the default profile" from Nix.

## 4. Custom bangs (your own shortcuts)

Helium merges `extras.json` over Kagi's list (extras win conflicts,
see `svc/bangs/mkbangs.mjs` in helium-services). Implement
`chrome/bangs-custom.json`: same shape, overrides by trigger.
E.g. `!jelly` → your Jellyfin search URL. Wire it into `loadData()` and
add a core test. (Helium itself doesn't expose this UI yet — you'd be
ahead of upstream.)

## 5. Prefix hint rows (the big one)

Helium shows matching bangs in the omnibox dropdown while typing `!g…`.
`BangCore.prefixMatches` already implements the ranking (shortest first,
max 8). The hard part is Firefox's UrlbarView: investigate
`UrlbarProviderOmnibox` / `UrlbarView` in Firefox source, or find how
other userChrome scripts inject result rows. This was deliberately
scoped out of v1 — it's the main remaining UX gap.

## 6. Chip polish

- Proper AI icon (inline SVG data URI matching Helium's chat-spark
  instead of the `✦` text).
- Favicon fallback: some sites have no `/favicon.ico`; add `onerror`
  hiding the `<img>`.
- Match your FoxOne theme variables so the chip tracks theme changes.

## 7. List updater

A small tool (or systemd timer) that: fetches the list weekly, diffs
trigger counts, and only installs if validation passes. Reuse
`validate()` from `tools/fetch-bangs.mjs`. Decide: silent background
update (like Helium) vs notify-first. Consider what Helium's
"Allow downloading the !bangs list" toggle implies for privacy.

## 8. Write-up: the extension alternative

Document (for future you) why a WebExtension couldn't replicate the chip:
one omnibox keyword per extension (`"omnibox": {"keyword": "!"}` passes
the schema!), keyword+Space only, no Tab chip. Prototype the `!`+Space
version in a branch if curious — 100 lines, instructive failure.

## 9. More e2e coverage

Extend `tests/e2e-probe.mjs` patterns: trailing bang Enter (`cats !w`),
Alt+Enter background tab, unknown bang fallthrough (`!nope cats` should
reach Firefox's default search untouched), chip-mode Backspace-on-empty.
Each becomes a pref-string assertion like the current main flow.
