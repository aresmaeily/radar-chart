/**
 * D13 — workspace file import/export: envelope, checksum, strict validation,
 * v1→v2→v3 migration chain, corruption rejection and a property-style
 * round-trip over deterministic generated workspaces (seeded PRNG).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  WORKSPACE_FILE_VERSION,
  WORKSPACE_FILE_SCHEMA,
  WORKSPACE_FILE_KIND,
  WORKSPACE_FILE_MAX_BYTES,
  WorkspaceFileError,
  MIGRATIONS,
  sha256Hex,
  canonicalJSON,
  payloadOf,
  workspaceChecksum,
  validateWorkspacePayload,
  migrateV1toV2,
  migrateV2toV3,
  migrateWorkspacePayload,
  buildWorkspaceFile,
  exportWorkspaceFile,
  importWorkspaceFile,
} from '../src/workspace-io.js';
import { LAYOUTS, createWorkspace, serializeWorkspace } from '../src/workspace.js';
import { DRAWING_TYPES, DRAWINGS_EXPORT_KIND, DrawingStore, exportDrawings, pointsRequired } from '../src/drawings.js';
import { INDICATOR_CATALOG } from '../src/indicators.js';

const CHART_TYPES = ['candlestick', 'hollow-candles', 'volume-candles', 'ohlc-bars', 'line', 'area', 'baseline', 'heikin-ashi', 'renko', 'range', 'line-break', 'kagi', 'point-and-figure'];
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1D', '1W', '1M', '10R', '100R', '1000R', '100T', '7m', '2h'];
const SYMBOLS = ['فولاد', 'شستا', 'خودرو', 'TEST', 'BTCUSD', 'وبملت', 'فملی'];
const NOW = new Date('2026-12-17T00:00:00.000Z');
const PERSIAN = /[\u0600-\u06FF]/;

/** mulberry32: small deterministic PRNG so failures reproduce from the seed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOf = (r, list) => list[Math.floor(r() * list.length)];
const intIn = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

function genDrawing(r, i, type) {
  const n = type === 'brush' ? intIn(r, 2, 40) : pointsRequired(type);
  const t0 = 1_700_000_000 + intIn(r, 0, 1_000_000);
  return {
    id: `d${i}`,
    type,
    points: Array.from({ length: n }, (_, k) => ({ time: t0 + k * 86400, price: Math.round(r() * 1e6) / 100 })),
    style: { color: pickOf(r, ['#2f81f7', '#ff0000', 'rgba(1,2,3,0.5)', '#abc']), width: pickOf(r, [1, 1.5, 2, 3]), dash: pickOf(r, ['solid', 'dashed', 'dotted']), fillOpacity: Math.round(r() * 100) / 100 },
    text: type === 'text' || type === 'price-label' ? pickOf(r, ['حمایت', 'resistance «۱»', '']) : '',
    locked: r() < 0.2,
    hidden: r() < 0.1,
    groupId: r() < 0.2 ? 'g1' : null,
    createdAt: new Date(Date.UTC(2026, 0, 1 + intIn(r, 0, 300))).toISOString(),
  };
}

function genIndicators(r) {
  const chosen = INDICATOR_CATALOG.filter(() => r() < 0.3);
  return chosen.map((m) => ({
    id: m.id,
    params: Object.fromEntries(Object.entries(m.params).map(([k, v]) => [k, k === 'mult' ? Math.round((0.5 + r() * 3) * 10) / 10 : intIn(r, 1, 200) || v])),
  }));
}

/** A complete, already-normalised v3 workspace with every field set. */
function genWorkspace(seed) {
  const r = rng(seed);
  const layouts = Object.keys(LAYOUTS);
  const layout = layouts[seed % layouts.length];
  let n = 0;
  const charts = Array.from({ length: LAYOUTS[layout] }, (_, i) => ({
    id: `chart-${i + 1}`,
    symbol: pickOf(r, SYMBOLS),
    timeframe: pickOf(r, TIMEFRAMES),
    chartType: CHART_TYPES[(seed + i) % CHART_TYPES.length],
    construction: r() < 0.2 ? 'renko' : null,
    constructionParams: r() < 0.2 ? { boxSize: intIn(r, 1, 50), source: 'close', atr: true } : {},
    indicators: genIndicators(r),
    logScale: r() < 0.5,
    showVolume: r() < 0.5,
    gridVisible: r() < 0.5,
    timezone: pickOf(r, ['Asia/Tehran', 'UTC', 'Europe/London']),
    drawings: r() < 0.2 ? [genDrawing(r, `c${i}`, pickOf(r, DRAWING_TYPES))] : [],
    detached: r() < 0.2,
    monitor: intIn(r, 0, 3),
    linkSymbol: pickOf(r, [null, 'A', 'B', 'C', 'D']),
    linkTimeframe: pickOf(r, [null, 'A', 'B', 'C', 'D']),
  }));
  const drawingsBySymbol = {};
  for (const symbol of SYMBOLS) {
    if (r() < 0.5) continue;
    // every tool type appears across the generated set (rotated by seed)
    drawingsBySymbol[symbol] = Array.from({ length: intIn(r, 1, 20) }, (_, k) => genDrawing(r, n++, DRAWING_TYPES[(seed + k) % DRAWING_TYPES.length]));
  }
  return {
    schemaVersion: 3,
    title: pickOf(r, ['RADAR CHART', 'میزکار من', '']),
    layout,
    sync: { crosshair: r() < 0.5, timeRange: r() < 0.5, symbol: r() < 0.5, timeframe: r() < 0.5, indicators: r() < 0.5 },
    charts,
    activeChartId: pickOf(r, charts).id,
    drawingsBySymbol,
    prefs: { theme: pickOf(r, ['dark', 'light']), locale: pickOf(r, ['fa', 'en']), digits: pickOf(r, ['fa', 'latin']), calendar: pickOf(r, ['jalali', 'gregorian']), magnet: r() < 0.5 },
    updatedAt: NOW.toISOString(),
  };
}

