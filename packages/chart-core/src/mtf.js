/**
 * Multi-timeframe analysis.
 *
 * The rule that matters here is the availability rule: at base-bar index i, the
 * only higher-timeframe value you may use is the one from the last higher
 * bucket that *closed at or before* base bar i. Anything else is lookahead, and
 * lookahead is how multi-timeframe strategies quietly become impossible in
 * production.
 *
 * `resample` therefore emits only closed buckets, and `alignToBase` maps each
 * base bar to the index of the last closed higher bucket, with `-1` before the
 * first bucket closes.
 */

import { TimeframeKind, parseTimeframe, planResample, parseCustomTimeframe, TimeframeError } from './timeframe.js';
import { getMarketCalendar, sessionWindows, tradingDayKey, tradingDayStatus, listTradingDays } from './calendar/sessions.js';
import { toJalali, jalaliMonthRange } from './calendar/jalali.js';
import { aggregateToTimeframe, validateBars, ConstructionError } from './constructions.js';

/**
 * Resample a base series to a coarser time timeframe.
 * The final, still-open bucket is dropped: it is not history yet.
 */
export function resample(bars, targetTimeframe) {
  const { ok, problems } = validateBars(bars);
  if (!ok) throw new ConstructionError(problems[0]);
  const tf = parseTimeframe(targetTimeframe);
  if (tf.kind !== TimeframeKind.TIME) {
    throw new ConstructionError('only time timeframes can be resampled by aggregation');
  }
  const aggregated = aggregateToTimeframe(bars, targetTimeframe);

  // A bucket is closed only if a later base bar exists outside it.
  if (aggregated.length > 0) {
    const lastBucket = aggregated.at(-1);
    const lastBase = bars.at(-1);
    const bucketEnd = bucketEndMs(lastBucket.time, tf);
    if (lastBase.time < bucketEnd) aggregated.pop();
  }
  return aggregated;
}

function bucketEndMs(startMs, tf) {
  const d = new Date(startMs);
  if (tf.unit === 'M') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  if (tf.unit === 'W') return startMs + 7 * 86400000;
  return startMs + tf.seconds * 1000;
}

/**
 * For each base bar, the index of the last higher bucket that had closed.
 * @returns {number[]} same length as base bars, -1 before the first close
 */
export function alignToBase(baseBars, higherBars, higherTimeframe) {
  const tf = parseTimeframe(higherTimeframe);
  const ends = higherBars.map((b) => bucketEndMs(b.time, tf));
  const out = new Array(baseBars.length).fill(-1);
  let j = -1;
  for (let i = 0; i < baseBars.length; i += 1) {
    while (j + 1 < ends.length && ends[j + 1] <= baseBars[i].time) j += 1;
    out[i] = j;
  }
  return out;
}

/**
 * Compute an indicator on the higher timeframe and project it back onto the
 * base grid using only closed buckets. `compute` receives the higher bars and
 * returns a series aligned to them.
 */
export function mtfIndicator(baseBars, higherTimeframe, compute) {
  const higher = resample(baseBars, higherTimeframe);
  const higherValues = compute(higher);
  if (higherValues.length !== higher.length) {
    throw new ConstructionError('indicator output must align with the resampled series');
  }
  const map = alignToBase(baseBars, higher, higherTimeframe);
  return map.map((idx) => (idx < 0 ? null : higherValues[idx]));
}

/**
 * Alignment matrix: for each base bar, the higher bucket start, the higher
 * bucket end, and whether that bucket was already closed. This is the artefact
 * the UI shows when a user asks "which 1h candle was I looking at?".
 */
export function alignmentMatrix(baseBars, higherTimeframe) {
  const higher = resample(baseBars, higherTimeframe);
  const tf = parseTimeframe(higherTimeframe);
  const map = alignToBase(baseBars, higher, higherTimeframe);
  return baseBars.map((bar, i) => {
    const idx = map[i];
    if (idx < 0) {
      return { baseIndex: i, baseTime: bar.time, higherIndex: null, higherStart: null, higherEnd: null, closed: false };
    }
    return {
      baseIndex: i,
      baseTime: bar.time,
      higherIndex: idx,
      higherStart: higher[idx].time,
      higherEnd: bucketEndMs(higher[idx].time, tf),
      closed: bucketEndMs(higher[idx].time, tf) <= bar.time,
    };
  });
}

/** Guard used by strategy conditions: refuse a value that came from the future. */
export function assertNoLookahead(rows) {
  const violations = rows.filter((r) => r.closed !== true);
  if (violations.length > 0) {
    throw new ConstructionError(`lookahead detected in ${violations.length} alignment row(s)`);
  }
  return true;
}

