#!/usr/bin/env bash
# better-firefox-bar installer (Linux/macOS).
#
# For each detected Gecko browser (Firefox / LibreWolf / Zen) installs:
#   program dir: bootstrap (config.js, or appended to mozilla.cfg on
#                browsers that ship one) + defaults/pref sandbox-off pref
#   profile dir: chrome/JS/bangs.uc.js, chrome/bangs.json,
#                chrome/utils/chrome.manifest (userscripts package)
# Then restart the browser. Existing files are backed up as *.bak-<ts>.
#
# Usage:
#   ./install.sh [--browser firefox|librewolf|zen] [--program-dir DIR]
#                [--profile-dir DIR] [--dry-run] [--uninstall] [--no-sudo]
#                [--theme]  also install the optional compact-urlbar theme
#                           (theme/compact-urlbar/*.css + stylesheets pref)
# Env overrides: BANGS_PROGRAM_DIR, BANGS_PROFILE_DIR
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$PWD"

BROWSER="auto"; PROGRAM_DIR="${BANGS_PROGRAM_DIR:-}"; PROFILE_DIR="${BANGS_PROFILE_DIR:-}"
DRY_RUN=0; UNINSTALL=0; NO_SUDO=0; THEME=0; INSTALLED_ANY=0
while [ $# -gt 0 ]; do case "$1" in
  --browser) BROWSER="${2:?--browser needs a value}"; shift 2;;
  --program-dir) PROGRAM_DIR="${2:?--program-dir needs a value}"; shift 2;;
  --profile-dir) PROFILE_DIR="${2:?--profile-dir needs a value}"; shift 2;;
  --dry-run) DRY_RUN=1; shift;;
  --uninstall) UNINSTALL=1; shift;;
  --no-sudo) NO_SUDO=1; shift;;
  --theme) THEME=1; shift;;
  -h|--help) sed -n '2,16p' "$0"; exit 0;;
  *) echo "unknown arg: $1 (try --help)" >&2; exit 2;;
esac; done

for f in dist/bangs.uc.js dist/bangs.json bootstrap.js; do
  [ -f "$ROOT/$f" ] || { echo "missing $f — please download/clone the full repo again (all needed files are included)" >&2; exit 1; }
done
if [ "$THEME" = 1 ]; then
  for f in theme/compact-urlbar/userChrome.css theme/compact-urlbar/userContent.css theme/compact-urlbar/domainbar.uc.js; do
    [ -f "$ROOT/$f" ] || { echo "missing $f — please download/clone the full repo again" >&2; exit 1; }
  done
fi

MARK_START='// ---- better-firefox-bar bootstrap ----'
MARK_END='// ---- end better-firefox-bar bootstrap ----'
LEGACY_START='// ---- bangs-librewolf bootstrap ----'
LEGACY_END='// ---- end bangs-librewolf bootstrap ----'
LEGACY2_START='// ---- gecko-search-shortcuts bootstrap ----'
LEGACY2_END='// ---- end gecko-search-shortcuts bootstrap ----'
SANDBOX_LINE='pref("general.config.sandbox_enabled", false);'
STAMP=$(date +%Y%m%d%H%M%S)
SUDO_PREFIX=""

run() { if [ "$DRY_RUN" = 1 ]; then echo "DRY: $*"; else echo "+ $*"; "$@"; fi; }
run_sudo() { if [ "$DRY_RUN" = 1 ]; then echo "DRY: ${SUDO_PREFIX:+$SUDO_PREFIX }$*";
  elif [ -n "$SUDO_PREFIX" ]; then echo "+ $SUDO_PREFIX $*"; sudo "$@"; else echo "+ $*"; "$@"; fi; }
run_sh() { local s="$1"; if [ "$DRY_RUN" = 1 ]; then echo "DRY: sh -c $s";
  elif [ -n "$SUDO_PREFIX" ]; then echo "+ sudo sh -c $s"; sudo sh -c "$s"; else echo "+ sh -c $s"; sh -c "$s"; fi; }
backup() { if [ -f "$1" ] && [ "$DRY_RUN" = 0 ]; then cp "$1" "$1.bak-$STAMP" && echo "backup: $1.bak-$STAMP"; fi; }
need_sudo() { [ "$NO_SUDO" = 0 ] && [ ! -w "$1" ]; }

