# Permanent setup on NixOS (optional)

For NixOS users who want the bootstrap + profile files applied
declaratively on every rebuild, instead of running `install.sh` by hand.

## 1. Bootstrap via package override

In your flake's package list, replace `librewolf` with an override that
appends `bootstrap.js` to `mozilla.cfg` and disables the autoconfig
sandbox (required so the bootstrap can use `Cc`/`ChromeUtils`):

```nix
librewolfBangsBootstrap = ''
  ${builtins.readFile ./librewolf-bangs-bootstrap.js} # copy of bootstrap.js, tracked in your flake
'';
librewolfWithBangs = pkgs.librewolf.overrideAttrs (old: {
  buildCommand = old.buildCommand + ''
    cat ${pkgs.writeText "librewolf-bangs-bootstrap.js" librewolfBangsBootstrap} >> $out/lib/librewolf/mozilla.cfg
    printf '%s\n' 'pref("general.config.sandbox_enabled", false);' >> $out/lib/librewolf/defaults/pref/autoconfig.js
  '';
});
```

Notes from experience: `postInstall` does **not** run for nixpkgs'
librewolf wrapper — override `buildCommand` instead. Flake evaluation
only sees git-tracked files, so keep the bootstrap copy tracked.

## 2. Profile files via home-manager

```nix
home.file.".config/librewolf/librewolf/<profile>/chrome/JS/bangs.uc.js".source =
  ./pkgs/librewolf-bangs/bangs.uc.js;
home.file.".config/librewolf/librewolf/<profile>/chrome/bangs.json".source =
  ./pkgs/librewolf-bangs/bangs.json;
home.file.".config/librewolf/librewolf/<profile>/chrome/utils/chrome.manifest".text =
  "content userscripts ../JS/\n";
```

`<profile>` is your profile directory name (e.g. `z0c6tct9.default`) —
find it via `profiles.ini`. A brand-new profile gets a new random
suffix; update the path (or run `install.sh` once for that profile).

## 3. Updating

```sh
# in a clone of this repo:
nix-shell -p nodejs --run "node tools/fetch-bangs.mjs && node tools/build.mjs"
cp dist/bangs.uc.js dist/bangs.json /path/to/your/flake/pkgs/librewolf-bangs/
git -C /path/to/your/flake add pkgs/librewolf-bangs
git -C /path/to/your/flake commit -m "update librewolf bangs"
sudo nixos-rebuild switch --flake /path/to/your/flake#<host>
```
