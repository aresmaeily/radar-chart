import test from 'node:test';
import assert from 'node:assert/strict';

import {
  aggregateSessionAware, mtfAlign, mtfProject, planResample, parseCustomTimeframe, InstrumentMaster, INSTRUMENT_FIXTURES,
  priceLimitedSeries, sessionWindows, syntheticSeries, sma, ConstructionError,
} from '../src/index.js';

const im = new InstrumentMaster(INSTRUMENT_FIXTURES);
const tse15 = priceLimitedSeries(im.get('IR_TSE:FOLD'), { from: '2026-11-28', to: '2026-12-16', timeframe: '15m', startPrice: 1000 }).bars;
const tseDaily = priceLimitedSeries(im.get('IR_TSE:FOLD'), { from: '2025-03-21', to: '2026-12-10', startPrice: 1000 }).bars;
const fx1h = priceLimitedSeries(im.get('FOREX:EURUSD'), { from: '2026-12-07', to: '2026-12-18', timeframe: '1h', startPrice: 1.1 }).bars;

test('resampling plans: native vs resampled, typed refusals for impossible transformations', () => {
  assert.equal(planResample('15m', '15m').label, 'native');
  assert.equal(planResample('60m', '1h').label, 'native');
  assert.equal(planResample('15m', '1h').label, 'resampled');
  assert.equal(planResample('1m', '7m').label, 'resampled', 'custom interval');
  assert.equal(planResample('1D', '1M').label, 'resampled');
  const code = (f, t) => { try { planResample(f, t); return 'ok'; } catch (e) { return e.code; } };
  assert.equal(code('1h', '15m'), 'INVALID_TRANSFORMATION', 'no invented lower-timeframe data');
  assert.equal(code('1h', '90m'), 'INVALID_TRANSFORMATION', 'non-multiple');
  assert.equal(code('1W', '1M'), 'INVALID_TRANSFORMATION');
  assert.equal(code('1D', '1h'), 'INVALID_TRANSFORMATION');
  assert.equal(code('1m', '100T'), 'INPUT_UNAVAILABLE');
  assert.equal(code('10R', '1h'), 'INVALID_TRANSFORMATION');
  assert.equal(code('1m', '2000m'), 'PARAM_OUT_OF_BOUNDS');
  assert.equal(parseCustomTimeframe('45m').seconds, 2700);
});

test('TSE intraday buckets anchor at 09:00 Tehran and are cut at 12:30', () => {
  const r = aggregateSessionAware(tse15, { from: '15m', to: '1h', calendarId: 'IR_TSE' });
  assert.equal(r.label, 'resampled');
  assert.equal(r.anchor, 'session-open');
  const [win] = sessionWindows('IR_TSE', '2026-11-28').filter((w) => w.trades);
  const day1 = r.bars.filter((b) => b.time >= win.startMs && b.time < win.endMs);
  assert.deepEqual(day1.map((b) => b.time - win.startMs), [0, 3600000, 7200000, 10800000]);
  assert.equal(day1.at(-1).truncated, true);
  assert.equal(day1.at(-1).bucketEnd, win.endMs, 'last bucket ends at 12:30');
  assert.ok(r.bars.every((b) => b.complete === true));
  const hours = r.bars.filter((b) => !b.truncated);
  assert.ok(hours.every((b) => b.baseCount === 4));
  // 90-minute custom interval from 15m: 09:00, 10:30, 12:00(truncated)
  const r90 = aggregateSessionAware(tse15, { from: '15m', to: '90m', calendarId: 'IR_TSE' });
  assert.deepEqual(r90.bars.filter((b) => b.time >= win.startMs && b.time < win.endMs).map((b) => [b.time - win.startMs, b.baseCount]), [[0, 6], [5400000, 6], [10800000, 2]]);
});

test('Iranian weeks start on Saturday and months are Jalali; partial periods are open', () => {
  const w = aggregateSessionAware(tseDaily, { from: '1D', to: '1W', calendarId: 'IR_TSE' });
  for (const b of w.bars) {
    const weekStart = b.periodLabel.slice(2);
    assert.equal(new Date(`${weekStart}T00:00:00Z`).getUTCDay(), 6, `${b.periodLabel} is a Saturday-start week`);
    assert.ok(b.time >= Date.parse(`${weekStart}T00:00:00+03:30`), 'bucket opens at its first trading session of that week');
    assert.ok(b.bucketEnd <= Date.parse(`${weekStart}T00:00:00+03:30`) + 7 * 86400000);
  }
  const nowruzWeek = w.bars.find((b) => b.periodLabel === 'W:2026-03-21');
  // Per the provisional 1405 holiday dataset only 1405/01/05 (Wed 2026-03-25) trades in Nowruz week:
  // the week bar exists and aggregates exactly that one session (no fabricated holiday bars).
  assert.ok(nowruzWeek, 'Nowruz week 1405 has one trading session (1405/01/05)');
  assert.equal(nowruzWeek.baseCount, tseDaily.filter((b) => b.time >= Date.parse('2026-03-21T00:00:00+03:30') && b.time < Date.parse('2026-03-28T00:00:00+03:30')).length);
  const m = aggregateSessionAware(tseDaily, { from: '1D', to: '1M', calendarId: 'IR_TSE' });
  assert.equal(m.monthCalendar, 'jalali');
  assert.equal(m.bars[0].periodLabel, 'J:1404/01');
  assert.equal(m.bars.at(-1).periodLabel, 'J:1405/09');
  assert.equal(m.bars.at(-1).closed, false, 'Azar 1405 has not ended on 2026-12-10');
  assert.equal(m.bars.at(-1).complete, false);
  assert.ok(m.bars.slice(0, -1).every((b) => b.closed && b.complete));
  const sum = m.bars.reduce((s, b) => s + b.baseCount, 0);
  assert.equal(sum, tseDaily.length);
  const g = aggregateSessionAware(tseDaily, { from: '1D', to: '1M', calendarId: 'IR_TSE', monthCalendar: 'gregorian' });
  assert.equal(g.bars[0].periodLabel, 'G:2025-03');
});

