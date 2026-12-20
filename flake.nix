{
  description = "Better Firefox Bar: !bang address-bar shortcuts for Firefox, LibreWolf and Zen — with Nix/NixOS support";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      pkgsFor = system: import nixpkgs {
        inherit system;
        overlays = [ self.overlays.default ];
      };
    in
    {
      # nixpkgs overlay adding firefoxWithBetterFirefoxBar,
      # librewolfWithBetterFirefoxBar and (where available)
      # zenWithBetterFirefoxBar: stock browsers with bootstrap.js baked
      # into the program dir (mozilla.cfg / config.js + sandbox-off pref).
      overlays.default = import ./nix/overlay.nix;

      # Wrap any Gecko browser package yourself:
      #   lib.mkWrappedBrowser { package = pkgs.firefox; }
      lib = forAllSystems (system: {
        mkWrappedBrowser = { package }:
          import ./nix/wrapped-browser.nix {
            pkgs = nixpkgs.legacyPackages.${system};
            inherit package;
          };
      });

      # Home Manager module installing chrome/JS/bangs.uc.js,
      # chrome/bangs.json and chrome/utils/chrome.manifest into the
      # selected browser's profile(s).
      homeManagerModules.default = import ./nix/home-module.nix;

      # NixOS system module (one-liner): overlay + wrapped browser
      # system-wide + the Home Manager module enabled for all HM users.
      nixosModules.default = import ./nix/nixos-module.nix;

      packages = forAllSystems (system:
        let pkgs = pkgsFor system; in
        {
          inherit (pkgs)
            firefoxWithBetterFirefoxBar
            librewolfWithBetterFirefoxBar
            firefoxWithSearchShortcuts
            librewolfWithSearchShortcuts;
        } // nixpkgs.lib.optionalAttrs (pkgs ? zenWithBetterFirefoxBar) {
          inherit (pkgs) zenWithBetterFirefoxBar zenWithSearchShortcuts;
        });
    };
}