profile_from_ini() { # profiles.ini -> absolute dir of default (or first) profile
  local ini="$1" fb_path="" fb_rel="1" def_path="" def_rel="1"
  local p_path="" p_rel="1" p_def="0"
  flush() { [ -n "$p_path" ] || return 0
    [ -z "$fb_path" ] && { fb_path="$p_path"; fb_rel="$p_rel"; }
    [ "$p_def" = "1" ] && { def_path="$p_path"; def_rel="$p_rel"; }
    p_path=""; p_rel="1"; p_def="0"; }
  while IFS='=' read -r k v || [ -n "$k" ]; do case "$k" in
    '['*) flush;;
    Path) p_path="$v";;
    IsRelative) p_rel="$v";;
    Default) p_def="$v";;
    '') flush;;
  esac; done < "$ini"
  flush
  [ -n "$def_path" ] || { def_path="$fb_path"; def_rel="$fb_rel"; }
  [ -n "$def_path" ] || return 1
  case "$def_rel" in 0) echo "$def_path";; *) echo "$(dirname "$ini")/$def_path";; esac
}

candidate_paths() { # browser -> program dirs and profile roots (same list, filtered by caller)
  case "$(uname -s):$1" in
    Linux:firefox) printf '%s\n' /usr/lib/firefox /usr/lib64/firefox /run/current-system/sw/lib/firefox "$HOME/.nix-profile/lib/firefox" "$HOME/.mozilla/firefox" "${XDG_CONFIG_HOME:-$HOME/.config}/mozilla/firefox" "$HOME/snap/firefox/common/.mozilla/firefox";;
    Linux:librewolf) printf '%s\n' /usr/lib/librewolf /usr/lib64/librewolf /run/current-system/sw/lib/librewolf "$HOME/.nix-profile/lib/librewolf" "$HOME/.librewolf" "${XDG_CONFIG_HOME:-$HOME/.config}/librewolf/librewolf";;
    Linux:zen) printf '%s\n' /usr/lib/zen /run/current-system/sw/lib/zen "$HOME/.zen" "${XDG_CONFIG_HOME:-$HOME/.config}/zen";;
    Darwin:firefox) printf '%s\n' "/Applications/Firefox.app/Contents/Resources" "$HOME/Library/Application Support/Firefox";;
    Darwin:librewolf) printf '%s\n' "/Applications/LibreWolf.app/Contents/Resources" "$HOME/.librewolf" "$HOME/Library/Application Support/LibreWolf";;
    Darwin:zen) printf '%s\n' "/Applications/Zen.app/Contents/Resources" "$HOME/.zen" "$HOME/Library/Application Support/Zen";;
  esac
}
is_program_dir() { local d="$1"; [ -d "$d" ] && { [ -f "$d/mozilla.cfg" ] || [ -f "$d/defaults/pref/autoconfig.js" ] || [ -x "$d/firefox" ] || [ -x "$d/firefox-bin" ] || [ -x "$d/librewolf" ] || [ -x "$d/librewolf-bin" ] || [ -x "$d/zen" ] || [ -x "$d/zen-bin" ] || [ -f "$d/browser/omni.ja" ] || [ -f "$d/omni.ja" ]; }; }
find_program() { candidate_paths "$1" | while IFS= read -r d; do is_program_dir "$d" && { echo "$d"; break; }; done; }
find_profile_ini() { candidate_paths "$1" | while IFS= read -r base; do
  for ini in "$base/profiles.ini" "$base/librewolf/profiles.ini"; do [ -f "$ini" ] && { echo "$ini"; break 2; }; done
done; }

ensure_sandbox_pref() { # defaults/pref dir (SUDO_PREFIX already set by caller)
  local dir="$1"
  local f="$dir/config-prefs.js"
  run_sudo mkdir -p "$dir"
  if [ ! -f "$f" ]; then
    run_sh "printf '%s\n' 'pref(\"general.config.obscure_value\", 0);' 'pref(\"general.config.filename\", \"config.js\");' '$SANDBOX_LINE' > '$f'"
  elif ! grep -q 'general.config.sandbox_enabled' "$f" 2>/dev/null; then
    backup "$f"; run_sh "printf '%s\n' '$SANDBOX_LINE' >> '$f'"
  fi
}

