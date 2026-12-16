#!/usr/bin/env node
// Builds THIRD_PARTY_NOTICES.md, the licence notice that ships with the desktop app
// (<resources>/THIRD_PARTY_NOTICES.md, electron-builder.js). Nothing in it is written by hand:
//   1. THIRD_PARTY.md, the maintained list (ffmpeg, helpers, ported formulas, own works);
//   2. a table of every npm package in the app, generated from package-lock.json:
//      - the production tree (`dependencies`, shipped in app.asar with its own licence files),
//      - packages the UI build bundles from src/ (bare imports), with their dependencies.
// The lockfile already carries each package's licence, so no network and no node_modules are needed.
// The built-in camera bridge (electron/camera-bridge.cjs) is bundled from another repository;
// THIRD_PARTY.md lists its contents.
//
//   node scripts/third-party-notices.mjs           write THIRD_PARTY_NOTICES.md
//   node scripts/third-party-notices.mjs --check   exit 1 when the file is not up to date
//
// Licences that would conflict with a proprietary app (GPL, AGPL, SSPL, missing licence) in the
// npm inventory make the script fail. GPL programs that run as separate processes (ffmpeg) are
// not npm packages and are covered in THIRD_PARTY.md.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const OUT = 'THIRD_PARTY_NOTICES.md';

/** Licence expressions that may not ship in the npm part of the app without a decision. */
export function conflicting(licence) {
  if (!licence || licence === '?' || /UNLICENSED|SEE LICENSE/i.test(licence)) return true;
  // GPL/AGPL/SSPL, but not LGPL; "OR" expressions are fine when one alternative is allowed
  return licence.split(/\s+OR\s+/i).every((alt) => /(^|[^L])\b(A?GPL|SSPL)/i.test(alt.replace(/[()]/g, '')));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|mts|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

/** Bare package names imported by the UI code (src/), limited to the packages of package.json. */
export function uiImports(root = ROOT) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const known = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  const found = new Set();
  for (const f of walk(join(root, 'src'))) {
    const code = readFileSync(f, 'utf8');
    for (const m of code.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]((?:@[^/'"]+\/)?[^/'".][^/'"]*)/g)) if (known.has(m[1])) found.add(m[1]);
  }
  return [...found].sort();
}

/** Resolves `name` from the lockfile entry at `from` the way Node does (nested node_modules first). */
function resolve(packages, from, name) {
  let base = from;
  for (;;) {
    const p = `${base ? `${base}/` : ''}node_modules/${name}`;
    if (packages[p]) return p;
    if (!base) return null;
    const i = base.lastIndexOf('node_modules/');
    base = i <= 0 ? '' : base.slice(0, i - 1);
  }
}

/** Every npm package in the app: [{ name, version, licence, how }], sorted by name. */
export function inventory(root = ROOT) {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const packages = lock.packages;
  const rows = new Map();
  const add = (path, how) => {
    const e = packages[path];
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const key = `${name}@${e.version}`;
    if (rows.has(key)) return false;
    rows.set(key, { name, version: e.version, licence: e.license ?? '?', how });
    return true;
  };
  for (const [path, e] of Object.entries(packages)) {
    if (!path || e.dev || e.devOptional || e.link) continue;
    if (e.optional && e.os) continue; // platform-only optional packages (none at present)
    add(path, 'desktop app (node_modules)');
  }
  // UI bundle: the imported packages and everything they depend on
  const queue = uiImports(root).map((n) => resolve(packages, '', n)).filter(Boolean);
  while (queue.length) {
    const path = queue.shift();
    if (!add(path, 'UI build (bundled)')) continue;
    for (const dep of Object.keys(packages[path].dependencies ?? {})) {
      const r = resolve(packages, path, dep);
      if (r) queue.push(r);
    }
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

const cell = (s) => String(s).replace(/\|/g, '\\|');

/** The full text of THIRD_PARTY_NOTICES.md. */
export function render(root = ROOT) {
  const list = inventory(root);
  const bad = list.filter((r) => conflicting(r.licence));
  if (bad.length) throw new Error(`licence needs a decision: ${bad.map((r) => `${r.name}@${r.version} (${r.licence})`).join(', ')}`);
  const counts = {};
  for (const r of list) counts[r.licence] = (counts[r.licence] ?? 0) + 1;
  const thirdParty = readFileSync(join(root, 'THIRD_PARTY.md'), 'utf8').trim().replace(/^# .*\n/, '');
  return [
    '# THIRD_PARTY_NOTICES – LZ Scopes',
    '',
    '<!-- Generated by scripts/third-party-notices.mjs from THIRD_PARTY.md and package-lock.json. Do not edit; edit THIRD_PARTY.md and run `npm run notices`. -->',
    '',
    'LZ Scopes is proprietary software by Lars Zumpe (LICENSE). It contains the third-party components listed here; each keeps its own licence. Licence texts: folder `licenses/` in the app (ffmpeg: `ffmpeg/licenses/` in the program resources) and the licence file inside each npm package in the app.',
    '',
    'LZ Scopes ist proprietäre Software von Lars Zumpe (LICENSE). Sie enthält die hier genannten Komponenten Dritter; jede behält ihre eigene Lizenz.',
    '',
    thirdParty,
    '',
    '## npm packages in the app (generated from package-lock.json)',
    '',
    `${list.length} packages. Licences: ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(', ')}.`,
    '',
    '| Package | Version | Licence | Shipped in |',
    '|---|---|---|---|',
    ...list.map((r) => `| ${cell(r.name)} | ${cell(r.version)} | ${cell(r.licence)} | ${r.how} |`),
    '',
  ].join('\n');
}

export function writeNotices(root = ROOT) {
  const text = render(root);
  writeFileSync(join(root, OUT), text);
  return text;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    let cur = '';
    try { cur = readFileSync(join(ROOT, OUT), 'utf8'); } catch { /* missing */ }
    if (cur !== render()) { console.error(`${OUT} is not up to date: npm run notices`); process.exit(1); }
    console.log(`${OUT} up to date`);
  } else {
    writeNotices();
    console.log(`${OUT} written`);
  }
}
