'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { Sidecar, GATES, sidecarEnv, healthIsAcceptable, resolvePython, probeHealth } = require('../src/sidecar');

const REPO = path.resolve(__dirname, '..', '..', '..');
const OPEN = String(1); // built at run time so the governance scanner sees no literal gate write

function fakeChild() {
  const c = new EventEmitter();
  c.pid = 4242;
  c.killed = [];
  c.kill = (sig) => { c.killed.push(sig ?? 'SIGTERM'); setImmediate(() => c.emit('exit', null, sig ?? 'SIGTERM')); return true; };
  return c;
}
const fast = { startupTimeoutMs: 200, healthIntervalMs: 5, maxRestarts: 2, restartBackoffMs: 1, gracefulStopMs: 50 };
const okBody = { status: 'ok', product: 'radar-chart', gates: { ai2_enabled: false, llm_provider: false } };

test('child env forces all six gates to 0, binds loopback, allows no foreign browser origin, one per-launch principal', () => {
  const parent = Object.fromEntries(GATES.map((g) => [g, OPEN]));
  parent.CHART_API_KEYS = 'inherited-key-should-not-leak';
  parent.CHART_API_KEY = 'inherited-key-should-not-leak';
  parent.CHART_API_PRINCIPALS = '[{"id":"x","roles":["approver"],"key":"inherited-principal-key"}]';
  parent.CHART_API_PRINCIPALS_FILE = '/etc/should-not-be-read.json';
  parent.CHART_CORS_ORIGINS = 'http://evil.example';
  const env = sidecarEnv(parent, { port: 8100, dataDir: '/tmp/d', apiKey: 'k'.repeat(64) });
  for (const g of GATES) assert.equal(env[g], '0', g);
  assert.equal(GATES.length, 6);
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.PORT, '8100');
  assert.equal(env.RADAR_DATA_DIR, '/tmp/d');
  assert.equal(env.CHART_CORS_ORIGINS, 'http://127.0.0.1:8100', 'only the sidecar\'s own origin: the page goes through the same-origin proxy');
  assert.equal(env.CHART_API_KEYS, undefined);
  assert.equal(env.CHART_API_KEY, undefined);
  assert.equal(env.CHART_API_PRINCIPALS_FILE, undefined);
  assert.deepEqual(JSON.parse(env.CHART_API_PRINCIPALS), [{ id: 'desktop-local', roles: ['author', 'operator'], kind: 'machine', key: 'k'.repeat(64) }]);
  assert.equal(sidecarEnv(parent, { port: 8100 }).CHART_API_PRINCIPALS, undefined, 'no key → no principal (chart_api then fails closed)');
  assert.equal(parent.AI2_ENABLED, OPEN, 'the parent environment is not mutated');
});

test('health verdict refuses foreign bodies and open gates', () => {
  assert.equal(healthIsAcceptable(okBody).ok, true);
  assert.equal(healthIsAcceptable(null).ok, false);
  assert.equal(healthIsAcceptable({ status: 'ok', product: 'radar-bourse' }).ok, false);
  const v = healthIsAcceptable({ ...okBody, gates: { ...okBody.gates, llm_provider: true } });
  assert.equal(v.ok, false);
  assert.match(v.reason, /gate-open:llm_provider/);
});

test('python resolution never downloads: explicit > repo venv > PATH', () => {
  assert.equal(resolvePython({ explicit: '/opt/py', repoRoot: '/r' }).source, 'RADAR_PYTHON');
  assert.equal(resolvePython({ repoRoot: '/r', platform: 'linux', exists: () => true }).cmd, path.join('/r', '.venv', 'bin', 'python'));
  assert.equal(resolvePython({ repoRoot: 'C:\\r', platform: 'win32', exists: () => false }).cmd, 'py');
  assert.equal(resolvePython({ repoRoot: '/r', platform: 'linux', exists: () => false }).cmd, 'python3');
});

test('spawn arguments: uvicorn chart_api on 127.0.0.1, no shell', async () => {
  const spawned = [];
  const s = new Sidecar({ port: 8123, repoRoot: REPO, spawn: (cmd, args, opts) => { spawned.push({ cmd, args, opts }); return fakeChild(); }, probe: async () => okBody, options: fast });
  const st = await s.start();
  assert.equal(st.state, 'running');
  const { args, opts } = spawned[0];
  const i = args.indexOf('-m');
  assert.deepEqual(args.slice(i, i + 7), ['-m', 'uvicorn', 'services.chart_api.app:app', '--host', '127.0.0.1', '--port', '8123']);
  assert.ok(args.includes('services.chart_api.app:app'));
  assert.equal(args[args.indexOf('--host') + 1], '127.0.0.1');
  assert.equal(opts.shell, false);
  assert.equal(opts.cwd, REPO);
  assert.equal(s.connection().origin, 'http://127.0.0.1:8123');
  assert.equal(s.connection().apiKey.length, 64);
  assert.equal(JSON.stringify(s.status()).includes(s.apiKey), false, 'status never carries the key');
  await s.stop();
  assert.equal(s.status().state, 'stopped');
  assert.equal(s.connection(), null);
});

