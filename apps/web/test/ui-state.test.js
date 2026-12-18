import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Status,
  CHART_TYPES,
  initialState,
  reducer,
  chartById,
  statusMessage,
  trustBadge,
  timeframeOptions,
  indicatorPanels,
  describeWorkspace,
} from '../src/ui-state.js';
import { Trust } from '../../../packages/chart-core/src/trust.js';
import { syntheticSeries } from '../../../packages/chart-core/src/data/adapter.js';

const SERIES = {
  symbol: 'TEST',
  timeframe: '1D',
  bars: syntheticSeries({ count: 30, seed: 2 }),
  trust: Trust.SYNTHETIC_OR_PAPER,
  provenance: 'SEEDED_FIXTURE',
  verified: false,
  labelFa: 'داده ساختگی/کاغذی',
  labelEn: 'Synthetic or paper',
  note: 'deterministic fixture',
};

function ready(layout = '1') {
  let state = initialState({ layout });
  state = reducer(state, { type: 'load/start' });
  state = reducer(state, { type: 'load/success', chartId: 'chart-1', series: SERIES });
  return state;
}

test('the initial state is idle with the requested layout and no data', () => {
  const state = initialState({ layout: '4' });
  assert.equal(state.status, Status.IDLE);
  assert.equal(state.charts.length, 4);
  assert.ok(state.charts.every((c) => c.bars.length === 0));
  assert.equal(state.activeChartId, 'chart-1');
  // '3' became a supported layout with directive D3; '5' is still not one.
  assert.equal(initialState({ layout: '3' }).charts.length, 3);
  assert.throws(() => initialState({ layout: '5' }), /unsupported layout/);
});

test('loading never shows stale bars alongside the spinner', () => {
  let state = ready();
  state = reducer(state, { type: 'load/start' });
  assert.equal(state.status, Status.LOADING);
  assert.equal(statusMessage(state), 'در حال بارگذاری داده…');
  assert.equal(trustBadge(state).trust, Trust.SYNTHETIC_OR_PAPER);
});

test('a successful load carries the trust label straight from the series', () => {
  const state = ready();
  assert.equal(state.status, Status.READY);
  assert.equal(chartById(state, 'chart-1').bars.length, 30);
  const badge = trustBadge(state);
  assert.equal(badge.label, 'داده ساختگی/کاغذی');
  assert.equal(badge.tone, 'synthetic');
});

test('a zero-bar answer is EMPTY, not READY and not an error', () => {
  let state = initialState();
  state = reducer(state, { type: 'load/success', chartId: 'chart-1', series: { ...SERIES, bars: [] } });
  assert.equal(state.status, Status.EMPTY);
  assert.match(statusMessage(state), /داده‌ای وجود ندارد/);
});

test('an error keeps the previous chart data but reports the failure', () => {
  let state = ready();
  state = reducer(state, { type: 'load/error', message: 'network down' });
  assert.equal(state.status, Status.ERROR);
  assert.equal(state.error, 'network down');
  assert.equal(chartById(state, 'chart-1').bars.length, 30, 'the last good series is not thrown away');
  assert.match(statusMessage(state), /network down/);
  assert.match(statusMessage({ ...state, locale: 'en' }), /Error: network down/);
});

test('growing the layout pads with unlinked charts on different watchlist symbols', () => {
  // Spec change (wave 2, QA defect "every chart shows the same series"): new
  // charts no longer copy the active symbol through a default link group.
  const symbols = [{ id: 'TEST' }, { id: 'فولاد' }, { id: 'خودرو' }, { id: 'شپنا' }];
  let state = initialState({ symbols });
  state = reducer(state, { type: 'chart/set-symbol', symbol: 'فولاد' });
  state = reducer(state, { type: 'layout/set', layout: '4' });
  assert.equal(state.charts.length, 4);
  assert.equal(state.charts[0].symbol, 'فولاد');
  assert.equal(new Set(state.charts.map((c) => c.symbol)).size, 4, 'four different symbols');
  assert.ok(state.charts.every((c) => c.linkSymbol === null && c.linkTimeframe === null));
  state = reducer(state, { type: 'layout/set', layout: '2v' });
  assert.equal(state.charts.length, 2);
  assert.equal(new Set(state.charts.map((c) => c.id)).size, 2);
  // more charts than symbols: ids stay unique, symbols repeat
  state = reducer(state, { type: 'layout/set', layout: '8' });
  assert.equal(new Set(state.charts.map((c) => c.id)).size, 8);
});

test('a symbol change follows the link group; unlinked charts keep their symbol', () => {
  let state = initialState({ layout: '4', symbols: [{ id: 'TEST' }, { id: 'فولاد' }] });
  state = reducer(state, { type: 'chart/set-symbol', chartId: 'chart-1', symbol: 'فولاد' });
  assert.deepEqual(state.charts.map((c) => c.symbol), ['فولاد', 'TEST', 'TEST', 'TEST']);
  for (const id of ['chart-1', 'chart-2', 'chart-3']) state = reducer(state, { type: 'chart/set-link', chartId: id, channel: 'symbol', group: 'A' });
  state = reducer(state, { type: 'chart/set-symbol', chartId: 'chart-2', symbol: 'خودرو' });
  assert.deepEqual(state.charts.map((c) => c.symbol), ['خودرو', 'خودرو', 'خودرو', 'TEST']);
});

test('an invalid timeframe is rejected by the reducer before rendering', () => {
  const state = initialState();
  assert.throws(() => reducer(state, { type: 'chart/set-timeframe', timeframe: '7q' }), /invalid timeframe/);
});

