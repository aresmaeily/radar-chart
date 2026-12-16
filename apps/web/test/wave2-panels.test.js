import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAnalysisInput, evidenceTarget, MIN_ANALYSIS_BARS, DOCK_TABS, WAVE2_PANELS } from '../src/ai-panel.js';
import { mergeAnswers, CANDIDATE_STATES } from '../src/strategy-panel.js';
import { evaluateAlert, makeAlert, loadAlerts, saveAlerts, describeAlert } from '../src/alerts-panel.js';
import { ops, sortRows, quoteFromBars, loadWatchlists, saveWatchlists, DEFAULT_LISTS } from '../src/watchlist-panel.js';
import { evaluateConditions, lastIndicatorValue } from '../src/screener-panel.js';
import { backtestAvailability } from '../src/backtest-panel.js';
import { faNumber, faPercent } from '../src/panel-dom.js';
import { SyntheticFeedAdapter } from '../src/synthetic-feed.js';
import { compute } from '../../../packages/chart-core/src/indicators.js';

const DAY = 86400000;
function bars(closes, t0 = Date.UTC(2026, 0, 1)) {
  return closes.map((c, i) => ({ time: t0 + i * DAY, open: c, high: c + 1, low: c - 1, close: c, volume: 10 }));
}
function memStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m };
}

/* ---------------------------------------------------------------- AI input */

test('buildAnalysisInput: visible window, cutoff = last visible bar, never later bars', () => {
  const series = new SyntheticFeedAdapter().getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 300 }).bars;
  const visible = { from: series[150].time, to: series[249].time };
  const input = buildAnalysisInput({ symbol: 'فولاد', timeframe: '1D', bars: series, visible, indicators: [{ id: 'RSI', params: { period: 14 } }, { id: 'MACD', params: { fast: 12, slow: 26, signal: 9 } }] });
  assert.equal(input.contract_version, 'radar.ai.chart-analysis/1.1.0');
  assert.equal(input.primary.bars.length, 100);
  assert.equal(input.data_cutoff, series[249].time);
  assert.ok(input.primary.bars.every((b) => b.time <= input.data_cutoff));
  assert.equal(input.primary.trust, 'SYNTHETIC_OR_PAPER');
  assert.equal(input.primary.verified, false);
  // indicators: values only for window times, computed with warm-up from history
  const rsi = input.indicators.find((i) => i.name === 'RSI');
  assert.equal(rsi.values.length, 100);
  const full = compute('RSI', series.slice(0, 250), { period: 14 }).RSI;
  assert.equal(rsi.values[0].value, full[150]);
  assert.ok(input.indicators.some((i) => i.name.startsWith('MACD.')));
});

test('buildAnalysisInput: too few visible bars extends LEFT only; trust can never be HISTORICAL', () => {
  const series = bars(Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i / 5) * 5));
  const input = buildAnalysisInput({ symbol: 'X', timeframe: '1D', bars: series, visible: { from: series[180].time, to: series[189].time }, trust: 'HISTORICAL' });
  assert.equal(input.primary.bars.length, MIN_ANALYSIS_BARS);
  assert.equal(input.data_cutoff, series[189].time, 'cutoff stays at the visible end');
  assert.equal(input.primary.trust, 'SYNTHETIC_OR_PAPER');
  assert.equal(buildAnalysisInput({ symbol: 'X', timeframe: '1D', bars: series, trust: 'USER_IMPORTED' }).primary.trust, 'USER_IMPORTED');
});

test('buildAnalysisInput: drops invalid / non-ascending bars, refuses empty', () => {
  const series = bars([10, 11, 12, 13]);
  series.push({ ...series[3] }); // duplicate time
  series.push({ time: series[3].time + DAY, open: 5, high: 4, low: 3, close: 5, volume: 1 }); // high < open
  const input = buildAnalysisInput({ symbol: 'X', timeframe: '1D', bars: series });
  assert.equal(input.primary.bars.length, 4);
  assert.throws(() => buildAnalysisInput({ symbol: 'X', timeframe: '1D', bars: [] }), /بارگذاری نشده/);
});