/* ======================================================================== */
/* Session-aware aggregation and MTF alignment (D2/D10).                    */
/* ======================================================================== */


const DAY = 86400000;
const keyToEpochDay = (key) => Math.round(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))) / DAY);
const epochDayToKey = (d) => new Date(d * DAY).toISOString().slice(0, 10);

class SessionContext {
  constructor(calendarId) {
    this.calendarId = calendarId ?? null;
    this.cal = calendarId ? getMarketCalendar(calendarId) : null;
    this._windows = new Map();
  }

  windows(day) {
    if (!this._windows.has(day)) this._windows.set(day, this.cal ? sessionWindows(this.calendarId, day).filter((w) => w.trades) : [{ startMs: keyToEpochDay(day) * DAY, endMs: (keyToEpochDay(day) + 1) * DAY }]);
    return this._windows.get(day);
  }

  dayOf(ms) {
    return this.cal ? tradingDayKey(this.calendarId, ms) : new Date(ms).toISOString().slice(0, 10);
  }

  isTrading(day) {
    return this.cal ? tradingDayStatus(this.calendarId, day).trading : true;
  }

  tradingDaysBetween(fromKey, toKey) {
    if (!this.cal) {
      const out = [];
      for (let d = keyToEpochDay(fromKey); d <= keyToEpochDay(toKey); d += 1) out.push(epochDayToKey(d));
      return out;
    }
    return listTradingDays(this.calendarId, fromKey, toKey);
  }

  dayStart(day) { return this.windows(day)[0]?.startMs ?? null; }

  dayEnd(day) { return this.windows(day).at(-1)?.endMs ?? null; }
}

function refuse(message, code) {
  return new ConstructionError(message, code);
}

/** Locate a bar in the session grid; returns null when it is outside every trading window. */
function locate(ctx, bar, baseTf) {
  // Fast path: consecutive intraday bars usually sit in the window found last time.
  const hint = ctx._hint;
  if (hint && bar.time >= hint.window.startMs && bar.time < hint.window.endMs && hint.intraday === !!baseTf.seconds && baseTf.unit !== 'D') {
    const step = baseTf.seconds * 1000;
    if ((bar.time - hint.window.startMs) % step !== 0) {
      throw refuse(`bar at ${new Date(bar.time).toISOString()} is not on the ${baseTf.id} grid of its session (anchored at ${new Date(hint.window.startMs).toISOString()})`, 'INVALID_INPUT');
    }
    return { day: hint.day, window: hint.window, end: Math.min(bar.time + step, hint.window.endMs) };
  }
  const day = ctx.dayOf(bar.time);
  if (!ctx.isTrading(day)) return null;
  if (baseTf.unit === 'D' || baseTf.unit === 'W' || baseTf.unit === 'M') {
    return { day, window: null, end: ctx.dayEnd(day) };
  }
  const step = baseTf.seconds * 1000;
  const w = ctx.windows(day).find((x) => bar.time >= x.startMs && bar.time < x.endMs);
  if (!w) return null;
  ctx._hint = { day, window: w, intraday: true };
  if ((bar.time - w.startMs) % step !== 0) {
    throw refuse(`bar at ${new Date(bar.time).toISOString()} is not on the ${baseTf.id} grid of its session (anchored at ${new Date(w.startMs).toISOString()})`, 'INVALID_INPUT');
  }
  return { day, window: w, end: Math.min(bar.time + step, w.endMs) };
}

function weekStartFor(ctx, override) {
  if (override !== undefined) return override;
  return ctx.cal && (ctx.cal.id === 'IR_TSE' || ctx.cal.id === 'IR_IFB') ? 6 : 1; // Saturday for Iran, Monday otherwise
}

function monthCalendarFor(ctx, override) {
  if (override) return override;
  return ctx.cal && (ctx.cal.id === 'IR_TSE' || ctx.cal.id === 'IR_IFB') ? 'jalali' : 'gregorian';
}

