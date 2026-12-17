/**
 * Typed client for the RADAR CHART HTTP API (`/v1`, contract chart-api-v1.0.0)
 * and the AI Brain (`/v1/ai/*`), plus a data adapter that prefers the API and
 * falls back to the in-page synthetic feed when the API cannot be reached.
 *
 * Rules this module enforces (and its unit tests pin):
 *  - every request has a timeout (AbortController); a hung server never hangs the UI;
 *  - every /v1 response must carry `X-API-Version: 1`; anything else is refused
 *    as VERSION_MISMATCH / VERSION_HEADER_MISSING instead of being trusted;
 *  - every non-2xx body is normalised into one typed `ApiRefusal` whatever envelope
 *    the server used (the v1 refusal envelope, FastAPI `{"detail":{code,...}}`,
 *    pydantic validation lists, or a bare string);
 *  - "unreachable" (network error, timeout, gateway 502/504, ENGINE_UNAVAILABLE)
 *    is a different class (`ApiUnreachable`) from an honest refusal, because only
 *    the former may trigger the synthetic fallback;
 *  - nothing here can upgrade a trust label: API bars are SEEDED_FIXTURE /
 *    verified=false, so the chart keeps reading SYNTHETIC_OR_PAPER.
 */

export const API_VERSION = '1';
export const CONTRACT_PREFIX = 'chart-api-v1.';
export const DEFAULT_TIMEOUT_MS = 8000;

export const DataSource = Object.freeze({ API: 'api', SYNTHETIC: 'synthetic' });
export const SETTINGS_KEY = 'radar.wave2.data-settings';

export class ApiRefusal extends Error {
  constructor({ status = 0, code = 'UNKNOWN', message = '', detail = null, path = '', retryAfter = null } = {}) {
    super(message || code);
    this.name = 'ApiRefusal';
    this.kind = 'refusal';
    this.status = status;
    this.code = code; // closed v1 RefusalCode — what clients branch on
    this.detail = detail;
    // The AI Brain's finer reason (KILL_SWITCH_ENGAGED, BACKTEST_EVIDENCE_REQUIRED, …) when present.
    this.aiCode = detail && typeof detail === 'object' && typeof detail.ai_code === 'string' ? detail.ai_code : null;
    this.retryAfter = retryAfter; // seconds, from Retry-After on 429
    this.path = path;
  }

  /** The most specific code available, for display and fine-grained UI branching. */
  get reason() {
    return this.aiCode ?? this.code;
  }
}

export class ApiUnreachable extends Error {
  constructor({ code = 'NETWORK', message = '', path = '', cause = null } = {}) {
    super(message || code);
    this.name = 'ApiUnreachable';
    this.kind = 'unreachable';
    this.code = code;
    this.path = path;
    this.cause = cause;
  }
}

const STATUS_CODES = Object.freeze({ 400: 'INVALID_INPUT', 401: 'AUTH_INVALID', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 422: 'INVALID_INPUT', 500: 'SERVER_ERROR', 503: 'SERVICE_UNAVAILABLE' });

/** Turn any error body into `{code, message, detail}`. Pure; exported for tests. */
export function normalizeRefusal(status, body) {
  const fallbackCode = STATUS_CODES[status] ?? `HTTP_${status}`;
  if (body && typeof body === 'object') {
    if (body.error && typeof body.error === 'object') {
      return { code: String(body.error.code ?? fallbackCode), message: String(body.error.message ?? ''), detail: body.error.detail ?? null };
    }
    const d = body.detail;
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const { code, message, ...rest } = d;
      return { code: String(code ?? fallbackCode), message: String(message ?? ''), detail: Object.keys(rest).length ? rest : null };
    }
    if (Array.isArray(d)) {
      const first = d[0] ?? {};
      const where = Array.isArray(first.loc) ? first.loc.join('.') : '';
      return { code: 'INVALID_INPUT', message: `${where}: ${first.msg ?? 'invalid input'}`.trim(), detail: d };
    }
    if (typeof d === 'string') return { code: d === 'Not Found' ? 'NOT_FOUND' : fallbackCode, message: d, detail: null };
  }
  if (typeof body === 'string' && body) return { code: fallbackCode, message: body.slice(0, 300), detail: null };
  return { code: fallbackCode, message: '', detail: null };
}

