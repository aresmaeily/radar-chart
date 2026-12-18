import test from 'node:test';
import assert from 'node:assert/strict';

import { ChartView, computePaneLayout, resolveChartType, ascendingForDisplay, SERIES_FACTORIES } from '../src/chart-view.js';
import { syntheticSeries } from '../../../packages/chart-core/src/data/adapter.js';
import { recordingChartFactory, STUB_API } from './dom-stub.js';

const bars = syntheticSeries({ count: 120, seed: 3 });
const model = (over = {}) => ({ id: 'c', symbol: 'TEST', timeframe: '1D', chartType: 'candlestick', indicators: [], bars, ...over });

test('the stub mirrors v4: no v5 addSeries, every v4 factory present', () => {
  const { createChart } = recordingChartFactory();
  const chart = createChart({});
  assert.equal(typeof chart.addSeries, 'undefined');
  for (const method of Object.values(SERIES_FACTORIES)) assert.equal(typeof chart[method], 'function', method);
  for (const method of STUB_API.chart) assert.equal(typeof chart[method], 'function', method);
});

test('a library without the v4 factory fails loudly, naming it (DEF-A6-001)', () => {
  const v5Like = () => ({ addSeries() {}, timeScale: () => ({}), priceScale: () => ({ applyOptions() {} }) });
  const view = new ChartView({ container: {}, createChart: v5Like, model: model() });
  assert.throws(() => view.render(), /addCandlestickSeries/);
});

test('each chart type maps to the right v4 factory', () => {
  const expected = { candlestick: 'addCandlestickSeries', 'hollow-candles': 'addCandlestickSeries', 'ohlc-bars': 'addBarSeries', line: 'addLineSeries', area: 'addAreaSeries', baseline: 'addBaselineSeries', 'heikin-ashi': 'addCandlestickSeries', 'volume-candles': 'addCustomSeries', renko: 'addCandlestickSeries', kagi: 'addLineSeries' };
  for (const [type, method] of Object.entries(expected)) {
    const rec = recordingChartFactory();
    const view = new ChartView({ container: {}, createChart: rec.createChart, model: model({ chartType: type }) });
    view.render();
    assert.equal(rec.calls.find((c) => c.op === 'addSeries').method, method, type);
  }
});

test('hollow candles colour by previous close and hollow the up bodies', () => {
  const rec = recordingChartFactory();
  const view = new ChartView({ container: {}, createChart: rec.createChart, model: model({ chartType: 'hollow-candles' }) });
  view.render();
  const data = rec.charts[0].__record.series[0].data;
  for (let i = 1; i < data.length; i += 1) {
    const d = data[i];
    if (d.close > d.open) assert.equal(d.color, 'rgba(0,0,0,0)');
    else assert.notEqual(d.color, 'rgba(0,0,0,0)');
  }
});

test('oscillators get their own price scale band below the price pane', () => {
  const rec = recordingChartFactory();
  const view = new ChartView({ container: {}, createChart: rec.createChart, model: model({ indicators: [{ id: 'RSI', params: { period: 14 } }, { id: 'MACD', params: { fast: 12, slow: 26, signal: 9 } }] }) });
  const result = view.render();
  assert.equal(result.panes, 2);
  const scales = rec.charts[0].__record.priceScales;
  assert.ok(scales['pane-1'].scaleMargins.top > scales.right.scaleMargins.top);
  assert.ok(scales['pane-2'].scaleMargins.top > scales['pane-1'].scaleMargins.top);
  const macdHist = rec.charts[0].__record.series.find((s) => s.kind === 'Histogram' && s.options.priceScaleId === 'pane-2');
  assert.ok(macdHist, 'MACD histogram renders as a histogram in its pane');
  const layout = computePaneLayout(2);
  assert.deepEqual(layout.map((b) => b.id), ['price', 'volume', 'pane-1', 'pane-2']);
});

test('time to logical mapping interpolates and extrapolates monotonically', () => {
  const rec = recordingChartFactory();
  const view = new ChartView({ container: {}, createChart: rec.createChart, model: model() });
  view.render();
  assert.equal(view.timeToLogical(bars[10].time), 10);
  assert.equal(view.timeToLogical((bars[10].time + bars[11].time) / 2), 10.5);
  assert.equal(view.timeToLogical(bars.at(-1).time + 86400000 * 5), bars.length - 1 + 5);
  assert.equal(view.logicalToTime(view.timeToLogical(bars[42].time)), bars[42].time);
});

test('derived constructions are made strictly ascending for display only', () => {
  const out = ascendingForDisplay([{ time: 1000 }, { time: 1000 }, { time: 3000 }]);
  assert.deepEqual(out.bars.map((b) => b.time), [1000, 2000, 3000]);
  assert.equal(out.shifted, 1);
  const renko = resolveChartType('renko', bars);
  for (let i = 1; i < renko.bars.length; i += 1) assert.ok(renko.bars[i].time > renko.bars[i - 1].time);
});

test('display times are strictly ascending at one-second resolution (range bars nudge by 1 ms)', () => {
  // The library takes whole seconds: 1000 ms and 1001 ms are the same time to it
  // and crashed it with "Value is null" (QA defect on range/renko).
  const out = ascendingForDisplay([{ time: 1000 }, { time: 1001 }, { time: 1002 }, { time: 5000 }]);
  assert.deepEqual(out.bars.map((b) => b.time), [1000, 2000, 3000, 5000]);
  assert.equal(out.shifted, 2);
  assert.equal(out.bars[1].sourceTime, 1001);
  for (const type of ['renko', 'range', 'line-break', 'kagi', 'point-and-figure']) {
    const r = resolveChartType(type, bars);
    const secs = r.bars.map((b) => Math.floor(b.time / 1000));
    for (let i = 1; i < secs.length; i += 1) assert.ok(secs[i] > secs[i - 1], `${type} bar ${i}`);
  }
});
