// bangs.uc.js v1.2.0 — address-bar search shortcuts for Firefox-family browsers.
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
    // "!!" is the literal-bang escape: search for the bang text itself
    // with the default engine instead of expanding a known trigger.
    if (text.indexOf("!!") === 0) return null;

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

  // Prefix hints, like Helium's AddMatchingKeywordsAndBangs: most-used
  // triggers first when `frecency` ({trigger: count}) is supplied, then
  // shortest, then alphabetical; up to `limit` per class. Without
  // frecency this is exactly the historical shortest-first ordering.
  // `prefix` may include the leading "!".
  function prefixMatches(prefix, index, limit, frecency) {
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
    var score = function (item) {
      return frecency && typeof frecency === "object" ? frecency[item.trigger] || 0 : 0;
    };
    var byLenThenAlpha = function (a, b) {
      return (
        score(b) - score(a) ||
        a.trigger.length - b.trigger.length ||
        (a.trigger < b.trigger ? -1 : a.trigger > b.trigger ? 1 : 0)
      );
    };
    takesQuery.sort(byLenThenAlpha);
    fixedUrl.sort(byLenThenAlpha);
    var n = limit || 8;
    return { takesQuery: takesQuery.slice(0, n), fixedUrl: fixedUrl.slice(0, n) };
  }

  // Damerau-Levenshtein (optimal string alignment) distance, with an
  // early abort once every cell in a row exceeds `maxDist`. Transposed
  // neighbours ("googel") cost 1, like a one-key typo.
  function editDistance(a, b, maxDist) {
    var al = a.length;
    var bl = b.length;
    if (Math.abs(al - bl) > maxDist) return maxDist + 1;
    if (!al) return bl;
    if (!bl) return al;
    var prevPrev = null;
    var prev = [];
    var curr = [];
    var i;
    var j;
    for (j = 0; j <= bl; j++) prev[j] = j;
    for (i = 1; i <= al; i++) {
      curr[0] = i;
      var rowMin = curr[0];
      for (j = 1; j <= bl; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var best = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (
          prevPrev &&
          i > 1 &&
          j > 1 &&
          a.charAt(i - 1) === b.charAt(j - 2) &&
          a.charAt(i - 2) === b.charAt(j - 1)
        ) {
          best = Math.min(best, prevPrev[j - 2] + 1);
        }
        curr[j] = best;
        if (best < rowMin) rowMin = best;
      }
      if (rowMin > maxDist) return maxDist + 1;
      var tmp = prevPrev;
      prevPrev = prev;
      prev = curr;
      curr = tmp || [];
    }
    return prev[bl];
  }

  // Closest known triggers for a mistyped token ("githb" -> github),
  // deduped to the best trigger per bang and sorted by distance, then
  // frecency, then length/alphabetical. Intended for Enter-time typo
  // recovery only (a full scan), not per-keystroke completion.
  function closestMatches(token, index, limit, frecency) {
    if (!index || typeof token !== "string") return [];
    var t = token.toLowerCase().replace(/^!+/, "").replace(/[^a-z0-9._-]+$/, "");
    if (!t) return [];
    var maxDist = t.length <= 4 ? 1 : t.length <= 7 ? 2 : 3;
    var bestByBang = new Map();
    index.forEach(function (bang, trigger) {
      if (Math.abs(trigger.length - t.length) > maxDist) return;
      var d = editDistance(t, trigger, maxDist);
      if (d > maxDist) return;
      var key = bang.name + "|" + bang.template;
      var cur = bestByBang.get(key);
      if (!cur || d < cur.distance) {
        bestByBang.set(key, { trigger: trigger, bang: bang, distance: d });
      }
    });
    var out = Array.from(bestByBang.values());
    var score = function (item) {
      return frecency && typeof frecency === "object" ? frecency[item.trigger] || 0 : 0;
    };
    out.sort(function (a, b) {
      return (
        a.distance - b.distance ||
        score(b) - score(a) ||
        a.trigger.length - b.trigger.length ||
        (a.trigger < b.trigger ? -1 : a.trigger > b.trigger ? 1 : 0)
      );
    });
    var n = limit || 8;
    return out.slice(0, n);
  }

  // If `text` is a bare URL/host (no spaces), return a navigable URL
  // for it; else null. Used so a URL pasted into a bang/chip navigates
  // directly instead of being encoded as search terms.
  function urlTarget(text) {
    if (typeof text !== "string") return null;
    var t = text.replace(/^\s+|\s+$/g, "");
    if (!t || /\s/.test(t)) return null;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
    if (/^(about|chrome|moz-extension|file):/i.test(t)) return t;
    if (t.indexOf("//") === 0) return "https:" + t;
    var m =
      /^(localhost|\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(:\d{1,5})?(?:[/?#]\S*)?$/i.exec(t);
    if (!m) return null;
    var host = m[1];
    var isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
    if (!isIp && host.toLowerCase() !== "localhost") {
      var labels = host.split(".");
      if (!/^[a-z]{2,}$/i.test(labels[labels.length - 1])) return null;
    }
    return "https://" + t;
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
    closestMatches: closestMatches,
    urlTarget: urlTarget,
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
//   chip + query are stashed per tab (like Firefox's per-browser
//   userTypedValue/search-mode state) and restored when the tab is
//   re-selected or the urlbar refocuses, so switching tabs and back
//   does not lose a confirmed bang
//   typing "!yt " inside a chip         -> retarget the chip to YouTube,
//                       keeping the query; plain Tab in a chip submits
//                       instead of losing the query to blur
//   typing "!yo" (leading or trailing)  -> completion popup (prefix
//                       matches + frecency); Down/Up + Enter/Tab or a
//                       click accepts into a chip. "!" alone lists
//                       recent/common bangs.
//   Enter modifiers:  plain = current tab, Ctrl/Meta/Shift = new tab,
//                     Alt = background tab
//   "!!..." searches literally; a URL-shaped query navigates directly.
(function () {
  "use strict";
  if (window.__bangsUserScript) return;
  window.__bangsUserScript = true;
  var VERSION = "1.2.0";

  function logPref(key, value) {
    try { Services.prefs.setStringPref("bangs." + key, String(value)); } catch (e) {}
  }

  function faviconsEnabled() {
    try { return Services.prefs.getBoolPref("bangs.favicons", true); } catch (e) { return true; }
  }

  // Frecency: {trigger: count} persisted as one JSON pref (written on
  // each successful bang navigation, pruned to the top 256). Local only.
  var useCounts = {};
  var useCountsLoaded = false;
  function loadUseCounts(force) {
    if (useCountsLoaded && !force) return useCounts;
    useCountsLoaded = true;
    try {
      var raw = Services.prefs.getStringPref("bangs.use", "");
      if (raw) useCounts = JSON.parse(raw) || {};
    } catch (e) { useCounts = {}; }
    return useCounts;
  }
  function saveUseCounts() {
    try {
      var keys = Object.keys(useCounts);
      if (keys.length > 256) {
        keys.sort(function (a, b) { return (useCounts[b] || 0) - (useCounts[a] || 0); });
        keys.slice(256).forEach(function (k) { delete useCounts[k]; });
      }
      Services.prefs.setStringPref("bangs.use", JSON.stringify(useCounts));
    } catch (e) {}
  }
  function recordBangUse(trigger) {
    if (!trigger) return;
    loadUseCounts(true);
    useCounts[trigger] = (useCounts[trigger] || 0) + 1;
    saveUseCounts();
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
  loadUseCounts();
  // Templates that ship seeded: their favicons may be fetched directly;
  // every other bang uses Firefox's already-cached favicon only (see
  // makeFavicon), so chipping an obscure trigger makes no request.
  var COMMON_TEMPLATES = new Set(COMMON_BANGS.map(function (b) { return b.u; }));
  var COMMON_RANK = new Map(COMMON_BANGS.map(function (b, i) { return [b.u, i]; }));
  var COMMON_TRIGGER_RANK = new Map();
  COMMON_BANGS.forEach(function (b, i) {
    b.ts.forEach(function (t) {
      if (!COMMON_TRIGGER_RANK.has(t)) COMMON_TRIGGER_RANK.set(t, i);
    });
  });
  var fullLoaded = false;
  var fullLoading = null; // Promise while bangs.json is loading
  var chip = null;       // { trigger, bang, el } while chip mode is active
  var completion = null; // { items, selected, el, context, suppressedValue }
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
      "#urlbar .bangs-chip{display:inline-flex;align-items:center;gap:5px;margin-inline-end:7px;padding:1px 7px;border-radius:999px !important;background:transparent !important;color:inherit;font-size:13px;font-weight:600;line-height:1.5;white-space:nowrap;user-select:none;flex:none;cursor:pointer}",
      "#urlbar .bangs-chip img{width:14px;height:14px;border-radius:3px !important;background:transparent !important;border:none !important;outline:none !important;flex:none}",
      "#urlbar .bangs-chip .bangs-chip-ai{font-size:11px;opacity:.75}",
      ".bangs-completion{position:fixed;z-index:2147483647;margin:0;padding:4px 0;background:var(--toolbar-bgcolor,#000000);color:var(--toolbar-color,#ffffff);border:1px solid var(--arrowpanel-border-color,#444444);box-shadow:0 4px 16px rgba(0,0,0,.4);font-size:13px;line-height:1.5;max-height:320px;overflow-y:auto}",
      ".bangs-completion .bangs-completion-row{display:flex;align-items:center;gap:7px;padding:3px 10px;white-space:nowrap;cursor:pointer}",
      ".bangs-completion .bangs-completion-row.selected{background:var(--toolbarbutton-hover-background,rgba(128,128,128,.3))}",
      ".bangs-completion .bangs-completion-row img{width:14px;height:14px;flex:none;border:none}",
      ".bangs-completion .bangs-completion-trigger{font-weight:600;min-width:72px;flex:none}",
      ".bangs-completion .bangs-completion-name{opacity:.75;overflow:hidden;text-overflow:ellipsis}",
      ".bangs-completion .bangs-completion-ai{font-size:11px;opacity:.75}",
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

  function bangOrigin(bang) {
    try {
      var origin = new URL(bang.template).origin;
      return origin && origin !== "null" ? origin : null;
    } catch (e) { return null; }
  }

  function bangKey(bang) {
    return (bang && bang.name) + "|" + (bang && bang.template);
  }

  // Favicon for a chip/completion row, or null for a text-only row.
  // Seeded bangs fetch origin/favicon.ico directly (the historical
  // behaviour); all others resolve through Firefox's favicon cache
  // only, so chipping/completing an obscure trigger sends no request.
  // `bangs.favicons=false` disables icons entirely.
  function makeFavicon(bang) {
    if (!faviconsEnabled()) return null;
    var origin = bangOrigin(bang);
    if (!origin) return null;
    var img = document.createElementNS("http://www.w3.org/1999/xhtml", "img");
    img.alt = "";
    img.addEventListener("error", function () {
      if (img.parentNode) img.parentNode.removeChild(img);
    });
    if (COMMON_TEMPLATES.has(bang.template)) {
      img.src = origin + "/favicon.ico";
      return img;
    }
    img.style.display = "none";
    try {
      var svc = Services.favicon;
      if (!svc || typeof svc.getFaviconForPage !== "function") return null;
      var p = svc.getFaviconForPage(Services.io.newURI(origin + "/"), 16);
      if (p && typeof p.then === "function") {
        p.then(function (fav) {
          if (!fav || !img.isConnected) return;
          var src = (fav.dataURI && fav.dataURI.spec) || (fav.uri && fav.uri.spec);
          if (src) {
            img.src = src;
            img.addEventListener("load", function () { img.style.display = ""; }, { once: true });
          }
        }).catch(function () {});
        return img;
      }
      if (p) {
        img.src = p.spec || String(p);
        img.style.display = "";
        return img;
      }
    } catch (e) {}
    return null;
  }

  // ---- per-tab chip drafts ------------------------------------------------
  // Firefox keeps unsubmitted urlbar text/search mode per browser
  // (userTypedValue on the MozBrowser, restored by setURI on tab
  // switch), but the chip is a DOM element owned by this script, so
  // it needs the same treatment: stash {trigger, query, caret} keyed
  // by the tab's browser element and restore it on re-select/focus.
  // The stash is refreshed only at moments when the chip's tab is
  // known selected (chip entry, real input/selection changes) —
  // never on blur/TabSelect, where the input may already show the
  // incoming tab's value/URI.
  var chipStash = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  function selectedBrowser() {
    try {
      return typeof gBrowser !== "undefined" && gBrowser ? gBrowser.selectedBrowser : null;
    } catch (e) { return null; }
  }

  function browserForTab(tab) {
    if (!tab) return null;
    if (tab.linkedBrowser) return tab.linkedBrowser;
    try {
      return typeof gBrowser !== "undefined" && gBrowser &&
        typeof gBrowser.getBrowserForTab === "function"
        ? gBrowser.getBrowserForTab(tab)
        : null;
    } catch (e) { return null; }
  }

  // Keep Firefox's per-browser typed-text slot in sync with chip mode
  // at the spots that change the value programmatically (chip entry,
  // Esc-restore, focus repair): real typing already syncs it via
  // Firefox's own input handler, so rememberChip() stays a pure stash.
  function syncUserTypedValue(v) {
    try {
      if (typeof gBrowser !== "undefined" && gBrowser) gBrowser.userTypedValue = v;
    } catch (e) {}
  }

  function rememberChip(caretOverride) {
    if (!chip || !chipStash || !chip.browser || !inputEl) return;
    var caret = caretOverride;
    if (typeof caret !== "number") {
      try {
        caret = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : null;
      } catch (e) { caret = null; }
    }
    var uri = null;
    try { uri = chip.browser.currentURI ? chip.browser.currentURI.spec : null; } catch (e) {}
    chipStash.set(chip.browser, {
      trigger: chip.trigger,
      query: inputEl.value || "",
      caret: caret,
      cycleItems: chip.cycleItems || null,
      cycleIndex: typeof chip.cycleIndex === "number" ? chip.cycleIndex : null,
      uri: uri,
    });
  }

  function forgetChipStash(browser) {
    if (!chipStash || !browser) return;
    try { chipStash.delete(browser); } catch (e) {}
  }

  // Remove the chip element only; the per-tab stash survives so the
  // draft can be restored when its tab comes back.
  function detachChip() {
    if (!chip) return;
    if (chip.el && chip.el.parentNode) chip.el.parentNode.removeChild(chip.el);
    chip = null;
  }

  function restoreChipForBrowser(browser, focusInput) {
    if (chip || !chipStash || !browser || !inputEl) return false;
    var st = chipStash.get(browser);
    if (!st) return false;
    var nowUri = null;
    try { nowUri = browser.currentURI ? browser.currentURI.spec : null; } catch (e) {}
    // The tab navigated since the draft was made (e.g. a link click
    // while the chip was stashed): drop it, mirroring Firefox
    // dropping userTypedValue once a load starts.
    if (st.uri && nowUri && st.uri !== nowUri) {
      forgetChipStash(browser);
      return false;
    }
    var bang = BangCore.lookup(index, st.trigger);
    if (!bang) {
      forgetChipStash(browser);
      return false;
    }
    enterChip(st.trigger, bang, st.query, st.caret, { focusInput: focusInput, browser: browser });
    if (chip && st.cycleItems) {
      chip.cycleItems = st.cycleItems;
      chip.cycleIndex = st.cycleIndex;
    }
    return !!chip;
  }

  function onTabSelect(event) {
    var incoming = browserForTab(event.target);
    // Forced re-select of the chip's own tab: leave the chip alone.
    if (chip && incoming && chip.browser && incoming === chip.browser) return;
    // Any other active chip belongs to the tab being left (Firefox
    // has already put the incoming tab's value in the input):
    // detach its element — the stash was kept current as the user typed.
    if (chip) detachChip();
    if (incoming) restoreChipForBrowser(incoming, false);
  }

  function enterChip(trigger, bang, initialQuery, caretInQuery, options) {
    if (chip || !inputEl) return;
    hideCompletion();
    ensureStyle();
    var el = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
    el.className = "bangs-chip";
    el.title = "!" + trigger + " — click to edit, Esc to cancel";
    var img = makeFavicon(bang);
    if (img) el.appendChild(img);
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
    // Clicking the chip puts "!trigger" back for editing (trigger
    // selected); typing another bang + Space/Tab re-chips.
    el.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
    el.addEventListener("click", function (ev) {
      ev.preventDefault();
      editChipTrigger();
    });
    parent.insertBefore(el, inputEl);
    chip = {
      trigger: trigger,
      bang: bang,
      el: el,
      browser: (options && options.browser) || selectedBrowser(),
    };
    // Keep any query that was already in the bar (e.g. "!r cats" + Tab):
    // only the bang token is consumed by the chip.
    var q = initialQuery == null ? "" : String(initialQuery);
    setUrlbarValue(q);
    // Chip mode means the bar no longer shows the page URL (matters
    // when restoring a draft on tab return, where Firefox has just
    // set the page-proxy state back to "valid" for the page URI).
    try {
      if (typeof gURLBar !== "undefined" && gURLBar &&
          typeof gURLBar.setPageProxyState === "function") {
        gURLBar.setPageProxyState("invalid", false);
      }
    } catch (e) {}
    // No input event fires for this programmatic change, so sync
    // Firefox's typed-text slot here (see syncUserTypedValue).
    syncUserTypedValue(q);
    var pos = caretInQuery == null ? q.length : Math.max(0, Math.min(q.length, caretInQuery));
    // Restoring a draft on tab switch must not steal focus: Firefox
    // refocuses the urlbar itself when it was focused for that tab.
    if (!options || options.focusInput !== false) {
      try { inputEl.focus(); } catch (e) {}
      try {
        if (typeof inputEl.setSelectionRange === "function") inputEl.setSelectionRange(pos, pos);
      } catch (e) {}
    }
    rememberChip(pos);
  }

  function exitChip(restore) {
    if (!chip) return;
    var trigger = chip.trigger;
    var browser = chip.browser;
    detachChip();
    // Exiting for good (Esc, submit, retarget, pass-through to a
    // highlighted result): the draft must not resurrect later.
    // Blur/tab-switch do not come through here — they detachChip()
    // only, keeping the stash for restoreChipForBrowser.
    forgetChipStash(browser);
    // restore=true (Esc / empty-Backspace): put "!trigger" back in the bar
    // so it can be edited, keeping the current chip query after it (so Esc
    // after chipping "!r cats" restores "!r cats", and the empty-Backspace
    // case, where the query is "", restores just "!trigger").
    // restore=false: leave the value alone — the caller navigates,
    // re-chips, or hands the value to Firefox as-is.
    if (restore) {
      var current = "";
      try { current = inputEl && inputEl.value ? inputEl.value : ""; } catch (e) {}
      var restored = "!" + trigger + (current ? " " + current : "");
      setUrlbarValue(restored);
      syncUserTypedValue(restored);
    }
  }

  // Clicking the chip: restore "!trigger query" and select the trigger
  // token so typing a different bang + Space/Tab re-chips.
  function editChipTrigger() {
    if (!chip || !inputEl) return;
    var trigger = chip.trigger;
    exitChip(true);
    try { inputEl.focus(); } catch (e) {}
    try {
      var leadWs = (inputEl.value.match(/^\s*/) || [""])[0].length;
      if (typeof inputEl.setSelectionRange === "function") {
        inputEl.setSelectionRange(leadWs, leadWs + 1 + trigger.length);
      }
    } catch (e) {}
  }

  function replaceChip(trigger, bang, query, caretPos) {
    exitChip(false);
    enterChip(trigger, bang, query, caretPos);
  }

  // Distinct recent/common destinations for Alt+Arrow chip cycling and
  // the "!" picker: frecency first, then seeded-common order.
  function recentBangItems(limit) {
    loadUseCounts();
    var out = [];
    var seen = new Set();
    var push = function (trigger, bang) {
      if (!bang) return;
      var key = bangKey(bang);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ trigger: trigger, bang: bang });
    };
    Object.keys(useCounts)
      .sort(function (a, b) { return (useCounts[b] || 0) - (useCounts[a] || 0); })
      .forEach(function (trigger) { push(trigger, BangCore.lookup(index, trigger)); });
    COMMON_BANGS.forEach(function (b) { push(b.ts[0], BangCore.lookup(index, b.ts[0])); });
    return out.slice(0, limit || 20);
  }

  // Alt+Up/Down inside a chip cycles recent/common destinations,
  // keeping the query. The item list is snapshotted on first cycle so
  // repeated presses walk the list instead of toggling between two.
  function cycleChip(dir) {
    if (!chip || !inputEl) return;
    var items = chip.cycleItems;
    var idx = chip.cycleIndex;
    if (!items || typeof idx !== "number") {
      items = recentBangItems(20);
      idx = -1;
      for (var i = 0; i < items.length; i++) {
        if (bangKey(items[i].bang) === bangKey(chip.bang)) { idx = i; break; }
      }
      if (idx < 0) {
        items.unshift({ trigger: chip.trigger, bang: chip.bang });
        idx = 0;
      }
    }
    if (!items.length) return;
    idx = (idx + dir + items.length) % items.length;
    var caret = null;
    try { caret = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : null; } catch (e) {}
    replaceChip(items[idx].trigger, items[idx].bang, inputEl.value, caret);
    if (chip) {
      chip.cycleItems = items;
      chip.cycleIndex = idx;
    }
  }

  // True when the user has arrowed past the urlbar dropdown's first
  // (default) result: Enter should then accept that result, not a bang.
  function userHighlightedSuggestion() {
    try {
      var view = typeof gURLBar !== "undefined" && gURLBar ? gURLBar.view : null;
      if (view && view.isOpen) {
        if (typeof view.selectedRowIndex === "number" && view.selectedRowIndex > 0) return true;
        if (typeof view.selectedElementIndex === "number" && view.selectedElementIndex > 0) return true;
      }
    } catch (e) {}
    try {
      var rows = document.querySelectorAll("#urlbar-results .urlbarView-row[selected]");
      for (var i = 0; i < rows.length; i++) {
        var parent = rows[i].parentNode;
        if (parent) {
          var siblings = Array.prototype.indexOf.call(parent.children, rows[i]);
          if (siblings > 0) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  // Navigate a bang expansion, except a URL-shaped query navigates
  // directly. Successful bang navigations feed frecency.
  function navigateBang(trigger, bang, query, where) {
    var direct = BangCore.urlTarget(query);
    if (direct) {
      navigate(direct, where);
      return;
    }
    recordBangUse(trigger);
    navigate(BangCore.expand(bang, query), where);
  }

  // A bang typed at the start of a chip query retargets the chip.
  // mode "space": only while the caret is in the bang/separator (or the
  // no-separator "!yt|query" prepending case). "tab"/"enter": anywhere.
  function chipRetargetCandidate(value, caret, mode) {
    if (!chip) return null;
    var parsed = BangCore.parse(value, index);
    if (parsed && parsed.position === "leading" && bangKey(parsed.bang) !== bangKey(chip.bang)) {
      if (mode === "space") {
        if (!parsed.query) return parsed;
        if (typeof caret !== "number") return null;
        var mLead = /^\s*!\S+\s*/.exec(value);
        var queryStart = mLead ? mLead[0].length : 0;
        return caret <= queryStart ? parsed : null;
      }
      return parsed;
    }
    if (typeof caret !== "number" || caret <= 0) return null;
    var before = value.slice(0, caret);
    var after = value.slice(caret);
    var m = /^\s*!(\S+)$/.exec(before);
    if (!m || !after.trim()) return null;
    var bang = BangCore.lookup(index, m[1]);
    if (!bang || bangKey(bang) === bangKey(chip.bang)) return null;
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

  // The unknown !token in a leading/trailing/middle bang-shaped input,
  // with the query it would carry — for Enter-time typo recovery.
  function unknownBangCandidate(value) {
    var text = String(value || "").replace(/^\s+/, "");
    if (!text || text.indexOf("!!") === 0) return null;
    var lead = /^!(\S+)(?:\s+([\s\S]*?))?\s*$/.exec(text);
    if (lead) {
      if (BangCore.lookup(index, lead[1])) return null;
      return {
        token: lead[1],
        query: lead[2] || "",
        position: "leading",
        bangStart: 0,
        bangEnd: 1 + lead[1].length,
      };
    }
    var m = /\s!(\S+)/.exec(text);
    if (!m) return null;
    if (BangCore.lookup(index, m[1])) return null;
    var bangStart = m.index + 1;
    var bangEnd = m.index + m[0].length;
    var rest = text.slice(bangEnd);
    if (rest.trim() === "") {
      return {
        token: m[1],
        query: text.slice(0, bangStart).trim(),
        position: "trailing",
        bangStart: bangStart,
        bangEnd: bangEnd,
      };
    }
    return {
      token: m[1],
      query: (text.slice(0, bangStart) + text.slice(bangEnd + 1)).trim(),
      position: "middle",
      bangStart: bangStart,
      bangEnd: bangEnd,
    };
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

  // ---- completion popup -------------------------------------------------
  // Shown while typing an incomplete bang token at the end of the bar
  // ("!yo", "cats !yo") or a bare "!" (recent/common picker). Purely a
  // picker: accepting an item enters chip mode for that bang.
  var completionSuppressedValue = null;

  function hideCompletion(suppress) {
    if (suppress && inputEl) completionSuppressedValue = inputEl.value;
    if (completion && completion.el && completion.el.parentNode) {
      completion.el.parentNode.removeChild(completion.el);
    }
    completion = null;
  }

  function dedupeCompletionItems(raw, limit) {
    var seen = new Set();
    var out = [];
    for (var i = 0; i < raw.length && out.length < (limit || 8); i++) {
      var item = raw[i];
      if (!item || !item.bang) continue;
      var key = bangKey(item.bang);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ trigger: item.trigger, bang: item.bang });
    }
    return out;
  }

  // Recent/common items for the bare-"!" picker: one entry per bang,
  // best (most-used) trigger, sorted frecency then seed order.
  function recentsCompletionItems(limit) {
    loadUseCounts();
    var byBang = new Map();
    index.forEach(function (bang, trigger) {
      var key = bangKey(bang);
      var score = useCounts[trigger] || 0;
      var rec = byBang.get(key);
      if (!rec) {
        byBang.set(key, {
          trigger: trigger,
          bang: bang,
          score: score,
          commonRank: COMMON_TRIGGER_RANK.has(trigger)
            ? COMMON_TRIGGER_RANK.get(trigger)
            : COMMON_RANK.has(bang.template)
              ? COMMON_RANK.get(bang.template)
              : 1000000,
        });
      } else {
        if (COMMON_TRIGGER_RANK.has(trigger)) {
          var seededRank = COMMON_TRIGGER_RANK.get(trigger);
          if (seededRank < rec.commonRank) {
            rec.commonRank = seededRank;
            rec.trigger = trigger;
          } else if (seededRank === rec.commonRank && !COMMON_TRIGGER_RANK.has(rec.trigger)) {
            rec.trigger = trigger;
          }
        }
        if (score > rec.score) {
          rec.trigger = trigger;
          rec.score = score;
        }
      }
    });
    var items = Array.from(byBang.values());
    items.sort(function (a, b) {
      return (
        b.score - a.score ||
        a.commonRank - b.commonRank ||
        a.trigger.length - b.trigger.length ||
        (a.trigger < b.trigger ? -1 : a.trigger > b.trigger ? 1 : 0)
      );
    });
    return items.slice(0, limit || 8).map(function (item) {
      return { trigger: item.trigger, bang: item.bang };
    });
  }

  // An exactly-typed trigger always takes the default slot (what Tab
  // accepts), even when frecency would rank another completion first.
  function preferExactTrigger(items, prefix) {
    var want = String(prefix || "").toLowerCase();
    for (var i = 0; i < items.length; i++) {
      if (items[i].trigger === want && i > 0) {
        items.unshift(items.splice(i, 1)[0]);
        break;
      }
    }
    return items;
  }

  function computeCompletion(value, caret) {
    if (chip || typeof caret !== "number" || caret !== value.length) return null;
    var stripped = value.replace(/^\s+/, "");
    if (stripped.indexOf("!!") === 0) return null;
    if (/^\s*!$/.test(value)) {
      return { kind: "leading", items: recentsCompletionItems(8) };
    }
    var lead = /^\s*!(\S+)$/.exec(value);
    if (lead) {
      var res = BangCore.prefixMatches(lead[1], index, 24, useCounts);
      var items = preferExactTrigger(dedupeCompletionItems(res.takesQuery.concat(res.fixedUrl), 8), lead[1]);
      if (items.length === 1 && items[0].trigger === lead[1].toLowerCase()) return null;
      return items.length ? { kind: "leading", items: items } : null;
    }
    var trail = /\s!(\S+)$/.exec(value);
    if (trail) {
      var res2 = BangCore.prefixMatches(trail[1], index, 24, useCounts);
      var items2 = preferExactTrigger(dedupeCompletionItems(res2.takesQuery.concat(res2.fixedUrl), 8), trail[1]);
      if (items2.length === 1 && items2[0].trigger === trail[1].toLowerCase()) return null;
      if (!items2.length) return null;
      var bangStart = value.length - trail[1].length - 1;
      return {
        kind: "trailing",
        items: items2,
        queryBefore: value.slice(0, bangStart).trim(),
      };
    }
    return null;
  }

  function renderCompletionSelection() {
    if (!completion || !completion.el) return;
    var rows = completion.el.childNodes;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].classList) rows[i].classList.toggle("selected", i === completion.selected);
    }
    var sel = rows[completion.selected];
    if (sel && typeof sel.scrollIntoView === "function") {
      try { sel.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }
  }

  function showCompletion(items, context, selected) {
    ensureStyle();
    var el = completion && completion.el && completion.el.isConnected ? completion.el : null;
    if (!el) {
      el = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
      el.className = "bangs-completion";
      el.setAttribute("role", "listbox");
      document.documentElement.appendChild(el);
    }
    completion = {
      items: items,
      context: context,
      el: el,
      selected: typeof selected === "number" ? selected : -1,
    };
    if (completion.selected >= items.length) completion.selected = items.length - 1;
    el.textContent = "";
    items.forEach(function (item, i) {
      var row = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
      row.className = "bangs-completion-row";
      row.setAttribute("role", "option");
      var img = makeFavicon(item.bang);
      if (img) row.appendChild(img);
      var trig = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      trig.className = "bangs-completion-trigger";
      trig.textContent = "!" + item.trigger;
      row.appendChild(trig);
      var name = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
      name.className = "bangs-completion-name";
      name.textContent = item.bang.name || "";
      row.appendChild(name);
      if (item.bang.category === "ai") {
        var sparkle = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
        sparkle.className = "bangs-completion-ai";
        sparkle.textContent = "✦";
        row.appendChild(sparkle);
      }
      row.addEventListener("mouseenter", function () {
        if (completion && completion.el === el) {
          completion.selected = i;
          renderCompletionSelection();
        }
      });
      row.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
      row.addEventListener("click", function (ev) {
        ev.preventDefault();
        acceptCompletion(i);
      });
      el.appendChild(row);
    });
    try {
      var r = inputEl.getBoundingClientRect();
      el.style.left = r.left + "px";
      el.style.top = r.bottom + 4 + "px";
      el.style.width = Math.max(r.width, 240) + "px";
    } catch (e) {}
    renderCompletionSelection();
  }

  function updateCompletion() {
    if (!inputEl) return;
    if (chip) {
      hideCompletion();
      return;
    }
    var value = inputEl.value || "";
    if (completionSuppressedValue !== null) {
      if (value === completionSuppressedValue) return;
      completionSuppressedValue = null;
    }
    var caret = null;
    try { caret = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : null; } catch (e) {}
    var computed = computeCompletion(value, caret);
    if (!computed || !computed.items.length) {
      hideCompletion();
      return;
    }
    var keepSelected = -1;
    if (
      completion &&
      completion.context &&
      completion.context.kind === computed.kind &&
      completion.context.queryBefore === computed.queryBefore
    ) {
      keepSelected = completion.selected;
    }
    showCompletion(computed.items, computed, keepSelected);
  }

  function moveCompletion(dir) {
    if (!completion || !completion.items.length) return;
    var n = completion.items.length;
    if (completion.selected < 0) {
      completion.selected = dir > 0 ? 0 : n - 1;
    } else {
      completion.selected = (completion.selected + dir + n) % n;
    }
    renderCompletionSelection();
  }

  function acceptCompletion(index) {
    if (!completion || !completion.items.length) return false;
    var idx = typeof index === "number" ? index : completion.selected >= 0 ? completion.selected : 0;
    var item = completion.items[idx];
    var context = completion.context;
    if (!item) return false;
    hideCompletion();
    if (context && context.kind === "trailing") {
      enterChip(item.trigger, item.bang, context.queryBefore || "", (context.queryBefore || "").length);
    } else {
      enterChip(item.trigger, item.bang, "", 0);
    }
    return true;
  }

  function onKeyDown(event) {
    if (!inputEl) return;
    // Never fight an IME composition (CJK conversion, dead keys):
    // Space/Tab there belong to the input method, not to chip confirm.
    if (event.isComposing) return;
    if (!fullLoaded && inputEl.value.indexOf("!") !== -1) ensureFullData();

    var caret = null;
    try { caret = typeof inputEl.selectionStart === "number" ? inputEl.selectionStart : null; } catch (e) {}
    var value = inputEl.value || "";
    var plainTab = event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;

    // Completion popup keys (non-chip only; the popup owns arrows and
    // an explicitly selected item owns Enter).
    if (completion && completion.el && !chip) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        moveCompletion(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        hideCompletion(true);
        return;
      }
      if (plainTab) {
        event.preventDefault();
        event.stopPropagation();
        acceptCompletion();
        return;
      }
      if (event.key === "Enter" && completion.selected >= 0 && !userHighlightedSuggestion()) {
        event.preventDefault();
        event.stopPropagation();
        acceptCompletion();
        return;
      }
      if (event.key === "Tab") hideCompletion();
    }

    if (chip) {
      if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        event.stopPropagation();
        cycleChip(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (event.key === "Enter") {
        if (userHighlightedSuggestion()) {
          exitChip(false);
          return; // let Firefox accept the highlighted result
        }
        if (/^\s*!!/.test(value)) {
          exitChip(false);
          return; // literal-bang escape: hand the value to Firefox as-is
        }
        event.preventDefault();
        event.stopPropagation();
        var where = dispositionFromEvent(event);
        var retargetEnter = chipRetargetCandidate(value, caret, "enter");
        var trigger = chip.trigger;
        var bang = chip.bang;
        var query = value;
        if (retargetEnter) {
          trigger = retargetEnter.trigger;
          bang = retargetEnter.bang;
          query = retargetEnter.query;
        }
        exitChip(false);
        navigateBang(trigger, bang, query, where);
        if (where !== "current") setUrlbarValue("");
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        exitChip(true);
      } else if (event.key === "Backspace" && value === "") {
        event.preventDefault();
        event.stopPropagation();
        exitChip(true);
      } else if (plainTab) {
        // Tab inside a chip retargets (leading bang typed) or submits
        // like Enter — the query must not die to blur/focus loss.
        event.preventDefault();
        event.stopPropagation();
        var retargetTab = chipRetargetCandidate(value, caret, "tab");
        var trigger2 = chip.trigger;
        var bang2 = chip.bang;
        var query2 = value;
        if (retargetTab) {
          trigger2 = retargetTab.trigger;
          bang2 = retargetTab.bang;
          query2 = retargetTab.query;
        }
        exitChip(false);
        navigateBang(trigger2, bang2, query2, "current");
      } else if (event.key === " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
        var retargetSpace = chipRetargetCandidate(value, caret, "space");
        if (retargetSpace) {
          event.preventDefault();
          event.stopPropagation();
          replaceChip(
            retargetSpace.trigger,
            retargetSpace.bang,
            retargetSpace.query,
            caretInChipQuery(value, caret, retargetSpace)
          );
        }
      }
      return; // all other keys type into the query normally
    }

    if (event.key === "Tab" || event.key === " ") {
      // Modified Tab (Shift/Ctrl/Alt/Meta) keeps its browser meaning:
      // focus traversal and tab switching are never chipped.
      if (event.key === "Tab" && !plainTab) return;
      if (event.key === " " && (event.ctrlKey || event.metaKey || event.altKey)) return;
      var candidate = chipCandidate(value, caret, event.key === "Tab");
      if (candidate) {
        event.preventDefault();
        event.stopPropagation();
        enterChip(candidate.trigger, candidate.bang, candidate.query, caretInChipQuery(value, caret, candidate));
      }
      return;
    }
    if (event.key === "Enter") {
      if (/^\s*!!/.test(value)) return; // literal-bang escape
      if (userHighlightedSuggestion()) return; // accept the selected result
      var where2 = dispositionFromEvent(event);
      var direct = BangCore.urlTarget(value);
      if (direct) {
        event.preventDefault();
        event.stopPropagation();
        hideCompletion();
        navigate(direct, where2);
        if (where2 !== "current") setUrlbarValue("");
        return;
      }
      var parsed = BangCore.parse(value, index);
      if (parsed) {
        event.preventDefault();
        event.stopPropagation();
        hideCompletion();
        navigateBang(parsed.trigger, parsed.bang, parsed.query, where2);
        if (where2 !== "current") setUrlbarValue("");
        return;
      }
      // Typo recovery: an unknown bang token that is confidently close
      // to exactly one known bang chips that bang (query kept) instead
      // of falling through to a default-engine search for the typo.
      var unknown = unknownBangCandidate(value);
      if (unknown && unknown.token.replace(/^!+/, "").length >= 4) {
        var closes = BangCore.closestMatches(unknown.token, index, 5, useCounts);
        var maxDist = unknown.token.length <= 6 ? 1 : 2;
        if (
          closes.length &&
          closes[0].distance <= maxDist &&
          (closes.length === 1 || closes[0].distance < closes[1].distance)
        ) {
          event.preventDefault();
          event.stopPropagation();
          hideCompletion();
          var typo = {
            trigger: closes[0].trigger,
            bang: closes[0].bang,
            query: unknown.query,
            position: unknown.position,
            bangStart: unknown.bangStart,
            bangEnd: unknown.bangEnd,
          };
          enterChip(typo.trigger, typo.bang, typo.query, caretInChipQuery(value, caret, typo));
        }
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
      hideCompletion();
      // Detach only: the chip draft stays stashed per tab and is
      // restored when the tab is re-selected or the urlbar refocuses
      // (plain typed urlbar text survives the same way via Firefox's
      // per-browser userTypedValue). Esc/submit forget it for good.
      if (chip) detachChip();
    });
    inputEl.addEventListener("focus", function () {
      if (chip) {
        // Chip was restored (e.g. on TabSelect) before Firefox's own
        // refocus; undo any value a late setURI put in its place.
        var browser = chip.browser || selectedBrowser();
        var st = browser && chipStash ? chipStash.get(browser) : null;
        if (st && inputEl.value !== st.query) {
          setUrlbarValue(st.query);
          try {
            if (typeof st.caret === "number" &&
                typeof inputEl.setSelectionRange === "function") {
              inputEl.setSelectionRange(st.caret, st.caret);
            }
          } catch (e) {}
          syncUserTypedValue(st.query);
        }
        return;
      }
      var current = selectedBrowser();
      if (current) restoreChipForBrowser(current, true);
    });
    // Keep the per-tab stash current while in chip mode. All of
    // these fire while the chip's tab is selected and the input is
    // focused, so reading value/selection here is safe.
    inputEl.addEventListener("input", function () {
      if (chip) rememberChip();
    });
    inputEl.addEventListener("keyup", function () {
      if (chip) rememberChip();
    });
    inputEl.addEventListener("click", function () {
      if (chip) rememberChip();
    });
    inputEl.addEventListener("select", function () {
      if (chip) rememberChip();
    });
    try {
      if (typeof gBrowser !== "undefined" && gBrowser && gBrowser.tabContainer) {
        gBrowser.tabContainer.addEventListener("TabSelect", onTabSelect);
      }
    } catch (e) {}
    // Lazy-load the full list the first time a "!" is typed. By the time
    // the user finishes the query and hits Tab/Enter, it has loaded.
    inputEl.addEventListener("input", function () {
      if (!fullLoaded && inputEl.value.indexOf("!") !== -1) ensureFullData();
      updateCompletion();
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
      prefixMatches: function (p) { return BangCore.prefixMatches(p, index, 8, loadUseCounts()); },
      closestMatches: function (t) { return BangCore.closestMatches(t, index, 8, loadUseCounts()); },
      urlTarget: function (s) { return BangCore.urlTarget(s); },
      useCounts: function () { return Object.assign({}, loadUseCounts()); },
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
        try { updateCompletion(); } catch (e) {}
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
    try { updateCompletion(); } catch (e) {}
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
