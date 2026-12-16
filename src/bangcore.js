// bangcore.js — pure !bang parsing/expansion logic.
// No DOM, no Firefox APIs: this runs identically under Node (tests) and
// inside LibreWolf's browser window (concatenated into bangs.uc.js).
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
  //   chipEligible: bool }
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