/** Bucket descriptor {key, start, end, label} for a located bar. */
function bucketFor(ctx, loc, bar, t, opts) {
  if (t.unit === 's' || t.unit === 'm' || t.unit === 'h') {
    const step = t.seconds * 1000;
    if (!ctx.cal) {
      const start = Math.floor(bar.time / step) * step;
      return { key: `i:${start}`, start, end: start + step, truncated: false };
    }
    const w = loc.window;
    const start = w.startMs + Math.floor((bar.time - w.startMs) / step) * step;
    const end = Math.min(start + step, w.endMs);
    return { key: `i:${start}`, start, end, truncated: end < start + step };
  }
  // Day-and-longer buckets are sets of trading days.
  let firstKey;
  let lastKey;
  let label;
  if (t.unit === 'D') {
    const idx = Math.floor(keyToEpochDay(loc.day) / t.amount);
    firstKey = epochDayToKey(idx * t.amount);
    lastKey = epochDayToKey(idx * t.amount + t.amount - 1);
    label = t.amount === 1 ? loc.day : `${firstKey}..${lastKey}`;
  } else if (t.unit === 'W') {
    const ws = weekStartFor(ctx, opts.weekStart);
    const ed = keyToEpochDay(loc.day);
    const weekday = new Date(ed * DAY).getUTCDay();
    const weekStartDay = ed - ((weekday - ws + 7) % 7);
    // Week index anchored at an epoch week that starts on the same weekday.
    const anchor = (ws - 4 + 7) % 7; // 1970-01-01 was a Thursday (4)
    const weekIndex = Math.floor((weekStartDay - anchor) / 7);
    const groupIndex = Math.floor(weekIndex / t.amount);
    const groupStart = anchor + groupIndex * t.amount * 7;
    firstKey = epochDayToKey(groupStart);
    lastKey = epochDayToKey(groupStart + t.amount * 7 - 1);
    label = `W:${firstKey}`;
  } else {
    const mode = monthCalendarFor(ctx, opts.monthCalendar);
    const [y, m, d] = [Number(loc.day.slice(0, 4)), Number(loc.day.slice(5, 7)), Number(loc.day.slice(8, 10))];
    if (mode === 'jalali') {
      const j = toJalali(y, m, d);
      const idx = Math.floor((j.jy * 12 + j.jm - 1) / t.amount) * t.amount;
      const [jy1, jm1] = [Math.floor(idx / 12), (idx % 12) + 1];
      const lastIdx = idx + t.amount - 1;
      const [jy2, jm2] = [Math.floor(lastIdx / 12), (lastIdx % 12) + 1];
      firstKey = epochDayToKey(jalaliMonthRange(jy1, jm1).firstEpochDay);
      lastKey = epochDayToKey(jalaliMonthRange(jy2, jm2).lastEpochDay);
      label = `J:${jy1}/${String(jm1).padStart(2, '0')}`;
    } else {
      const idx = Math.floor((y * 12 + m - 1) / t.amount) * t.amount;
      const [y1, m1] = [Math.floor(idx / 12), idx % 12];
      firstKey = epochDayToKey(Math.round(Date.UTC(y1, m1, 1) / DAY));
      lastKey = epochDayToKey(Math.round(Date.UTC(y1, m1 + t.amount, 1) / DAY) - 1);
      label = `G:${y1}-${String(m1 + 1).padStart(2, '0')}`;
    }
  }
  const days = ctx.tradingDaysBetween(firstKey, lastKey);
  return { key: `d:${firstKey}`, start: ctx.dayStart(days[0]), end: ctx.dayEnd(days.at(-1)), truncated: false, label, tradingDays: days.length };
}

/**
 * Session-aware aggregation of time bars.
 *
 * - Intraday buckets are anchored at the session open (TSE 09:00 Tehran, Forex
 *   17:00 New York, NYSE 09:30 New York) and cut at the session close
 *   (`truncated: true`); bars outside trading windows are dropped and counted.
 * - Daily buckets are trading days (Forex rolls at 17:00 New York); weekly
 *   buckets start on Saturday for Iranian calendars, Monday otherwise; monthly
 *   buckets are Jalali months for Iranian calendars, Gregorian otherwise.
 * - A bucket is `closed` only when its known end (from the calendar) is at or
 *   before `asOf` (default: the end of the last base bar). `complete` says
 *   whether every expected base bar was present. Missing base bars are
 *   reported in `gaps`, never filled.
 * - Without a calendar the legacy UTC-epoch anchoring is used and labelled so.
 */