test('evidenceTarget: bar, swing, indicator range and level geometry', () => {
  const bar = { id: 'b', kind: 'bar', times: [5], values: { open: 1, high: 9, low: 2, close: 3 } };
  assert.deepEqual(evidenceTarget(bar), { kind: 'bar', id: 'b', from: 5, to: 5, prices: [9, 2], fullWidth: false, step: DAY });
  const ind = { id: 'i', kind: 'indicator', times: [1, 50], values: { atr14: 2 } };
  assert.equal(evidenceTarget(ind).from, 1);
  assert.equal(evidenceTarget(ind).to, 50);
  assert.deepEqual(evidenceTarget(ind).prices, []);
  const sw = { id: 's', kind: 'swing', times: [7], values: { price: 120 } };
  const lvl = { id: 'L', side: 'support', price: 120, evidence_ids: ['s', 'b'] };
  const t = evidenceTarget(lvl, { evidenceById: new Map([['s', sw], ['b', bar]]) });
  assert.deepEqual([t.kind, t.from, t.to, t.prices, t.fullWidth], ['level', 5, 7, [120], true]);
  assert.equal(evidenceTarget(null), null);
  // contract 1.1 chart pattern: points + fitted lines
  const pat = { id: 'pattern:1', points: [{ time: 10, price: 5 }, { time: 30, price: 7 }], lines: [{ t1: 10, p1: 5, t2: 40, p2: 8 }], invalidation_price: 9 };
  const pt = evidenceTarget(pat);
  assert.deepEqual([pt.kind, pt.from, pt.to, pt.prices, pt.lines.length, pt.points.length], ['pattern', 10, 40, [9], 1, 2]);
});

test('dock declares every wave-2 tab with a mount function', () => {
  const ids = DOCK_TABS.map((t) => t.id);
  assert.deepEqual(ids, ['ai', 'strategy', 'watchlists', 'alerts', 'screener', 'backtest', 'settings']);
  for (const k of Object.keys(WAVE2_PANELS)) assert.ok(ids.includes(k) && typeof WAVE2_PANELS[k] === 'function');
});

/* ---------------------------------------------------------------- strategy */

test('mergeAnswers: grammar phrases go into the text, choices into answers', () => {
  assert.deepEqual(mergeAnswers('وقتی RSI زیر ۳۰ رفت بخر', { exit_rule: 'RSI بالای ۷۰', timeframe: '1D' }),
    { text: 'وقتی RSI زیر ۳۰ رفت بخر خروج RSI بالای ۷۰', answers: { timeframe: '1D' } });
  assert.equal(mergeAnswers('x', { exit_rule: 'خروج حد ضرر ۲٪' }).text, 'x خروج حد ضرر ۲٪');
  assert.deepEqual(mergeAnswers('x', { side: 'long', exit_rule: '  ' }), { text: 'x', answers: { side: 'long' } });
  assert.ok(CANDIDATE_STATES.some((s) => s.id === 'approved_for_lifecycle_entry'));
});

/* ---------------------------------------------------------------- alerts */

test('price alert fires once on the crossing bar, not on baseline, not twice', () => {
  const a = makeAlert({ symbol: 'X', kind: 'price', condition: 'cross-up', value: 105, now: 1 });
  const b = bars([100, 101, 104, 106, 107]);
  assert.equal(evaluateAlert(a, b.slice(0, 3), null).baseline, true);
  assert.equal(evaluateAlert(a, b.slice(0, 3), b[2].time).fire, false, 'same bar again: nothing');
  const r = evaluateAlert(a, b.slice(0, 4), b[2].time);
  assert.equal(r.fire, true);
  assert.equal(r.barTime, b[3].time);
  a.fired.push({ barTime: r.barTime });
  assert.equal(evaluateAlert(a, b.slice(0, 4), b[2].time).fire, false, 'a bar that fired never fires again');
  assert.equal(evaluateAlert(a, b, b[3].time).fire, false, 'already above: no new crossing');
  // replay restarting earlier only re-baselines
  assert.equal(evaluateAlert(a, b.slice(0, 2), b[4].time).baseline, true);
});

test('price alert does not fire when created with the level already crossed', () => {
  const a = makeAlert({ symbol: 'X', value: 50, condition: 'cross-up' });
  const b = bars([100, 101, 102]);
  const first = evaluateAlert(a, b.slice(0, 2), null);
  assert.equal(first.fire, false);
  assert.equal(evaluateAlert(a, b, first.barTime).fire, false);
});

test('indicator alerts: level crossing and price-vs-line crossing', () => {
  const closes = [...Array.from({ length: 30 }, () => 100), 90, 80, 70, 60, 120];
  const b = bars(closes);
  const n = b.length;
  const rsi = compute('RSI', b, { period: 14 }).RSI;
  const lvl = (rsi[n - 2] + rsi[n - 1]) / 2;
  const up = makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'RSI', period: 14, target: 'level', condition: rsi[n - 1] > rsi[n - 2] ? 'cross-up' : 'cross-down', value: lvl });
  assert.equal(evaluateAlert(up, b, b[n - 2].time).fire, true);
  const sma = makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'SMA', period: 5, target: 'price', condition: 'cross-up' });
  assert.equal(evaluateAlert(sma, b, b[n - 2].time).fire, true, 'close jumps from below SMA(5) to above it');
  assert.match(describeAlert(sma), /قیمت عبور به بالا SMA/);
});

