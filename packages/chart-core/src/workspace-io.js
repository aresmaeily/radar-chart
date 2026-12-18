/**
 * D13 — workspace FILE import/export.
 *
 * `workspace.js` owns the in-memory workspace model; this module owns the file
 * that carries one between machines:
 *
 *   {
 *     "$schema": "urn:radar-chart:workspace-file:v3",
 *     "kind": "radar-chart/workspace",
 *     "version": 3,                     // file format version == payload schemaVersion
 *     "app_version": "0.2.0",
 *     "created_at": "2026-12-17T00:00:00.000Z",
 *     "checksum": "sha256:<64 hex>",    // over canonical JSON of the payload keys
 *     "schemaVersion": 3, "title": …, "layout": …, "sync": …, "charts": …,
 *     "activeChartId": …, "drawingsBySymbol": …, "prefs": …, "updatedAt": …
 *   }
 *
 * The payload keys sit next to the envelope keys (flat), so a pre-D13 export —
 * the bare v3 document — is the same file without its envelope.
 *
 * Import is a pure function: text/bytes in, a fresh validated current-schema
 * workspace out, or a typed `WorkspaceFileError` with a Persian message. It never
 * mutates its input and never touches app state, which is what lets the app
 * apply the result atomically (validate everything first, then swap).
 *
 * Policies (documented in docs/product/USER_GUIDE.fa.md):
 *   - size: at most WORKSPACE_FILE_MAX_BYTES (UTF-8 bytes), checked before parsing;
 *   - types: strict — no coercion ("3" is not 3, "true" is not true);
 *   - unknown keys: REJECTED in a current-version (v3) file, envelope or payload,
 *     at every level (charts, sync, prefs, indicators, drawings, styles, points);
 *     v1/v2 files are projected onto their known fields by the migration chain and
 *     the dropped paths are reported in `result.dropped`;
 *   - versions: v1 → v2 → v3, one explicit step per version (MIGRATIONS); a file
 *     newer than WORKSPACE_FILE_VERSION is refused, never guessed;
 *   - integrity: an enveloped file must carry a matching sha256 checksum; a bare
 *     (pre-D13) document has none and is reported as `signed: false`.
 */

import { DRAWING_TYPES, DRAWINGS_EXPORT_KIND, DrawingStore, MAX_IMPORT_DRAWINGS } from './drawings.js';
import { INDICATOR_CATALOG } from './indicators.js';
import { parseTimeframe } from './timeframe.js';
import { LAYOUTS, LINK_GROUPS, SCHEMA_VERSION } from './workspace.js';

export const WORKSPACE_FILE_VERSION = SCHEMA_VERSION; // 3
export const WORKSPACE_FILE_SCHEMA = `urn:radar-chart:workspace-file:v${WORKSPACE_FILE_VERSION}`;
export const WORKSPACE_FILE_KIND = 'radar-chart/workspace';
export const WORKSPACE_FILE_MAX_BYTES = 8 * 1048576;
export const WORKSPACE_FILE_ENVELOPE_KEYS = Object.freeze(['$schema', 'kind', 'version', 'app_version', 'created_at', 'checksum']);

export const WORKSPACE_BOUNDS = Object.freeze({
  titleMax: 120,
  idMax: 64,
  symbolMax: 64,
  timeframeMax: 16,
  indicatorsPerChart: 16,
  indicatorParamMax: 1000,
  constructionParamsMax: 16,
  monitorMax: 15,
  symbolsInLibrary: 256,
  drawingsPerSymbol: MAX_IMPORT_DRAWINGS,
  drawingsTotal: 20000,
  drawingTextMax: 2000,
  styleWidthMin: 0.1,
  styleWidthMax: 50,
  coordinateAbsMax: 1e15,
});