function deepFreeze(o) {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

function resign(file) {
  return { ...file, checksum: workspaceChecksum(payloadOf(file)) };
}

function signedText(mutate, seed = 7) {
  const file = JSON.parse(exportWorkspaceFile(genWorkspace(seed), { appVersion: '0.2.0', now: NOW }));
  mutate(file);
  return JSON.stringify(resign(file));
}

function rejects(input, code, opts) {
  assert.throws(
    () => importWorkspaceFile(input, opts),
    (err) => {
      assert.ok(err instanceof WorkspaceFileError, `expected WorkspaceFileError, got ${err?.name}: ${err?.message}`);
      assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
      assert.match(err.message, PERSIAN, 'message is Persian');
      return true;
    },
  );
}

// ---------------------------------------------------------------------------

test('sha256Hex matches the FIPS 180-2 vectors and node:crypto', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  const r = rng(1);
  for (let i = 0; i < 50; i += 1) {
    const s = Array.from({ length: intIn(r, 0, 300) }, () => pickOf(r, ['a', 'ب', '۱', '😀', '\n', '"'])).join('');
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

test('canonicalJSON is key-order independent and array-order sensitive', () => {
  assert.equal(canonicalJSON({ b: 1, a: { d: [2, 1], c: null } }), canonicalJSON({ a: { c: null, d: [2, 1] }, b: 1 }));
  assert.notEqual(canonicalJSON({ a: [1, 2] }), canonicalJSON({ a: [2, 1] }));
});

test('export writes the versioned envelope with a verifiable checksum', () => {
  const ws = genWorkspace(3);
  const text = exportWorkspaceFile(ws, { appVersion: '0.2.0', now: NOW });
  const doc = JSON.parse(text);
  assert.equal(doc.$schema, WORKSPACE_FILE_SCHEMA);
  assert.equal(doc.$schema, 'urn:radar-chart:workspace-file:v3');
  assert.equal(doc.kind, WORKSPACE_FILE_KIND);
  assert.equal(doc.version, 3);
  assert.equal(WORKSPACE_FILE_VERSION, 3);
  assert.equal(doc.app_version, '0.2.0');
  assert.equal(doc.created_at, NOW.toISOString());
  assert.match(doc.checksum, /^sha256:[0-9a-f]{64}$/);
  assert.equal(doc.checksum, `sha256:${createHash('sha256').update(canonicalJSON(payloadOf(doc))).digest('hex')}`);
  assert.equal(doc.schemaVersion, 3);
  assert.equal(doc.layout, ws.layout);
  assert.throws(() => buildWorkspaceFile(ws, { appVersion: 'bad version!' }), WorkspaceFileError);
});

test('property: export → import round-trips 300 generated workspaces exactly (all layouts, tools, chart types, indicators)', () => {
  const seenLayouts = new Set();
  const seenTools = new Set();
  const seenTypes = new Set();
  const seenIndicators = new Set();
  for (let seed = 0; seed < 300; seed += 1) {
    const ws = deepFreeze(genWorkspace(seed));
    const text = exportWorkspaceFile(ws, { appVersion: '0.2.0', now: NOW, chartTypes: CHART_TYPES });
    const result = importWorkspaceFile(text, { chartTypes: CHART_TYPES });
    assert.deepEqual(result.workspace, ws, `seed ${seed}`);
    assert.equal(result.fromVersion, 3);
    assert.equal(result.signed, true);
    assert.deepEqual(result.steps, []);
    // idempotent: re-exporting the imported workspace is byte-identical
    assert.equal(exportWorkspaceFile(result.workspace, { appVersion: '0.2.0', now: NOW }), text, `seed ${seed} re-export`);
    seenLayouts.add(ws.layout);
    for (const c of ws.charts) {
      seenTypes.add(c.chartType);
      for (const i of c.indicators) seenIndicators.add(i.id);
    }
    for (const list of Object.values(ws.drawingsBySymbol)) for (const d of list) seenTools.add(d.type);
  }
  assert.deepEqual([...seenLayouts].sort(), Object.keys(LAYOUTS).sort(), 'every layout id incl. 16');
  assert.deepEqual([...seenTools].sort(), [...DRAWING_TYPES].sort(), 'every drawing tool type');
  assert.deepEqual([...seenTypes].sort(), [...CHART_TYPES].sort(), 'every chart type');
  assert.deepEqual([...seenIndicators].sort(), INDICATOR_CATALOG.map((m) => m.id).sort(), 'every indicator');
});

test('the 16-chart layout round-trips with per-chart symbol, timeframe, type and indicator params', () => {
  const ws = genWorkspace(Object.keys(LAYOUTS).indexOf('16'));
  assert.equal(ws.layout, '16');
  const back = importWorkspaceFile(exportWorkspaceFile(ws, { now: NOW })).workspace;
  assert.equal(back.charts.length, 16);
  assert.deepEqual(back.charts.map((c) => [c.id, c.symbol, c.timeframe, c.chartType, c.indicators]), ws.charts.map((c) => [c.id, c.symbol, c.timeframe, c.chartType, c.indicators]));
});

test('a workspace from createWorkspace (the app path) exports and imports for every layout', () => {
  for (const layout of Object.keys(LAYOUTS)) {
    const ws = createWorkspace({ layout });
    const back = importWorkspaceFile(exportWorkspaceFile(ws, { now: NOW })).workspace;
    assert.deepEqual(back, validateWorkspacePayload(ws));
    assert.equal(back.charts.length, LAYOUTS[layout]);
  }
});

test('validation never mutates its input and fills documented defaults only for optional fields', () => {
  const ws = deepFreeze(genWorkspace(11));
  const { title, activeChartId, updatedAt, ...minimal } = ws; // eslint-disable-line no-unused-vars
  const out = validateWorkspacePayload(minimal);
  assert.equal(out.title, 'Workspace');
  assert.equal(out.activeChartId, ws.charts[0].id);
  assert.equal('updatedAt' in out, false);
  const sparse = JSON.parse(JSON.stringify(ws));
  const sym = Object.keys(sparse.drawingsBySymbol)[0];
  if (sym) {
    const d = sparse.drawingsBySymbol[sym][0];
    delete d.style; delete d.text; delete d.locked; delete d.hidden; delete d.groupId; delete d.createdAt;
    const v = validateWorkspacePayload(sparse).drawingsBySymbol[sym][0];
    assert.deepEqual(v.style, { color: '#2f81f7', width: 1.5, dash: 'solid', fillOpacity: 0.12 });
    assert.equal(v.text, '');
  }
});

// --- migrations --------------------------------------------------------------

const V1_DOC = {
  version: 1,
  title: 'old',
  layout: '2h',
  sync: { crosshair: false },
  charts: [
    { id: 'a', symbol: 'فولاد', timeframe: '1h', indicators: [{ id: 'RSI', params: { period: 9 } }], drawings: [{ id: 'd1', type: 'horizontal-line', points: [{ time: 1, price: 10 }] }], legacyColor: 'red' },
    { symbol: 'شستا', timeframe: '1D', chartType: 'line' },
  ],
  legacyFlag: true,
};

test('migration step v1 → v2: explicit chart defaults, full sync policy, unknown fields dropped and reported', () => {
  const dropped = [];
  const v2 = migrateV1toV2({ ...V1_DOC, schemaVersion: 1, version: undefined }, dropped);
  assert.equal(v2.schemaVersion, 2);
  assert.deepEqual(v2.sync, { crosshair: false, timeRange: true, symbol: false, timeframe: false, indicators: false });
  assert.deepEqual(v2.charts[1], {
    id: 'chart-2', symbol: 'شستا', timeframe: '1D', chartType: 'line', construction: null, constructionParams: {}, indicators: [], logScale: false,
    showVolume: true, gridVisible: true, timezone: 'Asia/Tehran', drawings: [], detached: false, monitor: 0,
  });
  assert.equal(v2.charts[0].drawings.length, 1);
  assert.ok(dropped.includes('legacyFlag') && dropped.includes('charts[0].legacyColor') && dropped.includes('version'), JSON.stringify(dropped));
});

test('migration step v2 → v3: drawings move into the per-symbol library, link group A, default prefs', () => {
  const v2 = migrateV1toV2({ ...V1_DOC, version: undefined, schemaVersion: 1 });
  v2.charts.push({ ...v2.charts[0], id: 'dup' }); // same symbol + same drawing id → deduplicated
  const v3 = migrateV2toV3(v2);
  assert.equal(v3.schemaVersion, 3);
  assert.deepEqual(Object.keys(v3.drawingsBySymbol), ['فولاد']);
  assert.equal(v3.drawingsBySymbol['فولاد'].length, 1);
  assert.ok(v3.charts.every((c) => c.linkSymbol === 'A' && c.linkTimeframe === 'A'));
  assert.deepEqual(v3.prefs, { theme: 'dark', locale: 'fa', digits: 'fa', calendar: 'jalali', magnet: false });
});

test('the chain has exactly one step per version and composes v1 → v3', () => {
  assert.deepEqual(Object.keys(MIGRATIONS), ['1', '2']);
  const { payload, steps } = migrateWorkspacePayload({ ...V1_DOC, schemaVersion: 1 }, 1);
  assert.deepEqual(steps, ['v1→v2', 'v2→v3']);
  assert.equal(validateWorkspacePayload(payload).charts.length, 2);
  assert.deepEqual(migrateWorkspacePayload({ x: 1 }, 3), { payload: { x: 1 }, steps: [], dropped: [] });
});

test('bare legacy v1, v2 and pre-D13 v3 documents import through the chain (unsigned)', () => {
  const r1 = importWorkspaceFile(JSON.stringify(V1_DOC));
  assert.equal(r1.fromVersion, 1);
  assert.equal(r1.signed, false);
  assert.deepEqual(r1.steps, ['v1→v2', 'v2→v3']);
  assert.equal(r1.workspace.charts[0].indicators[0].params.period, 9);
  assert.equal(r1.workspace.drawingsBySymbol['فولاد'][0].type, 'horizontal-line');

  const v2 = migrateV1toV2({ ...V1_DOC, version: undefined, schemaVersion: 1 });
  const r2 = importWorkspaceFile(JSON.stringify(v2));
  assert.deepEqual(r2.steps, ['v2→v3']);

  const legacy3 = serializeWorkspace(createWorkspace({ layout: '4' })); // what the app exported before D13
  const r3 = importWorkspaceFile(legacy3);
  assert.equal(r3.fromVersion, 3);
  assert.equal(r3.signed, false);
  assert.equal(r3.workspace.charts.length, 4);
});

test('enveloped v1 and v2 files are checksum-verified, then migrated', () => {
  for (const [version, payload] of [[1, { ...V1_DOC, version: undefined, schemaVersion: 1 }], [2, migrateV1toV2({ ...V1_DOC, version: undefined, schemaVersion: 1 })]]) {
    const clean = JSON.parse(JSON.stringify(payload));
    const file = { $schema: `urn:radar-chart:workspace-file:v${version}`, kind: WORKSPACE_FILE_KIND, version, app_version: '0.1.0', created_at: NOW.toISOString(), ...clean };
    const text = JSON.stringify(resign(file));
    const r = importWorkspaceFile(text);
    assert.equal(r.fromVersion, version);
    assert.equal(r.signed, true);
    assert.equal(r.appVersion, '0.1.0');
    assert.equal(r.workspace.schemaVersion, 3);
    rejects(text.replace('"شستا"', '"شستب"'), 'CHECKSUM_MISMATCH');
  }
});

// --- corruptions ----------------------------------------------------------------

test('rejects empty, binary, non-UTF-8, oversized and wrong-type inputs with typed Persian errors', () => {
  rejects('', 'EMPTY');
  rejects('   \n', 'EMPTY');
  rejects(new Uint8Array([0x7b, 0x00, 0x7d]), 'NOT_TEXT');
  rejects(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]), 'NOT_TEXT');
  rejects(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), 'NOT_TEXT'); // PNG header
  rejects('x'.repeat(2048), 'TOO_LARGE', { maxBytes: 1024 });
  rejects(new Uint8Array(WORKSPACE_FILE_MAX_BYTES + 1), 'TOO_LARGE');
  rejects('[1,2,3]', 'WRONG_TYPE');
  rejects('42', 'WRONG_TYPE');
  rejects('"workspace"', 'WRONG_TYPE');
  rejects(exportDrawings('فولاد', new DrawingStore().create('horizontal-line', [{ time: 1, price: 2 }])), 'WRONG_TYPE');
  assert.equal(JSON.parse(exportDrawings('x', new DrawingStore())).kind, DRAWINGS_EXPORT_KIND);
  rejects('time,open,high,low,close\n1,2,3,1,2\n', 'WRONG_TYPE');
  rejects('{"title":"no schema"}', 'WRONG_TYPE');
  rejects('{"a":1,,}', 'INVALID_JSON');
  rejects(42, 'WRONG_TYPE');
});

