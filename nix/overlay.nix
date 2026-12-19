# nixpkgs overlay: adds ready-wrapped browsers next to the stock ones.
#   pkgs.firefoxWithSearchShortcuts
#   pkgs.librewolfWithSearchShortcuts
#   pkgs.zenWithSearchShortcuts        (only if this nixpkgs has zen-browser)
final: prev:
let
  wrap = package: import ./wrapped-browser.nix { pkgs = final; inherit package; };
in
{
  firefoxWithSearchShortcuts = wrap prev.firefox;
  librewolfWithSearchShortcuts = wrap prev.librewolf;
} // prev.lib.optionalAttrs (prev ? zen-browser) {
  zenWithSearchShortcuts = wrap prev.zen-browser;
}
