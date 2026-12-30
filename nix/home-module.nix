# Home Manager module: installs the profile half of better-firefox-bar
# (chrome/JS/bangs.uc.js, chrome/bangs.json, chrome/utils/chrome.manifest)
# into the chosen browser's profile(s). Pair it with a wrapped browser
# package (see overlay.nix / flake `lib.mkWrappedBrowser`) so the bootstrap
# is also baked into the program directory:
#
#   imports = [ better-firefox-bar.homeManagerModules.default ];
#
#   # via Home Manager's own browser module (profile auto-detected):
#   programs.firefox = {
#     enable = true;
#     package = pkgs.firefoxWithBetterFirefoxBar;
#     profiles.default = { id = 0; isDefault = true; };
#   };
#   programs.better-firefox-bar.enable = true;   # browser defaults to "firefox"
#
#   # or with a plain/movie package, naming the profile dir(s) explicitly:
#   programs.better-firefox-bar = {
#     enable = true;
#     browser = "firefox";
#     profiles = [ "7hnuyyed.default" ];   # under ~/.config/mozilla/firefox/
#   };
{ config, lib, ... }:

let
  cfg = config.programs.better-firefox-bar;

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

  hmManaged = hmBrowser != null && hmBrowser.enable;
in
{
  options.programs.better-firefox-bar = {
    enable = lib.mkEnableOption ''
      Better Firefox Bar (!bang address-bar shortcuts) profile files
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
        When empty, Home Manager browser profiles (programs.firefox /
        programs.librewolf) are used; if the browser isn't HM-managed,
        the default profile is discovered from profiles.ini at activation
        time (so a plain package plus `enable = true;` just works).
      '';
    };

    theme.enable = lib.mkEnableOption ''
      the optional compact one-line URL bar theme
      (theme/compact-urlbar: userChrome.css + userContent.css, monochrome
      and square, URL bar hugs its text). The required
      toolkit.legacyUserProfileCustomizations.stylesheets pref is set
      for you unless the browser is HM-managed (programs.firefox /
      programs.librewolf), where HM owns user.js — there, add
      settings."toolkit.legacyUserProfileCustomizations.stylesheets" = true
      to your profile(s) yourself.
    '';
  };

  config = lib.mkIf cfg.enable {
    # Declarative path: profiles are known at eval time.
    home.file = lib.mkMerge (
      map (profile: {
        "${root}/${profile}/chrome/JS/bangs.uc.js".source = ../dist/bangs.uc.js;
        "${root}/${profile}/chrome/bangs.json".source = ../dist/bangs.json;
        "${root}/${profile}/chrome/utils/chrome.manifest".text =
          "content userscripts ../JS/\n";
      }) profiles
      ++ lib.optional cfg.theme.enable (lib.mkMerge (map (profile: {
        "${root}/${profile}/chrome/userChrome.css".source =
          ../theme/compact-urlbar/userChrome.css;
        "${root}/${profile}/chrome/userContent.css".source =
          ../theme/compact-urlbar/userContent.css;
        "${root}/${profile}/chrome/JS/domainbar.uc.js".source =
          ../theme/compact-urlbar/domainbar.uc.js;
      }) profiles))
      # Stylesheets pref for non-HM-managed browsers (explicit profiles):
      # a one-line user.js. Existing user.js files are backed up by
      # Home Manager (backupFileExtension) where configured.
      ++ lib.optional (cfg.theme.enable && !hmManaged)
        (lib.mkMerge (map (profile: {
          "${root}/${profile}/user.js".text =
            "user_pref(\"toolkit.legacyUserProfileCustomizations.stylesheets\", true);\n";
        }) profiles))
    );

    # Fallback path: no profiles known at eval time (plain browser package,
    # no programs.firefox/librewolf). Discover the default profile from
    # profiles.ini during activation and copy the files in, like install.sh.
    home.activation.betterFirefoxBar = lib.mkIf (profiles == [ ]) (
      lib.hm.dag.entryAfter [ "writeBoundary" ] ''
        if [ -n "$DRY_RUN_CMD" ]; then
          echo "better-firefox-bar: dry run, skipping profile install"
        else
          ini="$HOME/${root}/profiles.ini"
          if [ ! -f "$ini" ]; then
            echo "better-firefox-bar: no $ini (browser not launched yet?); skipping" >&2
          else
            profile=""; profileRel="1"; first=""; firstRel="1"; def=""; defRel=""
            curPath=""; curRel="1"; curDef="0"
            flush_section() {
              [ -n "$curPath" ] || return 0
              if [ -z "$first" ]; then first="$curPath"; firstRel="$curRel"; fi
              if [ "$curDef" = "1" ]; then def="$curPath"; defRel="$curRel"; fi
              curPath=""; curRel="1"; curDef="0"
            }
            while IFS='=' read -r key value || [ -n "$key" ]; do
              case "$key" in
                '['*) flush_section ;;
                Path) curPath="$value" ;;
                IsRelative) curRel="$value" ;;
                Default) curDef="$value" ;;
                "") flush_section ;;
              esac
            done < "$ini"
            flush_section
            profile="$first"; profileRel="$firstRel"
            if [ -n "$def" ]; then profile="$def"; profileRel="$defRel"; fi
            if [ -z "$profile" ]; then
              echo "better-firefox-bar: no profile found in $ini; skipping" >&2
            else
              case "$profileRel" in
                0) dir="$profile" ;;
                *) dir="$HOME/${root}/$profile" ;;
              esac
              mkdir -p "$dir/chrome/JS" "$dir/chrome/utils"
              cp -f ${../dist/bangs.uc.js} "$dir/chrome/JS/bangs.uc.js"
              cp -f ${../dist/bangs.json} "$dir/chrome/bangs.json"
              if [ "${if cfg.theme.enable then "1" else "0"}" = "1" ]; then
                cp -f ${../theme/compact-urlbar/userChrome.css} "$dir/chrome/userChrome.css"
                cp -f ${../theme/compact-urlbar/userContent.css} "$dir/chrome/userContent.css"
                cp -f ${../theme/compact-urlbar/domainbar.uc.js} "$dir/chrome/JS/domainbar.uc.js"
                prefline='user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);'
                if grep -q 'legacyUserProfileCustomizations.stylesheets' "$dir/user.js" 2>/dev/null; then
                  :
                elif [ -f "$dir/user.js" ]; then
                  printf '%s\n' "$prefline" >> "$dir/user.js"
                else
                  printf '%s\n' "$prefline" > "$dir/user.js"
                fi
              fi
              man="$dir/chrome/utils/chrome.manifest"
              if [ -f "$man" ] && grep -q '^content userscripts' "$man"; then
                :
              elif [ -f "$man" ]; then
                printf 'content userscripts ../JS/\n' >> "$man"
              else
                printf 'content userscripts ../JS/\n' > "$man"
              fi
              echo "better-firefox-bar: installed into $dir"
            fi
          fi
        fi
      '');
  };
}
