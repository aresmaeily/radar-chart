import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mountApp, REQUIRED_IDS } from '../src/app.js';
import { FixtureAdapter, CsvImportAdapter } from '../../../packages/chart-core/src/data/adapter.js';
import { StubDocument, recordingChartFactory, MemoryStorage } from './dom-stub.js';

const HERE = dirname(fileURLToPath(import.meta.url));

function page() {
  return StubDocument.withIds(REQUIRED_IDS);
}

function mount({ doc = page(), adapters = [new FixtureAdapter({ seed: 5 })], storage = new MemoryStorage() } = {}) {
  const recorder = recordingChartFactory();
  const app = mountApp({
    document: doc,
    createChart: recorder.createChart,
    adapters,
    storage,
    autoLoad: false,
  });
  return { doc, app, recorder, storage, adapters };
}

test('index.html contains every element the wiring requires', async () => {
  const html = await readFile(join(HERE, '..', 'index.html'), 'utf8');
  const missing = REQUIRED_IDS.filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missing, [], `index.html is missing: ${missing.join(', ')}`);
});

test('mounting fails loudly when the page is missing an element', () => {
  const doc = page();
  const node = doc.getElementById('trust-badge');
  doc.elements.delete('trust-badge');
  doc.body.removeChild(node);
  const recorder = recordingChartFactory();
  assert.throws(
    () => mountApp({ document: doc, createChart: recorder.createChart, adapters: [new FixtureAdapter()], storage: new MemoryStorage() }),
    /missing required element #trust-badge/,
  );
});

test('the page starts in the idle state with an explanatory overlay, not a blank canvas', () => {
  const { doc, app } = mount();
  assert.equal(app.getState().status, 'idle');
  assert.equal(doc.getElementById('state-overlay').className, 'state-overlay empty');
  assert.match(doc.getElementById('state-message').textContent, /نماد/);
  assert.equal(doc.getElementById('chart-grid').className, 'chart-grid layout-1');
});

test('a successful load creates one chart, sets bars and updates the trust badge', async () => {
  const { doc, app, recorder } = mount();
  await app.loadFor('chart-1');

  assert.equal(app.getState().status, 'ready');
  assert.equal(recorder.charts.length, 1);
  const seriesCalls = recorder.calls.filter((c) => c.op === 'addSeries');
  assert.ok(seriesCalls.length >= 2, 'price and volume series are both created');
  assert.equal(doc.getElementById('trust-badge').className, 'trust-badge synthetic');
  assert.equal(doc.getElementById('trust-badge').textContent, 'داده ساختگی/کاغذی');
  assert.equal(doc.getElementById('state-overlay').className, 'state-overlay hidden');
  assert.match(doc.getElementById('status-line').textContent, /کندل/);
});

test('changing the symbol reloads every chart in its link group and keeps cards in sync', async () => {
  // Charts start unlinked since wave 2; the two charts join symbol group A.
  const { app, doc } = mount();
  await app.dispatch({ type: 'layout/set', layout: '2h' });
  for (const chartId of ['chart-1', 'chart-2']) app.dispatch({ type: 'chart/set-link', chartId, channel: 'symbol', group: 'A' });
  await app.loadFor('chart-1');

  doc.getElementById('symbol-select').value = 'خودرو';
  doc.getElementById('symbol-select').fire('change', { target: { value: 'خودرو' } });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(app.getState().charts.map((c) => c.symbol), ['خودرو', 'خودرو']);
});

test('a 4-chart layout produces four containers and four chart instances', async () => {
  const { app, recorder, doc } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('layout-4').fire('click');

  assert.equal(app.getState().charts.length, 4);
  const slots = doc.getElementById('chart-grid').findAll((el) => el.className.includes('chart-slot'));
  assert.equal(slots.length, 4);
  assert.equal(recorder.charts.length, 4);
  assert.equal(doc.getElementById('layout-4').getAttribute('aria-pressed'), 'true');
  assert.equal(doc.getElementById('layout-1').getAttribute('aria-pressed'), 'false');
});

