/**
 * D13 — web workspace import/export: atomic apply + rollback (unit), and the
 * real app wiring through mountApp (export → reset → import, corrupted file
 * rejected with state untouched, persist failure rolled back, picker size
 * guard, drag-and-drop).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mountApp, REQUIRED_IDS } from '../src/app.js';
import { APP_VERSION, WORKSPACE_FILE_NAME, createWorkspaceIO, describeImportError, mountWorkspaceIO } from '../src/workspace-io.js';
import { FixtureAdapter } from '../../../packages/chart-core/src/data/adapter.js';
import { createWorkspace, defaultChartConfig } from '../../../packages/chart-core/src/workspace.js';
import { WorkspaceFileError, exportWorkspaceFile, payloadOf, workspaceChecksum } from '../../../packages/chart-core/src/workspace-io.js';
import { DRAWING_TYPES, pointsRequired } from '../../../packages/chart-core/src/drawings.js';
import { StubDocument, StubElement, recordingChartFactory, MemoryStorage } from './dom-stub.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PERSIAN = /[\u0600-\u06FF]/;
const tick = () => new Promise((r) => setTimeout(r, 0));

function mount(storage = new MemoryStorage()) {
  const recorder = recordingChartFactory();
  const doc = StubDocument.withIds(REQUIRED_IDS);
  const app = mountApp({ document: doc, createChart: recorder.createChart, adapters: [new FixtureAdapter({ seed: 5 })], storage, autoLoad: false });
  return { doc, app, storage };
}

/** A rich workspace: 16 charts, every drawing tool, indicators with params, link groups, non-default prefs/sync. */
function richWorkspace() {
  const symbols = ['فولاد', 'شستا', 'خودرو', 'وبملت'];
  const types = ['candlestick', 'line', 'area', 'heikin-ashi', 'renko', 'baseline', 'ohlc-bars', 'kagi'];
  const tfs = ['1m', '5m', '15m', '1h', '4h', '1D', '1W', '100R'];
  const charts = Array.from({ length: 16 }, (_, i) => defaultChartConfig({
    id: `chart-${i + 1}`,
    symbol: symbols[i % symbols.length],
    timeframe: tfs[i % tfs.length],
    chartType: types[i % types.length],
    indicators: i % 3 === 0 ? [{ id: 'RSI', params: { period: 9 + i } }, { id: 'MACD', params: { fast: 8, slow: 21, signal: 5 } }] : i % 3 === 1 ? [{ id: 'BOLLINGER', params: { period: 30, mult: 2.5 } }] : [],
    linkSymbol: [null, 'A', 'B', 'C'][i % 4],
    linkTimeframe: [null, 'D', 'A', 'B'][i % 4],
  }));
  const drawings = DRAWING_TYPES.map((type, k) => ({
    id: `d${k + 1}`,
    type,
    points: Array.from({ length: type === 'brush' ? 6 : pointsRequired(type) }, (_, j) => ({ time: 1_700_000_000 + j * 86400, price: 100 + k + j })),
    style: { color: '#ff9800', width: 2, dash: k % 2 ? 'dashed' : 'solid', fillOpacity: 0.3 },
    text: type === 'text' ? 'حمایت کلیدی' : '',
    locked: k === 3,
    hidden: k === 4,
    groupId: k < 2 ? 'g1' : null,
    createdAt: '2026-12-01T00:00:00.000Z',
  }));
  const ws = createWorkspace({
    layout: '16',
    charts,
    sync: { crosshair: false, timeRange: true, symbol: true, timeframe: false, indicators: true },
    drawingsBySymbol: { 'فولاد': drawings, 'شستا': drawings.slice(0, 3) },
    prefs: { theme: 'light', locale: 'fa', digits: 'latin', calendar: 'gregorian', magnet: true },
  });
  return { ...ws, activeChartId: 'chart-7' };
}