const CHART_KEYS = Object.freeze([
  'id', 'symbol', 'timeframe', 'chartType', 'construction', 'constructionParams', 'indicators', 'logScale', 'showVolume',
  'gridVisible', 'timezone', 'drawings', 'detached', 'monitor', 'linkSymbol', 'linkTimeframe',
]);
const SYNC_KEYS = Object.freeze(['crosshair', 'timeRange', 'symbol', 'timeframe', 'indicators']);
const PREF_ENUMS = Object.freeze({ theme: ['dark', 'light'], locale: ['fa', 'en'], digits: ['fa', 'latin'], calendar: ['jalali', 'gregorian'] });
const WORKSPACE_KEYS = Object.freeze(['schemaVersion', 'title', 'layout', 'sync', 'charts', 'activeChartId', 'drawingsBySymbol', 'prefs', 'updatedAt', 'screener']);
const DRAWING_KEYS = Object.freeze(['id', 'type', 'points', 'style', 'text', 'locked', 'hidden', 'groupId', 'createdAt']);
const STYLE_KEYS = Object.freeze(['color', 'width', 'dash', 'fillOpacity']);
const DASHES = Object.freeze(['solid', 'dashed', 'dotted']);
const INTEGER_PARAMS = new Set(['period', 'fast', 'slow', 'signal', 'smooth']);
const ID_RE = /^[A-Za-z0-9_.:\-]+$/;
const CHART_TYPE_RE = /^[a-z][a-z0-9-]{0,39}$/;
const TIMEZONE_RE = /^[A-Za-z0-9_+\-/]{1,64}$/;
const COLOR_RE = /^[#a-zA-Z0-9(),.%\s]{1,32}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const SEMVERISH_RE = /^[0-9A-Za-z.+\-]{1,40}$/;
const CHECKSUM_RE = /^sha256:[0-9a-f]{64}$/;

// ---------------------------------------------------------------------------
// Errors

const MESSAGES = {
  TOO_LARGE: ({ bytes, max }) => [`حجم فایل (${mb(bytes)} مگابایت) از سقف ${mb(max)} مگابایت بیشتر است`, `file is ${mb(bytes)} MB; the limit is ${mb(max)} MB`],
  EMPTY: () => ['فایل خالی است', 'file is empty'],
  NOT_TEXT: () => ['فایل متنی UTF-8 نیست (فایل باینری یا خراب)', 'file is not UTF-8 text (binary or corrupted)'],
  TRUNCATED: () => ['فایل ناقص است؛ به نظر می‌رسد بریده شده باشد', 'file is truncated'],
  INVALID_JSON: ({ detail }) => [`فایل JSON معتبر نیست (${detail})`, `file is not valid JSON (${detail})`],
  WRONG_TYPE: ({ detail }) => [`این فایل، فایل میزکار رادار چارت نیست: ${detail}`, `not a RADAR CHART workspace file: ${detail}`],
  UNSUPPORTED_VERSION: ({ version }) => [
    `نسخهٔ فایل میزکار (${version}) پشتیبانی نمی‌شود؛ نسخه‌های ۱ تا ${WORKSPACE_FILE_VERSION} قابل ورودند`,
    `workspace file version ${version} is not supported (1..${WORKSPACE_FILE_VERSION})`,
  ],
  CHECKSUM_MISSING: () => ['فایل چک‌سام ندارد؛ فایل کامل نیست یا دست‌کاری شده است', 'file has no checksum'],
  CHECKSUM_MISMATCH: () => ['چک‌سام فایل مطابقت ندارد؛ فایل خراب یا دست‌کاری شده است', 'checksum mismatch: file is corrupted or was edited'],
  UNKNOWN_KEY: ({ path }) => [`کلید ناشناخته «${path}»`, `unknown key "${path}"`],
  MISSING_KEY: ({ path }) => [`کلید الزامی «${path}» وجود ندارد`, `missing required key "${path}"`],
  INVALID_TYPE: ({ path, expected }) => [`نوع مقدار «${path}» نادرست است (${expected.fa} لازم است)`, `"${path}" must be ${expected.en}`],
  OUT_OF_BOUNDS: ({ path, detail }) => [`مقدار «${path}» خارج از محدودهٔ مجاز است (${detail})`, `"${path}" is out of bounds (${detail})`],
  INVALID_VALUE: ({ path, detail }) => [`مقدار «${path}» مجاز نیست${detail ? ` (${detail})` : ''}`, `"${path}" is not allowed${detail ? ` (${detail})` : ''}`],
};

function mb(bytes) {
  return (Math.round((bytes / 1048576) * 10) / 10).toString();
}

export class WorkspaceFileError extends Error {
  constructor(code, info = {}) {
    const [fa, en] = (MESSAGES[code] ?? (() => [code, code]))(info);
    super(fa);
    this.name = 'WorkspaceFileError';
    this.code = code;
    this.path = info.path ?? null;
    this.messageFa = fa;
    this.messageEn = en;
  }
}

const T = {
  object: { fa: 'شیء', en: 'an object' },
  array: { fa: 'آرایه', en: 'an array' },
  string: { fa: 'رشته', en: 'a string' },
  boolean: { fa: 'بولی (true/false)', en: 'a boolean' },
  number: { fa: 'عدد', en: 'a finite number' },
  integer: { fa: 'عدد صحیح', en: 'an integer' },
  stringOrNull: { fa: 'رشته یا null', en: 'a string or null' },
};

// ---------------------------------------------------------------------------
// SHA-256 (pure, synchronous, deterministic — no crypto API dependency so the
// same code runs in node tests, the browser and file:// builds).

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function utf8Bytes(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
  return Uint8Array.from(Buffer.from(text, 'utf8')); // eslint-disable-line no-undef
}

export function sha256Hex(input) {
  const bytes = typeof input === 'string' ? utf8Bytes(input) : input;
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

/** JSON with object keys sorted at every depth; arrays keep their order. */
export function canonicalJSON(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(',')}}`;
}

export function payloadOf(doc) {
  return Object.fromEntries(Object.entries(doc).filter(([k]) => !WORKSPACE_FILE_ENVELOPE_KEYS.includes(k)));
}

export function workspaceChecksum(payload) {
  return `sha256:${sha256Hex(canonicalJSON(payload))}`;
}

// ---------------------------------------------------------------------------
// Strict validation of a current-schema (v3) workspace payload.

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function need(cond, code, info) {
  if (!cond) throw new WorkspaceFileError(code, info);
}

function obj(v, path) {
  need(isPlainObject(v), 'INVALID_TYPE', { path, expected: T.object });
  return v;
}

function keys(v, path, allowed, required = []) {
  for (const k of Object.keys(v)) need(allowed.includes(k), 'UNKNOWN_KEY', { path: path ? `${path}.${k}` : k });
  for (const k of required) need(k in v, 'MISSING_KEY', { path: path ? `${path}.${k}` : k });
}

function str(v, path, { max, min = 1, re = null } = {}) {
  need(typeof v === 'string', 'INVALID_TYPE', { path, expected: T.string });
  need(v.length >= min && v.length <= max, 'OUT_OF_BOUNDS', { path, detail: `طول ${min} تا ${max}` });
  if (re) need(re.test(v), 'INVALID_VALUE', { path });
  return v;
}

function bool(v, path) {
  need(typeof v === 'boolean', 'INVALID_TYPE', { path, expected: T.boolean });
  return v;
}

function num(v, path, { min = -Infinity, max = Infinity, integer = false } = {}) {
  need(typeof v === 'number' && Number.isFinite(v), 'INVALID_TYPE', { path, expected: T.number });
  if (integer) need(Number.isInteger(v), 'INVALID_TYPE', { path, expected: T.integer });
  need(v >= min && v <= max, 'OUT_OF_BOUNDS', { path, detail: `${min} تا ${max}` });
  return v;
}

function oneOf(v, path, allowed) {
  need(typeof v === 'string', 'INVALID_TYPE', { path, expected: T.string });
  need(allowed.includes(v), 'INVALID_VALUE', { path, detail: allowed.join('، ') });
  return v;
}

function isoDate(v, path) {
  str(v, path, { max: 40 });
  need(!Number.isNaN(Date.parse(v)), 'INVALID_VALUE', { path, detail: 'تاریخ ISO-8601' });
  return v;
}

function arr(v, path, max) {
  need(Array.isArray(v), 'INVALID_TYPE', { path, expected: T.array });
  need(v.length <= max, 'OUT_OF_BOUNDS', { path, detail: `حداکثر ${max} عضو` });
  return v;
}

function validateIndicator(ind, path) {
  obj(ind, path);
  keys(ind, path, ['id', 'params'], ['id']);
  const meta = INDICATOR_CATALOG.find((m) => m.id === ind.id);
  need(typeof ind.id === 'string', 'INVALID_TYPE', { path: `${path}.id`, expected: T.string });
  need(Boolean(meta), 'INVALID_VALUE', { path: `${path}.id`, detail: 'اندیکاتور ناشناخته' });
  const params = ind.params === undefined ? {} : obj(ind.params, `${path}.params`);
  keys(params, `${path}.params`, Object.keys(meta.params));
  const out = {};
  for (const [k, def] of Object.entries(meta.params)) {
    const v = k in params ? params[k] : def;
    const integer = INTEGER_PARAMS.has(k);
    num(v, `${path}.params.${k}`, { min: integer ? 1 : Number.MIN_VALUE, max: WORKSPACE_BOUNDS.indicatorParamMax, integer });
    out[k] = v;
  }
  return { id: ind.id, params: out };
}

function validatePoint(p, path) {
  obj(p, path);
  keys(p, path, ['time', 'price'], ['time', 'price']);
  const lim = WORKSPACE_BOUNDS.coordinateAbsMax;
  return { time: num(p.time, `${path}.time`, { min: -lim, max: lim }), price: num(p.price, `${path}.price`, { min: -lim, max: lim }) };
}

function validateDrawing(d, path) {
  obj(d, path);
  keys(d, path, DRAWING_KEYS, ['id', 'type', 'points']);
  const out = {
    id: str(d.id, `${path}.id`, { max: WORKSPACE_BOUNDS.idMax, re: ID_RE }),
    type: oneOf(d.type, `${path}.type`, DRAWING_TYPES),
    points: arr(d.points, `${path}.points`, 5000).map((p, i) => validatePoint(p, `${path}.points[${i}]`)),
  };
  const style = d.style === undefined ? {} : obj(d.style, `${path}.style`);
  keys(style, `${path}.style`, STYLE_KEYS);
  out.style = {
    color: style.color === undefined ? '#2f81f7' : str(style.color, `${path}.style.color`, { max: 32, re: COLOR_RE }),
    width: style.width === undefined ? 1.5 : num(style.width, `${path}.style.width`, { min: WORKSPACE_BOUNDS.styleWidthMin, max: WORKSPACE_BOUNDS.styleWidthMax }),
    dash: style.dash === undefined ? 'solid' : oneOf(style.dash, `${path}.style.dash`, DASHES),
    fillOpacity: style.fillOpacity === undefined ? 0.12 : num(style.fillOpacity, `${path}.style.fillOpacity`, { min: 0, max: 1 }),
  };
  out.text = d.text === undefined ? '' : str(d.text, `${path}.text`, { min: 0, max: WORKSPACE_BOUNDS.drawingTextMax });
  out.locked = d.locked === undefined ? false : bool(d.locked, `${path}.locked`);
  out.hidden = d.hidden === undefined ? false : bool(d.hidden, `${path}.hidden`);
  if (d.groupId === undefined || d.groupId === null) out.groupId = null;
  else out.groupId = str(d.groupId, `${path}.groupId`, { max: WORKSPACE_BOUNDS.idMax, re: ID_RE });
  if (d.createdAt !== undefined) out.createdAt = isoDate(d.createdAt, `${path}.createdAt`);
  return out;
}

function validateDrawingList(list, path, max) {
  const out = arr(list, path, max).map((d, i) => validateDrawing(d, `${path}[${i}]`));
  try {
    DrawingStore.fromJSON({ version: 1, drawings: out }); // point counts per tool, duplicate ids
  } catch (err) {
    throw new WorkspaceFileError('INVALID_VALUE', { path, detail: err.message });
  }
  return out;
}

function validateChart(c, path, { chartTypes }) {
  obj(c, path);
  keys(c, path, CHART_KEYS, CHART_KEYS);
  const timeframe = str(c.timeframe, `${path}.timeframe`, { max: WORKSPACE_BOUNDS.timeframeMax });
  try {
    parseTimeframe(timeframe);
  } catch {
    throw new WorkspaceFileError('INVALID_VALUE', { path: `${path}.timeframe`, detail: 'تایم‌فریم نامعتبر' });
  }
  const chartType = str(c.chartType, `${path}.chartType`, { max: 40, re: CHART_TYPE_RE });
  if (chartTypes) need(chartTypes.includes(chartType), 'INVALID_VALUE', { path: `${path}.chartType`, detail: 'نوع نمودار ناشناخته' });
  need(c.construction === null || typeof c.construction === 'string', 'INVALID_TYPE', { path: `${path}.construction`, expected: T.stringOrNull });
  if (c.construction !== null) str(c.construction, `${path}.construction`, { max: 40, re: CHART_TYPE_RE });
  obj(c.constructionParams, `${path}.constructionParams`);
  const cp = Object.entries(c.constructionParams);
  need(cp.length <= WORKSPACE_BOUNDS.constructionParamsMax, 'OUT_OF_BOUNDS', { path: `${path}.constructionParams`, detail: `حداکثر ${WORKSPACE_BOUNDS.constructionParamsMax} کلید` });
  for (const [k, v] of cp) {
    str(k, `${path}.constructionParams`, { max: 40, re: ID_RE });
    if (typeof v === 'string') str(v, `${path}.constructionParams.${k}`, { min: 0, max: 64 });
    else if (typeof v === 'boolean') bool(v, `${path}.constructionParams.${k}`);
    else num(v, `${path}.constructionParams.${k}`, { min: -1e9, max: 1e9 });
  }
  const indicators = arr(c.indicators, `${path}.indicators`, WORKSPACE_BOUNDS.indicatorsPerChart).map((ind, i) => validateIndicator(ind, `${path}.indicators[${i}]`));
  const seen = new Set();
  indicators.forEach((ind, i) => {
    need(!seen.has(ind.id), 'INVALID_VALUE', { path: `${path}.indicators[${i}].id`, detail: 'اندیکاتور تکراری' });
    seen.add(ind.id);
  });
  for (const key of ['linkSymbol', 'linkTimeframe']) {
    need(c[key] === null || LINK_GROUPS.includes(c[key]), 'INVALID_VALUE', { path: `${path}.${key}`, detail: `null یا ${LINK_GROUPS.join('، ')}` });
  }
  return {
    id: str(c.id, `${path}.id`, { max: WORKSPACE_BOUNDS.idMax, re: ID_RE }),
    symbol: (() => {
      const s = str(c.symbol, `${path}.symbol`, { max: WORKSPACE_BOUNDS.symbolMax });
      need(!CONTROL_RE.test(s) && s.trim() === s, 'INVALID_VALUE', { path: `${path}.symbol` });
      return s;
    })(),
    timeframe,
    chartType,
    construction: c.construction,
    constructionParams: { ...c.constructionParams },
    indicators,
    logScale: bool(c.logScale, `${path}.logScale`),
    showVolume: bool(c.showVolume, `${path}.showVolume`),
    gridVisible: bool(c.gridVisible, `${path}.gridVisible`),
    timezone: str(c.timezone, `${path}.timezone`, { max: 64, re: TIMEZONE_RE }),
    drawings: validateDrawingList(c.drawings, `${path}.drawings`, WORKSPACE_BOUNDS.drawingsPerSymbol),
    detached: bool(c.detached, `${path}.detached`),
    monitor: num(c.monitor, `${path}.monitor`, { min: 0, max: WORKSPACE_BOUNDS.monitorMax, integer: true }),
    linkSymbol: c.linkSymbol,
    linkTimeframe: c.linkTimeframe,
  };
}

/**
 * Validate a current-schema payload strictly and return a fresh normalised copy
 * (defaults filled only where the schema marks a field optional).
 * Options: `chartTypes` — allow-list of chart types the host app can render.
 */
export function validateWorkspacePayload(ws, { chartTypes = null } = {}) {
  obj(ws, '');
  keys(ws, '', WORKSPACE_KEYS, ['schemaVersion', 'layout', 'sync', 'charts', 'drawingsBySymbol', 'prefs']);
  need(ws.schemaVersion === WORKSPACE_FILE_VERSION, 'INVALID_VALUE', { path: 'schemaVersion', detail: `باید ${WORKSPACE_FILE_VERSION} باشد` });
  need(typeof ws.layout === 'string', 'INVALID_TYPE', { path: 'layout', expected: T.string });
  need(Object.prototype.hasOwnProperty.call(LAYOUTS, ws.layout), 'INVALID_VALUE', { path: 'layout', detail: Object.keys(LAYOUTS).join('، ') });
  const count = LAYOUTS[ws.layout];
  arr(ws.charts, 'charts', 16);
  need(ws.charts.length === count, 'INVALID_VALUE', { path: 'charts', detail: `چیدمان ${ws.layout} دقیقاً ${count} نمودار می‌خواهد، ${ws.charts.length} آمده` });
  const charts = ws.charts.map((c, i) => validateChart(c, `charts[${i}]`, { chartTypes }));
  const ids = new Set();
  charts.forEach((c, i) => {
    need(!ids.has(c.id), 'INVALID_VALUE', { path: `charts[${i}].id`, detail: 'شناسهٔ تکراری' });
    ids.add(c.id);
  });

  obj(ws.sync, 'sync');
  keys(ws.sync, 'sync', SYNC_KEYS, SYNC_KEYS);
  const sync = Object.fromEntries(SYNC_KEYS.map((k) => [k, bool(ws.sync[k], `sync.${k}`)]));

  obj(ws.prefs, 'prefs');
  keys(ws.prefs, 'prefs', [...Object.keys(PREF_ENUMS), 'magnet'], [...Object.keys(PREF_ENUMS), 'magnet']);
  const prefs = Object.fromEntries(Object.entries(PREF_ENUMS).map(([k, allowed]) => [k, oneOf(ws.prefs[k], `prefs.${k}`, allowed)]));
  prefs.magnet = bool(ws.prefs.magnet, 'prefs.magnet');

  obj(ws.drawingsBySymbol, 'drawingsBySymbol');
  const symbols = Object.keys(ws.drawingsBySymbol);
  need(symbols.length <= WORKSPACE_BOUNDS.symbolsInLibrary, 'OUT_OF_BOUNDS', { path: 'drawingsBySymbol', detail: `حداکثر ${WORKSPACE_BOUNDS.symbolsInLibrary} نماد` });
  let total = 0;
  const drawingsBySymbol = {};
  for (const symbol of symbols) {
    const path = `drawingsBySymbol.${symbol}`;
    need(symbol.length >= 1 && symbol.length <= WORKSPACE_BOUNDS.symbolMax && !CONTROL_RE.test(symbol), 'INVALID_VALUE', { path });
    drawingsBySymbol[symbol] = validateDrawingList(ws.drawingsBySymbol[symbol], path, WORKSPACE_BOUNDS.drawingsPerSymbol);
    total += drawingsBySymbol[symbol].length;
  }
  need(total <= WORKSPACE_BOUNDS.drawingsTotal, 'OUT_OF_BOUNDS', { path: 'drawingsBySymbol', detail: `حداکثر ${WORKSPACE_BOUNDS.drawingsTotal} ترسیم` });

  const out = {
    schemaVersion: WORKSPACE_FILE_VERSION,
    title: ws.title === undefined ? 'Workspace' : str(ws.title, 'title', { min: 0, max: WORKSPACE_BOUNDS.titleMax }),
    layout: ws.layout,
    sync,
    charts,
    activeChartId: ws.activeChartId === undefined ? charts[0].id : str(ws.activeChartId, 'activeChartId', { max: WORKSPACE_BOUNDS.idMax }),
    drawingsBySymbol,
    prefs,
  };
  need(ids.has(out.activeChartId), 'INVALID_VALUE', { path: 'activeChartId', detail: 'نمودار فعال در چیدمان نیست' });
  if (ws.updatedAt !== undefined) out.updatedAt = isoDate(ws.updatedAt, 'updatedAt');
  if (ws.screener !== undefined && ws.screener !== null) out.screener = validateScreenerSection(ws.screener);
  return out;
}

// D16 screener section (custom columns, filter, sort). Structure and bounds are
// checked here; column expressions are compiled by the app's screener panel
// (and by the server DSL) when the section is applied.
export const SCREENER_SECTION_BOUNDS = Object.freeze({ columns: 10, nameMax: 32, labelMax: 40, exprMax: 160, filterMax: 500 });
const SCREENER_KEYS = Object.freeze(['version', 'columns', 'expression', 'sort']);
const SCREENER_COLUMN_KEYS = Object.freeze(['name', 'label', 'expr', 'type', 'decimals', 'sort']);
function validateScreenerSection(sc) {
  const B = SCREENER_SECTION_BOUNDS;
  obj(sc, 'screener');
  keys(sc, 'screener', SCREENER_KEYS);
  const out = { version: sc.version === undefined ? 1 : sc.version };
  need(out.version === 1, 'INVALID_VALUE', { path: 'screener.version', detail: '1' });
  const cols = sc.columns === undefined ? [] : sc.columns;
  arr(cols, 'screener.columns', B.columns);
  out.columns = cols.map((c, i) => {
    const path = `screener.columns[${i}]`;
    obj(c, path);
    keys(c, path, SCREENER_COLUMN_KEYS, ['name', 'expr']);
    const col = { name: str(c.name, `${path}.name`, { max: B.nameMax }), expr: str(c.expr, `${path}.expr`, { max: B.exprMax }) };
    for (const k of ['label', 'type', 'sort']) if (c[k] !== undefined) col[k] = c[k] === null ? null : str(c[k], `${path}.${k}`, { min: 0, max: B.labelMax });
    if (c.decimals !== undefined) {
      need(Number.isInteger(c.decimals) && c.decimals >= 0 && c.decimals <= 8, 'INVALID_VALUE', { path: `${path}.decimals`, detail: '0..8' });
      col.decimals = c.decimals;
    }
    return col;
  });
  if (sc.expression !== undefined && sc.expression !== null) out.expression = str(sc.expression, 'screener.expression', { min: 0, max: B.filterMax });
  if (sc.sort !== undefined && sc.sort !== null) {
    obj(sc.sort, 'screener.sort');
    keys(sc.sort, 'screener.sort', ['by', 'descending'], ['by']);
    out.sort = { by: str(sc.sort.by, 'screener.sort.by', { max: B.nameMax }), descending: sc.sort.descending === undefined ? true : bool(sc.sort.descending, 'screener.sort.descending') };
  } else if (sc.sort === null) out.sort = null;
  return out;
}

// ---------------------------------------------------------------------------
// Migration chain. Each step takes a payload of schema N and returns a NEW
// payload of schema N+1 built from N's known fields only; unknown fields are
// recorded in `dropped` (they cannot be carried across a schema change safely).

const pick = (o, allowed, path, dropped) => {
  const out = {};
  for (const [k, v] of Object.entries(isPlainObject(o) ? o : {})) {
    if (allowed.includes(k)) out[k] = v;
    else dropped.push(path ? `${path}.${k}` : k);
  }
  return out;
};

const V1_CHART_KEYS = ['id', 'symbol', 'timeframe', 'chartType', 'construction', 'constructionParams', 'indicators', 'logScale', 'showVolume', 'gridVisible', 'timezone', 'drawings', 'detached', 'monitor'];
const V1_KEYS = ['schemaVersion', 'title', 'layout', 'sync', 'charts', 'activeChartId', 'updatedAt'];

function chartV2(c, i) {
  return {
    id: c.id ?? `chart-${i + 1}`,
    symbol: c.symbol ?? 'TEST',
    timeframe: c.timeframe ?? '1D',
    chartType: c.chartType ?? 'candlestick',
    construction: c.construction ?? null,
    constructionParams: c.constructionParams ?? {},
    indicators: c.indicators ?? [],
    logScale: c.logScale ?? false,
    showVolume: c.showVolume ?? true,
    gridVisible: c.gridVisible ?? true,
    timezone: c.timezone ?? 'Asia/Tehran',
    drawings: c.drawings ?? [],
    detached: c.detached ?? false,
    monitor: c.monitor ?? 0,
  };
}

/** v1 → v2: explicit per-chart defaults (drawings array, panes), full sync policy. */
export function migrateV1toV2(doc, dropped = []) {
  const src = pick(doc, V1_KEYS, '', dropped);
  const sync = pick(src.sync, SYNC_KEYS, 'sync', dropped);
  const charts = Array.isArray(src.charts) ? src.charts.map((c, i) => chartV2(pick(c, V1_CHART_KEYS, `charts[${i}]`, dropped), i)) : src.charts;
  const out = {
    schemaVersion: 2,
    title: src.title ?? 'Workspace',
    layout: src.layout,
    sync: {
      crosshair: sync.crosshair ?? true,
      timeRange: sync.timeRange ?? true,
      symbol: sync.symbol ?? false,
      timeframe: sync.timeframe ?? false,
      indicators: sync.indicators ?? false,
    },
    charts,
  };
  if (src.activeChartId !== undefined) out.activeChartId = src.activeChartId;
  if (src.updatedAt !== undefined) out.updatedAt = src.updatedAt;
  return out;
}

const V2_KEYS = ['schemaVersion', 'title', 'layout', 'sync', 'charts', 'activeChartId', 'updatedAt'];

/**
 * v2 → v3: per-chart drawings are copied into the per-symbol library
 * (deduplicated by id), every chart joins link group A (how v2 behaved), and
 * display preferences get their defaults.
 */
export function migrateV2toV3(doc, dropped = []) {
  const src = pick(doc, V2_KEYS, '', dropped);
  const charts = Array.isArray(src.charts)
    ? src.charts.map((c, i) => ({ ...chartV2(pick(c, V1_CHART_KEYS, `charts[${i}]`, dropped), i), linkSymbol: 'A', linkTimeframe: 'A' }))
    : src.charts;
  const library = {};
  for (const chart of Array.isArray(charts) ? charts : []) {
    if (!Array.isArray(chart.drawings) || typeof chart.symbol !== 'string') continue;
    for (const d of chart.drawings) {
      const list = (library[chart.symbol] ??= []);
      if (!list.some((x) => x?.id === d?.id)) list.push(d);
    }
  }
  const out = {
    schemaVersion: 3,
    title: src.title ?? 'Workspace',
    layout: src.layout,
    sync: src.sync,
    charts,
    drawingsBySymbol: library,
    prefs: { theme: 'dark', locale: 'fa', digits: 'fa', calendar: 'jalali', magnet: false },
  };
  if (src.activeChartId !== undefined) out.activeChartId = src.activeChartId;
  if (src.updatedAt !== undefined) out.updatedAt = src.updatedAt;
  return out;
}

/** from-version -> step to the next version. */
export const MIGRATIONS = Object.freeze({ 1: migrateV1toV2, 2: migrateV2toV3 });

export function migrateWorkspacePayload(payload, fromVersion) {
  const steps = [];
  const dropped = [];
  let doc = payload;
  let v = fromVersion;
  while (v < WORKSPACE_FILE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new WorkspaceFileError('UNSUPPORTED_VERSION', { version: v });
    doc = step(doc, dropped);
    steps.push(`v${v}→v${v + 1}`);
    v += 1;
  }
  return { payload: doc, steps, dropped };
}

// ---------------------------------------------------------------------------
// Export / import

/** Build the file object (envelope + normalised payload) for a workspace. */
export function buildWorkspaceFile(ws, { appVersion = '0.0.0-unknown', now = new Date(), chartTypes = null } = {}) {
  const payload = validateWorkspacePayload(ws, { chartTypes });
  str(appVersion, 'app_version', { max: 40, re: SEMVERISH_RE });
  const createdAt = (now instanceof Date ? now : new Date(now)).toISOString();
  return {
    $schema: WORKSPACE_FILE_SCHEMA,
    kind: WORKSPACE_FILE_KIND,
    version: WORKSPACE_FILE_VERSION,
    app_version: appVersion,
    created_at: createdAt,
    checksum: workspaceChecksum(payload),
    ...payload,
  };
}

export function exportWorkspaceFile(ws, options = {}) {
  return `${JSON.stringify(buildWorkspaceFile(ws, options), null, 2)}\n`;
}

function decode(input, maxBytes) {
  if (typeof input === 'string') {
    const bytes = utf8Bytes(input).length;
    need(bytes <= maxBytes, 'TOO_LARGE', { bytes, max: maxBytes });
    return input;
  }
  const bytes = input instanceof Uint8Array ? input : input instanceof ArrayBuffer ? new Uint8Array(input) : null;
  need(Boolean(bytes), 'WRONG_TYPE', { detail: 'ورودی باید متن یا بایت باشد' });
  need(bytes.length <= maxBytes, 'TOO_LARGE', { bytes: bytes.length, max: maxBytes });
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new WorkspaceFileError('NOT_TEXT');
  }
}

function parseText(raw) {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  need(text.trim().length > 0, 'EMPTY');
  need(!text.includes('\u0000'), 'NOT_TEXT');
  try {
    return JSON.parse(text);
  } catch (err) {
    const t = text.trim();
    if (t.startsWith('{') && !t.endsWith('}')) throw new WorkspaceFileError('TRUNCATED');
    if (!/^[\[{"]/.test(t) && /[,;\t]/.test(t.split('\n')[0] ?? '')) throw new WorkspaceFileError('WRONG_TYPE', { detail: 'به نظر فایل CSV است؛ برای داده از «ورود CSV» استفاده کنید' });
    throw new WorkspaceFileError('INVALID_JSON', { detail: String(err.message).slice(0, 120) });
  }
}

/**
 * Read a workspace file (text, Uint8Array or ArrayBuffer) and return
 * `{ workspace, fromVersion, signed, steps, dropped, appVersion, createdAt }`.
 * Throws WorkspaceFileError; never returns a partially valid workspace.
 */
export function importWorkspaceFile(input, { maxBytes = WORKSPACE_FILE_MAX_BYTES, chartTypes = null } = {}) {
  const doc = parseText(decode(input, maxBytes));
  need(isPlainObject(doc), 'WRONG_TYPE', { detail: Array.isArray(doc) ? 'آرایه به جای شیء میزکار' : 'مقدار تکی به جای شیء میزکار' });
  if (doc.kind === DRAWINGS_EXPORT_KIND) throw new WorkspaceFileError('WRONG_TYPE', { detail: 'این فایل خروجی ترسیم‌هاست؛ از «ورود ترسیم‌ها» استفاده کنید' });

  const enveloped = WORKSPACE_FILE_ENVELOPE_KEYS.some((k) => k in doc) && !(doc.version === 1 && !('kind' in doc) && !('$schema' in doc));
  let fromVersion;
  let payload;
  let appVersion = null;
  let createdAt = null;
  if (enveloped) {
    for (const k of WORKSPACE_FILE_ENVELOPE_KEYS) need(k in doc, 'MISSING_KEY', { path: k });
    need(doc.kind === WORKSPACE_FILE_KIND, 'WRONG_TYPE', { detail: `kind باید «${WORKSPACE_FILE_KIND}» باشد` });
    need(Number.isInteger(doc.version), 'INVALID_TYPE', { path: 'version', expected: T.integer });
    if (doc.version < 1 || doc.version > WORKSPACE_FILE_VERSION) throw new WorkspaceFileError('UNSUPPORTED_VERSION', { version: doc.version });
    need(doc.$schema === `urn:radar-chart:workspace-file:v${doc.version}`, 'INVALID_VALUE', { path: '$schema', detail: `urn:radar-chart:workspace-file:v${doc.version}` });
    appVersion = str(doc.app_version, 'app_version', { max: 40, re: SEMVERISH_RE });
    createdAt = isoDate(doc.created_at, 'created_at');
    need(typeof doc.checksum === 'string' && doc.checksum.length > 0, 'CHECKSUM_MISSING');
    need(CHECKSUM_RE.test(doc.checksum), 'INVALID_VALUE', { path: 'checksum', detail: 'sha256:<64 hex>' });
    payload = payloadOf(doc);
    need(workspaceChecksum(payload) === doc.checksum, 'CHECKSUM_MISMATCH');
    need(payload.schemaVersion === doc.version, 'INVALID_VALUE', { path: 'schemaVersion', detail: `باید با version (${doc.version}) برابر باشد` });
    fromVersion = doc.version;
  } else if (doc.version === 1 && doc.schemaVersion === undefined) {
    fromVersion = 1;
    const { version, ...rest } = doc; // eslint-disable-line no-unused-vars
    payload = { ...rest, schemaVersion: 1 };
  } else {
    need('schemaVersion' in doc, 'WRONG_TYPE', { detail: 'نسخهٔ طرح (schemaVersion) ندارد' });
    need(Number.isInteger(doc.schemaVersion), 'INVALID_TYPE', { path: 'schemaVersion', expected: T.integer });
    if (doc.schemaVersion < 1 || doc.schemaVersion > WORKSPACE_FILE_VERSION) throw new WorkspaceFileError('UNSUPPORTED_VERSION', { version: doc.schemaVersion });
    fromVersion = doc.schemaVersion;
    payload = doc;
  }

  const { payload: migrated, steps, dropped } = migrateWorkspacePayload(payload, fromVersion);
  const workspace = validateWorkspacePayload(migrated, { chartTypes });
  return { workspace, fromVersion, signed: enveloped, steps, dropped, appVersion, createdAt };
}