test('switching layout does not rebuild charts that already exist', async () => {
  const { app, recorder, doc } = mount();
  await app.loadFor('chart-1');
  const createdAfterLoad = recorder.charts.length;
  doc.getElementById('layout-2v').fire('click');
  doc.getElementById('layout-1').fire('click');
  assert.equal(recorder.charts.length, createdAfterLoad + 1, 'only chart-2 was created on the way up');
});

test('an empty series shows the empty state with a clear message', async () => {
  const empty = { sourceKind: 'fixture', getSeries: () => ({ symbol: 'EMPTY', timeframe: '1D', bars: [], provenance: 'SEEDED_FIXTURE', verified: false }) };
  const { app, doc } = mount({ adapters: [empty] });
  await app.loadFor('chart-1');
  assert.equal(app.getState().status, 'empty');
  assert.equal(doc.getElementById('state-overlay').className, 'state-overlay empty');
  assert.match(doc.getElementById('state-message').textContent, /داده‌ای وجود ندارد/);
});

test('a failing adapter shows the error state and the message verbatim', async () => {
  const broken = { sourceKind: 'fixture', getSeries: () => { throw new Error('provider unreachable'); } };
  const { app, doc } = mount({ adapters: [broken] });
  await app.loadFor('chart-1');
  assert.equal(app.getState().status, 'error');
  assert.equal(doc.getElementById('state-overlay').className, 'state-overlay error');
  assert.match(doc.getElementById('state-message').textContent, /provider unreachable/);
  assert.match(doc.getElementById('state-message').textContent, /CSV/, 'the error tells the user what they can do instead');
});

test('adding an indicator renders a removable chip and redraws the chart', async () => {
  const { app, doc, recorder } = mount();
  await app.loadFor('chart-1');
  const before = recorder.calls.filter((c) => c.op === 'addSeries').length;

  doc.getElementById('indicator-select').value = 'RSI';
  doc.getElementById('indicator-add').fire('click');

  const chips = doc.getElementById('indicator-list').children;
  assert.equal(chips.length, 1);
  assert.equal(chips[0].textContent, 'RSI');
  assert.ok(recorder.calls.filter((c) => c.op === 'addSeries').length > before, 'the RSI pane was added');

  chips[0].children.at(-1).fire('click');
  assert.equal(doc.getElementById('indicator-list').children.length, 0);
});

test('the drawing toolbar creates a horizontal line from one click', async () => {
  const { app, doc } = mount();
  await app.loadFor('chart-1');

  const toolbar = doc.getElementById('drawing-toolbar');
  const horizontal = toolbar.findAll((el) => el.tagName === 'BUTTON' && el.dataset.tool === 'horizontal-line')[0];
  horizontal.fire('click');

  const slot = doc.getElementById('chart-grid').findAll((el) => el.className.includes('chart-slot'))[0];
  slot.offsetX = 120;
  slot.offsetY = 300;
  slot.fire('click', { offsetX: 120, offsetY: 300 });

  const drawings = app.drawingStoreFor('chart-1').list();
  assert.equal(drawings.length, 1);
  assert.equal(drawings[0].type, 'horizontal-line');
  assert.ok(Number.isFinite(drawings[0].points[0].price));
});

test('a two-point drawing waits for the second click', async () => {
  const { app, doc } = mount();
  await app.loadFor('chart-1');
  const toolbar = doc.getElementById('drawing-toolbar');
  toolbar.findAll((el) => el.dataset.tool === 'trend-line')[0].fire('click');
  const slot = doc.getElementById('chart-grid').findAll((el) => el.className.includes('chart-slot'))[0];

  slot.fire('click', { offsetX: 60, offsetY: 200 });
  assert.equal(app.drawingStoreFor('chart-1').list().length, 0, 'one point is not a drawing');
  slot.fire('click', { offsetX: 240, offsetY: 260 });
  assert.equal(app.drawingStoreFor('chart-1').list().length, 1);
});

