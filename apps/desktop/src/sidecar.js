'use strict';
/**
 * Optional local chart_api sidecar.
 *
 * Reused from upstream/shekar-saham/electron/backend_service.js (bounded
 * start-up with a loopback health poll, bounded crash restarts with backoff,
 * graceful stop then forced kill) and adapted to this product:
 *   - it runs `services.chart_api.app:app` (the independent chart service), not
 *     the website backend, and probes `/health`;
 *   - it is a class with injected spawn/probe/clock so every path is tested;
 *   - the six governance gates are FORCED to "0" in the child environment
 *     (upstream only defaulted two of them), and a health body that reports
 *     any gate open is treated as a failed start;
 *   - it binds 127.0.0.1 only and makes no other network call.
 */
const { spawn: nodeSpawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const LOCAL_HOST = '127.0.0.1';
const GATES = Object.freeze([
  'AI2_ENABLED',
  'SCHEDULER_ENABLED',
  'LIVE_MARKET_DATA_ENABLED',
  'BROKER_ORDERS_ENABLED',
  'EXTERNAL_NOTIFICATIONS_ENABLED',
  'LLM_PROVIDER_ENABLED',
]);
const DEFAULTS = Object.freeze({
  startupTimeoutMs: 30000,
  healthIntervalMs: 250,
  maxRestarts: 3,
  restartBackoffMs: 2000,
  gracefulStopMs: 5000,
});

/** GET http://127.0.0.1:<port>/health → parsed JSON or null. */
function probeHealth(port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const req = http.request({ host: LOCAL_HOST, port, path: '/health', method: 'GET', timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null);
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end();
  });
}

/** A health body is acceptable only if it is ours and every gate is closed. */
function healthIsAcceptable(body) {
  if (!body || body.status !== 'ok' || body.product !== 'radar-chart') return { ok: false, reason: 'health-body-unrecognised' };
  const gates = body.gates ?? {};
  const open = Object.entries(gates).filter(([, v]) => v === true || v === 1 || String(v).toLowerCase() === 'true' || String(v) === '1');
  if (open.length) return { ok: false, reason: `gate-open:${open.map(([k]) => k).join(',')}` };
  return { ok: true, reason: 'health-ok' };
}

/** The one principal the desktop sidecar knows: the local shell, per launch. */
const DESKTOP_PRINCIPAL_ID = 'desktop-local';
// Least privilege, same as chart_api's legacy single-key roles: author +
// operator. Never reviewer/approver: one local key must not be able to both
// author and approve a strategy (Agent 8 separation of duties).
const DESKTOP_PRINCIPAL_ROLES = Object.freeze(['author', 'operator']);

function desktopPrincipals(apiKey) {
  return JSON.stringify([{ id: DESKTOP_PRINCIPAL_ID, roles: [...DESKTOP_PRINCIPAL_ROLES], kind: 'machine', key: apiKey }]);
}

/** Child environment: inherited env with gates forced closed and loopback binding. */
function sidecarEnv(baseEnv, { port, dataDir, apiKey = null }) {
  const env = { ...baseEnv };
  for (const gate of GATES) env[gate] = '0';
  // The page never calls the sidecar directly (the shell proxies app://radar/v1/…).
  // chart_api only accepts explicit http(s) origins (app:// is a startup error),
  // so the allowlist is pinned to the sidecar's own loopback origin: no other
  // browser origin (e.g. a dev server on localhost:5173) may call it cross-origin.
  env.CHART_CORS_ORIGINS = `http://${LOCAL_HOST}:${port}`;
  // Auth (Agent 8): a single per-launch machine principal; inherited keys and
  // principal files are dropped so nothing outside this launch can authenticate.
  for (const k of ['CHART_API_KEYS', 'CHART_API_KEY', 'CHART_API_PRINCIPALS', 'CHART_API_PRINCIPALS_FILE']) delete env[k];
  if (apiKey) env.CHART_API_PRINCIPALS = desktopPrincipals(apiKey);
  env.HOST = LOCAL_HOST;
  env.PORT = String(port);
  env.PYTHONUNBUFFERED = '1';
  if (dataDir) env.RADAR_DATA_DIR = dataDir;
  return env;
}

/** Python resolution: explicit > repo .venv > system launcher. Nothing is downloaded. */
function resolvePython({ explicit, repoRoot, platform = process.platform, exists = fs.existsSync }) {
  if (explicit) return { cmd: explicit, args: [], source: 'RADAR_PYTHON' };
  const venv = platform === 'win32' ? path.join(repoRoot, '.venv', 'Scripts', 'python.exe') : path.join(repoRoot, '.venv', 'bin', 'python');
  if (exists(venv)) return { cmd: venv, args: [], source: 'repo-venv' };
  return platform === 'win32' ? { cmd: 'py', args: ['-3'], source: 'py-launcher' } : { cmd: 'python3', args: [], source: 'path' };
}

class Sidecar {
  constructor({ port, repoRoot, dataDir = null, python = null, env = process.env, spawn = nodeSpawn, probe = probeHealth, now = Date.now, timers = { setTimeout, clearTimeout, setInterval, clearInterval }, options = {}, log = () => {} }) {
    this.port = port;
    this.repoRoot = repoRoot;
    this.dataDir = dataDir;
    this.python = python;
    this.baseEnv = env;
    this.spawn = spawn;
    this.probe = probe;
    this.now = now;
    this.timers = timers;
    this.opts = { ...DEFAULTS, ...options };
    this.log = log;
    this.child = null;
    this.state = 'stopped';
    this.detail = '';
    this.restarts = 0;
    this.intentionalStop = false;
    this.poll = null;
    this.listeners = new Set();
    this.waiters = [];
    // Minted once per launch, never logged, never part of status().
    this.apiKey = randomBytes(32).toString('hex');
  }

