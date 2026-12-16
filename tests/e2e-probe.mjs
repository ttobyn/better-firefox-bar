// Appended to dist/bangs.uc.js ONLY in throwaway test profiles.
// Simulates the user's exact flow with synthetic (untrusted) key events:
//   type "!g", Tab -> chip; type query via Space re-entry path tested too;
//   Escape exits chip; Space re-enters; Enter navigates to Google.
// Results land in pref bangs.librewolf.e2e.
setTimeout(async () => {
  const results = [];
  const pref = (v) => { try { Services.prefs.setStringPref("bangs.librewolf.e2e", v); } catch (e) {} };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const input = document.getElementById("urlbar-input");
    const key = (k) => input.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

    // Wait for data load (index ready) — poll our own loaded pref via window handle.
    for (let i = 0; i < 50 && !window.__bangsLibreWolf; i++) await sleep(100);
    results.push("api=" + (window.__bangsLibreWolf ? window.__bangsLibreWolf.indexSize : "MISSING"));

    gURLBar.value = "!g";
    input.focus();
    key("Tab");
    await sleep(150);
    const chip = document.querySelector(".bangs-lw-chip");
    results.push("afterTab chip=" + (chip ? chip.textContent.trim() : "MISSING"));
    results.push("afterTab value=" + JSON.stringify(input.value));

    key("Escape");
    await sleep(100);
    results.push("afterEsc chip=" + (document.querySelector(".bangs-lw-chip") ? "still" : "gone"));
    results.push("afterEsc value=" + JSON.stringify(input.value));

    key(" ");
    await sleep(100);
    results.push("afterSpace chip=" + (document.querySelector(".bangs-lw-chip") ? "yes" : "MISSING"));

    input.value = "helium browser";
    key("Enter");
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      if (gBrowser.currentURI.spec.includes("google.com/search")) break;
    }
    results.push("uri=" + gBrowser.currentURI.spec);
    pref(results.join(" | "));
  } catch (e) {
    pref(results.join(" | ") + " ERR " + e + " " + (e.stack || ""));
  }
}, 600);
