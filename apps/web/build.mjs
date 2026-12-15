#!/usr/bin/env node
/**
 * Static build for RADAR CHART.
 *
 * The output is a folder that can be opened from any static host (or straight
 * from the filesystem) with no server, no bundler and no network at runtime.
 *
 * Two rewrites happen here and nowhere else:
 *   1. chart-core source is copied to dist/vendor/chart-core/src so the app is
 *      self-contained;
 *   2. import specifiers that point at the repository layout are rewritten to
 *      the vendored path.
 *
 * The build fails loudly if a rewrite leaves a dangling reference, which is the
 * only way to keep a "it worked on my machine" path out of the release.
 */

import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const SRC = join(HERE, 'src');
const DIST = join(HERE, 'dist');
const CORE_SRC = join(REPO, 'packages/chart-core/src');

const FROM = '../../../packages/chart-core/src/';
// App modules live in dist/src, the core in dist/vendor/chart-core/src.
const TO = '../vendor/chart-core/src/';

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full, base)));
    else out.push(relative(base, full));
  }
  return out;
}

export async function build({ dist = DIST, quiet = false } = {}) {
  const log = (...args) => { if (!quiet) console.log(...args); };
  await rm(dist, { recursive: true, force: true });
  await mkdir(join(dist, 'vendor/chart-core'), { recursive: true });

  // 1. app modules, with the core import path rewritten
  const appFiles = await walk(SRC);
  for (const rel of appFiles) {
    const source = await readFile(join(SRC, rel), 'utf8');
    const rewritten = source.split(FROM).join(TO);
    await mkdir(dirname(join(dist, 'src', rel)), { recursive: true });
    await writeFile(join(dist, 'src', rel), rewritten);
  }

  // 2. chart core, verbatim
  await cp(CORE_SRC, join(dist, 'vendor/chart-core/src'), { recursive: true });

  // 3. the vendored charting library and stylesheet
  await cp(join(HERE, 'vendor/lightweight-charts.standalone.production.js'), join(dist, 'vendor/lightweight-charts.standalone.production.js'));
  await cp(join(HERE, 'styles.css'), join(dist, 'styles.css'));

  // 4. the page, with its inline module rewritten the same way
  const html = await readFile(join(HERE, 'index.html'), 'utf8');
  const builtHtml = html
    .replaceAll('./packages/chart-core/src/', './vendor/chart-core/src/')
    .replaceAll(FROM, TO);
  await writeFile(join(dist, 'index.html'), builtHtml);

  // A7-PWA-BEGIN (Agent 7): manifest, icons, service worker — additive, see pwa/build-pwa.mjs
  await (await import('./pwa/build-pwa.mjs')).applyPwa(dist);
  // A7-PWA-END

  // --- checks ------------------------------------------------------------
  const problems = [];
  for (const rel of await walk(dist)) {
    if (!rel.endsWith('.js') && !rel.endsWith('.html')) continue;
    const text = await readFile(join(dist, rel), 'utf8');
    if (text.includes('../../../packages/chart-core')) problems.push(`${rel} still references the repository core path`);
    const specifiers = [...text.matchAll(/(?:from|src=)\s*["'](\.[^"']+)["']/g)].map((m) => m[1]);
    for (const spec of specifiers) {
      const target = resolve(dirname(join(dist, rel)), spec);
      try {
        await stat(target);
      } catch {
        problems.push(`${rel} imports missing file ${spec}`);
      }
    }
  }

  const requiredIds = ['chart-grid', 'trust-badge', 'state-overlay', 'drawing-toolbar', 'layout-4'];
  for (const id of requiredIds) {
    if (!builtHtml.includes(`id="${id}"`) && !builtHtml.includes(`'${id}'`)) {
      problems.push(`index.html lost required element #${id}`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`build failed:\n - ${problems.join('\n - ')}`);
  }

  const files = await walk(dist);
  const manifest = { generatedAt: new Date().toISOString(), files: [] };
  for (const rel of files.sort()) {
    const buffer = await readFile(join(dist, rel));
    manifest.files.push({ path: rel, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') });
  }
  const totalBytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0);
  await writeFile(join(dist, 'build-manifest.json'), JSON.stringify({ ...manifest, totalBytes }, null, 2));

  log(`built ${files.length} files, ${(totalBytes / 1024).toFixed(1)} KiB into ${relative(REPO, dist)}`);
  return { dist, files: manifest.files, totalBytes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  build().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
