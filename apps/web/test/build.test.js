import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { build } from '../build.mjs';

async function listing(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listing(full, base)));
    else out.push(full.slice(base.length + 1));
  }
  return out.sort();
}

test('the build produces a self-contained folder with no dangling references', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-chart-build-'));
  try {
    const result = await build({ dist: dir, quiet: true });
    const files = await listing(dir);

    for (const expected of [
      'index.html',
      'styles.css',
      'build-manifest.json',
      'src/app.js',
      'src/ui-state.js',
      'src/chart-view.js',
      'vendor/lightweight-charts.standalone.production.js',
      'vendor/chart-core/src/index.js',
      'vendor/chart-core/src/indicators.js',
    ]) {
      assert.ok(files.includes(expected), `missing ${expected}`);
    }

    const app = await readFile(join(dir, 'src/app.js'), 'utf8');
    assert.match(app, /\.\/vendor\/chart-core\/src\//);
    assert.equal(app.includes('../../../packages/chart-core'), false);

    const html = await readFile(join(dir, 'index.html'), 'utf8');
    assert.match(html, /vendor\/lightweight-charts\.standalone\.production\.js/);
    assert.match(html, /src\/app\.js/);
    assert.equal(html.includes('./packages/chart-core/'), false);

    const manifest = JSON.parse(await readFile(join(dir, 'build-manifest.json'), 'utf8'));
    assert.equal(manifest.files.length, files.length - 1, 'the manifest lists every other file');
    assert.ok(manifest.totalBytes > 150_000, 'the vendored library is included in the total');
    assert.ok(manifest.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256)));

    assert.equal(result.files.length, manifest.files.length);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the built page loads its modules with relative paths only', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-chart-build-'));
  try {
    await build({ dist: dir, quiet: true });
    for (const rel of ['src/app.js', 'src/ui-state.js', 'src/chart-view.js']) {
      const text = await readFile(join(dir, rel), 'utf8');
      const specifiers = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
      for (const spec of specifiers) {
        assert.ok(spec.startsWith('.'), `${rel} imports the bare specifier "${spec}"`);
      }
    }
    // The vendored core itself uses only relative internal imports.
    const core = await readFile(join(dir, 'vendor/chart-core/src/index.js'), 'utf8');
    assert.equal(/from\s+['"][^.'"]/.test(core), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the build is repeatable: two runs produce identical bytes apart from the timestamp', async () => {
  const a = await mkdtemp(join(tmpdir(), 'radar-chart-build-a-'));
  const b = await mkdtemp(join(tmpdir(), 'radar-chart-build-b-'));
  try {
    const first = await build({ dist: a, quiet: true });
    const second = await build({ dist: b, quiet: true });
    const hashA = first.files.filter((f) => f.path !== 'build-manifest.json').map((f) => `${f.path}:${f.sha256}`);
    const hashB = second.files.filter((f) => f.path !== 'build-manifest.json').map((f) => `${f.path}:${f.sha256}`);
    assert.deepEqual(hashA, hashB);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test('the vendored charting library is the pinned v4.2.0 build, unmodified', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-chart-build-'));
  try {
    await build({ dist: dir, quiet: true });
    const lib = await readFile(join(dir, 'vendor/lightweight-charts.standalone.production.js'), 'utf8');
    assert.match(lib, /TradingView Lightweight Charts™ v4\.2\.0/);
    assert.match(lib, /Apache License 2\.0/, 'the licence header is preserved');
    assert.equal((await stat(join(dir, 'vendor/lightweight-charts.standalone.production.js'))).size > 100_000, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