function rendered(app) {
  const s = app.getState();
  return {
    layout: s.layout,
    active: s.activeChartId,
    sync: s.sync,
    prefs: app.getPrefs(),
    charts: s.charts.map((c) => ({ id: c.id, symbol: c.symbol, timeframe: c.timeframe, chartType: c.chartType, indicators: c.indicators, linkSymbol: c.linkSymbol, linkTimeframe: c.linkTimeframe })),
    drawings: Object.fromEntries(s.charts.map((c) => [c.symbol, app.drawingStoreFor(c.id).list().map((d) => ({ ...d }))])),
  };
}

// ---------------------------------------------------------------------------

test('APP_VERSION stamped into exports equals the repo-root VERSION (single source)', async () => {
  const version = (await readFile(join(HERE, '..', '..', '..', 'VERSION'), 'utf8')).trim();
  assert.equal(APP_VERSION, version);
});

test('createWorkspaceIO: a valid file is applied then committed, in that order', () => {
  const calls = [];
  const io = createWorkspaceIO({
    snapshot: () => createWorkspace({ layout: '2h' }),
    capture: () => { calls.push('capture'); return 'S'; },
    restore: () => calls.push('restore'),
    apply: (ws) => calls.push(`apply:${ws.layout}`),
    commit: () => calls.push('commit'),
  });
  const text = io.exportText();
  assert.equal(JSON.parse(text).app_version, APP_VERSION);
  const out = io.importInput(text);
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ['capture', 'apply:2h', 'commit']);
});

test('createWorkspaceIO: an invalid file never reaches capture/apply/commit', () => {
  const calls = [];
  const io = createWorkspaceIO({ snapshot: () => null, capture: () => calls.push('capture'), restore: () => calls.push('restore'), apply: () => calls.push('apply'), commit: () => calls.push('commit') });
  for (const bad of ['', '{', '[]', '{"schemaVersion":3,"layout":"5"}', new Uint8Array([0, 1, 2])]) {
    const out = io.importInput(bad);
    assert.equal(out.ok, false);
    assert.ok(out.error instanceof WorkspaceFileError);
    assert.match(describeImportError(out.error), PERSIAN);
  }
  assert.equal(io.importInput('{}', { size: 9 * 1048576 }).error.code, 'TOO_LARGE');
  assert.deepEqual(calls, []);
});

test('createWorkspaceIO: a failure while applying or committing restores the captured state', () => {
  for (const failAt of ['apply', 'commit']) {
    const calls = [];
    const io = createWorkspaceIO({
      snapshot: () => null,
      capture: () => 'SNAP',
      restore: (s) => calls.push(`restore:${s}`),
      apply: () => { calls.push('apply'); if (failAt === 'apply') throw new Error('boom'); },
      commit: () => { calls.push('commit'); if (failAt === 'commit') throw new Error('quota'); },
    });
    const out = io.importInput(exportWorkspaceFile(createWorkspace(), {}));
    assert.equal(out.ok, false);
    assert.equal(out.rolledBack, true);
    assert.equal(calls.at(-1), 'restore:SNAP');
    assert.match(describeImportError(out.error), /هیچ تغییری اعمال نشد/);
  }
});

test('app: export → reset → import restores the full rendered state (16 charts, all tools, params, sync, prefs)', async () => {
  const { app, doc } = mount();
  const source = richWorkspace();
  const first = app.workspaceIO.importInput(exportWorkspaceFile(source, {}));
  assert.equal(first.ok, true, first.error?.message);
  const before = rendered(app);
  assert.equal(before.layout, '16');
  assert.equal(before.charts.length, 16);
  assert.equal(before.active, 'chart-7');
  assert.equal(before.prefs.theme, 'light');
  assert.equal(before.drawings['فولاد'].length, DRAWING_TYPES.length);

  const text = app.workspaceIO.exportText();
  const file = JSON.parse(text);
  assert.equal(file.version, 3);
  assert.equal(file.checksum, workspaceChecksum(payloadOf(file)));

  doc.getElementById('reset-button').fire('click');
  assert.equal(app.getState().layout, '1');

  const out = app.workspaceIO.importInput(text);
  assert.equal(out.ok, true, out.error?.message);
  assert.deepEqual(rendered(app), before);
  // persisted: a fresh mount on the same storage hydrates the same state
  assert.ok(app.hydrate());
  assert.deepEqual(rendered(app), before);
});