test('Forex daily bars roll at 17:00 New York; weekend bars do not exist', () => {
  const d = aggregateSessionAware(fx1h, { from: '1h', to: '1D', calendarId: 'FOREX_24X5' });
  for (const b of d.bars) {
    assert.ok(b.baseCount === 24 || !b.closed);
    assert.equal(b.bucketEnd - b.time, 86400000);
  }
  assert.equal(new Date(d.bars[0].time).toISOString(), '2026-12-06T22:00:00.000Z', 'Monday trading day opens Sunday 17:00 EST');
});

test('closure is decided by the calendar end, gaps are reported and never filled', () => {
  const holed = tse15.filter((_, i) => i !== 5 && i !== 6);
  const r = aggregateSessionAware(holed, { from: '15m', to: '1h', calendarId: 'IR_TSE' });
  assert.equal(r.gaps.count, 2);
  const incomplete = r.bars.filter((b) => b.complete === false);
  assert.equal(incomplete.length, 1);
  assert.equal(incomplete[0].baseCount, 2);
  const cut = aggregateSessionAware(tse15.slice(0, 3), { from: '15m', to: '1h', calendarId: 'IR_TSE' });
  assert.equal(cut.bars[0].closed, false, 'first hour is open after three 15m bars');
  assert.equal(aggregateSessionAware(tse15.slice(0, 3), { from: '15m', to: '1h', calendarId: 'IR_TSE', includeOpen: false }).bars.length, 0);
  assert.equal(aggregateSessionAware(tse15.slice(0, 4), { from: '15m', to: '1h', calendarId: 'IR_TSE' }).bars[0].closed, true, 'fourth bar closes the hour');
});

test('base validation: off-grid, duplicate and out-of-session bars', () => {
  const off = tse15.map((b, i) => (i === 3 ? { ...b, time: b.time + 60000 } : b));
  assert.throws(() => aggregateSessionAware(off, { from: '15m', to: '1h', calendarId: 'IR_TSE' }), (e) => e instanceof ConstructionError && e.code === 'INVALID_INPUT');
  const dup = [tse15[0], tse15[0], ...tse15.slice(1)];
  assert.throws(() => aggregateSessionAware(dup, { from: '15m', to: '1h', calendarId: 'IR_TSE' }), (e) => e.code === 'INVALID_INPUT');
  const preOpen = [{ ...tse15[0], time: tse15[0].time - 15 * 60000 }, ...tse15];
  assert.equal(aggregateSessionAware(preOpen, { from: '15m', to: '1h', calendarId: 'IR_TSE' }).droppedOutsideSession, 1);
  assert.throws(() => aggregateSessionAware(tse15, { from: '15m', to: '5m', calendarId: 'IR_TSE' }), (e) => e.code === 'INVALID_TRANSFORMATION');
});

test('MTF alignment never uses a bucket that ends after the base bar is known (truncation property)', () => {
  const full = mtfAlign(tse15, { base: '15m', higher: '1h', calendarId: 'IR_TSE' });
  for (const r of full.rows) {
    if (!r.closed) continue;
    assert.ok(r.higherEnd <= r.availableAt);
    assert.ok(r.higherBaseRange[1] <= r.baseIndex, 'every base bar of the used bucket is at or before this bar');
  }
  // Truncation: computing on a prefix gives identical rows for that prefix.
  for (const cut of [7, 30, 101, 200]) {
    const pre = mtfAlign(tse15.slice(0, cut), { base: '15m', higher: '1h', calendarId: 'IR_TSE' });
    assert.deepEqual(pre.rows, full.rows.slice(0, cut));
  }
  // Projected indicator values: identical under truncation too.
  const closes = (bars) => bars.map((b) => b.close);
  const proj = (bars) => { const a = mtfAlign(bars, { base: '15m', higher: '1h', calendarId: 'IR_TSE' }); return mtfProject(a, sma(closes(a.higher), 3)); };
  const fullProj = proj(tse15);
  for (const cut of [40, 77, 150]) assert.deepEqual(proj(tse15.slice(0, cut)), fullProj.slice(0, cut));
  const strict = mtfAlign(tse15, { base: '15m', higher: '1h', calendarId: 'IR_TSE', availability: 'at-base-open' });
  for (const r of strict.rows) if (r.closed) assert.ok(r.higherEnd <= r.baseTime);
  assert.equal(full.provenance.calendarVersion, 'IR_TSE@2026.12.r1');
  assert.throws(() => mtfAlign(tse15, { base: '15m', higher: '15m', calendarId: 'IR_TSE' }), (e) => e.code === 'INVALID_TRANSFORMATION');
});

test('without a calendar the legacy UTC anchoring is used and labelled', () => {
  const bars = syntheticSeries({ count: 100, stepMs: 3600000 });
  const r = aggregateSessionAware(bars, { from: '1h', to: '4h' });
  assert.equal(r.anchor, 'utc-epoch');
  assert.ok(r.bars.every((b) => b.time % (4 * 3600000) === 0));
});