  /** Origin + per-launch key for the main-process proxy only; null unless running. */
  connection() {
    return this.state === 'running' ? { origin: this.origin, apiKey: this.apiKey } : null;
  }

  get origin() {
    return `http://${LOCAL_HOST}:${this.port}`;
  }

  status() {
    return { state: this.state, detail: this.detail, restarts: this.restarts, pid: this.child?.pid ?? null, origin: this.origin };
  }

  onStatus(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _set(state, detail = '') {
    this.state = state;
    this.detail = detail;
    for (const fn of this.listeners) {
      try { fn(this.status()); } catch { /* listener errors never break supervision */ }
    }
    if (state === 'running' || state === 'degraded' || state === 'stopped') {
      const waiters = this.waiters.splice(0);
      for (const w of waiters) w(this.status());
    }
  }

  /** Start; resolves with the status once running or degraded. Idempotent. */
  start() {
    if (this.state === 'running') return Promise.resolve(this.status());
    const done = new Promise((resolve) => this.waiters.push(resolve));
    if (this.state !== 'starting') {
      this.intentionalStop = false;
      this.restarts = 0;
      this._spawnOnce();
    }
    return done;
  }

  _spawnOnce() {
    const appFile = path.join(this.repoRoot, 'services', 'chart_api', 'app.py');
    if (!fs.existsSync(appFile)) {
      this._set('degraded', 'chart-api-source-missing');
      return;
    }
    const py = resolvePython({ explicit: this.python, repoRoot: this.repoRoot });
    const args = [...py.args, '-m', 'uvicorn', 'services.chart_api.app:app', '--host', LOCAL_HOST, '--port', String(this.port), '--no-access-log'];
    this._set('starting', `spawn:${py.source}`);
    let child;
    try {
      child = this.spawn(py.cmd, args, {
        cwd: this.repoRoot,
        env: sidecarEnv(this.baseEnv, { port: this.port, dataDir: this.dataDir, apiKey: this.apiKey }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      });
    } catch (err) {
      this._set('degraded', `spawn-failed:${err.message}`);
      return;
    }
    this.child = child;
    const startedAt = this.now();
    child.stdout?.on?.('data', (d) => this.log('[chart_api]', String(d).trimEnd()));
    child.stderr?.on?.('data', (d) => this.log('[chart_api]', String(d).trimEnd()));
    child.on('error', (err) => {
      this._clearPoll();
      if (this.child === child) this.child = null;
      this._set('degraded', err.code === 'ENOENT' ? 'python-not-found' : `spawn-error:${err.message}`);
    });
    child.on('exit', (code, signal) => {
      this._clearPoll();
      if (this.child === child) this.child = null;
      if (this.intentionalStop) {
        this._set('stopped', 'intentional-stop');
        return;
      }
      if (this.state === 'degraded') return; // a refused start already ended it
      if (this.restarts < this.opts.maxRestarts) {
        this.restarts += 1;
        this._set('starting', `restart:${this.restarts}:exit=${code ?? signal}`);
        this.timers.setTimeout(() => { if (!this.intentionalStop) this._spawnOnce(); }, this.opts.restartBackoffMs * this.restarts);
      } else {
        this._set('degraded', 'restart-budget-exhausted');
      }
    });

    let inFlight = false;
    this.poll = this.timers.setInterval(async () => {
      if (inFlight || this.child !== child) return;
      inFlight = true;
      try {
        const body = await this.probe(this.port);
        if (this.child !== child || this.state !== 'starting') return;
        if (body) {
          const verdict = healthIsAcceptable(body);
          this._clearPoll();
          if (verdict.ok) {
            this._set('running', verdict.reason);
          } else {
            this._set('degraded', verdict.reason);
            this._kill(child);
          }
          return;
        }
        if (this.now() - startedAt > this.opts.startupTimeoutMs) {
          this._clearPoll();
          this._set('degraded', 'startup-timeout');
          this._kill(child);
        }
      } finally {
        inFlight = false;
      }
    }, this.opts.healthIntervalMs);
  }

  _clearPoll() {
    if (this.poll) {
      this.timers.clearInterval(this.poll);
      this.poll = null;
    }
  }

  _kill(child) {
    try { child.kill(); } catch { /* already gone */ }
  }

  /** Graceful stop, then forced kill after gracefulStopMs. Always resolves. */
  stop() {
    this.intentionalStop = true;
    this._clearPoll();
    const child = this.child;
    if (!child) {
      if (this.state !== 'degraded') this._set('stopped', 'not-running');
      return Promise.resolve(this.status());
    }
    this._set('stopping', 'graceful');
    return new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        this.timers.clearTimeout(force);
        this.child = null;
        this.state = 'stopped';
        this.detail = 'intentional-stop';
        resolve(this.status());
      };
      child.once('exit', finish);
      const force = this.timers.setTimeout(() => {
        try {
          if (process.platform === 'win32') {
            this.spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false });
          } else {
            child.kill('SIGKILL');
          }
        } catch { /* gone */ }
        this.timers.setTimeout(finish, 500);
      }, this.opts.gracefulStopMs);
      this._kill(child);
    });
  }

  async restart() {
    await this.stop();
    return this.start();
  }
}

module.exports = { Sidecar, GATES, LOCAL_HOST, DEFAULTS, probeHealth, healthIsAcceptable, sidecarEnv, resolvePython };
