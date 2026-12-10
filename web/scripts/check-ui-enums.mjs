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

// Target types are enum-like, so every value in the central map must also
// exist in both locale bundles. This catches a dropdown that silently falls
// back to raw pack/store/meta.
const activity = readFileSync(join(SRC, "lib/activity.ts"), "utf8");
const targetMap = activity.match(/const TARGET_TYPE_KEYS[^=]*=\s*{([\s\S]*?)};/);
if (!targetMap) {
  findings.push("activity.ts: TARGET_TYPE_KEYS map not found");
} else {
  const entries = [...targetMap[1].matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => ({ value: m[1], key: m[2] }));
  const locales = {
    "zh-CN": JSON.parse(readFileSync(join(process.cwd(), "locales", "zh-CN.json"), "utf8")),
    en: JSON.parse(readFileSync(join(process.cwd(), "locales", "en.json"), "utf8")),
  };
  for (const entry of entries) {
    for (const [locale, messages] of Object.entries(locales)) {
      if (!messages[entry.key]) findings.push(`locales/${locale}.json: missing ${entry.key} for target ${entry.value}`);
    }
  }
  if (!activity.includes("export const TARGET_TYPES")) {
    findings.push("activity.ts: TARGET_TYPES export missing");
  }
  const auditPage = readFileSync(join(SRC, "pages/AuditPage.tsx"), "utf8");
  if (!auditPage.includes("TARGET_TYPES")) findings.push("AuditPage.tsx: target dropdown does not use TARGET_TYPES");
  if (/const TARGETS\s*=/.test(auditPage)) findings.push("AuditPage.tsx: duplicate TARGETS list");
}

if (findings.length > 0) {
  console.error("Raw enum UI labels found:\n" + findings.join("\n"));
  process.exit(1);
}
console.log("OK: no raw enum labels; target types are centralized and localized");