test('app: a corrupted or invalid file leaves state, storage and drawings untouched', () => {
  const { app, storage } = mount();
  app.workspaceIO.importInput(exportWorkspaceFile(richWorkspace(), {}));
  const stateRef = app.getState();
  const before = rendered(app);
  const stored = storage.getItem('radar-chart:workspace');
  const good = exportWorkspaceFile(createWorkspace({ layout: '4' }), {});
  const flipped = good.replace('"TEST"', '"TESU"');
  for (const bad of [good.slice(0, 300), flipped, '{"schemaVersion":3,"layout":"5"}', 'time,close\n1,2', JSON.stringify({ ...JSON.parse(good), extra: 1 })]) {
    const out = app.workspaceIO.importInput(bad);
    assert.equal(out.ok, false);
    assert.equal(app.getState(), stateRef, 'state object is the same reference');
    assert.deepEqual(rendered(app), before);
    assert.equal(storage.getItem('radar-chart:workspace'), stored);
  }
});

test('app: when persisting the imported workspace fails, the previous state is restored', () => {
  const storage = new MemoryStorage();
  const { app } = mount(storage);
  app.workspaceIO.importInput(exportWorkspaceFile(richWorkspace(), {}));
  const before = rendered(app);
  const stored = storage.getItem('radar-chart:workspace');
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const out = app.workspaceIO.importInput(exportWorkspaceFile(createWorkspace({ layout: '2v' }), {}));
  assert.equal(out.ok, false);
  assert.equal(out.rolledBack, true);
  assert.deepEqual(rendered(app), before);
  assert.equal(storage.getItem('radar-chart:workspace'), stored);
});

test('UI: picker refuses an oversized file without reading it; drop accepts a JSON workspace and refuses other files', async () => {
  const toasts = [];
  const downloads = [];
  const exportButton = new StubElement('button');
  const importInput = new StubElement('input');
  const drop = new StubElement('div');
  let applied = null;
  const io = mountWorkspaceIO({
    exportButton, importInput, dropTarget: drop,
    download: (name, text) => downloads.push({ name, text }),
    toast: (m) => toasts.push(m),
    snapshot: () => createWorkspace({ layout: '3' }),
    capture: () => null, restore: () => {}, apply: (ws) => { applied = ws; },
  });

  exportButton.fire('click');
  assert.equal(downloads[0].name, WORKSPACE_FILE_NAME);
  const text = downloads[0].text;

  let read = false;
  const huge = { name: 'ws.json', size: 50 * 1048576, arrayBuffer: async () => { read = true; return new ArrayBuffer(0); } };
  const target = { files: [huge], value: 'x' };
  importInput.fire('change', { target });
  await tick();
  assert.equal(read, false, 'an oversized file is never read');
  assert.match(toasts.at(-1), /میزکار نامعتبر: حجم فایل/);
  assert.equal(target.value, '');
  assert.equal(drop.getAttribute('data-workspace-import'), 'TOO_LARGE');

  const file = (name, body) => ({ name, size: body.length, arrayBuffer: async () => new TextEncoder().encode(body).buffer });
  drop.fire('dragover', { dataTransfer: { types: ['Files'] } });
  assert.ok(drop.classList.contains('workspace-drop-active'));
  drop.fire('drop', { dataTransfer: { types: ['Files'], files: [file('prices.csv', 'a,b\n1,2')] } });
  await tick();
  assert.match(toasts.at(-1), /فقط فایل JSON/);
  assert.equal(applied, null);

  drop.fire('drop', { dataTransfer: { types: ['Files'], files: [file('ws.json', text)] } });
  await tick(); await tick();
  assert.equal(applied?.layout, '3');
  assert.match(toasts.at(-1), /میزکار وارد شد/);
  assert.equal(drop.getAttribute('data-workspace-import'), 'ok');
  assert.ok(!drop.classList.contains('workspace-drop-active'));
  io.destroy();
});
