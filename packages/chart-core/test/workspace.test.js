import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LAYOUTS,
  SCHEMA_VERSION,
  WorkspaceError,
  defaultChartConfig,
  createWorkspace,
  assertWorkspace,
  setLayout,
  updateChart,
  updateSync,
  shouldSync,
  serializeWorkspace,
  parseWorkspace,
  WorkspaceStore,
} from '../src/workspace.js';
import { DrawingType } from '../src/drawings.js';
import { MemoryStorage } from './fixtures.js';

test('the nine layouts map to 1, 2, 3, 4, 6, 8, 12 and 16 charts (directive D3)', () => {
  // Owner directive D3 extends the original 1/2v/2h/4 set with 3, 6 and 8;
  // wave 2 adds 12 and 16 (Faraz Pro / TradingView top tier), still exact.
  assert.deepEqual(LAYOUTS, { '1': 1, '2v': 2, '2h': 2, '3': 3, '4': 4, '6': 6, '8': 8, '12': 12, '16': 16 });
  for (const [layout, count] of Object.entries(LAYOUTS)) {
    const ws = createWorkspace({ layout });
    assert.equal(ws.charts.length, count);
    assert.equal(ws.schemaVersion, SCHEMA_VERSION);
    assert.equal(ws.activeChartId, ws.charts[0].id);
  }
  assert.throws(() => createWorkspace({ layout: '5' }), WorkspaceError);
  assert.throws(() => createWorkspace({ layout: '9' }), WorkspaceError);
  assert.throws(() => createWorkspace({ layout: '32' }), WorkspaceError);
});

test('a layout with the wrong chart count is rejected', () => {
  assert.throws(() => createWorkspace({ layout: '4', charts: [defaultChartConfig({ id: 'a' })] }), WorkspaceError);
});

test('sync policy syncs the crosshair and time range but not symbol or timeframe by default', () => {
  const ws = createWorkspace({ layout: '2v' });
  assert.equal(shouldSync(ws, 'crosshair', 'chart-1', 'chart-2'), true);
  assert.equal(shouldSync(ws, 'timeRange', 'chart-1', 'chart-2'), true);
  assert.equal(shouldSync(ws, 'symbol', 'chart-1', 'chart-2'), false);
  assert.equal(shouldSync(ws, 'timeframe', 'chart-1', 'chart-2'), false);
  assert.equal(shouldSync(ws, 'crosshair', 'chart-1', 'chart-1'), false, 'a chart never echoes itself');
  assert.equal(shouldSync(ws, 'nope', 'chart-1', 'chart-2'), false);
});

test('opt-in sync channels take effect', () => {
  const ws = updateSync(createWorkspace({ layout: '2h' }), { symbol: true });
  assert.equal(shouldSync(ws, 'symbol', 'chart-1', 'chart-2'), true);
});

test('setLayout preserves existing charts and pads deterministically', () => {
  let ws = createWorkspace({ layout: '1' });
  ws = updateChart(ws, 'chart-1', { symbol: 'فولاد', timeframe: '1h' });
  ws = setLayout(ws, '4');
  assert.equal(ws.charts.length, 4);
  assert.equal(ws.charts[0].symbol, 'فولاد');
  assert.equal(ws.charts[0].timeframe, '1h');
  assert.deepEqual(ws.charts.slice(1).map((c) => c.id), ['chart-2', 'chart-3', 'chart-4']);
  assert.deepEqual(ws.charts.slice(1).map((c) => c.symbol), ['فولاد', 'فولاد', 'فولاد']);

  ws = setLayout(ws, '2h');
  assert.equal(ws.charts.length, 2);
  assert.equal(ws.charts[0].symbol, 'فولاد');
});

test('shrinking then growing a layout does not duplicate ids', () => {
  let ws = createWorkspace({ layout: '4' });
  ws = setLayout(ws, '1');
  ws = setLayout(ws, '4');
  const ids = ws.charts.map((c) => c.id);
  assert.equal(new Set(ids).size, 4);
});

test('updateChart refuses an unknown id and keeps the id stable', () => {
  const ws = createWorkspace({ layout: '1' });
  assert.throws(() => updateChart(ws, 'chart-9', { symbol: 'X' }), WorkspaceError);
  const updated = updateChart(ws, 'chart-1', { id: 'hijack', symbol: 'X', indicators: [{ id: 'RSI', params: { period: 21 } }] });
  assert.equal(updated.charts[0].id, 'chart-1');
  assert.equal(updated.charts[0].symbol, 'X');
  assert.equal(updated.charts[0].indicators.length, 1);
});

test('assertWorkspace rejects a bad timeframe before it reaches the renderer', () => {
  const ws = createWorkspace({ layout: '1' });
  const broken = { ...ws, charts: [{ ...ws.charts[0], timeframe: '5q' }] };
  assert.throws(() => assertWorkspace(broken), /invalid timeframe/);
});

test('assertWorkspace rejects schema drift and chart/layout mismatch', () => {
  const ws = createWorkspace({ layout: '1' });
  assert.throws(() => assertWorkspace({ ...ws, schemaVersion: 99 }), WorkspaceError);
  assert.throws(() => assertWorkspace({ ...ws, charts: [...ws.charts, defaultChartConfig({ id: 'x' })] }), /chart count/);
  assert.throws(() => assertWorkspace(null), WorkspaceError);
});

