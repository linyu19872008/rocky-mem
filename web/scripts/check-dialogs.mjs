import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/", import.meta.url).pathname;
const forbidden = [
  { pattern: /window\.confirm\s*\(/, name: "window.confirm" },
  { pattern: /window\.prompt\s*\(/, name: "window.prompt" },
  { pattern: /window\.alert\s*\(/, name: "window.alert" },
  { pattern: /beforeunload/, name: "beforeunload" },
];
const hits = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx?|jsx?)$/.test(name)) {
      const text = readFileSync(path, "utf8");
      for (const check of forbidden) {
        if (check.pattern.test(text)) hits.push(`${path}: ${check.name}`);
      }
    }
  }
}

walk(root);
if (hits.length) {
  console.error("Native browser dialogs are forbidden; use components/dialog/DialogProvider:\n" + hits.join("\n"));
  process.exit(1);
}
console.log(`dialog check ok: no native confirm/prompt/alert/beforeunload in ${root}`);