export function aggregateSessionAware(bars, { from, to, calendarId = null, includeOpen = true, asOf, weekStart, monthCalendar } = {}) {
  const { ok, problems } = validateBars(bars);
  if (!ok) throw refuse(problems[0], 'INVALID_INPUT');
  for (let i = 1; i < bars.length; i += 1) if (bars[i].time === bars[i - 1].time) throw refuse(`duplicate bar time at index ${i}`, 'INVALID_INPUT');
  let plan;
  try {
    plan = planResample(from, to);
  } catch (err) {
    if (err instanceof TimeframeError) throw refuse(err.message, err.code);
    throw err;
  }
  const ctx = new SessionContext(calendarId);
  const baseTf = parseCustomTimeframe(from);
  const t = parseCustomTimeframe(to);
  const meta = {
    label: plan.label,
    base: baseTf.id,
    target: t.id,
    calendarId: ctx.calendarId,
    calendarVersion: ctx.cal?.version ?? null,
    anchor: ctx.cal ? 'session-open' : 'utc-epoch',
    weekStart: weekStartFor(ctx, weekStart),
    monthCalendar: monthCalendarFor(ctx, monthCalendar),
  };

  const located = [];
  let dropped = 0;
  for (let idx = 0; idx < bars.length; idx += 1) {
    const bar = bars[idx];
    const loc = ctx.cal ? locate(ctx, bar, baseTf) : { day: ctx.dayOf(bar.time), window: null, end: bar.time + (baseTf.seconds ? baseTf.seconds * 1000 : DAY) };
    if (!loc) { dropped += 1; continue; }
    located.push({ bar, loc, idx });
  }
  const knownUntil = asOf ?? located.reduce((mx, x) => Math.max(mx, x.loc.end), -Infinity);

  if (plan.label === 'native') {
    const out = located.map(({ bar, loc }) => ({ ...bar, bucketEnd: loc.end, closed: loc.end <= knownUntil, complete: true, baseCount: 1 }));
    return { ...meta, bars: includeOpen ? out : out.filter((b) => b.closed), droppedOutsideSession: dropped, gaps: gapsOf(ctx, located, baseTf), asOf: knownUntil };
  }

  const buckets = [];
  let cur = null;
  for (const { bar, loc, idx } of located) {
    const bk = bucketFor(ctx, loc, bar, t, { weekStart, monthCalendar });
    if (!cur || cur.key !== bk.key) {
      if (cur && bk.start < cur.time) throw refuse('bars are not in session order', 'INVALID_INPUT');
      cur = { key: bk.key, time: bk.start, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume ?? 0, bucketEnd: bk.end, truncated: bk.truncated, baseCount: 0, periodLabel: bk.label, tradingDays: bk.tradingDays, firstBaseIndex: idx };
      buckets.push(cur);
    } else {
      cur.high = Math.max(cur.high, bar.high);
      cur.low = Math.min(cur.low, bar.low);
      cur.close = bar.close;
      cur.volume += bar.volume ?? 0;
    }
    cur.baseCount += 1;
    cur.lastBaseIndex = idx;
  }
  const out = buckets.map((b) => {
    const expected = expectedBaseCount(ctx, b, baseTf);
    const { key, ...rest } = b;
    return { ...rest, direction: b.close >= b.open ? 1 : -1, closed: b.bucketEnd <= knownUntil, expectedBaseCount: expected, complete: expected === null ? null : b.baseCount === expected, label: 'resampled' };
  });
  return { ...meta, bars: includeOpen ? out : out.filter((b) => b.closed), droppedOutsideSession: dropped, gaps: gapsOf(ctx, located, baseTf), asOf: knownUntil };
}

function expectedBaseCount(ctx, bucket, baseTf) {
  if (baseTf.unit === 's' || baseTf.unit === 'm' || baseTf.unit === 'h') {
    if (!ctx.cal) return Math.ceil((bucket.bucketEnd - bucket.time) / (baseTf.seconds * 1000));
    let n = 0;
    const step = baseTf.seconds * 1000;
    let day = ctx.dayOf(bucket.time);
    for (let guard = 0; guard < 400; guard += 1) {
      for (const w of ctx.windows(day)) {
        const s = Math.max(w.startMs, bucket.time);
        const e = Math.min(w.endMs, bucket.bucketEnd);
        if (e > s) n += Math.ceil((e - Math.max(s, w.startMs + Math.ceil((s - w.startMs) / step) * step)) / step);
      }
      if ((ctx.dayEnd(day) ?? 0) >= bucket.bucketEnd) break;
      day = epochDayToKey(keyToEpochDay(day) + 1);
    }
    return n;
  }
  if (baseTf.unit === 'D' && baseTf.amount === 1) return bucket.tradingDays ?? 1;
  return null;
}