test('property: every truncation of a valid file is rejected, never partially accepted', () => {
  // the trailing newline is formatting, not content: cut into the JSON itself
  const text = exportWorkspaceFile(genWorkspace(5), { now: NOW }).trimEnd();
  const r = rng(99);
  const cuts = new Set([1, 2, 10, text.length - 1, text.length - 2, text.length - 3]);
  while (cuts.size < 200) cuts.add(intIn(r, 1, text.length - 1));
  for (const cut of cuts) {
    const piece = text.slice(0, cut);
    assert.throws(() => importWorkspaceFile(piece), (e) => e instanceof WorkspaceFileError && ['TRUNCATED', 'INVALID_JSON', 'CHECKSUM_MISMATCH', 'EMPTY'].includes(e.code), `cut ${cut}`);
  }
  // the classic case — a download cut mid-way — is named as such
  rejects(text.slice(0, Math.floor(text.length / 2)), 'TRUNCATED');
});

test('property: flipping any single payload character is caught (checksum or JSON)', () => {
  const text = exportWorkspaceFile(genWorkspace(8), { now: NOW });
  const start = text.indexOf('"schemaVersion"');
  const r = rng(4);
  for (let i = 0; i < 150; i += 1) {
    const at = intIn(r, start, text.length - 3);
    const ch = text[at];
    const repl = /[0-9]/.test(ch) ? String((Number(ch) + 1) % 10) : /[a-z]/.test(ch) ? (ch === 'z' ? 'a' : String.fromCharCode(ch.charCodeAt(0) + 1)) : null;
    if (!repl) continue;
    const bad = text.slice(0, at) + repl + text.slice(at + 1);
    assert.throws(() => importWorkspaceFile(bad), WorkspaceFileError, `flip at ${at}`);
  }
});

