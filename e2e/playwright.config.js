// Independent acceptance harness (Agent 6 / QA). Written against the product's
// public interfaces (served static build, DOM controls, canvas pixels, HTTP API),
// not against implementers' unit-test recorders.
import { defineConfig, devices } from '@playwright/test';
import { homedir, tmpdir } from 'node:os';
import { writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_PRINCIPALS } from './specs/auth.js';

// Sandboxes and corporate CI often set HTTP(S)_PROXY; local servers must bypass it
// (otherwise the readiness probe gets 407 and the run times out).
for (const k of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[k] ? process.env[k].split(',') : [];
  process.env[k] = [...new Set([...cur, '127.0.0.1', 'localhost'])].join(',');
}
process.env.PLAYWRIGHT_BROWSERS_PATH ||= join(homedir(), '.cache', 'ms-playwright');

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 46173);
const API_PORT = Number(process.env.E2E_API_PORT || 46765);
const PY = process.env.E2E_PYTHON || join(REPO, '.venv', 'bin', 'python');
// The API writes sqlite/cache files; keep them out of the checksummed upstream tree.
const DATA_DIR = process.env.E2E_DATA_DIR || join(tmpdir(), 'radar-e2e-data');
// Wave-2 auth model: principals (author/reviewer/approver/operator) bound to X-API-Key.
// Written to a file so the shell command line carries no JSON quoting.
const PRINCIPALS_FILE = join(tmpdir(), 'radar-e2e-principals.json');
writeFileSync(PRINCIPALS_FILE, JSON.stringify(E2E_PRINCIPALS));
process.env.E2E_PRINCIPALS_FILE = PRINCIPALS_FILE;

export default defineConfig({
  testDir: './specs',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'results/results.json' }]],
  outputDir: 'results/artifacts',
  use: {
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'off',
  },
  projects: [
    {
      name: 'web-chromium',
      testMatch: /(acceptance|acceptance-control|security-web)\.spec\.js/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${WEB_PORT}`, locale: 'fa-IR' },
    },
    {
      name: 'api',
      testMatch: /(api|security-api)\.spec\.js/,
      use: { baseURL: `http://127.0.0.1:${API_PORT}` },
    },
  ],
  // E2E_REUSE_SERVERS=1: servers were started by ./serve.sh (chunked runs).
  webServer: process.env.E2E_REUSE_SERVERS ? undefined : [
    {
      // Build the static product, then serve exactly what a user would open.
      command: `node ${join(REPO, 'apps/web/build.mjs')} >/dev/null && python3 -m http.server ${WEB_PORT} --bind 127.0.0.1 --directory ${join(REPO, 'apps/web/dist')}`,
      url: `http://127.0.0.1:${WEB_PORT}/index.html`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `mkdir -p ${DATA_DIR} && cd ${REPO} && RADAR_DATA_DIR=${DATA_DIR} CHART_LIFECYCLE_DB=${DATA_DIR}/lifecycle-$$.sqlite CHART_API_PRINCIPALS_FILE=${PRINCIPALS_FILE} ${PY} -m uvicorn services.chart_api.app:app --host 127.0.0.1 --port ${API_PORT} --log-level warning`,
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