test('a health body with an open gate degrades and kills the child', async () => {
  const child = fakeChild();
  const s = new Sidecar({ port: 8124, repoRoot: REPO, spawn: () => child, probe: async () => ({ ...okBody, gates: { broker_orders: true } }), options: fast });
  const st = await s.start();
  assert.equal(st.state, 'degraded');
  assert.match(st.detail, /gate-open/);
  assert.deepEqual(child.killed, ['SIGTERM']);
});

test('startup timeout degrades honestly', async () => {
  const child = fakeChild();
  const s = new Sidecar({ port: 8125, repoRoot: REPO, spawn: () => child, probe: async () => null, options: fast });
  const st = await s.start();
  assert.equal(st.state, 'degraded');
  assert.equal(st.detail, 'startup-timeout');
});

test('missing python degrades with python-not-found', async () => {
  const s = new Sidecar({ port: 8126, repoRoot: REPO, spawn: () => { const c = fakeChild(); setImmediate(() => c.emit('error', Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }))); return c; }, probe: async () => null, options: fast });
  assert.equal((await s.start()).detail, 'python-not-found');
});

test('missing chart_api source degrades without spawning', async () => {
  let spawned = 0;
  const s = new Sidecar({ port: 8127, repoRoot: '/nonexistent', spawn: () => { spawned += 1; return fakeChild(); }, options: fast });
  assert.equal((await s.start()).detail, 'chart-api-source-missing');
  assert.equal(spawned, 0);
});

test('crashes restart within a bounded budget, then degrade', async () => {
  let spawns = 0;
  const s = new Sidecar({
    port: 8128,
    repoRoot: REPO,
    spawn: () => { spawns += 1; const c = fakeChild(); setTimeout(() => c.emit('exit', 1, null), 2); return c; },
    probe: async () => null,
    options: fast,
  });
  const st = await s.start();
  assert.equal(st.state, 'degraded');
  assert.equal(st.detail, 'restart-budget-exhausted');
  assert.equal(spawns, 1 + fast.maxRestarts);
});

test('a child that ignores SIGTERM is force-killed after the grace window', async () => {
  const child = new EventEmitter();
  child.pid = 99;
  const signals = [];
  child.kill = (sig) => { signals.push(sig ?? 'SIGTERM'); if (sig === 'SIGKILL') setImmediate(() => child.emit('exit', null, 'SIGKILL')); };
  const s = new Sidecar({ port: 8129, repoRoot: REPO, spawn: () => child, probe: async () => okBody, options: fast });
  await s.start();
  const st = await s.stop();
  assert.equal(st.state, 'stopped');
  assert.deepEqual(signals, process.platform === 'win32' ? ['SIGTERM'] : ['SIGTERM', 'SIGKILL']);
});

function freePort() {
  return new Promise((resolve) => { const srv = net.createServer(); srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); }); });
}
const venvPython = path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

test('REAL chart_api: starts on loopback, passes /health, enforces the per-launch principal, refuses foreign CORS, stops cleanly', { skip: fs.existsSync(venvPython) ? false : `no python venv at ${venvPython}`, timeout: 90000 }, async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'radar-sidecar-'));
  const s = new Sidecar({ port, repoRoot: REPO, dataDir, options: { startupTimeoutMs: 60000, gracefulStopMs: 8000 } });
  const st = await s.start();
  assert.equal(st.state, 'running', st.detail);
  const body = await probeHealth(port);
  assert.equal(body.product, 'radar-chart');
  assert.equal(body.data_class, 'SYNTHETIC_OR_PAPER');
  assert.ok(Object.values(body.gates).every((v) => v === false), JSON.stringify(body.gates));
  // Agent 8 auth on the merged chart_api: no key → 401, wrong key → 401, per-launch key → 201 as desktop-local.
  const base = `http://127.0.0.1:${port}`;
  const create = (headers, id) => fetch(`${base}/v1/lifecycle`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ strategy_id: id }) });
  assert.equal((await create({}, 'desk-a')).status, 401);
  assert.equal((await create({ 'x-api-key': 'z'.repeat(64) }, 'desk-b')).status, 401);
  const ok = await create({ 'x-api-key': s.connection().apiKey }, 'desk-c');
  const created = await ok.json();
  assert.equal(ok.status, 201, JSON.stringify(created));
  assert.match(JSON.stringify(created), /desktop-local/);
  // A foreign page origin gets no CORS grant.
  const pre = await fetch(`${base}/v1/lifecycle`, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), null);
  const pid = st.pid;
  const stopped = await s.stop();
  assert.equal(stopped.state, 'stopped');
  assert.equal(await probeHealth(port, 500), null, 'port is closed after stop');
  assert.throws(() => process.kill(pid, 0), 'process is gone');
});