test('serialise/parse round-trips the whole workspace, drawings included', () => {
  let ws = createWorkspace({ layout: '2v', title: 'میزکار من' });
  ws = updateChart(ws, 'chart-1', {
    symbol: 'خودرو',
    drawings: [
      {
        id: 'd1',
        type: DrawingType.HORIZONTAL_LINE,
        points: [{ time: Date.UTC(2024, 0, 1), price: 1000 }],
        style: { color: '#fff', width: 2, dash: 'solid', fillOpacity: 0 },
        text: '',
        locked: false,
      },
    ],
  });

  const text = serializeWorkspace(ws);
  const restored = parseWorkspace(text);
  assert.equal(restored.title, 'میزکار من');
  assert.equal(restored.charts[0].symbol, 'خودرو');
  assert.equal(restored.charts[0].drawings.length, 1);
  assert.equal(restored.charts[0].drawings[0].points[0].price, 1000);
});

test('parseWorkspace migrates a v1 document explicitly', () => {
  const legacy = {
    version: 1,
    title: 'legacy',
    layout: '1',
    charts: [{ id: 'chart-1', symbol: 'OLD', timeframe: '1D', chartType: 'line' }],
  };
  const ws = parseWorkspace(JSON.stringify(legacy));
  assert.equal(ws.schemaVersion, SCHEMA_VERSION);
  assert.equal(ws.charts[0].symbol, 'OLD');
  assert.equal(ws.charts[0].chartType, 'line');
  assert.equal(typeof ws.sync.crosshair, 'boolean', 'migration fills in the sync policy');
});

test('parseWorkspace refuses malformed JSON with a typed error', () => {
  assert.throws(() => parseWorkspace('{ not json'), WorkspaceError);
  assert.throws(() => parseWorkspace('{"schemaVersion":2}'), WorkspaceError);
});

test('WorkspaceStore persists, reloads and clears through injected storage', () => {
  const storage = new MemoryStorage();
  const store = new WorkspaceStore(storage);
  assert.equal(store.load(), null);

  const ws = createWorkspace({ layout: '1' });
  const bytes = store.save(ws);
  assert.ok(bytes > 0);
  assert.equal(storage.size, 1);

  const reloaded = store.load();
  assert.equal(reloaded.layout, '1');
  assert.equal(reloaded.charts.length, 1);

  store.clear();
  assert.equal(store.load(), null);
});

test('a corrupt stored workspace surfaces as a typed error, not a crash', () => {
  const storage = new MemoryStorage();
  storage.setItem('radar-chart:workspace', '{"schemaVersion":2,"layout":"9","charts":[]}');
  const store = new WorkspaceStore(storage);
  assert.throws(() => store.load(), WorkspaceError);
});

test('a v2 document migrates to v3: per-symbol drawing library, link groups, prefs', async () => {
  const { migrateWorkspace, LINK_GROUPS } = await import('../src/workspace.js');
  const v2 = {
    schemaVersion: 2, title: 'old', layout: '2h',
    sync: { crosshair: true, timeRange: true, symbol: false, timeframe: false },
    charts: [
      { id: 'chart-1', symbol: 'فولاد', timeframe: '1D', drawings: [{ id: 'd1', type: 'horizontal-line', points: [{ time: 1, price: 2 }], style: {} }] },
      { id: 'chart-2', symbol: 'فولاد', timeframe: '1h', drawings: [{ id: 'd1', type: 'horizontal-line', points: [{ time: 1, price: 2 }], style: {} }] },
    ],
  };
  const ws = parseWorkspace(JSON.stringify(v2));
  assert.equal(ws.schemaVersion, 3);
  assert.equal(ws.drawingsBySymbol['فولاد'].length, 1, 'duplicate ids are merged once');
  assert.ok(ws.charts.every((c) => c.linkSymbol === 'A' && c.linkTimeframe === 'A'));
  assert.equal(ws.prefs.calendar, 'jalali');
  assert.ok(LINK_GROUPS.includes('A'));
  assert.equal(migrateWorkspace(ws), ws, 'a current document passes through untouched');
});

test('v3 validation rejects a bad link group or a malformed drawing library', () => {
  const ws = createWorkspace({ layout: '1' });
  assert.throws(() => assertWorkspace({ ...ws, charts: [{ ...ws.charts[0], linkSymbol: 'Z' }] }), /link/);
  assert.throws(() => assertWorkspace({ ...ws, drawingsBySymbol: { X: [{ id: 'a', type: 'nope', points: [] }] } }), /unknown drawing type/);
  assert.throws(() => assertWorkspace({ ...ws, drawingsBySymbol: [] }), WorkspaceError);
  const round = parseWorkspace(serializeWorkspace({ ...ws, drawingsBySymbol: { X: [{ id: 'a', type: 'ray', points: [{ time: 1, price: 1 }, { time: 2, price: 2 }], style: {} }] }, prefs: { theme: 'light', digits: 'latin' } }));
  assert.equal(round.drawingsBySymbol.X[0].type, 'ray');
  assert.equal(round.prefs.theme, 'light');
  assert.equal(round.prefs.digits, 'latin');
});
