import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, '..');
const REPO = resolve(WEB, '../..');

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

/**
 * The chart product must run without the RADAR BOURSE website. These assertions
 * are the mechanical form of that requirement: no module in the browser bundle
 * may reach for a website service, a scheduler, or the AI-2 seam.
 */
const FORBIDDEN = [
  { pattern: /market_service/, why: 'the website market service must not be in the chart request path' },
  { pattern: /from\s+['"][^'"]*app\.api\.routes/, why: 'website API routes are not part of the chart product' },
  { pattern: /scheduler/i, why: 'the scheduler stays out of the chart bundle' },
  { pattern: /AI2_ENABLED\s*=\s*true/, why: 'AI-2 must stay disabled' },
  { pattern: /http:\/\/localhost:8000|https:\/\/radarbourse/i, why: 'no hard-coded website endpoint' },
];

test('no browser module references the website, the scheduler or AI-2', async () => {
  const files = [...(await walk(join(WEB, 'src'))), ...(await walk(join(WEB, 'test')))].filter(
    (f) => !f.endsWith('independence.test.js'),
  );
  const violations = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(text)) violations.push(`${file.slice(REPO.length + 1)}: ${rule.why}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('the browser app imports the chart core only, never the Python service', async () => {
  const files = await walk(join(WEB, 'src'));
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const specifiers = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of specifiers) {
      assert.ok(
        spec.startsWith('.') || spec.includes('chart-core'),
        `${file.slice(REPO.length + 1)} imports "${spec}", which is neither relative nor chart-core`,
      );
    }
  }
});

test('the chart bundle performs no network call at load time', async () => {
  const files = await walk(join(WEB, 'src'));
  const offenders = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    // `fetch(` or `XMLHttpRequest` outside an adapter would mean the renderer is
    // talking to a provider directly, which the adapter seam exists to prevent.
    if (/\bfetch\(|XMLHttpRequest|WebSocket/.test(text)) offenders.push(file.slice(REPO.length + 1));
  }
  assert.deepEqual(offenders, []);
});

test('trust labels in the browser match the service truth table', async () => {
  const { resolveTrust, Trust, Provenance } = await import('../../../packages/chart-core/src/trust.js');
  const cases = [
    [{ provenance: Provenance.SEEDED_FIXTURE, verified: false }, Trust.SYNTHETIC_OR_PAPER],
    [{ provenance: Provenance.USER_IMPORT, verified: false }, Trust.USER_IMPORTED],
    [{ provenance: Provenance.USER_IMPORT, verified: true }, Trust.USER_IMPORTED],
    [{ provenance: Provenance.VERIFIED_PROVIDER, verified: true }, Trust.HISTORICAL],
    [{ provenance: Provenance.VERIFIED_PROVIDER, verified: false }, Trust.SYNTHETIC_OR_PAPER],
    [{ provenance: Provenance.UNVERIFIED_PROVIDER, verified: false }, Trust.SYNTHETIC_OR_PAPER],
  ];
  for (const [input, expected] of cases) {
    assert.equal(resolveTrust(input), expected, JSON.stringify(input));
  }
});
