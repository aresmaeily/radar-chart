/**
 * PWA step of the web build (Agent 7). Called once from build.mjs (marked
 * A7-PWA block) after the app files are in dist/ and before the build checks.
 *
 *   - copies manifest.webmanifest, icons/ and register.js (as pwa-register.js);
 *   - writes dist/sw.js = config line + pwa/sw.js, where the config holds the
 *     precache list (every shipped file) and a version that is the SHA-256 of
 *     all shipped bytes, so any change produces a new cache and the old one is
 *     dropped on activate. No timestamp: the build stays byte-repeatable.
 */
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// Never precached: the worker itself and the build manifest (written later).
const EXCLUDE = new Set(['sw.js', 'build-manifest.json']);

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full, base)));
    else out.push(relative(base, full).split('\\').join('/'));
  }
  return out;
}

export async function applyPwa(dist) {
  await cp(join(HERE, 'manifest.webmanifest'), join(dist, 'manifest.webmanifest'));
  await mkdir(join(dist, 'icons'), { recursive: true });
  await cp(join(HERE, 'icons'), join(dist, 'icons'), { recursive: true });
  await cp(join(HERE, 'register.js'), join(dist, 'pwa-register.js'));

  const files = (await walk(dist)).filter((f) => !EXCLUDE.has(f)).sort();
  const hash = createHash('sha256');
  for (const rel of files) {
    hash.update(rel);
    hash.update('\0');
    hash.update(await readFile(join(dist, rel)));
    hash.update('\0');
  }
  const version = hash.digest('hex').slice(0, 16);
  const config = { version, precache: files };
  const source = await readFile(join(HERE, 'sw.js'), 'utf8');
  await writeFile(join(dist, 'sw.js'), `self.RADAR_PWA = ${JSON.stringify(config)};\n${source}`);
  return config;
}