/** Missing base bars between the first and last bar (session slots or trading days); never filled. */
function gapsOf(ctx, located, baseTf) {
  if (located.length < 2 || !ctx.cal) return { count: 0, sample: [] };
  const present = new Set(located.map((x) => x.bar.time));
  const missing = [];
  let count = 0;
  const first = located[0];
  const last = located.at(-1);
  if (baseTf.unit === 'D') {
    for (const day of ctx.tradingDaysBetween(first.loc.day, last.loc.day)) {
      if (!located.some((x) => x.loc.day === day)) { count += 1; if (missing.length < 50) missing.push(day); }
    }
    return { count, sample: missing };
  }
  if (!(baseTf.unit === 's' || baseTf.unit === 'm' || baseTf.unit === 'h')) return { count: 0, sample: [] };
  const step = baseTf.seconds * 1000;
  const days = ctx.tradingDaysBetween(first.loc.day, last.loc.day);
  if (days.length > 400) return { count: null, sample: [], note: 'range too long for gap enumeration' };
  for (const day of days) {
    for (const w of ctx.windows(day)) {
      for (let tms = w.startMs; tms < w.endMs; tms += step) {
        if (tms < first.bar.time || tms > last.bar.time) continue;
        if (!present.has(tms)) { count += 1; if (missing.length < 50) missing.push(tms); }
      }
    }
  }
  return { count, sample: missing };
}

/**
 * MTF alignment with provenance. For base bar i the usable higher bucket is
 * the last one whose calendar end is at or before the instant base bar i is
 * known: its close (`availability: 'at-base-close'`, default) or its open
 * (`'at-base-open'`, the stricter legacy rule of alignToBase). Rows carry the
 * bucket identity so every MTF signal can be traced to the exact bars it used.
 */
export function mtfAlign(baseBars, { base, higher, calendarId = null, availability = 'at-base-close', weekStart, monthCalendar } = {}) {
  if (availability !== 'at-base-close' && availability !== 'at-base-open') throw refuse('availability must be at-base-close or at-base-open', 'PARAM_OUT_OF_BOUNDS');
  const plan = (() => { try { return planResample(base, higher); } catch (err) { throw refuse(err.message, err.code ?? 'INVALID_TRANSFORMATION'); } })();
  if (plan.label === 'native') throw refuse(`higher timeframe ${higher} equals the base ${base}`, 'INVALID_TRANSFORMATION');
  const agg = aggregateSessionAware(baseBars, { from: base, to: higher, calendarId, includeOpen: true, weekStart, monthCalendar });
  const ctx = new SessionContext(calendarId);
  const baseTf = parseCustomTimeframe(base);
  const ends = agg.bars.map((b) => b.bucketEnd);
  const rows = [];
  let j = -1;
  for (let i = 0; i < baseBars.length; i += 1) {
    const bar = baseBars[i];
    const loc = ctx.cal ? locate(ctx, bar, baseTf) : { end: bar.time + (baseTf.seconds ? baseTf.seconds * 1000 : DAY) };
    if (!loc) { rows.push({ baseIndex: i, baseTime: bar.time, outsideSession: true, higherIndex: null }); continue; }
    const at = availability === 'at-base-close' ? loc.end : bar.time;
    while (j + 1 < ends.length && ends[j + 1] <= at) j += 1;
    rows.push(j < 0
      ? { baseIndex: i, baseTime: bar.time, baseEnd: loc.end, availableAt: at, higherIndex: null, closed: false }
      : { baseIndex: i, baseTime: bar.time, baseEnd: loc.end, availableAt: at, higherIndex: j, higherStart: agg.bars[j].time, higherEnd: ends[j], closed: true, lagMs: at - ends[j], higherBaseRange: [agg.bars[j].firstBaseIndex, agg.bars[j].lastBaseIndex] });
  }
  for (const r of rows) {
    if (r.closed && r.higherEnd > r.availableAt) throw refuse('internal look-ahead detected', 'ENGINE_ERROR');
    if (r.closed && r.higherBaseRange[1] > r.baseIndex) throw refuse('internal look-ahead detected (future base bar used)', 'ENGINE_ERROR');
  }
  return {
    rows,
    higher: agg.bars,
    provenance: { base: plan.base, higher: plan.target, calendarId: agg.calendarId, calendarVersion: agg.calendarVersion, anchor: agg.anchor, availability, rule: 'use the last higher bucket whose calendar end <= availability instant' },
  };
}

/** Project higher-timeframe values (aligned to mtfAlign(...).higher) onto the base grid. */
export function mtfProject(alignment, higherValues) {
  if (higherValues.length !== alignment.higher.length) throw refuse('higher values must align with alignment.higher', 'INVALID_INPUT');
  return alignment.rows.map((r) => (r.closed ? higherValues[r.higherIndex] : null));
}