function qs(query) {
  if (!query) return '';
  const parts = [];
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * @param {object} opts
 * @param {string} [opts.baseUrl]  e.g. "http://127.0.0.1:8000" or "" (same origin)
 * @param {Function} [opts.fetch]  injected for tests
 * @param {number} [opts.timeoutMs]
 * @param {string|null} [opts.apiKey]  sent as X-API-Key only on guarded routes ({auth:true}: quant/alert/AI mutations)
 */
export function createApiClient({ baseUrl = '', fetch: fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = DEFAULT_TIMEOUT_MS, apiKey: initialKey = null } = {}) {
  const base = String(baseUrl ?? '').replace(/\/+$/, '');
  // Held in this closure only: never put on the returned object, in stats, or in an error.
  let apiKey = typeof initialKey === 'string' && initialKey.trim() ? initialKey.trim() : null;
  const stats = { requests: 0, refusals: 0, unreachable: 0, lastVersion: null, lastContract: null };
  let routeCache = null;

  async function request(method, path, { query = null, body = undefined, timeout = timeoutMs, auth = false } = {}) {
    if (typeof fetchImpl !== 'function') throw new ApiUnreachable({ code: 'NO_FETCH', message: 'fetch is not available', path });
    const url = `${base}${path}${qs(query)}`;
    const headers = { Accept: 'application/json', 'X-API-Version': API_VERSION };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // Only guarded routes ({auth:true}) carry the key; reads never do.
    if (auth && apiKey) headers['X-API-Key'] = apiKey;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    stats.requests += 1;
    let response;
    try {
      const pending = fetchImpl(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller?.signal });
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller?.abort();
          reject(new ApiUnreachable({ code: 'TIMEOUT', message: `no answer from ${path} within ${timeout} ms`, path }));
        }, timeout);
      });
      response = await Promise.race([pending, timeoutPromise]);
    } catch (error) {
      stats.unreachable += 1;
      if (error instanceof ApiUnreachable) throw error;
      throw new ApiUnreachable({ code: error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK', message: error?.message ?? String(error), path, cause: error });
    } finally {
      if (timer) clearTimeout(timer);
    }

    const header = (name) => (typeof response.headers?.get === 'function' ? response.headers.get(name) : response.headers?.[name.toLowerCase()] ?? null);
    let payload = null;
    const text = typeof response.text === 'function' ? await response.text() : '';
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (path.startsWith('/v1')) {
      const version = header('X-API-Version');
      stats.lastVersion = version;
      stats.lastContract = header('X-Contract-Version');
      if (version === null || version === undefined) {
        // An error without our headers (gateway 502/504, a static host's 404) means
        // the RADAR API is not what answered: "unreachable", not a version problem.
        if (!response.ok) {
          stats.unreachable += 1;
          throw new ApiUnreachable({ code: response.status === 404 ? 'NO_API_AT_BASE_URL' : `HTTP_${response.status}`, message: `no RADAR API answered ${path} (HTTP ${response.status})`, path });
        }
        stats.refusals += 1;
        throw new ApiRefusal({ status: response.status, code: 'VERSION_HEADER_MISSING', message: `response from ${path} has no X-API-Version header (expected ${API_VERSION})`, path });
      }
      if (String(version).trim() !== API_VERSION) {
        stats.refusals += 1;
        throw new ApiRefusal({ status: response.status, code: 'VERSION_MISMATCH', message: `server speaks API version ${version}; this client speaks ${API_VERSION}`, path, detail: { server: version, client: API_VERSION } });
      }
    }

    if (!response.ok) {
      const { code, message, detail } = normalizeRefusal(response.status, payload);
      // ENGINE_UNAVAILABLE carrying an AI `ai_code` means "this capability is deliberately
      // off" (closed gate, kill switch): a refusal. Without it the compute worker is down.
      const capabilityOff = code === 'ENGINE_UNAVAILABLE' && detail && typeof detail === 'object' && detail.ai_code;
      if ((code === 'ENGINE_UNAVAILABLE' && !capabilityOff) || response.status === 502 || response.status === 504) {
        stats.unreachable += 1;
        throw new ApiUnreachable({ code, message, path });
      }
      stats.refusals += 1;
      throw new ApiRefusal({ status: response.status, code, message, detail, path, retryAfter: parseRetryAfter(header('Retry-After')) });
    }
    return payload;
  }

  const get = (path, query, opts) => request('GET', path, { ...opts, query });
  const post = (path, body, opts) => request('POST', path, { ...opts, body: body ?? {} });
  const authed = { auth: true };
  const enc = encodeURIComponent;
  const LONG = Math.max(timeoutMs, 30000);

  return {
    baseUrl: base,
    stats,
    request,
    /** Replace the API key (null/'' clears it). The key itself is never readable back. */
    setApiKey(key) { apiKey = typeof key === 'string' && key.trim() ? key.trim() : null; },
    hasApiKey: () => apiKey !== null,
    /** Which wave-2 backend surfaces this server publishes (from /openapi.json). */
    async features() {
      return detectFeatures(await this.routes());
    },
    /** Route discovery without 404 probes: the server's OpenAPI document (cached). */
    async routes() {
      if (!routeCache) {
        const doc = await request('GET', '/openapi.json', { timeout: Math.min(timeoutMs, 5000) });
        routeCache = new Set(Object.keys(doc?.paths ?? {}));
      }
      return routeCache;
    },
    // ---- chart data (/v1)
    meta: (opts) => get('/v1/meta', null, opts),
    instruments: (market) => get('/v1/instruments', { market }),
    instrument: (id) => get(`/v1/instruments/${enc(id)}`),
    search: (q, { market, limit } = {}) => get('/v1/search', { q, market, limit }),
    calendars: () => get('/v1/calendars'),
    calendar: (id) => get(`/v1/calendars/${enc(id)}`),
    calendarDays: (id, from, to) => get(`/v1/calendars/${enc(id)}/days`, { from, to }),
    bars: ({ instrument, timeframe = '1D', from, to, seed, startPrice } = {}) => get('/v1/bars', { instrument, timeframe, from, to, seed, start_price: startPrice }),
    constructions: () => get('/v1/constructions'),
    construct: (id, payload) => post(`/v1/constructions/${enc(id)}`, payload),
    // Agent 4 items 5–6; absent at ad17914 → typed NOT_FOUND refusal, callers degrade honestly.
    indicators: () => get('/v1/indicators'),
    indicator: (id, payload) => post(`/v1/indicators/${enc(id)}`, payload),
    indicatorSpec: (id) => get(`/v1/indicators/${enc(id)}`),
    timeframes: () => get('/v1/timeframes'),
    mtf: (payload) => post('/v1/mtf', payload),
    // ---- quant (Agent 4 services/quant): results are SYNTHETIC_OR_PAPER, never verified/live
    strategies: () => get('/v1/strategies'),
    backtest: (payload) => post('/v1/backtest', payload, { ...authed, timeout: LONG }),
    backtestResult: (runId) => get(`/v1/backtest/${enc(runId)}`),
    walkforward: (payload) => post('/v1/walkforward', payload, { ...authed, timeout: Math.max(timeoutMs, 60000) }),
    walkforwardResult: (runId) => get(`/v1/walkforward/${enc(runId)}`),
    alerts: {
      list: () => get('/v1/alerts'),
      get: (id) => get(`/v1/alerts/${enc(id)}`),
      create: (spec) => post('/v1/alerts', spec, authed),
      remove: (id) => request('DELETE', `/v1/alerts/${enc(id)}`, authed),
      evaluate: (payload = {}) => post('/v1/alerts/evaluate', payload, { ...authed, timeout: LONG }),
      inbox: (limit) => get('/v1/alerts/inbox', { limit }),
      acknowledge: (id) => post(`/v1/alerts/${enc(id)}/acknowledge`, {}, authed),
      disable: (id) => post(`/v1/alerts/${enc(id)}/disable`, {}, authed),
      audit: (alertId = null, limit = 200) => get('/v1/alerts/audit', alertId ? { alert_id: alertId, limit } : { limit }),
    },
    screener: (payload) => post('/v1/screener', payload, { timeout: LONG }),
    screenerFields: () => get('/v1/screener/fields'),
    screenerValidateColumns: (payload) => post('/v1/screener/columns/validate', payload),
    // ---- legacy research surface (not /v1; synthetic-only deterministic backtest engine BT-PRODUCT)
    strategyLabBacktest: (payload) => post('/api/v10/strategylab/backtest', payload, { timeout: Math.max(timeoutMs, 30000) }),
    // ---- AI brain (/v1/ai)
    ai: {
      contract: () => get('/v1/ai/contract'),
      gates: () => get('/v1/ai/gates'),
      capabilities: () => get('/v1/ai/capabilities'),
      analyze: (input) => post('/v1/ai/analyze', input, { timeout: Math.max(timeoutMs, 15000) }),
      orchestrate: (payload) => post('/v1/ai/orchestrate', payload, { ...authed, timeout: Math.max(timeoutMs, 30000) }),
      killSwitch: () => get('/v1/ai/kill-switch'),
      narrate: (payload) => post('/v1/ai/narrate', payload, authed),
      setKillSwitch: (payload) => post('/v1/ai/kill-switch', payload, authed),
      explain: (payload) => post('/v1/ai/explain', payload),
      why: (payload) => post('/v1/ai/why', payload),
      researchHook: () => get('/v1/ai/research/hook'),
      researchRun: (payload) => post('/v1/ai/research/run', payload, { ...authed, timeout: Math.max(timeoutMs, 60000) }),
      strategyDesign: (payload) => post('/v1/ai/strategy/design', payload, authed),
      strategyValidate: (source) => post('/v1/ai/strategy/validate', { source }),
      candidate: (cid) => get(`/v1/ai/strategy/candidates/${enc(cid)}`),
      candidateBacktest: (cid) => post(`/v1/ai/strategy/candidates/${enc(cid)}/backtest`, {}, authed),
      candidateReview: (cid) => post(`/v1/ai/strategy/candidates/${enc(cid)}/review`, {}, authed),
      candidateDecision: (cid, payload) => post(`/v1/ai/strategy/candidates/${enc(cid)}/decision`, payload, authed),
      memoryEpisodes: () => get('/v1/ai/memory/episodes'),
      addLesson: (payload) => post('/v1/ai/memory/lessons', payload, authed),
      curateLesson: (id, payload) => post(`/v1/ai/memory/lessons/${enc(id)}/curate`, payload, authed),
      predict: (payload) => post('/v1/ai/predictions', payload, authed),
      prediction: (pid) => get(`/v1/ai/predictions/${enc(pid)}`),
      maturePrediction: (pid, payload) => post(`/v1/ai/predictions/${enc(pid)}/mature`, payload, authed),
      calibration: () => get('/v1/ai/predictions/calibration'),
    },
  };
}

