// Tests for src/bangcore.js — run with: nix-shell (see README) then
//   node --test tests/
// Pure-logic tests mirror Helium behaviors described in
// imputnet/helium's add-native-bangs.patch + Kagi flag semantics.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const BangCore = require("../src/bangcore.js");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const realBangs = JSON.parse(readFileSync(join(root, "dist/bangs.json"), "utf8"));
const index = BangCore.buildIndex(realBangs);

// Small synthetic index for flag/edge cases.
const synth = BangCore.buildIndex([
  { s: "Google", ts: ["g", "google"], u: "https://www.google.com/search?q={searchTerms}" },
  { s: "Wikipedia", ts: ["w", "wiki"], u: "https://wikipedia.org/w/index.php?search={searchTerms}" },
  { s: "Wayback", ts: ["ia"], f: 1, u: "https://web.archive.org/web/*/{searchTerms}" },
  { s: "SnapOnly", ts: ["snap"], f: 2, u: "https://search.example.com/{searchTerms}/" },
  { s: "EncodeOnly", ts: ["enc"], f: 4, u: "https://example.com/s?q={searchTerms}" },
  { s: "EncodePlusNoBase", ts: ["ep"], f: 12, u: "https://example.com/s?q={searchTerms}" },
  { s: "Multi", ts: ["multi"], u: "https://example.com/{searchTerms}/x{searchTerms}" },
  { s: "Fixed", ts: ["fixed"], u: "https://example.com/home" },
]);

test("leading bang with query", () => {
  const r = BangCore.parse("!w helium browser", synth);
  assert.equal(r.trigger, "w");
  assert.equal(r.bang.name, "Wikipedia");
  assert.equal(r.query, "helium browser");
  assert.equal(r.position, "leading");
  assert.equal(r.chipEligible, false);
});

test("leading bang alone is chip-eligible (Tab/Space entry)", () => {
  const r = BangCore.parse("!g", synth);
  assert.equal(r.query, "");
  assert.equal(r.chipEligible, true);
});

test("trigger lookup is case-insensitive", () => {
  assert.equal(BangCore.parse("!G cats", synth).bang.name, "Google");
  assert.equal(BangCore.parse("!WIKI cats", synth).bang.name, "Wikipedia");
});

test("unknown leading bang falls through (no trailing rescue)", () => {
  assert.equal(BangCore.parse("!nope cats !w", synth), null);
  assert.equal(BangCore.parse("!nope cats", synth), null);
});

test("trailing bang", () => {
  const r = BangCore.parse("cats !w", synth);
  assert.equal(r.position, "trailing");
  assert.equal(r.query, "cats");
});

test("middle bang rejoins query", () => {
  const r = BangCore.parse("cats !w dogs are great", synth);
  assert.equal(r.position, "middle");
  assert.equal(r.query, "cats dogs are great");
});

test("no bang in plain text", () => {
  assert.equal(BangCore.parse("hello world", synth), null);
  assert.equal(BangCore.parse("!", synth), null);
  assert.equal(BangCore.parse("", synth), null);
});

test("expand: default flags encode + space-to-plus", () => {
  const bang = BangCore.lookup(synth, "g");
  assert.equal(
    BangCore.expand(bang, "funny cats & dogs"),
    "https://www.google.com/search?q=funny+cats+%26+dogs",
  );
});

test("expand: f=1 (base path, no encode) keeps raw query, empty opens origin", () => {
  const bang = BangCore.lookup(synth, "ia");
  assert.equal(
    BangCore.expand(bang, "https://example.com/a b"),
    "https://web.archive.org/web/*/https://example.com/a b",
  );
  assert.equal(BangCore.expand(bang, ""), "https://web.archive.org/");
});

test("expand: f=2 (snap) empty opens origin", () => {
  const bang = BangCore.lookup(synth, "snap");
  assert.equal(BangCore.expand(bang, ""), "https://search.example.com/");
});

test("expand: f=4 encode without plus uses %20", () => {
  const bang = BangCore.lookup(synth, "enc");
  assert.equal(BangCore.expand(bang, "a b"), "https://example.com/s?q=a%20b");
});

test("expand: f=12 empty query does NOT open base (no base flag)", () => {
  const bang = BangCore.lookup(synth, "ep");
  assert.equal(BangCore.expand(bang, ""), "https://example.com/s?q=");
});

test("expand: multiple placeholders all replaced", () => {
  const bang = BangCore.lookup(synth, "multi");
  assert.equal(BangCore.expand(bang, "x y"), "https://example.com/x+y/xx+y");
});

test("real list: !g is Google, !w Wikipedia, !gh GitHub", () => {
  assert.equal(BangCore.lookup(index, "g").name, "Google");
  assert.equal(BangCore.lookup(index, "w").name, "Wikipedia");
  assert.equal(BangCore.lookup(index, "gh").name, "GitHub");
  assert.equal(
    BangCore.expand(BangCore.lookup(index, "g"), "helium browser"),
    "https://www.google.com/search?q=helium+browser",
  );
});

test("real list: every entry indexed, triggers unique by construction", () => {
  // 13,417 triggers in the fetched Helium list (2026-12-15 generation).
  assert.equal(index.size, 13417);
});

test("real list: unicode trigger works", () => {
  const r = BangCore.parse("!п cats", index);
  assert.equal(r.bang.name, "Google");
});

test("prefixMatches: shortest first, ! optional", () => {
  const a = BangCore.prefixMatches("!g", index);
  assert.equal(a.takesQuery[0].trigger, "g");
  const b = BangCore.prefixMatches("goo", index);
  assert.ok(b.takesQuery.some((m) => m.trigger === "goog"));
  assert.equal(BangCore.prefixMatches("", index).takesQuery.length, 0);
});
