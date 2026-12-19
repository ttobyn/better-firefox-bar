# Wrap a Gecko browser package (Firefox / LibreWolf / Zen, from nixpkgs) so
# the gecko-search-shortcuts bootstrap is installed into the browser's
# program directory at build time. This is the NixOS equivalent of what
# install.sh does imperatively: the program dir lives in the read-only Nix
# store, so the bootstrap has to be baked into a rebuilt package instead.
#
# Two autoconfig layouts are handled, matching install.sh:
#   * mozilla.cfg style (Firefox / LibreWolf / Zen in nixpkgs):
#     bootstrap.js is appended to <program-dir>/mozilla.cfg and the
#     sandbox-off pref is ensured in defaults/pref/autoconfig.js.
#   * config.js style (upstream Firefox/Zen tarballs):
#     bootstrap.js is installed as <program-dir>/config.js and a
#     defaults/pref/autoconfig.js pointing at it is created.
#
# The profile half (chrome/JS/bangs.uc.js, chrome/bangs.json,
# chrome/utils/chrome.manifest) is per-user and lives in home-module.nix.
{ pkgs, package }:

package.overrideAttrs (old: {
  buildCommand = (old.buildCommand or "") + ''
    bootstrap=${pkgs.writeText "gecko-search-shortcuts-bootstrap.js" (builtins.readFile ../bootstrap.js)}

    progDir=""
    for d in $out/lib/firefox $out/lib/librewolf $out/lib/zen $out/lib/zen-browser; do
      if [ -d "$d" ]; then progDir="$d"; break; fi
    done
    if [ -z "$progDir" ]; then
      for d in $out/lib/*/; do
        if [ -f "$d/mozilla.cfg" ] || [ -f "$d/browser/omni.ja" ] || [ -f "$d/omni.ja" ]; then
          progDir="$d"; break;
        fi
      done
    fi
    if [ -z "$progDir" ]; then
      echo "gecko-search-shortcuts: could not find browser program dir under $out/lib" >&2
      exit 1
    fi

    # Files replicated from the unwrapped package may be symlinks into the
    # store; replace any symlink we need to modify with a writable copy.
    ensure_writable() {
      if [ -L "$1" ]; then
        tmp=$(mktemp)
        cp -L "$1" "$tmp"
        rm "$1"
        cp "$tmp" "$1"
        rm -f "$tmp"
      fi
      chmod u+w "$1" 2>/dev/null || true
    }

    sandbox_line='pref("general.config.sandbox_enabled", false);'
    prefdir="$progDir/defaults/pref"
    mkdir -p "$prefdir"

    if [ -f "$progDir/mozilla.cfg" ]; then
      ensure_writable "$progDir/mozilla.cfg"
      cat "$bootstrap" >> "$progDir/mozilla.cfg"
      if [ -f "$prefdir/autoconfig.js" ]; then
        ensure_writable "$prefdir/autoconfig.js"
        grep -q 'general.config.sandbox_enabled' "$prefdir/autoconfig.js" \
          || printf '%s\n' "$sandbox_line" >> "$prefdir/autoconfig.js"
      else
        printf '%s\n' \
          'pref("general.config.obscure_value", 0);' \
          'pref("general.config.filename", "mozilla.cfg");' \
          "$sandbox_line" > "$prefdir/autoconfig.js"
      fi
    else
      cp "$bootstrap" "$progDir/config.js"
      if [ -f "$prefdir/autoconfig.js" ]; then
        ensure_writable "$prefdir/autoconfig.js"
        grep -q 'general.config.sandbox_enabled' "$prefdir/autoconfig.js" \
          || printf '%s\n' "$sandbox_line" >> "$prefdir/autoconfig.js"
      else
        printf '%s\n' \
          'pref("general.config.obscure_value", 0);' \
          'pref("general.config.filename", "config.js");' \
          "$sandbox_line" > "$prefdir/autoconfig.js"
      fi
    fi
  '';
})