test('envelope errors: future/zero version, missing or malformed checksum, wrong kind/$schema', () => {
  const base = JSON.parse(exportWorkspaceFile(genWorkspace(2), { now: NOW }));
  rejects(JSON.stringify(resign({ ...base, version: 4, $schema: 'urn:radar-chart:workspace-file:v4', schemaVersion: 4 })), 'UNSUPPORTED_VERSION');
  rejects(JSON.stringify(resign({ ...base, version: 0 })), 'UNSUPPORTED_VERSION');
  rejects(JSON.stringify(resign({ ...base, version: '3' })), 'INVALID_TYPE');
  rejects(JSON.stringify({ ...base, checksum: '' }), 'CHECKSUM_MISSING');
  rejects(JSON.stringify({ ...base, checksum: 'md5:abc' }), 'INVALID_VALUE');
  const { checksum, ...noChecksum } = base; // eslint-disable-line no-unused-vars
  rejects(JSON.stringify(noChecksum), 'MISSING_KEY');
  rejects(JSON.stringify(resign({ ...base, kind: 'other/app' })), 'WRONG_TYPE');
  rejects(JSON.stringify(resign({ ...base, $schema: 'urn:radar-chart:workspace-file:v2' })), 'INVALID_VALUE');
  rejects(JSON.stringify(resign({ ...base, created_at: 'yesterday' })), 'INVALID_VALUE');
  rejects(JSON.stringify({ schemaVersion: 9, layout: '1' }), 'UNSUPPORTED_VERSION');
});

