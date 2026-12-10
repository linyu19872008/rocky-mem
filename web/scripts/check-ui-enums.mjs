import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(process.cwd(), "src");
const rules = [
  { name: "raw confidence template", re: /\bconfidence\s+\$\{/ },
  { name: "raw chunks label", re: /\}\s+chunks\b/ },
  { name: "raw enum as JSX text", re: />\s*(active|proposed|contested|stale|falsified|archived)\s*</ },
];

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const findings = [];
for (const file of walk(SRC).filter((path) => path.endsWith(".tsx"))) {
  const lines = readFileSync(file, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    for (const rule of rules) {
      if (rule.re.test(line)) {
        findings.push(`${file}:${index + 1}: ${rule.name}: ${line.trim()}`);
      }
    }
  }
}

if (findings.length > 0) {
  console.error("Raw enum UI labels found:\n" + findings.join("\n"));
  process.exit(1);
}
console.log("OK: no raw enum labels in JSX text/templates");
