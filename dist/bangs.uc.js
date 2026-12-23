// bangs.uc.js v1.0.1 — address-bar search shortcuts for Firefox-family browsers.
// This is the shipped file: bang parsing/expansion logic first, then the
// urlbar glue. It is loaded into every browser window by the bootstrap
// (see bootstrap.js).
// bangcore.js — pure !bang parsing/expansion logic.
// No DOM, no Firefox APIs in this first part.
//
// Mirrors Helium's behavior (imputnet/helium patches/helium/core/
// add-native-bangs.patch, AutocompleteInput::SplitKeywordFromInput):
//   - leading bang:   "!w cats"      -> Wikipedia("cats")
//   - trailing bang:  "cats !w"      -> Wikipedia("cats")
//   - middle bang:    "cats !w dogs" -> Wikipedia("cats dogs")
//   - chip entry:     "!w" + Tab/Space (no query yet)
// Trigger lookup is case-insensitive; unknown first !token wins nothing
// (falls through to the default search, like Helium).
(function (global) {
  "use strict";

  // Bit flags from Helium's bangs.json (`f`) / Kagi's `fmt`:
  //   1 OPEN_BASE_PATH          empty query -> open origin "/"
  //   2 OPEN_SNAP_DOMAIN        empty query -> open origin "/" (snap domain
  //                             is dropped by Helium's generator, so origin
  //                             is the best available equivalent)
  //   4 URL_ENCODE_PLACEHOLDER  encodeURIComponent the query
  //   8 URL_ENCODE_SPACE_TO_PLUS  encode spaces as "+" instead of "%20"
  // When `fmt` is specified it is exhaustive; when absent (the vast
  // majority), Kagi's documented defaults enable all four.
  var FLAGS = {
    OPEN_BASE_PATH: 1,
    OPEN_SNAP_DOMAIN: 2,
    URL_ENCODE_PLACEHOLDER: 4,
    URL_ENCODE_SPACE_TO_PLUS: 8,
  };
  var DEFAULT_FLAGS =
    FLAGS.OPEN_BASE_PATH |
    FLAGS.OPEN_SNAP_DOMAIN |
    FLAGS.URL_ENCODE_PLACEHOLDER |
    FLAGS.URL_ENCODE_SPACE_TO_PLUS;
  var PLACEHOLDER = "{searchTerms}";

  function buildIndex(bangs) {
    var index = new Map();
    for (var i = 0; i < bangs.length; i++) {
      var b = bangs[i];
      if (!b || !Array.isArray(b.ts) || typeof b.u !== "string") continue;
      var entry = {
        name: b.s,
        template: b.u,
        flags: b.f === undefined ? DEFAULT_FLAGS : b.f,
        hasFlagsField: b.f !== undefined,
        category: b.sc || null,
        takesQuery: b.u.indexOf(PLACEHOLDER) !== -1,
      };
      for (var j = 0; j < b.ts.length; j++) {
        var trigger = String(b.ts[j]).toLowerCase();
        if (!index.has(trigger)) index.set(trigger, entry);
      }
    }
    return index;
  }

  function lookup(index, triggerToken) {
    if (!triggerToken) return null;
    return index.get(triggerToken.toLowerCase()) || null;
  }

  // Parse urlbar text. Returns null when there is no usable bang, else:
  // { trigger, bang, query, position: "leading"|"trailing"|"middle",
  //   chipEligible: bool, bangStart, bangEnd }
  // bangStart/bangEnd span the "!trigger" token, relative to the text with
  // leading whitespace stripped (the caret math in the urlbar glue adds
  // the stripped amount back).
  function parse(input, index) {
    if (typeof input !== "string" || !index) return null;
    var text = input.replace(/^\s+/, "");
    if (!text) return null;

    // Leading bang: first token is the bang.
    if (text.charAt(0) === "!") {
      var leadMatch = /^!(\S+)(?:\s+([\s\S]*?))?\s*$/.exec(text);
      if (!leadMatch) return null;
      var leadBang = lookup(index, leadMatch[1]);
      if (!leadBang) return null; // unknown !token: Helium falls through
      var leadQuery = leadMatch[2] || "";
      return {
        trigger: leadMatch[1].toLowerCase(),
        bang: leadBang,
        query: leadQuery,
        position: "leading",
        chipEligible: leadQuery === "" ,
        bangStart: 0,
        bangEnd: 1 + leadMatch[1].length,
      };
    }

    // Trailing / middle bang: first whitespace-prefixed !token decides.
    var m = /\s!(\S+)/.exec(text);
    if (!m) return null;
    var bang = lookup(index, m[1]);
    if (!bang) return null;
    var bangStart = m.index + 1; // '!' position (m.index is the whitespace)
    var bangEnd = m.index + m[0].length; // end of trigger token
    var rest = text.slice(bangEnd);
    if (rest.trim() === "") {
      return {
        trigger: m[1].toLowerCase(),
        bang: bang,
        query: text.slice(0, bangStart).trim(),
        position: "trailing",
        chipEligible: false,
        bangStart: bangStart,
        bangEnd: bangEnd,
      };
    }
    // Middle: drop the bang token and exactly one following whitespace,
    // matching Helium's remaining-input construction.
    var after = text.slice(bangEnd + 1);
    var joined = text.slice(0, bangStart) + after;
    return {
      trigger: m[1].toLowerCase(),
      bang: bang,
      query: joined.trim(),
      position: "middle",
      chipEligible: false,
      bangStart: bangStart,
      bangEnd: bangEnd,
    };
  }

  function originSlash(template) {
    try {
      var url = new URL(template);
      if (url.origin && url.origin !== "null") return url.origin + "/";
    } catch (e) {}
    var m = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+/.exec(template);
    return m ? m[0] + "/" : template;
  }

  // Expand a bang template with a query, honoring its flags.
  function expand(bang, query) {
    var q = query == null ? "" : String(query);
    if (
      q === "" &&
      (bang.flags & (FLAGS.OPEN_BASE_PATH | FLAGS.OPEN_SNAP_DOMAIN))
    ) {
      return originSlash(bang.template);
    }
    var encoded = q;
    if (bang.flags & FLAGS.URL_ENCODE_PLACEHOLDER) {
      encoded = encodeURIComponent(q);
      if (bang.flags & FLAGS.URL_ENCODE_SPACE_TO_PLUS) {
        encoded = encoded.replace(/%20/g, "+");
      }
    }
    return bang.template.split(PLACEHOLDER).join(encoded);
  }

  // Prefix hints, like Helium's AddMatchingKeywordsAndBangs: shortest
  // triggers first (then alphabetical), up to `limit` per class.
  // `prefix` may include the leading "!".
  function prefixMatches(prefix, index, limit) {
    var p = String(prefix || "").replace(/^\s+/, "");
    if (p.charAt(0) === "!") p = p.slice(1);
    p = p.toLowerCase();
    if (!p) return { takesQuery: [], fixedUrl: [] };
    var takesQuery = [];
    var fixedUrl = [];
    index.forEach(function (bang, trigger) {
      if (trigger.startsWith(p)) {
        (bang.takesQuery ? takesQuery : fixedUrl).push({ trigger: trigger, bang: bang });
      }
    });
    var byLenThenAlpha = function (a, b) {
      return a.trigger.length - b.trigger.length || (a.trigger < b.trigger ? -1 : a.trigger > b.trigger ? 1 : 0);
    };
    takesQuery.sort(byLenThenAlpha);
    fixedUrl.sort(byLenThenAlpha);
    var n = limit || 8;
    return { takesQuery: takesQuery.slice(0, n), fixedUrl: fixedUrl.slice(0, n) };
  }

  var api = {
    FLAGS: FLAGS,
    DEFAULT_FLAGS: DEFAULT_FLAGS,
    PLACEHOLDER: PLACEHOLDER,
    buildIndex: buildIndex,
    lookup: lookup,
    parse: parse,
    expand: expand,
    originSlash: originSlash,
    prefixMatches: prefixMatches,
  };

  global.BangCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

// bangs.uc.js — urlbar glue for !bangs (second part of this file).
//
// Behavior (mirroring Helium's Chromium patches):
//   !g <Tab|Space>   -> chip "Google" appears, "!g" text is consumed;
//                       everything typed next is the query for Google.
//   !g query <Enter> -> navigate straight to Google search (no chip needed)
//   query !w <Enter> -> trailing bang, same idea
//   !r query <Tab>   -> chip "Reddit" with the existing query kept, so a
//                       bang prepended after the query was typed (or a
//                       trailing bang) still shows the destination chip
//   cats !w <Tab>    -> chip "Wikipedia" with "cats" kept
//   Esc / empty-Backspace in chip mode -> exit chip, restore "!trigger"
//                       (plus the current chip query, if any)
//   Enter modifiers:  plain = current tab, Ctrl/Meta/Shift = new tab,
//                     Alt = background tab
(function () {
  "use strict";
  if (window.__bangsUserScript) return;
  window.__bangsUserScript = true;
  var VERSION = "1.0.1";

  function logPref(key, value) {
    try { Services.prefs.setStringPref("bangs." + key, String(value)); } catch (e) {}
  }

  // Seeded with the most common bangs (same Helium/Kagi data as
  // bangs.json) so they work instantly. The full 13k-entry list is loaded
  // lazily on the first "!" typed in the urlbar (see ensureFullData)
  // instead of reading+parsing 1.2MB on every window open.
  var COMMON_BANGS = [
    { s: "Google", ts: ["g", "goog", "google"], u: "https://www.google.com/search?q={searchTerms}" },
    { s: "Wikipedia", ts: ["w", "wi", "wiki", "wikipedia"], u: "https://wikipedia.org/w/index.php?search={searchTerms}" },
    { s: "YouTube", ts: ["yt", "youtube"], u: "https://www.youtube.com/results?search_query={searchTerms}" },
    { s: "GitHub", ts: ["gh", "github"], u: "https://github.com/search?q={searchTerms}" },
    { s: "Reddit", ts: ["r", "reddit"], u: "https://www.reddit.com/search?q={searchTerms}" },
    { s: "Amazon.com", ts: ["a", "amazon"], u: "https://www.amazon.com/s?k={searchTerms}" },
    { s: "DuckDuckGo", ts: ["ddg"], u: "https://duckduckgo.com/?q={searchTerms}" },
    { s: "Bing", ts: ["b", "bing"], u: "https://bing.com/search?q={searchTerms}" },
    { s: "StackOverflow", ts: ["so", "stackoverflow"], u: "https://stackoverflow.com/search?q={searchTerms}" },
    { s: "MDN Web Docs", ts: ["mdn"], u: "https://developer.mozilla.org/search?q={searchTerms}" },
    { s: "npm", ts: ["npm"], u: "https://www.npmjs.com/search?q={searchTerms}" },
    { s: "PyPI", ts: ["pip", "pypi"], u: "https://pypi.org/search/?q={searchTerms}" },
    { s: "eBay", ts: ["e", "ebay"], u: "https://www.ebay.com/sch/items/?_nkw={searchTerms}" },
    { s: "X", ts: ["x", "twitter"], u: "https://x.com/search?q={searchTerms}" },
    { s: "Instagram", ts: ["ig", "instagram"], u: "https://www.instagram.com/explore/tags/{searchTerms}/" },
    { s: "Google Maps", ts: ["gm", "gmaps"], u: "https://maps.google.com/maps?q={searchTerms}" },
    { s: "IMDB", ts: ["imdb"], u: "https://www.imdb.com/find?s=all&q={searchTerms}" },
    { s: "Spotify", ts: ["spotify"], u: "https://open.spotify.com/search/{searchTerms}" },
    { s: "GitLab", ts: ["gitlab"], u: "https://gitlab.com/search?utf8=%E2%9C%93&search={searchTerms}" },
    { s: "ArchLinux Wiki", ts: ["arch"], u: "https://wiki.archlinux.org/index.php?title=Special:Search&search={searchTerms}&go=Go" },
    { s: "NixOS Wiki", ts: ["nix", "nixos"], u: "https://wiki.nixos.org/w/index.php?search={searchTerms}" },
    { s: "Wolfram Alpha", ts: ["wa", "wolfram"], u: "https://wolframalpha.com/input?i={searchTerms}" },
    { s: "Google Translate (en)", ts: ["trans"], u: "https://translate.google.com/?hl=en&tab=TT#auto/en/{searchTerms}" },
    { s: "ProtonDB", ts: ["protondb"], u: "https://www.protondb.com/search?q={searchTerms}" },
    { s: "Steam", ts: ["steam"], u: "https://store.steampowered.com/search/?term={searchTerms}" },
    { s: "ChatGPT", ts: ["cgpt", "chatgpt"], u: "https://chatgpt.com/?prompt={searchTerms}", sc: "ai" },
    { s: "Claude", ts: ["claude"], u: "https://claude.ai/new?q={searchTerms}", sc: "ai" },
    { s: "Perplexity AI", ts: ["ppx", "perplexity"], u: "https://perplexity.ai/?q={searchTerms}", sc: "ai" },
    { s: "DeepL Translator", ts: ["deepl"], u: "https://www.deepl.com/translator#xx/en/{searchTerms}", f: 5 },
  ];
  var index = BangCore.buildIndex(COMMON_BANGS); // upgraded to the full list lazily
  var fullLoaded = false;
  var fullLoading = null; // Promise while bangs.json is loading
  var chip = null;       // { trigger, bang, el } while chip mode is active
  var inputEl = null;    // #urlbar-input
  var urlbarEl = null;   // #urlbar (moz-urlbar)

  function ensureStyle() {
    if (document.getElementById("bangs-style")) return;
    var style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
    style.id = "bangs-style";
    // Deliberately NOT a filled pill: monochrome themes (e.g. FoxOne) force
    // border-radius:0 and paint icon chips transparent, which turned the
    // filled pill into a grey rectangle. ID-scoped selectors out-specify
    // `#urlbar *` theme rules; transparent background looks right either way.
    style.textContent = [
      "#urlbar .bangs-chip{display:inline-flex;align-items:center;gap:5px;margin-inline-end:7px;padding:1px 7px;border-radius:999px !important;background:transparent !important;color:inherit;font-size:13px;font-weight:600;line-height:1.5;white-space:nowrap;user-select:none;flex:none}",
      "#urlbar .bangs-chip img{width:14px;height:14px;border-radius:3px !important;background:transparent !important;border:none !important;outline:none !important;flex:none}",
      "#urlbar .bangs-chip .bangs-chip-ai{font-size:11px;opacity:.75}",
    ].join("\n");
    document.documentElement.appendChild(style);
  }

  function setUrlbarValue(v) {
    try {
      if (typeof gURLBar !== "undefined" && gURLBar) gURLBar.value = v;
      else if (inputEl) inputEl.value = v;
    } catch (e) {
      if (inputEl) inputEl.value = v;
    }
  }

  function navigate(url, where) {
    try {
      if (typeof openTrustedLinkIn === "function") {
        openTrustedLinkIn(url, where);
        return;
      }
      throw new Error("openTrustedLinkIn unavailable");
    } catch (e) {
      var browser = gBrowser && gBrowser.selectedBrowser;
      if (browser) {
        browser.loadURI(Services.io.newURI(url), {
          triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        });
      } else {
        logPref("naverror", e);
      }
    }
  }

  function dispositionFromEvent(event) {
    if (event.altKey) return "tabshifted";
    if (event.ctrlKey || event.metaKey || event.shiftKey) return "tab";
    return "current";
  }

  function enterChip(trigger, bang, initialQuery, caretInQuery) {
    if (chip || !inputEl) return;
    ensureStyle();
    var el = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
    el.className = "bangs-chip";
    el.title = "!" + trigger + " — press Esc to cancel";
    var origin;
    try { origin = new URL(bang.template).origin; } catch (e) { origin = null; }
    if (origin && origin !== "null") {
      var img = document.createElementNS("http://www.w3.org/1999/xhtml", "img");
      img.src = origin + "/favicon.ico";
      img.alt = "";
      el.appendChild(img);
    }
    var label = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
    label.textContent = bang.name;
    el.appendChild(label);
    if (bang.category === "ai") {
      var sparkle = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      sparkle.className = "bangs-chip-ai";
      sparkle.textContent = "✦";
      el.appendChild(sparkle);
    }
    var parent = inputEl.parentNode;
    if (!parent) return;
    parent.insertBefore(el, inputEl);
    chip = { trigger: trigger, bang: bang, el: el };
    // Keep any query that was already in the bar (e.g. "!r cats" + Tab):
    // only the bang token is consumed by the chip.
    var q = initialQuery == null ? "" : String(initialQuery);
    setUrlbarValue(q);
    try { inputEl.focus(); } catch (e) {}
    try {
      var pos = caretInQuery == null ? q.length : Math.max(0, Math.min(q.length, caretInQuery));
      if (typeof inputEl.setSelectionRange === "function") inputEl.setSelectionRange(pos, pos);
    } catch (e) {}
  }

  function exitChip(restore) {
    if (!chip) return;
    var trigger = chip.trigger;
    if (chip.el && chip.el.parentNode) chip.el.parentNode.removeChild(chip.el);
    chip = null;
    // restore=true (Esc / empty-Backspace): put "!trigger" back in the bar
    // so it can be edited, keeping the current chip query after it (so Esc
    // after chipping "!r cats" restores "!r cats", and the empty-Backspace
    // case, where the query is "", restores just "!trigger").
    // restore=false (blur): leave the value alone — Firefox reverts the
    // urlbar to the page URL on blur by itself.
    if (restore) {
      var current = "";
      try { current = inputEl && inputEl.value ? inputEl.value : ""; } catch (e) {}
      setUrlbarValue("!" + trigger + (current ? " " + current : ""));
    }
  }

  // Decide whether Tab/Space should confirm a bang into chip mode.
  // Tab confirms any parseable bang (leading/trailing/middle) and keeps
  // its query — this is the "!r cats" + Tab case, where chipEligible is
  // false because a query already follows the bang. Space only confirms
  // a leading bang while the caret is in the bang/separator: a space
  // typed inside the query must stay a space. Also handles the
  // no-separator prepend "!r|cats" (caret right after "!r"), where parse
  // sees the unknown trigger "rcats" but the text before the caret is
  // exactly a known bang and the rest is the query.
  function chipCandidate(value, caret, isTab) {
    var parsed = BangCore.parse(value, index);
    if (parsed) {
      if (isTab) return parsed;
      if (parsed.position !== "leading") return null;
      if (!parsed.query) return parsed;
      if (typeof caret !== "number") return null;
      var mLead = /^\s*!\S+\s*/.exec(value);
      var queryStart = mLead ? mLead[0].length : 0;
      return caret <= queryStart ? parsed : null;
    }
    if (typeof caret !== "number" || caret <= 0) return null;
    var before = value.slice(0, caret);
    var after = value.slice(caret);
    var m = /^\s*!(\S+)$/.exec(before);
    if (!m || !after.trim()) return null;
    var bang = BangCore.lookup(index, m[1]);
    if (!bang) return null;
    var leadWs = (value.match(/^\s*/) || [""])[0].length;
    return {
      trigger: m[1].toLowerCase(),
      bang: bang,
      query: after.trim(),
      position: "leading",
      chipEligible: false,
      bangStart: 0,
      bangEnd: caret - leadWs,
    };
  }

  // Map the caret from the pre-chip text onto the preserved query
  // (best effort; clamped to the query). parse spans are relative to
  // the leading-whitespace-stripped text, so add the stripped amount back.
  function caretInChipQuery(value, caret, parsed) {
    var query = parsed.query || "";
    if (typeof caret !== "number") return query.length;
    var leadWs = (value.match(/^\s*/) || [""])[0].length;
    var bangStart = leadWs + (parsed.bangStart || 0);
    var bangEnd = leadWs + (parsed.bangEnd || 0);
    var clamp = function (n) { return Math.max(0, Math.min(query.length, n)); };
    if (parsed.position === "leading") {
      var queryStart = bangEnd;
      while (queryStart < value.length && /\s/.test(value.charAt(queryStart))) queryStart++;
      if (caret <= queryStart) return 0;
      return clamp(caret - queryStart);
    }
    if (parsed.position === "trailing") {
      return caret <= bangStart ? clamp(caret - leadWs) : query.length;
    }
    // middle: query is before-bang text + after-bang text (one space dropped)
    var prefixLen = value.slice(leadWs, bangStart).replace(/\s+$/, "").length;
    if (caret <= bangStart) return clamp(caret - leadWs);
    if (caret <= bangEnd) return clamp(prefixLen);
    return clamp(prefixLen + Math.max(0, caret - (bangEnd + 1)));
  }

  function onKeyDown(event) {
    if (!inputEl) return;
    if (!fullLoaded && inputEl.value.indexOf("!") !== -1) ensureFullData();

    if (chip) {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        var url = BangCore.expand(chip.bang, inputEl.value);
        var where = dispositionFromEvent(event);
        var el = chip.el;
        if (el && el.parentNode) el.parentNode.removeChild(el);
        chip = null;
        navigate(url, where);
        if (where !== "current") setUrlbarValue("");
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        exitChip(true);
      } else if (event.key === "Backspace" && inputEl.value === "") {
        event.preventDefault();
        event.stopPropagation();
        exitChip(true);
      }
      return; // all other keys type into the query normally
    }

    var value = inputEl.value;
    if (event.key === "Tab" || event.key === " ") {
      var caret = null;
      try { caret = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : null; } catch (e) {}
      var candidate = chipCandidate(value, caret, event.key === "Tab");
      if (candidate) {
        event.preventDefault();
        event.stopPropagation();
        enterChip(candidate.trigger, candidate.bang, candidate.query, caretInChipQuery(value, caret, candidate));
      }
      return;
    }
    if (event.key === "Enter") {
      var parsed = BangCore.parse(value, index);
      if (parsed) {
        event.preventDefault();
        event.stopPropagation();
        var url2 = BangCore.expand(parsed.bang, parsed.query);
        var where2 = dispositionFromEvent(event);
        navigate(url2, where2);
        if (where2 !== "current") setUrlbarValue("");
      }
    }
  }

  function attach() {
    urlbarEl = document.getElementById("urlbar");
    inputEl = document.getElementById("urlbar-input");
    if (!urlbarEl || !inputEl) return false;
    // Capture on the urlbar container: this runs BEFORE the input's own
    // keydown handlers, so preventDefault/stopPropagation can preempt
    // Firefox's Tab-accept-suggestion and Enter handling for bangs.
    urlbarEl.addEventListener("keydown", onKeyDown, true);
    inputEl.addEventListener("blur", function () {
      if (chip) exitChip(false);
    });
    // Lazy-load the full list the first time a "!" is typed. By the time
    // the user finishes the query and hits Tab/Enter, it has loaded.
    inputEl.addEventListener("input", function () {
      if (!fullLoaded && inputEl.value.indexOf("!") !== -1) ensureFullData();
    });
    return true;
  }

  function readJsonSync(path) {
    var f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(path);
    var fs = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
    fs.init(f, 0x01, 0, 0);
    var cis = Cc["@mozilla.org/intl/converter-input-stream;1"].createInstance(Ci.nsIConverterInputStream);
    cis.init(fs, "UTF-8", 8192, Ci.nsIConverterInputStream.DEFAULT_REPLACEMENT_CHARACTER);
    var text = "";
    var chunk = { value: null };
    while (cis.readString(16384, chunk) > 0) text += chunk.value;
    cis.close();
    return text;
  }

  function exposeApi() {
    window.__bangs = {
      version: VERSION,
      parse: function (s) { return BangCore.parse(s, index); },
      expand: function (trigger, q) {
        var bang = BangCore.lookup(index, trigger);
        return bang ? BangCore.expand(bang, q) : null;
      },
      prefixMatches: function (p) { return BangCore.prefixMatches(p, index); },
      indexSize: index.size,
    };
  }

  async function loadData() {
    // Parsed once per browser session, shared across windows when the
    // Services object accepts a stash (best effort; falls back to a
    // per-window parse).
    try {
      var shared = Services.__geckoBangsShared;
      if (shared && shared.index) {
        index = shared.index;
        fullLoaded = true;
        exposeApi();
        return;
      }
    } catch (e) {}
    var path = PathUtils.join(PathUtils.profileDir, "chrome", "bangs.json");
    var text;
    try {
      text = await IOUtils.readUTF8(path);
    } catch (e) {
      text = readJsonSync(path);
    }
    var data = JSON.parse(text);
    index = BangCore.buildIndex(data);
    fullLoaded = true;
    try { Services.__geckoBangsShared = { index: index }; } catch (e) {}
    exposeApi();
    logPref("loaded", "ok triggers=" + index.size);
  }

  function ensureFullData() {
    if (fullLoaded || fullLoading) return;
    fullLoading = loadData().catch(function (e) {
      fullLoading = null; // allow a later retry
      logPref("dataerror", String(e));
    });
  }

  function waitForUrlbar(attempts) {
    if (attach()) {
      try {
        var p = inputEl && inputEl.parentNode;
        logPref(
          "dominfo",
          "parent=" + (p ? p.tagName + "." + String(p.className).slice(0, 60) : "none")
        );
      } catch (e) {}
      // Full bangs.json loads lazily on first "!" typed (see attach()).
      logPref("attached", "ok");
      logPref("version", VERSION);
    } else if (attempts < 50) {
      setTimeout(function () { waitForUrlbar(attempts + 1); }, 100);
    } else {
      logPref("attacherror", "urlbar not found after polling");
    }
  }

  waitForUrlbar(0);
})();