test('strict schema: unknown keys at every level are rejected even when re-signed', () => {
  rejects(signedText((f) => { f.extra = 1; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.charts[0].extra = 1; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.sync.extra = true; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.prefs.fontSize = 12; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.charts[0].indicators = [{ id: 'SMA', params: { period: 3, bogus: 1 } }]; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.drawingsBySymbol.X = [{ ...genDrawing(rng(1), 'z', 'ray'), script: 'alert(1)' }]; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.drawingsBySymbol.X = [{ ...genDrawing(rng(1), 'z', 'ray'), style: { color: '#fff', onclick: 'x' } }]; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { f.drawingsBySymbol.X = [{ ...genDrawing(rng(1), 'z', 'horizontal-line'), points: [{ time: 1, price: 2, z: 3 }] }]; }), 'UNKNOWN_KEY');
  rejects(signedText((f) => { delete f.charts[0].timezone; }), 'MISSING_KEY');
  rejects(signedText((f) => { delete f.sync; }), 'MISSING_KEY');
});

test('strict schema: types are never coerced and bounds are enforced', () => {
  const cases = [
    [(f) => { f.charts[0].logScale = 'true'; }, 'INVALID_TYPE'],
    [(f) => { f.sync.crosshair = 1; }, 'INVALID_TYPE'],
    [(f) => { f.charts[0].monitor = 1.5; }, 'INVALID_TYPE'],
    [(f) => { f.charts[0].monitor = 99; }, 'OUT_OF_BOUNDS'],
    [(f) => { f.charts[0].symbol = ''; }, 'OUT_OF_BOUNDS'],
    [(f) => { f.charts[0].symbol = 'x'.repeat(65); }, 'OUT_OF_BOUNDS'],
    [(f) => { f.charts[0].symbol = 'a\u0007b'; }, 'INVALID_VALUE'],
    [(f) => { f.charts[0].timeframe = '1H'; }, 'INVALID_VALUE'],
    [(f) => { f.charts[0].timeframe = 15; }, 'INVALID_TYPE'],
    [(f) => { f.charts[0].chartType = 'Candles<script>'; }, 'INVALID_VALUE'],
    [(f) => { f.charts[0].indicators = [{ id: 'NOPE' }]; }, 'INVALID_VALUE'],
    [(f) => { f.charts[0].indicators = [{ id: 'SMA', params: { period: 0 } }]; }, 'OUT_OF_BOUNDS'],
    [(f) => { f.charts[0].indicators = [{ id: 'SMA', params: { period: 2.5 } }]; }, 'INVALID_TYPE'],
    [(f) => { f.charts[0].indicators = [{ id: 'SMA', params: { period: '20' } }]; }, 'INVALID_TYPE'],
    [(f) => { f.charts[0].indicators = [{ id: 'SMA' }, { id: 'SMA' }]; }, 'INVALID_VALUE'],
    [(f) => { f.charts[0].indicators = Array.from({ length: 17 }, () => ({ id: 'SMA' })); }, 'OUT_OF_BOUNDS'],
    [(f) => { f.charts[0].linkSymbol = 'Z'; }, 'INVALID_VALUE'],
    [(f) => { f.layout = '5'; }, 'INVALID_VALUE'],
    [(f) => { f.layout = 4; }, 'INVALID_TYPE'],
    [(f) => { f.charts.push({ ...f.charts[0], id: 'extra' }); }, 'INVALID_VALUE'],
    [(f) => { if (f.charts.length > 1) f.charts[1].id = f.charts[0].id; else f.charts[0].id = 'bad id'; }, 'INVALID_VALUE'],
    [(f) => { f.activeChartId = 'ghost'; }, 'INVALID_VALUE'],
    [(f) => { f.prefs.theme = 'blue'; }, 'INVALID_VALUE'],
    [(f) => { f.prefs.magnet = 'yes'; }, 'INVALID_TYPE'],
    [(f) => { f.title = 'x'.repeat(121); }, 'OUT_OF_BOUNDS'],
    [(f) => { f.drawingsBySymbol = []; }, 'INVALID_TYPE'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'trend-line', points: [{ time: 1, price: 1 }] }]; }, 'INVALID_VALUE'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'spiral', points: [] }]; }, 'INVALID_VALUE'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'horizontal-line', points: [{ time: 1, price: '2' }] }]; }, 'INVALID_TYPE'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'horizontal-line', points: [{ time: 1, price: 1e16 }] }]; }, 'OUT_OF_BOUNDS'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'rectangle', points: [{ time: 1, price: 1 }, { time: 2, price: 2 }], style: { fillOpacity: 2 } }]; }, 'OUT_OF_BOUNDS'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'rectangle', points: [{ time: 1, price: 1 }, { time: 2, price: 2 }], style: { dash: 'wavy' } }]; }, 'INVALID_VALUE'],
    [(f) => { f.drawingsBySymbol.X = [{ id: 'q', type: 'horizontal-line', points: [{ time: 1, price: 1 }] }, { id: 'q', type: 'horizontal-line', points: [{ time: 1, price: 1 }] }]; }, 'INVALID_VALUE'],
    [(f) => { f.drawingsBySymbol.X = Array.from({ length: 5001 }, (_, i) => ({ id: `q${i}`, type: 'horizontal-line', points: [{ time: 1, price: 1 }] })); }, 'OUT_OF_BOUNDS'],
  ];
  for (const [mutate, code] of cases) rejects(signedText(mutate), code);
  // JSON 1e400 parses to Infinity: refused as a non-finite number
  rejects(signedText((f) => { f.charts[0].monitor = '__INF__'; }).replace('"__INF__"', '1e400'), 'CHECKSUM_MISMATCH');
  rejects(JSON.stringify({ ...JSON.parse(serializeWorkspace(createWorkspace())), updatedAt: undefined }).replace('"monitor": 0', '"monitor": 1e400').replace('"monitor":0', '"monitor":1e400'), 'INVALID_TYPE');
});