/**
 * Wave-2 backend surfaces, from the server's published paths. Pure; the panels
 * branch on this instead of probing routes with requests that can only 404.
 */
export function detectFeatures(routes) {
  const has = (p) => Boolean(routes?.has?.(p));
  return {
    indicators: has('/v1/indicators'),
    indicatorCompute: has('/v1/indicators/{indicator_id}'),
    strategies: has('/v1/strategies'),
    backtest: has('/v1/backtest'),
    walkforward: has('/v1/walkforward'),
    alerts: has('/v1/alerts'),
    alertsEvaluate: has('/v1/alerts/evaluate'),
    alertsInbox: has('/v1/alerts/inbox'),
    screener: has('/v1/screener'),
    screenerFields: has('/v1/screener/fields'),
    strategyLab: has('/api/v10/strategylab/backtest'),
  };
}

/** Auth refusals the UI explains with a pointer to the API-key setting. */
export const AUTH_CODES = Object.freeze(['AUTH_INVALID', 'AUTH_NOT_CONFIGURED', 'FORBIDDEN', 'ROLE_REQUIRED']);
export function isAuthRefusal(error) {
  return error?.kind === 'refusal' && (AUTH_CODES.includes(error.code) || error.status === 401 || error.status === 403);
}

/* ---------------------------------------------------------------- API key (session only) */

