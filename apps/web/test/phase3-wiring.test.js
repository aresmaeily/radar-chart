/**
 * Phase 3 wiring: replay, multi-timeframe and packages through the real DOM
 * wiring, not just the controllers.
 *
 * The distinction matters. panels.test.js proves the rules; this file proves
 * the buttons are actually connected to them, that a replay visibly truncates
 * the series handed to the renderer, and that the package track and the RSL
 * program track are rendered as separate lists.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { mountApp, REQUIRED_IDS } from '../src/app.js';
import { FixtureAdapter } from '../../../packages/chart-core/src/data/adapter.js';
import { StubDocument, recordingChartFactory, MemoryStorage } from './dom-stub.js';

function page() {
  return StubDocument.withIds(REQUIRED_IDS);
}

function mount({ programs = () => [{ id: 'RSL_MOMENTUM', version: '1.2.0' }] } = {}) {
  const doc = page();
  const recorder = recordingChartFactory();
  const app = mountApp({
    document: doc,
    createChart: recorder.createChart,
    adapters: [new FixtureAdapter({ seed: 11 })],
    storage: new MemoryStorage(),
    autoLoad: false,
    programs,
  });
  return { doc, app, recorder };
}

const PKG = JSON.stringify({
  id: 'WiringTest',
  name: 'Wiring test',
  version: '1.0.0',
  inputs: [],
  steps: [
    { op: 'source', field: 'close', as: 'px' },
    { op: 'sma', of: 'px', period: 5, as: 'ma' },
  ],
  output: 'ma',
});

test('every Phase 3 control exists in the page and is required by the wiring', async () => {
  const { readFile } = await import('node:fs/promises');
  const { dirname, join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = dirname(fileURLToPath(import.meta.url));
  const html = await readFile(join(here, '..', 'index.html'), 'utf8');
  for (const id of REQUIRED_IDS) assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
});

test('replay refuses to start without data and says why', async () => {
  const { doc, app } = mount();
  doc.getElementById('replay-start').fire('click');
  assert.equal(app.replay.getState().active, false);
  assert.match(doc.getElementById('toast').textContent, /داده|data/);
});

test('starting replay truncates the series handed to the renderer', async () => {
  const { doc, app, recorder } = mount();
  await app.loadFor('chart-1');
  const fullBars = app.getState().charts[0].bars.length;
  assert.ok(fullBars > 10);

  doc.getElementById('replay-start').fire('click');
  const snapshot = app.replay.getState();
  assert.equal(snapshot.active, true);
  assert.ok(snapshot.visibleCount < fullBars);

  // The recorder captures what the chart was actually told to draw.
  const chart = recorder.charts.at(-1).__record;
  const drawn = chart.series.find((s) => s.options && s.kind)?.data ?? [];
  assert.equal(drawn.length, snapshot.visibleCount, 'renderer drew more bars than the replay cursor allows');
});

test('the replay controls advance and rewind through the real buttons', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('replay-start').fire('click');

  const before = app.replay.getState().cursor;
  doc.getElementById('replay-forward').fire('click');
  assert.equal(app.replay.getState().cursor, before + 1);
  doc.getElementById('replay-back').fire('click');
  assert.equal(app.replay.getState().cursor, before);

  const seek = doc.getElementById('replay-seek');
  seek.value = '0';
  seek.fire('change');
  assert.equal(app.replay.getState().cursor, 0);
});

test('speed changes reach the session and the status line', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('replay-start').fire('click');
  const speed = doc.getElementById('replay-speed');
  speed.value = '5x';
  speed.fire('change');
  assert.equal(app.replay.getState().speed, '5x');
  assert.match(doc.getElementById('replay-status').textContent, /5x/);
});

test('replay of a derived construction refuses backward stepping in the UI', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  app.dispatch({ type: 'chart/set-type', chartType: 'renko' });
  doc.getElementById('replay-start').fire('click');
  app.replay.stepForward();
  const cursor = app.replay.getState().cursor;
  doc.getElementById('replay-back').fire('click');
  assert.equal(app.replay.getState().cursor, cursor);
  assert.match(doc.getElementById('toast').textContent, /renko|checkpoint/i);
});

test('MTF reports closed bars for a coarser timeframe and refuses a finer one', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  const select = doc.getElementById('mtf-select');
  // The fixture is daily, so the weekly frame is the first genuinely coarser one.
  select.value = '1W';
  doc.getElementById('mtf-apply').fire('click');
  const state = app.mtf.getState();
  assert.equal(state.refusal, null);
  assert.ok(state.higherCount > 0);
  assert.match(doc.getElementById('mtf-status').textContent, /1W/);

  // 4h and 1D are not coarser than the daily base: the panel must say so.
  select.value = '4h';
  doc.getElementById('mtf-apply').fire('click');
  assert.equal(app.mtf.getState().refusal.code, 'MTF_TIMEFRAME_NOT_COARSER');
  assert.match(doc.getElementById('mtf-status').textContent, /not coarser/);
});

test('installing a package from the panel renders it on the package track only', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('package-input').value = PKG;
  doc.getElementById('package-install').fire('click');

  const chips = doc.getElementById('package-list').children;
  assert.equal(chips.length, 1);
  assert.equal(chips[0].textContent.startsWith('WiringTest@1.0.0'), true);
  assert.equal(chips[0].dataset.track, 'package');

  const programs = doc.getElementById('program-list').children;
  assert.equal(programs.length, 1);
  assert.equal(programs[0].dataset.track, 'rsl-program');
  assert.equal(app.packages.getState().packages.length, 1);
});

test('a bad package shows the validation message and installs nothing', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('package-input').value = '{"id":"no"}';
  doc.getElementById('package-install').fire('click');
  assert.equal(app.packages.getState().packages.length, 0);
  assert.ok(doc.getElementById('package-status').textContent.length > 0);
  assert.match(doc.getElementById('package-status').className, /warn/);
});

test('removing a package from its chip empties both the list and the registry', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('package-input').value = PKG;
  doc.getElementById('package-install').fire('click');

  const chip = doc.getElementById('package-list').children[0];
  const remove = chip.children.find((c) => c.className === 'chip-remove');
  remove.fire('click');
  assert.equal(doc.getElementById('package-list').children.length, 0);
  assert.equal(app.packages.getState().packages.length, 0);
});

test('the RSL program list is read-only and cannot be populated by a package install', async () => {
  const { doc, app } = mount();
  await app.loadFor('chart-1');
  doc.getElementById('package-input').value = PKG;
  doc.getElementById('package-install').fire('click');

  const programs = doc.getElementById('program-list');
  assert.equal(programs.children.length, 1);
  assert.equal(programs.children[0].textContent.startsWith('RSL_MOMENTUM'), true);
  // No remove control exists on a program chip: programs are owned by the
  // service, not by this browser session.
  assert.equal(programs.children[0].children.some((c) => c.className === 'chip-remove'), false);
});
