// ---- bangs-librewolf bootstrap (appended to mozilla.cfg) ----
// Canonical copy. On this machine it is inlined into
// /etc/nixos/packages.nix (librewolf override) because paths outside the
// Nix flake are not visible to flake evaluation. Keep the two in sync;
// nix-build verification in README uses this file via builtins.toFile.
//
// 1. Register <profile>/chrome/utils/chrome.manifest so profile scripts
//    are loadable via chrome://userscripts/ (file:// is untrusted for
//    subscript loading; eval() is CSP-blocked in chrome windows).
// 2. For every browser window (poll for windowtype, which is unset at
//    domwindowopened time), load chrome/JS/bangs.uc.js into the window.
try {
  const dirSvc = Cc["@mozilla.org/file/directory_service;1"].getService(Ci.nsIProperties);
  const manifestFile = dirSvc.get("UChrm", Ci.nsIFile);
  manifestFile.append("utils");
  manifestFile.append("chrome.manifest");
  if (manifestFile.exists()) {
    Components.manager.QueryInterface(Ci.nsIComponentRegistrar).autoRegister(manifestFile);
  }
} catch (e) {}
try {
  const bangsBootstrapObserver = {
    observe(subject) {
      try {
        const win = subject;
        if (!win || !win.document || !win.setTimeout) return;
        let attempts = 0;
        const tryLoad = function () {
          attempts++;
          try {
            const isBrowser = win.document.documentElement &&
              win.document.documentElement.getAttribute("windowtype") === "navigator:browser";
            if (!isBrowser) {
              if (attempts < 100) win.setTimeout(tryLoad, 100);
              return;
            }
            if (win.__bangsLibreWolfLoaded) return;
            win.__bangsLibreWolfLoaded = true;
            Services.scriptloader.loadSubScriptWithOptions(
              "chrome://userscripts/content/bangs.uc.js",
              { target: win, ignoreCache: true });
          } catch (e) {
            try { Services.prefs.setStringPref("bangs.librewolf.loaderror", String(e)); } catch (_) {}
          }
        };
        tryLoad();
      } catch (e) {}
    },
    QueryInterface: ChromeUtils.generateQI(["nsIObserver"]),
  };
  Cc["@mozilla.org/observer-service;1"].getService(Ci.nsIObserverService)
    .addObserver(bangsBootstrapObserver, "domwindowopened", false);
} catch (e) {}
// ---- end bangs-librewolf bootstrap ----
