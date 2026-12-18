#!/usr/bin/env node
/**
 * DEF-W3-009: the product version has ONE source — the repo-root `VERSION` file.
 *
 *   node scripts/release/version.mjs --check   exit 1 and list every place that disagrees
 *   node scripts/release/version.mjs --write   copy VERSION into every place below
 *
 * Places: apps/{web,desktop,android}/package.json (+ their package-lock.json root
 * entries), apps/android/radar.android.json versionName, the generated Android
 * build.gradle versionName, and (check only) the newest CHANGELOG.md heading.
 * The API reads VERSION at runtime (services/chart_api/version.py) for /health,
 * OpenAPI info.version and /v1/meta.product_version. Component versions that are
 * NOT the product version and stay independent: the API contract
 * (chart-api-v1.x, X-API-Version) and the engine (@radar/chart-core).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export function readVersion(root = ROOT) {
  const v = readFileSync(join(root, 'VERSION'), 'utf8').trim();
  if (!SEMVER.test(v)) throw new Error(`VERSION "${v}" is not SemVer`);
  return v;
}

const jsonField = (file, get, set) => ({ file, read: (t) => get(JSON.parse(t)), write: (t, v) => { const j = JSON.parse(t); set(j, v); return `${JSON.stringify(j, null, 2)}\n`; } });
const pkg = (file) => jsonField(file, (j) => j.version, (j, v) => { j.version = v; });
const lock = (file) => jsonField(file, (j) => (j.version === j.packages?.['']?.version ? j.version : `${j.version} / ${j.packages?.['']?.version}`), (j, v) => { j.version = v; if (j.packages?.['']) j.packages[''].version = v; });

export const PLACES = [
  pkg('apps/web/package.json'),
  lock('apps/web/package-lock.json'),
  pkg('apps/desktop/package.json'),
  lock('apps/desktop/package-lock.json'),
  pkg('apps/android/package.json'),
  lock('apps/android/package-lock.json'),
  jsonField('apps/android/radar.android.json', (j) => j.versionName, (j, v) => { j.versionName = v; }),
  { file: 'apps/android/android/app/build.gradle', read: (t) => /versionName "([^"]*)"/.exec(t)?.[1] ?? null, write: (t, v) => t.replace(/versionName "[^"]*"/, `versionName "${v}"`) },
  { file: 'CHANGELOG.md', read: (t) => /^## \[([^\]]+)\]/m.exec(t)?.[1] ?? null, write: null },
];

export function check(root = ROOT) {
  const want = readVersion(root);
  const bad = [];
  for (const p of PLACES) {
    const path = join(root, p.file);
    if (!existsSync(path)) { bad.push({ file: p.file, found: '(missing)' }); continue; }
    const found = p.read(readFileSync(path, 'utf8'));
    if (found !== want) bad.push({ file: p.file, found });
  }
  return { version: want, bad };
}

export function write(root = ROOT) {
  const want = readVersion(root);
  const changed = [];
  for (const p of PLACES) {
    if (!p.write) continue;
    const path = join(root, p.file);
    if (!existsSync(path)) continue;
    const before = readFileSync(path, 'utf8');
    if (p.read(before) === want) continue;
    writeFileSync(path, p.write(before, want));
    changed.push(p.file);
  }
  return { version: want, changed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) {
    const r = write();
    console.log(`VERSION ${r.version}: ${r.changed.length ? `updated ${r.changed.join(', ')}` : 'already in sync'}`);
  }
  const r = check();
  if (r.bad.length) {
    for (const b of r.bad) console.error(`version mismatch: ${b.file} has ${b.found}, VERSION is ${r.version}`);
    process.exit(1);
  }
  console.log(`version ${r.version}: all ${PLACES.length} places agree`);
}
