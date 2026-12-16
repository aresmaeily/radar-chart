#!/usr/bin/env node
/**
 * make release-artifacts — builds what this host can build reproducibly and
 * writes it to dist-release/ (gitignored) with SHA256SUMS and a provenance
 * manifest. Nothing is published, signed or uploaded.
 *
 *   web       : apps/web build → radar-chart-web-<v>.zip (always)
 *   windows   : electron-builder --win --x64 --dir → zipped unpacked app (needs
 *               the Electron win32-x64 download, cached after first run)
 *   portable  : electron-builder --win portable → .exe (needs makensis on PATH;
 *               uses the system NSIS, not electron-builder's pinned one)
 *   android   : NOT built here (no JDK/SDK) — recorded as blocked
 *
 * A step that cannot run is recorded with its reason in release-manifest.json
 * and never reported as built. Flags: --skip-windows, --skip-portable.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'dist-release');
const args = new Set(process.argv.slice(2));
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const desktopVersion = readJson('apps/desktop/package.json').version;
const android = readJson('apps/android/radar.android.json');
if (desktopVersion !== android.versionName) {
  console.error(`version mismatch: apps/desktop/package.json ${desktopVersion} != apps/android/radar.android.json ${android.versionName} (see docs/release/VERSIONING.md)`);
  process.exit(2);
}
// DEF-W3-009: the repo-root VERSION file is the single source; every copy must agree.
const { check: checkVersions } = await import('./version.mjs');
const versions = checkVersions(ROOT);
if (versions.bad.length) {
  for (const b of versions.bad) console.error(`version mismatch: ${b.file} has ${b.found}, VERSION is ${versions.version} (node scripts/release/version.mjs --write)`);
  process.exit(2);
}
const version = versions.version;
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
// Deterministic zip timestamps: the commit time (SOURCE_DATE_EPOCH convention).
const epoch = Number(process.env.SOURCE_DATE_EPOCH || git('log', '-1', '--format=%ct') || 0);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const steps = [];
const sh = (cmd, a, opts = {}) => execFileSync(cmd, a, { cwd: ROOT, stdio: 'inherit', ...opts });

/** zip a directory deterministically: sorted entries, fixed mtimes, no extra attrs. */
function zipDir(srcDir, zipPath) {
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else files.push(path.relative(srcDir, p));
    }
  })(srcDir);
  const t = new Date(epoch * 1000);
  for (const f of files) fs.utimesSync(path.join(srcDir, f), t, t);
  const r = spawnSync('zip', ['-X', '-q', '-D', zipPath, '-@'], { cwd: srcDir, input: files.join('\n') });
  if (r.status !== 0) throw new Error(`zip failed: ${r.stderr}`);
}

// 1. web
try {
  sh(process.execPath, ['build.mjs'], { cwd: path.join(ROOT, 'apps/web'), env: { ...process.env, RADAR_CSP_CONNECT_SRC: process.env.RADAR_CSP_CONNECT_SRC ?? 'http://127.0.0.1:8000 http://localhost:8000' } });
  const name = `radar-chart-web-${version}.zip`;
  zipDir(path.join(ROOT, 'apps/web/dist'), path.join(OUT, name));
  steps.push({ artifact: name, status: 'built', host: `${process.platform}-${process.arch}` });
} catch (e) {
  steps.push({ artifact: 'web', status: 'failed', reason: String(e.message || e) });
}

