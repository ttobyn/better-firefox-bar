# nixpkgs overlay: adds ready-wrapped browsers next to the stock ones.
#   pkgs.firefoxWithBetterFirefoxBar
#   pkgs.librewolfWithBetterFirefoxBar
#   pkgs.zenWithBetterFirefoxBar        (only if this nixpkgs has zen-browser)
final: prev:
let
  wrap = package: import ./wrapped-browser.nix { pkgs = final; inherit package; };
in
{
  firefoxWithBetterFirefoxBar = wrap prev.firefox;
  librewolfWithBetterFirefoxBar = wrap prev.librewolf;
  # Back-compat aliases (pre-rebrand name: gecko-search-shortcuts).
  firefoxWithSearchShortcuts = wrap prev.firefox;
  librewolfWithSearchShortcuts = wrap prev.librewolf;
} // prev.lib.optionalAttrs (prev ? zen-browser) {
  zenWithBetterFirefoxBar = wrap prev.zen-browser;
  zenWithSearchShortcuts = wrap prev.zen-browser;
}