test('the workspace is persisted and rehydrated on the next mount', async () => {
  const storage = new MemoryStorage();
  const first = mount({ storage });
  await first.app.loadFor('chart-1');
  first.doc.getElementById('layout-2v').fire('click');
  first.app.dispatch({ type: 'indicator/add', indicatorId: 'SMA' });
  first.app.persist();
  assert.ok(storage.map.size === 1, 'one workspace document was written');

  const second = mount({ storage });
  const state = second.app.getState();
  assert.equal(state.layout, '2v');
  assert.equal(state.charts.length, 2);
  assert.equal(state.charts[0].indicators[0].id, 'SMA');
});

test('a corrupt saved workspace is ignored instead of breaking the page', () => {
  const storage = new MemoryStorage();
  storage.setItem('radar-chart:workspace', '{"schemaVersion":2,"layout":"9"}');
  const { app, doc } = mount({ storage });
  assert.equal(app.getState().layout, '1');
  assert.equal(doc.getElementById('state-overlay').className, 'state-overlay empty');
});

test('reset clears storage, drawings and state', async () => {
  const storage = new MemoryStorage();
  const { app, doc } = mount({ storage });
  await app.loadFor('chart-1');
  doc.getElementById('layout-4').fire('click');
  app.persist();
  doc.getElementById('reset-button').fire('click');
  assert.equal(app.getState().layout, '1');
  assert.equal(app.getState().charts.length, 1);
  assert.equal(storage.map.size, 0);
});

test('the locale toggle switches direction-bearing text without reloading', async () => {
  const { app, doc } = mount({ adapters: [new FixtureAdapter({ seed: 5 })] });
  await app.loadFor('chart-1');
  assert.match(doc.getElementById('status-line').textContent, /کندل/);
  doc.getElementById('locale-toggle').fire('click');
  assert.match(doc.getElementById('status-line').textContent, /bars/);
  assert.equal(doc.getElementById('trust-badge').textContent, 'Synthetic or paper');
});

test('CSV import replaces the series and labels it user-imported', async () => {
  const { app, doc } = mount();
  await app.loadFor('chart-1');

  const csv = ['time,open,high,low,close,volume', '1704067200000,10,12,9,11,100', '1704153600000,11,13,10,12,120'].join('\n');
  const file = { name: 'my-data.csv', text: async () => csv };
  doc.getElementById('import-input').fire('change', { target: { files: [file] } });
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(app.getState().status, 'ready');
  assert.equal(doc.getElementById('trust-badge').className, 'trust-badge imported');
  assert.equal(doc.getElementById('trust-badge').textContent, 'واردشده توسط کاربر');
  assert.equal(app.getState().charts[0].bars.length, 2);
});

test('a malformed CSV import surfaces an error rather than corrupting the chart', async () => {
  const { app, doc } = mount();
  await app.loadFor('chart-1');
  const file = { name: 'broken.csv', text: async () => 'nonsense' };
  doc.getElementById('import-input').fire('change', { target: { files: [file] } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(app.getState().status, 'error');
  assert.match(app.getState().error, /header/);
});

test('the chart type picker re-renders the price series with the new style', async () => {
  const { app, doc, recorder } = mount();
  await app.loadFor('chart-1');
  const before = recorder.calls.filter((c) => c.op === 'addSeries').length;
  doc.getElementById('chart-type-select').value = 'line';
  doc.getElementById('chart-type-select').fire('change', { target: { value: 'line' } });
  const after = recorder.calls.filter((c) => c.op === 'addSeries');
  assert.ok(after.length > before);
  assert.ok(after.slice(before).some((c) => c.kind === 'Line'), 'a line price series was created');
});

test('sync checkboxes drive the sync policy used by the crosshair handlers', async () => {
  const { app, doc } = mount();
  await app.loadFor('chart-1');
  assert.equal(app.getState().sync.crosshair, true);
  const checkbox = doc.getElementById('sync-crosshair');
  checkbox.checked = false;
  checkbox.fire('change', { target: { checked: false } });
  assert.equal(app.getState().sync.crosshair, false);
});

test('destroy removes listeners and charts, leaving no live references', async () => {
  const { app, recorder, doc } = mount();
  await app.loadFor('chart-1');
  app.destroy();
  assert.equal(doc.getElementById('layout-1').listeners.get('click')?.size ?? 0, 0);
  assert.equal(recorder.calls.filter((c) => c.op === 'createChart').length, recorder.charts.length);
});
