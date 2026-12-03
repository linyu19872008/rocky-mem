#!/usr/bin/env node
// Guards the front door: the README must describe the version, contract, schema,
// and tool surface that the code actually ships, and every relative link must
// resolve. Runs in CI next to check-skill-versions.mjs.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const problems = [];

const version = read('internal/version/version.go').match(/Version = "([^"]+)"/)?.[1];
const contract = read('internal/api/features.go').match(/ContractVersion = (\d+)/)?.[1];

const migrations = readdirSync(join(root, 'db/migrations/sqlite'))
  .filter((f) => /^\d{4}_.*\.sql$/.test(f))
  .sort();
const schema = migrations.length
  ? String(parseInt(migrations.at(-1).slice(0, 4), 10))
  : '';

const tools = JSON.parse(read('skills/rocky-mem/tools.json')).tools.map((t) => t.name);

if (!version) problems.push('internal/version/version.go: cannot read Version');
if (!contract) problems.push('internal/api/features.go: cannot read ContractVersion');
if (!schema) problems.push('db/migrations/sqlite: no migration found');

const stripFences = (text) => text.replace(/```[\s\S]*?```/g, '');
const headings = (text) => (stripFences(text).match(/^## /gm) || []).length;

for (const rel of ['README.md', 'README.zh-CN.md']) {
  const text = read(rel);
  if (!text.includes(`v${version}`)) problems.push(`${rel}: missing v${version}`);
  if (!new RegExp(`contract\\s+${contract}\\b`).test(text)) {
    problems.push(`${rel}: missing contract ${contract}`);
  }
  if (!new RegExp(`schema\\s+${schema}\\b`).test(text)) {
    problems.push(`${rel}: missing schema ${schema}`);
  }
  for (const name of tools) {
    if (!text.includes(name)) problems.push(`${rel}: missing tool ${name}`);
  }
  for (const stale of ['v0.2.2', '0.1.1']) {
    if (text.includes(stale)) problems.push(`${rel}: stale version string ${stale}`);
  }
  for (const target of relativeLinks(text)) {
    if (!existsSync(join(root, target))) problems.push(`${rel}: broken link ${target}`);
  }
}

for (const rel of ['docs/quickstart-p0a.md']) {
  const text = read(rel);
  for (const stale of ['0.1.1', '0.2.2']) {
    if (text.includes(stale)) problems.push(`${rel}: stale version string ${stale}`);
  }
  for (const target of relativeLinks(text)) {
    const resolved = join(root, 'docs', target);
    if (!existsSync(resolved)) problems.push(`${rel}: broken link ${target}`);
  }
}

const en = headings(read('README.md'));
const zh = headings(read('README.zh-CN.md'));
if (en !== zh) {
  problems.push(`README.md has ${en} sections, README.zh-CN.md has ${zh}`);
}

if (problems.length) {
  for (const p of problems) console.error(`readme: ${p}`);
  process.exit(1);
}

console.log(
  `readme check ok: v${version}, contract ${contract}, schema ${schema}, ` +
    `${tools.length} tools, ${en} sections, ${relativeLinks(read('README.md')).length} links`,
);

function relativeLinks(text) {
  const body = stripFences(text);
  const out = [];
  const md = /\]\(([^)\s]+)\)/g;
  const img = /<img[^>]+src="([^"]+)"/g;
  for (const re of [md, img]) {
    let m;
    while ((m = re.exec(body)) !== null) {
      const target = m[1].replace(/^<|>$/g, '');
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      out.push(target.split('#')[0]);
    }
  }
  return out.filter(Boolean);
}
