// domainbar.uc.js — companion for the compact-urlbar theme.
//
// Sets `--bb-domain-width` (and the `bb-domainbar-active` class) on
// #nav-bar to the measured pixel width of the current page's hostname,
// so the theme's unfocused URL bar can hug the domain exactly instead
// of the clamped 200-300px band. The class also drives the same sizing
// on Firefox builds without `field-sizing: content`.
//
// Installed by install.sh --theme / install.ps1 -Theme (or the Nix
// theme module) into <profile>/chrome/JS/ and loaded by bootstrap.js
// alongside bangs.uc.js when present. Harmless without the theme CSS:
// nothing reads the variable or the class.
(function () {
  "use strict";
  if (window.__betterFirefoxBarDomainBar) return;
  window.__betterFirefoxBarDomainBar = true;

  var navBarEl = null;
  var urlbarEl = null;
  var inputEl = null;
  var lastHost = null;
  var canvas = null;
  var ctx = null;

  function pageSpec() {
    try {
      var browser = typeof gBrowser !== "undefined" && gBrowser ? gBrowser.selectedBrowser : null;
      if (browser && browser.currentURI && browser.currentURI.spec) return browser.currentURI.spec;
      if (browser && browser.contentDocument && browser.contentDocument.URL) {
        return browser.contentDocument.URL;
      }
    } catch (e) {}
    try { return inputEl && inputEl.value ? inputEl.value : ""; } catch (e) {}
    return "";
  }

  function pageHost(spec) {
    if (!spec) return "";
    try {
      var uri = Services.io.newURI(spec);
      if (uri && uri.host) return uri.host;
    } catch (e) {}
    try { return new URL(spec).hostname || ""; } catch (e) {}
    return "";
  }

  function ensureCanvas() {
    if (canvas) return ctx;
    canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    ctx = canvas.getContext("2d");
    return ctx;
  }

  function update() {
    if (!navBarEl || !urlbarEl || !inputEl) return;
    var host = "";
    var valid = false;
    try { valid = urlbarEl.getAttribute("pageproxystate") === "valid"; } catch (e) {}
    if (valid) {
      try { host = pageHost(pageSpec()); } catch (e) { host = ""; }
    }
    if (!host) {
      lastHost = null;
      navBarEl.classList.remove("bb-domainbar-active");
      navBarEl.style.removeProperty("--bb-domain-width");
      return;
    }
    if (host === lastHost && navBarEl.style.getPropertyValue("--bb-domain-width")) return;
    var context = ensureCanvas();
    if (!context) return;
    var cs = null;
    try { cs = getComputedStyle(inputEl); } catch (e) {}
    if (cs) {
      context.font =
        [cs.fontStyle, cs.fontVariant, cs.fontWeight, cs.fontSize, cs.fontFamily]
          .filter(Boolean)
          .join(" ");
    }
    var textWidth = context.measureText(host).width;
    var pad = 0;
    if (cs) {
      pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    }
    // +4px: unfocused field border/inset slack so the host never clips.
    var total = Math.ceil(textWidth + pad + 4);
    navBarEl.style.setProperty("--bb-domain-width", total + "px");
    navBarEl.classList.add("bb-domainbar-active");
    lastHost = host;
  }

  function attach() {
    navBarEl = document.getElementById("nav-bar");
    urlbarEl = document.getElementById("urlbar");
    inputEl = document.getElementById("urlbar-input");
    if (!navBarEl || !urlbarEl || !inputEl) return false;
    try {
      var observer = new MutationObserver(update);
      observer.observe(urlbarEl, {
        attributes: true,
        attributeFilter: ["pageproxystate", "focused", "open"],
      });
    } catch (e) {}
    try {
      if (typeof gBrowser !== "undefined" && gBrowser && gBrowser.tabContainer) {
        gBrowser.tabContainer.addEventListener("TabSelect", update);
      }
    } catch (e) {}
    inputEl.addEventListener("focus", update);
    inputEl.addEventListener("blur", update);
    update();
    return true;
  }

  function waitForUrlbar(attempts) {
    if (attach()) return;
    if (attempts < 50) setTimeout(function () { waitForUrlbar(attempts + 1); }, 100);
  }

  waitForUrlbar(0);
})();
