# Home Manager module: installs the profile half of gecko-search-shortcuts
# (chrome/JS/bangs.uc.js, chrome/bangs.json, chrome/utils/chrome.manifest)
# into the chosen browser's profile(s). Pair it with a wrapped browser
# package (see overlay.nix / flake `lib.mkWrappedBrowser`) so the bootstrap
# is also baked into the program directory:
#
#   imports = [ gecko-search-shortcuts.homeManagerModules.default ];
#
#   # via Home Manager's own browser module (profile auto-detected):
#   programs.firefox = {
#     enable = true;
#     package = pkgs.firefoxWithSearchShortcuts;
#     profiles.default = { id = 0; isDefault = true; };
#   };
#   programs.gecko-search-shortcuts.enable = true;   # browser defaults to "firefox"
#
#   # or with a plain/movie package, naming the profile dir(s) explicitly:
#   programs.gecko-search-shortcuts = {
#     enable = true;
#     browser = "firefox";
#     profiles = [ "7hnuyyed.default" ];   # under ~/.config/mozilla/firefox/
#   };
{ config, lib, ... }:

let
  cfg = config.programs.gecko-search-shortcuts;

  # Default profile roots (relative to $HOME) per browser, on Linux.
  # Override with `profileRoot` if yours differ (e.g. ~/.mozilla/firefox).
  defaultRoots = {
    firefox = ".config/mozilla/firefox";
    librewolf = ".config/librewolf/librewolf";
    zen = ".zen";
  };

  # When the browser is managed by Home Manager's own module, its profiles
  # (and their root) are already declared: reuse them instead of guessing.
  hmBrowser = {
    firefox = config.programs.firefox;
    librewolf = config.programs.librewolf;
    zen = null; # no programs.zen-browser module in Home Manager (yet)
  }.${cfg.browser};

  hmProfiles =
    if hmBrowser != null && hmBrowser.enable then
      lib.mapAttrsToList (_: profile: profile.path) hmBrowser.profiles
    else
      [ ];

  root =
    if cfg.profileRoot != null then
      cfg.profileRoot
    else if hmBrowser != null && hmBrowser.enable then
      hmBrowser.configPath
    else
      defaultRoots.${cfg.browser};

  profiles = if cfg.profiles != [ ] then cfg.profiles else hmProfiles;
in
{
  options.programs.gecko-search-shortcuts = {
    enable = lib.mkEnableOption ''
      Gecko Search Shortcuts (!bang address-bar shortcuts) profile files
    '';

    browser = lib.mkOption {
      type = lib.types.enum [
        "firefox"
        "librewolf"
        "zen"
      ];
      default = "firefox";
      description = ''
        Which Gecko browser's profiles to install into. Only affects the
        default profile root and Home Manager profile auto-detection; the
        files installed are the same for every browser.
      '';
    };

    profileRoot = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = ".mozilla/firefox";
      description = ''
        Home-relative directory containing the browser profiles. Defaults
        to the browser's Home Manager configPath when the browser is
        managed by Home Manager, otherwise ''${browser} defaults
        (firefox: .config/mozilla/firefox,
        librewolf: .config/librewolf/librewolf, zen: .zen).
      '';
    };

    profiles = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ ];
      example = [ "abc123.default" ];
      description = ''
        Profile directory names (relative to profileRoot) to install into.
        When empty, the profiles declared in programs.firefox /
        programs.librewolf are used automatically.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = profiles != [ ];
        message = ''
          programs.gecko-search-shortcuts: no browser profiles selected.
          Either manage the browser with Home Manager (programs.firefox /
          programs.librewolf with at least one profile) or set
          programs.gecko-search-shortcuts.profiles explicitly.
        '';
      }
    ];

    home.file = lib.mkMerge (map (profile: {
      "${root}/${profile}/chrome/JS/bangs.uc.js".source = ../dist/bangs.uc.js;
      "${root}/${profile}/chrome/bangs.json".source = ../dist/bangs.json;
      "${root}/${profile}/chrome/utils/chrome.manifest".text =
        "content userscripts ../JS/\n";
    }) profiles);
  };
}
