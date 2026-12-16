// Build dist/bangs.uc.js = bangcore.js + bangs.uc.js glue, and sanity-check
// syntax with node --check. Run: node tools/build.mjs
import { readFileSync, writeFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const core = readFileSync(join(root, "src/bangcore.js"), "utf8");
const glue = readFileSync(join(root, "src/bangs.uc.js"), "utf8");

const banner = [
  "// bangs.uc.js — built by tools/build.mjs from src/bangcore.js + src/bangs.uc.js",
  "// DO NOT EDIT dist/bangs.uc.js directly; edit src/ and rebuild.",
  "",
].join("\n");

const out = join(root, "dist/bangs.uc.js");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, banner + core + "\n" + glue);
execFileSync(process.execPath, ["--check", out], { stdio: "inherit" });
console.log(`built ${out} (${statSync(out).size} bytes)`);
