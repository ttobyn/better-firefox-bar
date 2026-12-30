// ---- better-firefox-bar bootstrap ----
// Installed by install.sh as <program-dir>/config.js (Firefox/Zen) or
// appended to <program-dir>/mozilla.cfg (browsers that ship one). Keep the marker
// comments intact: the installer uses them for idempotent merge/uninstall.
//
// 1. Register <profile>/chrome/utils/chrome.manifest so profile scripts
//    are loadable via chrome://userscripts/ (file:// is untrusted for
//    subscript loading; eval() is CSP-blocked in chrome windows).
// 2. For every browser window (poll for windowtype, which is unset at
//    domwindowopened time), load chrome/JS/bangs.uc.js into the window,
//    plus chrome/JS/domainbar.uc.js when the theme installed it.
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
            if (win.__bangsBootstrapLoaded) return;
            win.__bangsBootstrapLoaded = true;
            Services.scriptloader.loadSubScriptWithOptions(
              "chrome://userscripts/content/bangs.uc.js",
              { target: win, ignoreCache: true });
            try {
              const dirSvc = Cc["@mozilla.org/file/directory_service;1"].getService(Ci.nsIProperties);
              const domainbarFile = dirSvc.get("UChrm", Ci.nsIFile);
              domainbarFile.append("JS");
              domainbarFile.append("domainbar.uc.js");
              if (domainbarFile.exists()) {
                Services.scriptloader.loadSubScriptWithOptions(
                  "chrome://userscripts/content/domainbar.uc.js",
                  { target: win, ignoreCache: true });
              }
            } catch (e) {}
          } catch (e) {
            try { Services.prefs.setStringPref("bangs.loaderror", String(e)); } catch (_) {}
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
// ---- end better-firefox-bar bootstrap ----
