// Fetch Helium's bangs.json, normalize it to strict JSON, validate, save.
//
// Helium serves a *generated* file at https://services.helium.imput.net/bangs.json
// (source: imputnet/helium-services, svc/bangs/mkbangs.mjs — generated from
// Kagi's bangs plus Helium extras). The served file has:
//   - `//` comment header lines (license + generation timestamp)
//   - trailing commas in multi-element "ts" arrays
// ...so it is NOT parseable as strict JSON. We strip both, validate the
// schema, and check the invariants Helium's own generator enforces
// (unique triggers across the whole list, {searchTerms} placeholder).
//
// Usage: node tools/fetch-bangs.mjs [--in <path>] [--out <path>]
//   default in:  https://services.helium.imput.net/bangs.json
//   default out: dist/bangs.json (stable shape: [{s, ts, u, f?, sc?}])

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_URL = "https://services.helium.imput.net/bangs.json";
const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);

const args = process.argv.slice(2);
function opt(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const inPath = opt("--in", null);
const outPath = opt("--out", `${root}/dist/bangs.json`);

async function loadRaw() {
  if (inPath) return readFileSync(inPath, "utf8");
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`fetch ${SOURCE_URL} failed: HTTP ${res.status}`);
  return await res.text();
}

// Strip // comment lines and trailing commas. The trailing-comma regex is
// safe here because it only matches `,]` / `,}` outside string literals in
// practice for this file (URLs never contain those sequences); we verify by
// successfully parsing + schema-checking afterwards.
export function normalize(raw) {
  const noComments = raw
    .split("\n")
    .filter((line) => !line.startsWith("//"))
    .join("\n");
  const fixed = noComments.replace(/,(\s*[\]}])/g, "$1");
  return JSON.parse(fixed);
}

export function validate(bangs) {
  const problems = [];
  if (!Array.isArray(bangs)) throw new Error("top level is not an array");

  const seenTriggers = new Map();
  let triggerCount = 0;
  let withFlags = 0;
  let noPlaceholder = 0;
  let multiPlaceholder = 0;
  const flagCounts = new Map();
  const catCounts = new Map();

  bangs.forEach((b, idx) => {
    const where = `entry ${idx} (${b.s ?? "?"})`;
    if (typeof b.s !== "string" || !b.s) problems.push(`${where}: missing/bad s`);
    if (!Array.isArray(b.ts) || b.ts.length === 0) problems.push(`${where}: missing/bad ts`);
    if (typeof b.u !== "string" || !b.u) problems.push(`${where}: missing/bad u`);
    if (b.u && !b.u.includes("{searchTerms}")) noPlaceholder++;
    if (b.u && b.u.split("{searchTerms}").length - 1 > 1) multiPlaceholder++;
    if (b.f !== undefined) {
      withFlags++;
      flagCounts.set(b.f, (flagCounts.get(b.f) ?? 0) + 1);
    }
    if (b.sc) catCounts.set(b.sc, (catCounts.get(b.sc) ?? 0) + 1);
    for (const t of b.ts ?? []) {
      triggerCount++;
      if (t !== t.toLowerCase()) problems.push(`${where}: trigger not lowercase: ${t}`);
      if (seenTriggers.has(t)) {
        problems.push(`duplicate trigger !${t}: ${seenTriggers.get(t)} and ${where}`);
      } else {
        seenTriggers.set(t, where);
      }
    }
  });

  return {
    entries: bangs.length,
    triggers: triggerCount,
    withFlags,
    noPlaceholder,
    multiPlaceholder,
    flagCounts: Object.fromEntries([...flagCounts.entries()].sort((a, b) => a[0] - b[0])),
    catCounts: Object.fromEntries(catCounts),
    problems,
  };
}

const raw = await loadRaw();
const bangs = normalize(raw);
const stats = validate(bangs);

mkdirSync(dirname(outPath), { recursive: true });
// Compact output: keep Helium's field names, drop nothing, minify triggers
// order as served (already shortest-first per mkbangs sort).
writeFileSync(outPath, JSON.stringify(bangs) + "\n");

console.log(JSON.stringify({ out: outPath, ...stats, problems: stats.problems.slice(0, 20) }, null, 2));
if (stats.problems.length) {
  console.error(`VALIDATION FAILED: ${stats.problems.length} problem(s)`);
  process.exit(1);
}