filter_file() { # file awk-program... (reads file, writes filtered back, sudo-aware)
  local f="$1"; shift; local tmp; tmp=$(mktemp)
  if [ "$DRY_RUN" = 1 ]; then echo "DRY: filter $f"; rm -f "$tmp"; return 0; fi
  if [ -w "$f" ]; then awk "$@" "$f" > "$tmp" && cat "$tmp" > "$f";
  else sudo awk "$@" "$f" > "$tmp" && sudo sh -c "cat '$tmp' > '$f'"; fi
  rm -f "$tmp"
}
has_bootstrap_block() { [ -f "$1" ] && { grep -qF "$MARK_START" "$1" || grep -qF "$LEGACY_START" "$1" || grep -qF "$LEGACY2_START" "$1"; }; }
strip_marked_block() { filter_file "$1" -v s="$MARK_START" -v e="$MARK_END" -v ls="$LEGACY_START" -v le="$LEGACY_END" -v l2s="$LEGACY2_START" -v l2e="$LEGACY2_END" '$0==s||$0==ls||$0==l2s{skip=1} !skip{print} $0==e||$0==le||$0==l2e{skip=0}'; }

install_program() { # dir
  local dir="$1"
  SUDO_PREFIX=""; need_sudo "$dir" && SUDO_PREFIX="sudo"
  echo "== program: $dir"
  if [ -f "$dir/mozilla.cfg" ]; then # mozilla.cfg-style autoconfig
    backup "$dir/mozilla.cfg"
    if has_bootstrap_block "$dir/mozilla.cfg"; then strip_marked_block "$dir/mozilla.cfg"; echo "  replaced existing bootstrap in mozilla.cfg"; fi
    run_sh "cat '$ROOT/bootstrap.js' >> '$dir/mozilla.cfg'"
    local pre="$dir/defaults/pref"; run_sudo mkdir -p "$pre"
    if [ -f "$pre/autoconfig.js" ]; then
      grep -q 'general.config.sandbox_enabled' "$pre/autoconfig.js" || { backup "$pre/autoconfig.js"; run_sh "printf '%s\n' '$SANDBOX_LINE' >> '$pre/autoconfig.js'"; }
    else ensure_sandbox_pref "$pre"; fi
  else # Firefox/Zen-style
    local cfg="$dir/config.js"
    run_sudo mkdir -p "$dir/defaults/pref"
    if [ -f "$cfg" ]; then
      backup "$cfg"
      if has_bootstrap_block "$cfg"; then strip_marked_block "$cfg"; echo "  replaced existing bootstrap in config.js"; fi
      run_sh "cat '$ROOT/bootstrap.js' >> '$cfg'"
    else run_sudo cp "$ROOT/bootstrap.js" "$cfg"; fi
    ensure_sandbox_pref "$dir/defaults/pref"
  fi
  SUDO_PREFIX=""
}

install_profile() { # dir
  local dir="$1"; echo "== profile: $dir"
  run mkdir -p "$dir/chrome/JS" "$dir/chrome/utils"
  backup "$dir/chrome/JS/bangs.uc.js"; run cp "$ROOT/dist/bangs.uc.js" "$dir/chrome/JS/bangs.uc.js"
  backup "$dir/chrome/bangs.json"; run cp "$ROOT/dist/bangs.json" "$dir/chrome/bangs.json"
  local man="$dir/chrome/utils/chrome.manifest"
  if [ -f "$man" ] && grep -q '^content userscripts' "$man"; then echo "  chrome.manifest already registers userscripts";
  elif [ -f "$man" ]; then backup "$man"; run_sh "printf 'content userscripts ../JS/\n' >> '$man'";
  else run_sh "printf 'content userscripts ../JS/\n' > '$man'"; fi
  if [ "$THEME" = 1 ]; then
    echo "== theme: $dir"
    backup "$dir/chrome/userChrome.css"; run cp "$ROOT/theme/compact-urlbar/userChrome.css" "$dir/chrome/userChrome.css"
    backup "$dir/chrome/userContent.css"; run cp "$ROOT/theme/compact-urlbar/userContent.css" "$dir/chrome/userContent.css"
    backup "$dir/chrome/JS/domainbar.uc.js"; run cp "$ROOT/theme/compact-urlbar/domainbar.uc.js" "$dir/chrome/JS/domainbar.uc.js"
    local uj="$dir/user.js" prefline='user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);'
    if [ -f "$uj" ] && grep -q 'legacyUserProfileCustomizations.stylesheets' "$uj"; then echo "  user.js already enables stylesheets";
    elif [ -f "$uj" ]; then backup "$uj"; run_sh "printf '%s\n' '$prefline' >> '$uj'";
    else run_sh "printf '%s\n' '$prefline' > '$uj'"; fi
  fi
}

