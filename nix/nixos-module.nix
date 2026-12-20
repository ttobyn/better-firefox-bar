# NixOS system module: the one-liner install. Adds the overlay, installs
# the wrapped browser system-wide, and enables the Home Manager module
# (profile files) for every Home Manager user. Pair with the
# home-manager NixOS module:
#
#   imports = [ better-firefox-bar.nixosModules.default ];
#   programs.better-firefox-bar = {
#     enable = true;
#     browser = "firefox"; # firefox (default) | librewolf | zen
#   };
#
# Profile files land in the browser's default profile (auto-discovered —
# see home-module.nix), no profile names to specify.
{ config, lib, pkgs, ... }:

let
  cfg = config.programs.better-firefox-bar;

  wrappedBrowser = {
    firefox = pkgs.firefoxWithBetterFirefoxBar;
    librewolf = pkgs.librewolfWithBetterFirefoxBar;
    zen = pkgs.zenWithBetterFirefoxBar;
  }.${cfg.browser};
in
{
  options.programs.better-firefox-bar = {
    enable = lib.mkEnableOption ''
      Better Firefox Bar (!bang address-bar shortcuts) with the
      wrapped browser installed system-wide
    '';

    browser = lib.mkOption {
      type = lib.types.enum [
        "firefox"
        "librewolf"
        "zen"
      ];
      default = "firefox";
      description = ''
        Which wrapped browser to install system-wide. "zen" needs a
        nixpkgs with a zen-browser package (overlay provides
        zenWithBetterFirefoxBar only then).
      '';
    };

    profileRoot = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = ".mozilla/firefox";
      description = "Passed through to the Home Manager module.";
    };

    theme = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = ''
        Also install the optional compact one-line URL bar theme
        (theme/compact-urlbar) into each profile.
      '';
    };
  };

  # NOTE: requires the home-manager NixOS module to be imported
  # (home-manager.sharedModules is declared by it).
  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = cfg.browser != "zen" || (pkgs ? zenWithBetterFirefoxBar);
        message = ''
          programs.better-firefox-bar.browser = "zen" needs a zen-browser
          package in nixpkgs; wrap your Zen package with
          lib.mkWrappedBrowser instead.
        '';
      }
    ];

    nixpkgs.overlays = [ (import ./overlay.nix) ];

    environment.systemPackages = [ wrappedBrowser ];

    home-manager.sharedModules = [
      ({ ... }: {
        imports = [ (import ./home-module.nix) ];

        config.programs.better-firefox-bar = {
          enable = lib.mkDefault true;
          browser = lib.mkDefault cfg.browser;
          profileRoot = lib.mkDefault cfg.profileRoot;
          theme.enable = lib.mkDefault cfg.theme;
        };
      })
    ];
  };
}