test('makeAlert validation and storage round trip', () => {
  assert.throws(() => makeAlert({ symbol: '', value: 1 }), /نماد/);
  assert.throws(() => makeAlert({ symbol: 'X', value: 'abc' }), /عدد/);
  assert.throws(() => makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'NOPE', value: 1 }), /پشتیبانی/);
  assert.throws(() => makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'RSI', period: 0, value: 1 }), /دوره/);
  const s = memStorage();
  const a = makeAlert({ symbol: 'X', value: 3 });
  saveAlerts(s, [a, { junk: true }]);
  assert.deepEqual(loadAlerts(s).map((x) => x.id), [a.id]);
  s.setItem('radar.wave2.alerts', '{bad json');
  assert.deepEqual(loadAlerts(s), []);
});

/* ---------------------------------------------------------------- watchlists */

test('watchlist ops: multiple lists, quick switch, no duplicates, last list cannot be deleted', () => {
  let d = JSON.parse(JSON.stringify(DEFAULT_LISTS));
  d = ops.addList(d, 'بانک‌ها');
  assert.equal(d.active, 'بانک‌ها');
  d = ops.addSymbol(d, 'وبملت');
  d = ops.addSymbol(d, 'وبملت');
  assert.deepEqual(d.lists['بانک‌ها'], ['وبملت']);
  d = ops.switchTo(d, 'اصلی');
  assert.equal(d.active, 'اصلی');
  d = ops.removeSymbol(d, 'فولاد');
  assert.ok(!d.lists['اصلی'].includes('فولاد'));
  d = ops.removeList(d, 'اصلی');
  assert.equal(d.active, 'بانک‌ها');
  assert.equal(ops.removeList(d, 'بانک‌ها'), d, 'the last list stays');
  const s = memStorage();
  saveWatchlists(s, d);
  assert.deepEqual(loadWatchlists(s), d);
  s.setItem('radar.wave2.watchlists', 'nonsense');
  assert.deepEqual(loadWatchlists(s), DEFAULT_LISTS);
});

test('watchlist sort: Persian collation for names, numeric with unknowns last', () => {
  const rows = [{ symbol: 'وبملت', change: 1 }, { symbol: 'آپ', change: null }, { symbol: 'خودرو', change: -2 }, { symbol: 'پارس', change: 3 }];
  assert.deepEqual(sortRows(rows, 'name', 1).map((r) => r.symbol), ['آپ', 'پارس', 'خودرو', 'وبملت']);
  assert.deepEqual(sortRows(rows, 'change', -1).map((r) => r.symbol), ['پارس', 'وبملت', 'خودرو', 'آپ']);
  assert.deepEqual(quoteFromBars(bars([100, 110])), { last: 110, change: 10 });
  assert.deepEqual(quoteFromBars([]), { last: null, change: null });
});

/* ---------------------------------------------------------------- screener */

test('screener conditions: indicator vs value and close vs indicator', () => {
  const up = bars(Array.from({ length: 60 }, (_, i) => 100 + i));
  const r = evaluateConditions(up, [{ indicator: 'RSI', period: 14, op: '>', compare: 'value', value: 70 }, { indicator: 'SMA', period: 20, op: '>', compare: 'close' }]);
  assert.equal(r.pass, true);
  assert.equal(r.values.length, 2);
  assert.equal(evaluateConditions(up, [{ indicator: 'RSI', period: 14, op: '<', compare: 'value', value: 30 }]).pass, false);
  assert.equal(evaluateConditions(bars([1, 2]), [{ indicator: 'SMA', period: 50, op: '>', compare: 'value', value: 0 }]).pass, false, 'no value → no match');
  assert.equal(evaluateConditions(up, []).pass, false, 'no conditions never matches everything');
  assert.equal(lastIndicatorValue('SMA', up, 10).value, up.slice(-10).reduce((s, b) => s + b.close, 0) / 10);
});

/* ---------------------------------------------------------------- backtest & formatting */

test('backtest availability is read from published routes', () => {
  const a = backtestAvailability(new Set(['/v1/bars', '/v1/ai/strategy/candidates/{cid}/backtest', '/api/v10/strategylab/backtest']));
  assert.deepEqual(a, { v1: false, walkforward: false, strategies: false, designerHook: true, strategyLab: true, envelope: false });
  assert.equal(backtestAvailability(new Set(['/v1/backtest'])).v1, true);
  assert.equal(backtestAvailability(null).strategyLab, false);
});

test('Persian number formatting', () => {
  assert.equal(faNumber(1234.5), '۱٬۲۳۴٫۵');
  assert.equal(faNumber(null), '—');
  assert.equal(faPercent(-2.5), '−۲٫۵٪');
  assert.equal(faPercent(1), '+۱٪');
});