uninstall_program() { # dir
  local dir="$1"; SUDO_PREFIX=""; need_sudo "$dir" && SUDO_PREFIX="sudo"
  echo "== uninstall program: $dir"
  for f in "$dir/mozilla.cfg" "$dir/config.js"; do
    if has_bootstrap_block "$f"; then backup "$f"; strip_marked_block "$f"; echo "  removed bootstrap block from $f"; fi
  done
  for f in "$dir/defaults/pref/config-prefs.js" "$dir/defaults/pref/autoconfig.js"; do
    if [ -f "$f" ] && grep -qF "$SANDBOX_LINE" "$f"; then backup "$f"; filter_file "$f" -v v="$SANDBOX_LINE" '$0!=v'; echo "  removed sandbox pref from $f"; fi
  done
  SUDO_PREFIX=""
}
uninstall_profile() { # dir
  local dir="$1"; echo "== uninstall profile: $dir"
  local f bak
  for f in "$dir/chrome/JS/bangs.uc.js" "$dir/chrome/JS/domainbar.uc.js" "$dir/chrome/bangs.json"; do
    [ -f "$f" ] || continue
    bak=$(ls -t "$f".bak-* 2>/dev/null | head -1 || true)
    if [ -n "$bak" ]; then run cp "$bak" "$f"; echo "  restored $bak"; else run rm -f "$f"; fi
  done
  if [ "$THEME" = 1 ]; then
    for f in "$dir/chrome/userChrome.css" "$dir/chrome/userContent.css"; do
      [ -f "$f" ] || continue
      bak=$(ls -t "$f".bak-* 2>/dev/null | head -1 || true)
      if [ -n "$bak" ]; then run cp "$bak" "$f"; echo "  restored $bak"; else run rm -f "$f"; fi
    done
  fi
}

do_browser() { # name
  local name="$1" prog="" prof="" ini=""
  if [ -n "$PROGRAM_DIR" ]; then prog="$PROGRAM_DIR"; else prog=$(find_program "$name" || true); fi
  if [ -n "$PROFILE_DIR" ]; then prof="$PROFILE_DIR";
  else ini=$(find_profile_ini "$name" || true); [ -n "$ini" ] && prof=$(profile_from_ini "$ini" || true); fi
  if [ -z "$prog" ]; then echo "== $name: no program dir found, skipped (use --program-dir)"; return 0; fi
  if [ -z "$prof" ]; then echo "== $name: program=$prog but no profile found, skipped (use --profile-dir)"; return 0; fi
  local resolved; resolved=$(readlink -f "$prog" 2>/dev/null || echo "$prog")
  case "$resolved" in
    */nix/store/*)
      echo "== $name: $prog is in the Nix store (read-only) — cannot install there." >&2
      echo "   On NixOS: override the browser package to append bootstrap.js to its mozilla.cfg (and add the sandbox pref to defaults/pref/autoconfig.js), then copy dist/bangs.uc.js and dist/bangs.json into the profile's chrome/ folder." >&2
      return 0;;
  esac
  if [ "$UNINSTALL" = 1 ]; then uninstall_program "$prog"; uninstall_profile "$prof";
  else install_program "$prog"; install_profile "$prof"; fi
  INSTALLED_ANY=1
  echo "== $name: done"
}

case "$BROWSER" in
  firefox|librewolf|zen) do_browser "$BROWSER";;
  auto) for b in firefox librewolf zen; do do_browser "$b"; done;;
  *) echo "unknown --browser: $BROWSER" >&2; exit 2;;
esac

if [ "$INSTALLED_ANY" = 0 ]; then
  echo "Error: nothing was installed (no usable browser found above). Nothing was changed." >&2; exit 1;
fi
if [ "$UNINSTALL" = 1 ]; then echo "Uninstalled. Restart the browser."
else echo "Done. Restart the browser, then check about:config -> bangs.attached (expect: ok; bangs.loaded triggers=... appears after the first ! is typed)"; fi
