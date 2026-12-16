/**
 * Starts the REAL chart_api (FastAPI via uvicorn, services.chart_api.app:app)
 * for the wave-2 E2E specs. No mocks: the browser talks to the Python service,
 * which runs chart-core in its Node worker and the deterministic AI Brain.
 * Gates stay closed (no gate env vars are set). Data dirs are temporary.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { get } from 'node:http';
import { build } from '../build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');

/**
 * Rebuild the dist the static server is serving. global-setup serves E2E_DIST when it is
 * set (else apps/web/dist); a spec that rebuilds (to widen the CSP connect-src for its test
 * API) must write to that same folder, or the page keeps the old CSP and every API call is
 * blocked (DEF-W3-001).
 */
export function servedDist() {
  return process.env.E2E_DIST || undefined;
}
export async function rebuildServedDist() {
  const dist = servedDist();
  return build({ quiet: true, ...(dist ? { dist } : {}) });
}

export const E2E_KEYS = Object.freeze({ author: 'e2e-author-key-0123456789', reviewer: 'e2e-reviewer-key-0123456789', approver: 'e2e-approver-key-0123456789' });

function ping(url) {
  return new Promise((ok) => {
    const req = get(url, (res) => { res.resume(); ok(res.statusCode === 200); });
    req.on('error', () => ok(false));
    req.setTimeout(1000, () => { req.destroy(); ok(false); });
  });
}

/**
 * `repo`: the worktree whose services/chart_api is served (default this one). E2E_API_REPO
 * lets the wave-2 quant spec drive another branch's backend (read-only: the API's runtime
 * files go to a temp dir, PYTHONDONTWRITEBYTECODE keeps __pycache__ out of that tree).
 */
export async function startChartApi({ port = Number(process.env.E2E_API_PORT ?? 8962), webOrigin, repo = REPO }) {
  const python = process.env.E2E_PYTHON ?? join(REPO, '.venv/bin/python');
  if (!existsSync(python)) throw new Error(`python not found at ${python} (set E2E_PYTHON)`);
  const dataDir = mkdtempSync(join(tmpdir(), 'radar-a3b-e2e-'));
  const env = {
    ...process.env,
    CHART_CORS_ORIGINS: webOrigin,
    RADAR_DATA_DIR: dataDir,
    CHART_LIFECYCLE_DB: join(dataDir, 'lifecycle.sqlite'),
    CHART_API_KEY: 'e2e-test-key-0123456789abcdef',
    // SEC-016 principals: separation of duties needs three distinct humans (test-only keys).
    CHART_API_PRINCIPALS: JSON.stringify(Object.entries(E2E_KEYS).map(([id, key]) => ({ id: `e2e-${id}`, roles: id === 'author' ? ['author', 'operator'] : [id], key }))),
    PYTHONDONTWRITEBYTECODE: '1',
    // One browser on one IP drives ~40 AI calls across the suite; the default AI bucket
    // (burst 10, 30/min) would turn later calls into 429s. The limiter itself is covered by
    // tests/security; here it is widened, not disabled.
    CHART_AI_RATE_LIMIT_PER_MINUTE: '600',
    CHART_AI_RATE_LIMIT_BURST: '200',
  };
  for (const gate of ['AI2_ENABLED', 'LIVE_MARKET_DATA_ENABLED', 'BROKER_ORDERS_ENABLED', 'EXTERNAL_NOTIFICATIONS_ENABLED', 'LLM_PROVIDER_ENABLED']) delete env[gate];
  const proc = spawn(python, ['-m', 'uvicorn', 'services.chart_api.app:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'warning'], { cwd: repo, env, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i += 1) {
    if (await ping(`${base}/v1/meta`)) break;
    if (proc.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!(await ping(`${base}/v1/meta`))) {
    proc.kill();
    throw new Error(`chart_api did not start on ${base}: ${stderr.slice(-2000)}`);
  }
  return {
    base,
    key: E2E_KEYS.author,
    keys: E2E_KEYS,
    async stop() {
      proc.kill();
      await new Promise((r) => setTimeout(r, 200));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