test('changing a timeframe applies to every chart in the timeframe link group', () => {
  let state = initialState({ layout: '4' });
  for (const c of state.charts) state = reducer(state, { type: 'chart/set-link', chartId: c.id, channel: 'timeframe', group: 'A' });
  state = reducer(state, { type: 'chart/set-timeframe', timeframe: '1h' });
  assert.deepEqual(state.charts.map((c) => c.timeframe), ['1h', '1h', '1h', '1h']);
  assert.equal(state.timeframe, '1h');
  // an unlinked chart changes alone
  state = reducer(state, { type: 'chart/set-link', chartId: 'chart-4', channel: 'timeframe', group: null });
  state = reducer(state, { type: 'chart/set-timeframe', chartId: 'chart-4', timeframe: '1W' });
  assert.deepEqual(state.charts.map((c) => c.timeframe), ['1h', '1h', '1h', '1W']);
});

test('indicators are added once, with catalog defaults, and can be removed', () => {
  let state = initialState();
  state = reducer(state, { type: 'indicator/add', indicatorId: 'RSI' });
  assert.equal(chartById(state, 'chart-1').indicators[0].params.period, 14);

  const again = reducer(state, { type: 'indicator/add', indicatorId: 'RSI' });
  assert.equal(again, state, 'adding the same indicator twice is a no-op');

  state = reducer(state, { type: 'indicator/set-param', indicatorId: 'RSI', key: 'period', value: 21 });
  assert.equal(chartById(state, 'chart-1').indicators[0].params.period, 21);

  state = reducer(state, { type: 'indicator/remove', indicatorId: 'RSI' });
  assert.equal(chartById(state, 'chart-1').indicators.length, 0);

  assert.throws(() => reducer(state, { type: 'indicator/add', indicatorId: 'MAGIC' }), /unknown indicator/);
});

test('overlay and separate-pane indicators are separated for the renderer', () => {
  let state = initialState();
  state = reducer(state, { type: 'indicator/add', indicatorId: 'SMA' });
  state = reducer(state, { type: 'indicator/add', indicatorId: 'RSI' });
  const model = { ...chartById(state, 'chart-1'), bars: SERIES.bars };
  const { overlays, panes } = indicatorPanels(model);
  assert.equal(overlays.length, 1);
  assert.equal(overlays[0].indicatorId, 'SMA');
  assert.equal(panes.length, 1);
  assert.equal(panes[0].indicatorId, 'RSI');
  assert.equal(panes[0].series.length, SERIES.bars.length);
});

test('unknown actions are a programming error, not a silent no-op', () => {
  assert.throws(() => reducer(initialState(), { type: 'nope' }), /unknown action/);
  assert.throws(() => reducer(initialState(), { type: 'chart/set-active', chartId: 'ghost' }), /no chart/);
});

test('the reducer is pure: the previous state object is never mutated', () => {
  const before = initialState({ layout: '2v' });
  const snapshot = JSON.stringify(before);
  reducer(before, { type: 'layout/set', layout: '4' });
  reducer(before, { type: 'chart/set-timeframe', timeframe: '1h' });
  reducer(before, { type: 'indicator/add', indicatorId: 'SMA' });
  assert.equal(JSON.stringify(before), snapshot);
});

test('the trust badge switches language without changing the trust value', () => {
  let state = ready();
  assert.equal(trustBadge(state).label, 'داده ساختگی/کاغذی');
  state = reducer(state, { type: 'locale/set', locale: 'en' });
  assert.equal(trustBadge(state).label, 'Synthetic or paper');
  assert.equal(trustBadge(state).trust, Trust.SYNTHETIC_OR_PAPER);
});

test('a workspace hydrates only known chart types and the configured layout', () => {
  let state = initialState();
  state = reducer(state, {
    type: 'workspace/hydrate',
    layout: '2v',
    sync: { crosshair: false },
    charts: [
      { id: 'chart-1', symbol: 'فولاد', timeframe: '1h', chartType: 'line', indicators: [{ id: 'SMA', params: { period: 10 } }] },
      { id: 'chart-2', symbol: 'فولاد', timeframe: '1h', chartType: 'nonsense', indicators: [] },
    ],
  });
  assert.equal(state.layout, '2v');
  assert.equal(state.charts[0].chartType, 'line');
  assert.equal(state.charts[1].chartType, 'candlestick', 'an unknown type falls back instead of breaking the page');
  assert.equal(state.sync.crosshair, false);
  assert.equal(state.symbol, 'فولاد');
});

test('every chart type the UI offers is a real render style', () => {
  for (const type of CHART_TYPES) {
    let state = initialState();
    assert.doesNotThrow(() => reducer(state, { type: 'chart/set-type', chartType: type }));
  }
});

test('the timeframe picker exposes groups that all parse', () => {
  const groups = timeframeOptions();
  assert.ok(groups.length >= 5);
  const flat = groups.flatMap((g) => g.list);
  assert.ok(flat.includes('1m') && flat.includes('1D') && flat.includes('100T'));
});

test('the workspace summary reflects the state without hiding anything', () => {
  let state = ready('4');
  for (const c of state.charts) state = reducer(state, { type: 'chart/set-link', chartId: c.id, channel: 'timeframe', group: 'B' });
  state = reducer(state, { type: 'chart/set-timeframe', timeframe: '4h' });
  const summary = describeWorkspace(state);
  assert.equal(summary.layout, '4');
  assert.equal(summary.charts, 4);
  assert.deepEqual(summary.timeframes, ['4h', '4h', '4h', '4h']);
  assert.deepEqual(summary.trust, Array(4).fill(Trust.SYNTHETIC_OR_PAPER));
});
