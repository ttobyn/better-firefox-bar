#!/usr/bin/env bash
# LEGACY/MANUAL PATH: on this machine the profile files are now managed
# by home-manager (/etc/nixos/home.nix, pkgs/librewolf-bangs/) — see
# README "Update". Use this script only for new profiles or non-Nix setups.
# Install built files into the LibreWolf profile:
#   <profile>/chrome/JS/bangs.uc.js
#   <profile>/chrome/bangs.json
#   <profile>/chrome/utils/chrome.manifest
# Safe to re-run; existing files are backed up with a .bak-<timestamp> suffix.
# Requires the Nix bootstrap (see README) + a browser restart to take effect.
set -euo pipefail
cd "$(dirname "$0")"

PROFILE_ROOT="${XDG_CONFIG_HOME:-$HOME/.config}/librewolf/librewolf"
PROFILES_INI="$PROFILE_ROOT/profiles.ini"
if [ ! -f "$PROFILES_INI" ]; then
  echo "no profiles.ini at $PROFILES_INI" >&2; exit 1
fi

# Default profile path from profiles.ini (Path=..., IsRelative=1)
REL=$(grep -A4 '^\[Profile0\]' "$PROFILES_INI" | sed -n 's/^Path=//p' | head -1)
if [ -z "$REL" ]; then echo "could not find Profile0 Path in $PROFILES_INI" >&2; exit 1; fi
PROFILE="$PROFILE_ROOT/$REL"
echo "profile: $PROFILE"

if [ ! -f dist/bangs.uc.js ] || [ ! -f dist/bangs.json ]; then
  echo "dist/ incomplete — run: nix-shell -p nodejs --run 'node tools/fetch-bangs.mjs && node tools/build.mjs'" >&2
  exit 1
fi

stamp=$(date +%Y%m%d%H%M%S)
install_file() { # src dst
  mkdir -p "$(dirname "$2")"
  if [ -f "$2" ]; then cp "$2" "$2.bak-$stamp"; echo "backup: $2.bak-$stamp"; fi
  cp "$1" "$2"
  echo "installed: $2"
}

install_file dist/bangs.uc.js "$PROFILE/chrome/JS/bangs.uc.js"
install_file dist/bangs.json "$PROFILE/chrome/bangs.json"

MANIFEST="$PROFILE/chrome/utils/chrome.manifest"
if [ -f "$MANIFEST" ] && ! grep -q '^content userscripts' "$MANIFEST"; then
  cp "$MANIFEST" "$MANIFEST.bak-$stamp"
  echo "content userscripts ../JS/" >> "$MANIFEST"
  echo "appended userscripts package to existing chrome.manifest (backup: $MANIFEST.bak-$stamp)"
else
  mkdir -p "$(dirname "$MANIFEST")"
  printf 'content userscripts ../JS/\n' > "$MANIFEST"
  echo "wrote: $MANIFEST"
fi

echo
echo "Done. Restart LibreWolf (after the Nix rebuild in README) and check:"
echo "  about:config -> bangs.librewolf.loaded"