test('a chart-type allow-list from the host app is enforced', () => {
  const ws = genWorkspace(0);
  const text = exportWorkspaceFile(ws, { now: NOW });
  assert.ok(importWorkspaceFile(text, { chartTypes: CHART_TYPES }));
  rejects(text, 'INVALID_VALUE', { chartTypes: ['line'] });
});

// Integration (wave 4, orchestrator): D16 stores the screener config in the workspace
// document under `screener`; D13's strict schema refused it as UNKNOWN_KEY, so a
// workspace file carrying a screener section could not be imported.
test('D16 screener section survives validation, export and import; malformed sections are refused', () => {
  const ws = JSON.parse(JSON.stringify(genWorkspace(21)));
  ws.screener = { version: 1, columns: [{ name: 'atr_pct', label: 'ATR٪', expr: 'atr(14) / close * 100', type: 'percent', decimals: 2, sort: null }], expression: 'atr_pct > 0', sort: { by: 'atr_pct', descending: true } };
  const out = validateWorkspacePayload(ws);
  assert.deepEqual(out.screener, ws.screener);
  const back = importWorkspaceFile(exportWorkspaceFile(ws));
  assert.deepEqual(back.workspace.screener, ws.screener);
  const bad = (screener) => assert.throws(() => validateWorkspacePayload({ ...ws, screener }), WorkspaceFileError);
  bad({ columns: [{ name: 'x', expr: 'rsi(14)', evil: 1 }] });
  bad({ columns: Array.from({ length: 11 }, (_, i) => ({ name: `c${i}`, expr: 'rsi(14)' })) });
  bad({ columns: [{ name: 'x', expr: 'a'.repeat(161) }] });
  bad({ version: 2, columns: [] });
  bad('nope');
  const { screener, ...without } = ws; // eslint-disable-line no-unused-vars
  assert.equal('screener' in validateWorkspacePayload(without), false);
});
