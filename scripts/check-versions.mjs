import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const fail = (message) => {
  console.error(`version check failed: ${message}`);
  process.exit(1);
};

const go = read("internal/version/version.go").match(/const Version = "([^"]+)"/);
const pkg = JSON.parse(read("web/package.json"));
const readme = read("README.md").match(/\*\*v([0-9]+\.[0-9]+\.[0-9]+) · contract \d+ · schema \d+\.\*\*/);
const readmeZh = read("README.zh-CN.md").match(/\*\*v([0-9]+\.[0-9]+\.[0-9]+) · contract \d+ · schema \d+。\*\*/);
const changelog = read("CHANGELOG.md").match(/^## \[([0-9]+\.[0-9]+\.[0-9]+)\]/m);

if (!go) fail("internal/version/version.go has no const Version");
if (!readme) fail("README.md status line is missing or malformed");
if (!readmeZh) fail("README.zh-CN.md status line is missing or malformed");
if (!changelog) fail("CHANGELOG.md has no latest version heading");

const versions = {
  "internal/version/version.go": go[1],
  "web/package.json": pkg.version,
  "README.md": readme[1],
  "README.zh-CN.md": readmeZh[1],
  "CHANGELOG.md": changelog[1],
};
const expected = go[1];
for (const [path, version] of Object.entries(versions)) {
  if (version !== expected) fail(`${path} is ${version}, expected ${expected}`);
}
if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(expected)) fail(`invalid semver: ${expected}`);
console.log(`version check ok: ${expected} in ${Object.keys(versions).length} files`);