// 2. Windows unpacked dir (+ 3. portable)
const desktop = path.join(ROOT, 'apps/desktop');
const ebDir = path.join(desktop, 'dist-electron');
if (args.has('--skip-windows')) {
  steps.push({ artifact: 'windows-x64-dir', status: 'skipped', reason: '--skip-windows' });
} else if (!fs.existsSync(path.join(desktop, 'node_modules', '.bin', 'electron-builder'))) {
  steps.push({ artifact: 'windows-x64-dir', status: 'blocked', reason: 'apps/desktop/node_modules missing (run npm ci there)' });
} else {
  try {
    sh(process.execPath, ['scripts/stage-web.js'], { cwd: desktop });
    fs.rmSync(ebDir, { recursive: true, force: true });
    sh(path.join(desktop, 'node_modules', '.bin', 'electron-builder'), ['--win', '--x64', '--dir', '--publish', 'never'], { cwd: desktop });
    const name = `RadarChart-${version}-win-x64-unpacked.zip`;
    zipDir(path.join(ebDir, 'win-unpacked'), path.join(OUT, name));
    steps.push({ artifact: name, status: 'built', note: 'cross-built on Linux, unsigned, Electron default exe resources (signAndEditExecutable:false); NOT executed on Windows' });
  } catch (e) {
    steps.push({ artifact: 'windows-x64-dir', status: 'failed', reason: String(e.message || e) });
  }
  const makensis = spawnSync('sh', ['-c', 'command -v makensis'], { encoding: 'utf8' }).stdout.trim();
  if (args.has('--skip-portable')) {
    steps.push({ artifact: 'windows-x64-portable', status: 'skipped', reason: '--skip-portable' });
  } else if (!makensis || !fs.existsSync('/usr/share/nsis/Stubs')) {
    steps.push({ artifact: 'windows-x64-portable', status: 'blocked', reason: 'system NSIS not installed (makensis + /usr/share/nsis; e.g. apt-get install nsis)' });
  } else {
    try {
      // electron-builder's bundled linux makensis is x86_64-only (fails on arm64:
      // "Syntax error: word unexpected"). Point ELECTRON_BUILDER_NSIS_DIR at a
      // legacy-layout bundle made of the system NSIS (binary + its own stubs/
      // includes, so compiler and stubs match). electron-builder's NSIS plugins
      // still come from its checksummed nsis-resources download.
      const nsisDir = fs.mkdtempSync(path.join(OUT, '..', '.nsis-system-'));
      const share = '/usr/share/nsis';
      for (const e of fs.readdirSync(share)) fs.symlinkSync(path.join(share, e), path.join(nsisDir, e));
      fs.mkdirSync(path.join(nsisDir, 'linux'));
      fs.symlinkSync(makensis, path.join(nsisDir, 'linux', 'makensis'));
      // elevate.exe (Windows-side helper) comes from electron-builder's own
      // checksummed NSIS bundle in its cache (downloaded by the first attempt).
      const cache = process.env.ELECTRON_BUILDER_CACHE || path.join(process.env.HOME || '', '.cache', 'electron-builder');
      const found = spawnSync('find', [cache, '-path', '*nsis-*', '-name', 'elevate.exe'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)[0];
      if (!found) throw new Error(`elevate.exe not found under ${cache} (run electron-builder once to fetch its NSIS bundle)`);
      fs.symlinkSync(found, path.join(nsisDir, 'elevate.exe'));
      try {
        sh(path.join(desktop, 'node_modules', '.bin', 'electron-builder'), ['--win', 'portable', '--x64', '--prepackaged', path.join(ebDir, 'win-unpacked'), '--publish', 'never'], { cwd: desktop, env: { ...process.env, ELECTRON_BUILDER_NSIS_DIR: nsisDir } });
      } finally {
        fs.rmSync(nsisDir, { recursive: true, force: true });
      }
      const exe = fs.readdirSync(ebDir).find((f) => /^RadarChart-.*-win-x64\.exe$/.test(f));
      if (!exe) throw new Error('portable exe not produced');
      const name = `RadarChart-${version}-win-x64-portable.exe`;
      fs.copyFileSync(path.join(ebDir, exe), path.join(OUT, name));
      steps.push({ artifact: name, status: 'built', note: `system NSIS ${spawnSync('makensis', ['-VERSION'], { encoding: 'utf8' }).stdout.trim()} (not electron-builder's pinned NSIS); unsigned; NOT executed on Windows; not byte-reproducible (NSIS embeds build time)` });
    } catch (e) {
      steps.push({ artifact: 'windows-x64-portable', status: 'failed', reason: String(e.message || e) });
    }
  }
}
steps.push({ artifact: 'windows-x64-nsis-installer', status: 'owner-gated', reason: 'electron-builder runs the uninstaller stub to generate it: needs Wine or a Windows host' });
steps.push({ artifact: 'android-apk/aab', status: 'blocked', reason: 'no JDK / Android SDK on this host (linux-arm64); see docs/release/ANDROID_BUILD_AND_TEST_PLAN.md' });

// SHA256SUMS + manifest
const built = fs.readdirSync(OUT).filter((f) => !f.startsWith('SHA256SUMS') && f !== 'release-manifest.json').sort();
const sums = built.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, f))).digest('hex')}  ${f}`);
fs.writeFileSync(path.join(OUT, 'SHA256SUMS'), sums.join('\n') + '\n');
const manifest = { product: 'radar-chart', version, commit, dirty, source_date_epoch: epoch, data_class: 'SYNTHETIC_OR_PAPER', signed: false, published: false, node: process.version, steps, sha256: Object.fromEntries(sums.map((l) => l.split('  ').reverse())) };
fs.writeFileSync(path.join(OUT, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`\nrelease ${version} @ ${commit.slice(0, 7)}${dirty ? ' (DIRTY tree)' : ''}`);
for (const s of steps) console.log(`  ${s.status.padEnd(12)} ${s.artifact}${s.reason ? ` — ${s.reason.split('\n')[0]}` : ''}`);
console.log(sums.map((l) => `  ${l}`).join('\n'));
if (steps.some((s) => s.status === 'failed')) process.exit(1);