export const API_KEY_SESSION_KEY = 'radar.wave2.api-key';

/** The key lives in sessionStorage only (gone when the tab closes); never localStorage. */
export function loadApiKey(sessionStorage) {
  try {
    const v = sessionStorage?.getItem?.(API_KEY_SESSION_KEY);
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export function saveApiKey(sessionStorage, key) {
  try {
    if (typeof key === 'string' && key.trim()) sessionStorage?.setItem?.(API_KEY_SESSION_KEY, key.trim());
    else sessionStorage?.removeItem?.(API_KEY_SESSION_KEY);
  } catch { /* storage denied: key stays in memory for this page only */ }
}

/* ---------------------------------------------------------------- settings */

/**
 * Default is the in-page synthetic feed: the API is opt-in (settings, or
 * `?api=<base url>`), so a static deployment without an API never fires
 * requests that can only fail.
 */
export function defaultDataSettings() {
  return { source: DataSource.SYNTHETIC, baseUrl: '', timeoutMs: DEFAULT_TIMEOUT_MS };
}

/** Settings precedence: ?api= / ?source= query → stored → defaults. */
export function loadDataSettings(storage, search = '') {
  let stored = {};
  try {
    stored = JSON.parse(storage?.getItem?.(SETTINGS_KEY) ?? '{}') ?? {};
  } catch {
    stored = {};
  }
  const out = { ...defaultDataSettings(), ...stored };
  try {
    const params = new URLSearchParams(search);
    if (params.has('api')) {
      out.baseUrl = params.get('api');
      out.source = DataSource.API;
    }
    if (params.get('source') === DataSource.SYNTHETIC || params.get('source') === DataSource.API) out.source = params.get('source');
  } catch { /* no URLSearchParams: keep stored */ }
  if (out.source !== DataSource.API && out.source !== DataSource.SYNTHETIC) out.source = DataSource.SYNTHETIC;
  out.timeoutMs = Number.isFinite(Number(out.timeoutMs)) && Number(out.timeoutMs) > 0 ? Number(out.timeoutMs) : DEFAULT_TIMEOUT_MS;
  return out;
}

export function saveDataSettings(storage, settings) {
  try {
    storage?.setItem?.(SETTINGS_KEY, JSON.stringify({ source: settings.source, baseUrl: settings.baseUrl ?? '', timeoutMs: settings.timeoutMs }));
  } catch { /* storage full or denied: settings stay in memory */ }
}

/* ---------------------------------------------------------------- adapter */

const IR_SESSION_SECONDS = 12_600; // ~3.5 h; used only to size the request window

function timeframeSeconds(tf) {
  const m = /^(\d+)([smhDWM])$/.exec(String(tf));
  if (!m) return null;
  const n = Number(m[1]);
  return n * { s: 1, m: 60, h: 3600, D: 86400, W: 604800, M: 2592000 }[m[2]];
}

function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Request window [from, to] (dates) big enough for `limit` bars, inside the API's span limits. */
export function windowFor(timeframe, limit, nowMs) {
  const sec = timeframeSeconds(timeframe);
  const to = isoDate(nowMs);
  let days;
  if (sec === null) days = 30;
  else if (sec < 86400) {
    const perDay = Math.max(1, Math.floor(IR_SESSION_SECONDS / sec));
    days = Math.min(31, Math.ceil((limit / perDay) * 7 / 5) + 3);
  } else {
    days = Math.min(3660, Math.ceil((limit * sec) / 86400 * 7 / 5) + 10);
  }
  return { from: isoDate(nowMs - days * 86400000), to };
}

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * DEF-W3-006: Retry-After → whole seconds ≥ 1, or null when the header is
 * absent/blank/garbage (so a 401/403/422 never claims "retry after 0 s").
 * Accepts delta-seconds ("2", "1.2" → 2) and an HTTP-date (relative to `now`).
 * `Number(null) === 0` was the old bug: a missing header read as 0 seconds.
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  let seconds;
  if (/^\d+(\.\d+)?$/.test(text)) seconds = Number(text);
  else {
    const at = Date.parse(text);
    if (!Number.isFinite(at)) return null;
    seconds = (at - now) / 1000;
  }
  if (!Number.isFinite(seconds)) return null;
  return Math.max(1, Math.ceil(seconds));
}

/** Whole seconds to show in a "retry after" hint, or null when there is nothing honest to say. */
export function retryAfterSeconds(error) {
  const ra = error?.retryAfter;
  return typeof ra === 'number' && Number.isFinite(ra) ? Math.max(1, Math.ceil(ra)) : null;
}

/** Persian message for a refusal/unreachable error (UI text). */
export function describeApiError(error) {
  if (!error) return '';
  if (error.kind === 'unreachable') return `API در دسترس نیست (${error.code})`;
  if (error.kind === 'refusal') {
    const why = error.aiCode ? `${error.code}/${error.aiCode}` : error.code;
    const secs = retryAfterSeconds(error);
    const wait = secs !== null ? ` (تلاش دوباره پس از ${secs} ثانیه)` : '';
    const keyHint = isAuthRefusal(error) ? ' — کلید API (نقش author) را در «تنظیمات» وارد کنید' : '';
    return `API درخواست را رد کرد: ${why}${error.message ? ` — ${error.message}` : ''}${wait}${keyHint}`;
  }
  return String(error.message ?? error);
}

/**
 * Data adapter for mountApp. Same contract as SyntheticFeedAdapter.
 * `status` says where the last series came from, for the status bar:
 *   source: 'api' | 'synthetic-fallback' | 'synthetic-selected' | 'local-symbol'
 */
export class ApiFeedAdapter {
  constructor({ client, fallback, settings = defaultDataSettings(), onStatus = null, now = () => Date.now() }) {
    if (!fallback) throw new Error('ApiFeedAdapter needs a fallback adapter');
    this.client = client;
    this.fallback = fallback;
    this.settings = settings;
    this.onStatus = onStatus;
    this.now = now;
    this.sourceKind = 'api';
    this.instruments = null; // [{id: symbol, apiId, name, market}] after prefetch
    this.apiDown = false; // set by a failed handshake; series then come from the fallback until the next prefetch
    this.status = { mode: settings.source, source: settings.source === DataSource.SYNTHETIC ? 'synthetic-selected' : 'pending', reason: '', apiVersion: null, contractVersion: null, at: 0 };
  }

  get mode() {
    return this.settings.source;
  }

  setStatus(patch) {
    this.status = { ...this.status, ...patch, mode: this.settings.source, at: this.now() };
    try {
      this.onStatus?.(this.status);
    } catch { /* a broken listener must not break data loading */ }
  }

  /** Handshake: /v1/meta + /v1/instruments. Never throws; records the outcome. */
  async prefetch({ timeoutMs = 2500 } = {}) {
    if (this.mode !== DataSource.API || !this.client) {
      this.setStatus({ source: 'synthetic-selected', reason: '' });
      return false;
    }
    try {
      const meta = await this.client.meta({ timeout: timeoutMs });
      const list = await this.client.request('GET', '/v1/instruments', { timeout: timeoutMs });
      this.apiDown = false;
      this.instruments = (list?.instruments ?? []).map((i) => ({ id: i.symbol, apiId: i.id, name: i.nameFa ?? i.nameEn ?? i.symbol, market: i.market, trust: i.trust }));
      this.setStatus({ source: 'api', reason: '', apiVersion: meta?.api_version ?? null, contractVersion: meta?.contract_version ?? null, dataClass: meta?.data_class ?? null, gates: meta?.gates ?? null });
      return true;
    } catch (error) {
      this.instruments = null;
      this.apiDown = true;
      this.setStatus({ source: 'synthetic-fallback', reason: describeApiError(error), code: error?.code ?? null });
      return false;
    }
  }

  listSymbols() {
    const local = this.fallback.listSymbols?.() ?? [];
    if (!this.instruments || this.mode !== DataSource.API) return local;
    const seen = new Set(this.instruments.map((i) => i.id));
    return [...this.instruments, ...local.filter((s) => !seen.has(s.id))];
  }

  apiIdFor(symbol) {
    return this.instruments?.find((i) => i.id === symbol || i.apiId === symbol)?.apiId ?? symbol;
  }

  async fallbackSeries(request, source, reason) {
    const series = await this.fallback.getSeries(request);
    this.setStatus({ source, reason });
    return { ...series, dataSource: source, note: `${series.note ?? 'synthetic'} — ${source === 'local-symbol' ? 'local demo symbol' : 'API unreachable, in-page synthetic feed'}` };
  }

  async getSeries(request = {}) {
    const { symbol, timeframe = '1D', limit = 1000 } = request;
    if (this.mode !== DataSource.API || !this.client) return this.fallbackSeries(request, 'synthetic-selected', '');
    if (this.apiDown) return this.fallbackSeries(request, 'synthetic-fallback', this.status.reason || 'API handshake failed');
    if (this.instruments && !this.instruments.some((i) => i.id === symbol || i.apiId === symbol)) {
      // Not in the API's instrument master: a local demo symbol. No request that can only 404.
      return this.fallbackSeries(request, 'local-symbol', `${symbol}: not in the API instrument master`);
    }
    const { from, to } = windowFor(timeframe, limit, this.now());
    let result;
    try {
      result = await this.client.bars({ instrument: this.apiIdFor(symbol), timeframe, from, to, seed: hash(symbol) % 100000 });
    } catch (error) {
      if (error?.kind === 'unreachable') return this.fallbackSeries(request, 'synthetic-fallback', describeApiError(error));
      if (error?.kind === 'refusal' && error.code === 'UNKNOWN_INSTRUMENT') return this.fallbackSeries(request, 'local-symbol', `${symbol}: ${error.code}`);
      const refused = new Error(describeApiError(error));
      refused.code = error?.code;
      refused.refusal = error;
      throw refused;
    }
    // DEF-W4-004: a request that started in API mode can resolve after the user switched the
    // source to the synthetic feed. Its API bars (and an 'api' status) must not overwrite the
    // newly selected source: answer it from the source in force now.
    if (this.mode !== DataSource.API) return this.fallbackSeries(request, 'synthetic-selected', '');
    const bars = (result?.bars ?? []).slice(-limit).map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume ?? 0 }));
    const label = result?.label ?? {};
    this.setStatus({ source: 'api', reason: '', apiVersion: this.client.stats.lastVersion, contractVersion: this.client.stats.lastContract });
    return {
      symbol,
      timeframe,
      bars,
      // The API labels its bars SEEDED_FIXTURE / verified=false; pass that through untouched.
      provenance: label.provenance ?? 'SEEDED_FIXTURE',
      verified: label.verified === true && label.provenance === 'VERIFIED_PROVIDER',
      providerId: null,
      note: `chart-api v${API_VERSION} ${result?.instrument_id ?? ''}: ${label.note ?? 'synthetic'}`,
      apiInstrumentId: result?.instrument_id ?? null,
      dataSource: 'api',
    };
  }
}

/** Persian status-bar text for an adapter status. */
export function dataSourceLabel(status) {
  switch (status?.source) {
    case 'api': return 'منبع داده: API نسخه ۱ (ساختگی/کاغذی)';
    case 'local-symbol': return 'منبع داده: فید ساختگی درون‌صفحه (نماد نمایشی محلی)';
    case 'synthetic-fallback': return `API در دسترس نیست — فید ساختگی درون‌صفحه${status.reason ? ` (${status.reason})` : ''}`;
    case 'synthetic-selected': return 'منبع داده: فید ساختگی درون‌صفحه (انتخاب در تنظیمات)';
    default: return 'منبع داده: در حال اتصال…';
  }
}
