/**
 * Bar constructions.
 *
 * Every function here is pure: same input, same output, no clock, no I/O.
 * That is what makes the chart reproducible and what lets the replay engine
 * (see replay.js) rely on constructions being re-derivable from a prefix.
 *
 * Input bars are `{time, open, high, low, close, volume}` with `time` in epoch
 * milliseconds. Output bars carry the same fields plus `direction` where the
 * construction defines one, and always carry the source index of the last tick
 * consumed so provenance survives the transformation.
 */

import { TimeframeKind, parseTimeframe } from './timeframe.js';

export class ConstructionError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'ConstructionError';
    this.code = code;
  }
}

const REQUIRED = ['time', 'open', 'high', 'low', 'close'];

/** Structural validation shared by every construction. */
export function validateBars(bars) {
  if (!Array.isArray(bars)) throw new ConstructionError('bars must be an array');
  const problems = [];
  bars.forEach((bar, i) => {
    for (const field of REQUIRED) {
      if (!Number.isFinite(bar?.[field])) problems.push(`bar[${i}].${field} is not a finite number`);
    }
    if (Number.isFinite(bar?.high) && Number.isFinite(bar?.low) && bar.high < bar.low) {
      problems.push(`bar[${i}] has high < low`);
    }
    if (i > 0 && Number.isFinite(bar?.time) && Number.isFinite(bars[i - 1]?.time) && bar.time < bars[i - 1].time) {
      problems.push(`bar[${i}] is out of time order`);
    }
  });
  return { ok: problems.length === 0, problems };
}

function assertValid(bars) {
  const { ok, problems } = validateBars(bars);
  if (!ok) throw new ConstructionError(problems.slice(0, 5).join('; '));
}

/**
 * Tick streams are not bars: they carry a price and a size, not an OHLC.
 * Validating them with the bar validator was wrong and rejected every honest
 * tick feed, so they get their own check.
 */
export function validateTicks(ticks) {
  if (!Array.isArray(ticks)) throw new ConstructionError('ticks must be an array');
  const problems = [];
  ticks.forEach((tick, i) => {
    if (!Number.isFinite(tick?.time)) problems.push(`tick[${i}].time is not a finite number`);
    const price = tick?.price ?? tick?.close;
    if (!Number.isFinite(price)) problems.push(`tick[${i}] has no finite price`);
    if (tick?.volume !== undefined && !Number.isFinite(tick.volume)) problems.push(`tick[${i}].volume is not a finite number`);
    if (i > 0 && Number.isFinite(tick?.time) && Number.isFinite(ticks[i - 1]?.time) && tick.time < ticks[i - 1].time) {
      problems.push(`tick[${i}] is out of time order`);
    }
  });
  return { ok: problems.length === 0, problems };
}

function assertValidTicks(ticks) {
  const { ok, problems } = validateTicks(ticks);
  if (!ok) throw new ConstructionError(problems.slice(0, 5).join('; '));
}

/** Chart types that are a rendering style over the same OHLC series. */
export const RENDER_STYLES = Object.freeze([
  'candlestick',
  'hollow-candles',
  'volume-candles',
  'ohlc-bars',
  'line',
  'area',
  'heikin-ashi',
]);

/** Constructions that change the bar sequence itself. */
export const SEQUENCE_CONSTRUCTIONS = Object.freeze([
  'renko',
  'kagi',
  'point-and-figure',
  'range',
  'line-break',
  'volume-bars',
  'tick-bars',
  'second-bars',
]);

/**
 * Project a series into a render style. Styles that only change appearance
 * return the bars untouched plus the style hint, so the renderer can decide
 * without the data being silently altered.
 */
export function applyRenderStyle(bars, style) {
  assertValid(bars);
  if (!RENDER_STYLES.includes(style)) {
    throw new ConstructionError(`unknown render style "${style}"`);
  }
  if (style === 'heikin-ashi') {
    return { style, bars: heikinAshi(bars), transformed: true };
  }
  return { style, bars: bars.map((b) => ({ ...b })), transformed: false };
}

/** Heikin-Ashi: smoothed candles that change both body and wick values. */
export function heikinAshi(bars) {
  assertValid(bars);
  const out = [];
  let prevOpen = null;
  let prevClose = null;
  bars.forEach((bar, i) => {
    const haClose = (bar.open + bar.high + bar.low + bar.close) / 4;
    const haOpen = prevOpen === null ? (bar.open + bar.close) / 2 : (prevOpen + prevClose) / 2;
    const haHigh = Math.max(bar.high, haOpen, haClose);
    const haLow = Math.min(bar.low, haOpen, haClose);
    out.push({
      time: bar.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: bar.volume ?? 0,
      direction: haClose >= haOpen ? 1 : -1,
      sourceIndex: i,
    });
    prevOpen = haOpen;
    prevClose = haClose;
  });
  return out;
}

const BRICK_LIMIT = 100000;

/**
 * Renko bricks.
 *
 * Rules (close mode): with the last brick closing at `anchor`, a brick in the
 * current direction prints each time price moves a full box beyond `anchor`.
 * A reversal needs `reversal` boxes of counter-move from `anchor`; the first
 * reversal brick opens `reversal - 1` boxes from `anchor` (reversal = 2 is the
 * traditional two-brick reversal whose first brick opens at the prior brick's
 * open; reversal = 1, the default kept for compatibility, opens at `anchor`).
 * Gaps print every intermediate brick, never a jump.
 *
 * Box size: `boxMode: 'fixed'` uses `brickSize`; `boxMode: 'atr'` freezes the
 * box at the Wilder-free simple ATR of the first `atrPeriod` bars and starts
 * bricks after that warm-up. Platforms that size ATR bricks from the LAST bar
 * repaint the whole history when a bar arrives; this construction does not.
 *
 * `time` of a brick is the time of the bar that completed it.
 */
export function renko(bars, { brickSize, boxMode = 'fixed', atrPeriod = 14, reversal = 1, useHighLow = false } = {}) {
  assertValid(bars);
  if (!Number.isInteger(reversal) || reversal < 1 || reversal > 10) throw new ConstructionError('reversal must be an integer 1..10', 'PARAM_OUT_OF_BOUNDS');
  let box = brickSize;
  let start = 1;
  if (boxMode === 'atr') {
    if (!Number.isInteger(atrPeriod) || atrPeriod < 1 || atrPeriod > 500) throw new ConstructionError('atrPeriod must be an integer 1..500', 'PARAM_OUT_OF_BOUNDS');
    if (bars.length < atrPeriod) return { bars: [], anchor: null, anchorTime: null, brickSize: null, warmUp: atrPeriod };
    let sum = 0;
    for (let i = 0; i < atrPeriod; i += 1) {
      const b = bars[i];
      sum += i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close));
    }
    box = sum / atrPeriod;
    start = atrPeriod;
    if (!(box > 0)) throw new ConstructionError('ATR box size is zero over the warm-up window', 'INPUT_UNAVAILABLE');
  } else if (boxMode !== 'fixed') {
    throw new ConstructionError(`unknown boxMode "${boxMode}"`, 'PARAM_OUT_OF_BOUNDS');
  }
  if (!Number.isFinite(box) || box <= 0) {
    throw new ConstructionError('brickSize must be a positive number');
  }
  const bricks = [];
  if (bars.length === 0) return { bars: bricks, anchor: null, anchorTime: null, brickSize: box, warmUp: start };
  let anchor = bars[start - 1].close;
  let anchorTime = bars[start - 1].time;
  let dir = 0;

  const emit = (open, close, d, bar, i) => {
    bricks.push({ time: bar.time, open, high: Math.max(open, close), low: Math.min(open, close), close, direction: d, volume: 0, sourceIndex: i });
    anchor = close;
    anchorTime = bar.time;
    dir = d;
  };

  for (let i = start; i < bars.length; i += 1) {
    const bar = bars[i];
    const prices = useHighLow ? (dir >= 0 ? [bar.high, bar.low] : [bar.low, bar.high]) : [bar.close];
    for (const price of prices) {
      let guard = 0;
      for (;;) {
        if (guard > BRICK_LIMIT) throw new ConstructionError(`more than ${BRICK_LIMIT} bricks from one price; box too small`, 'PARAM_OUT_OF_BOUNDS');
        guard += 1;
        if (dir >= 0 && price >= anchor + box) emit(anchor, anchor + box, 1, bar, i);
        else if (dir <= 0 && price <= anchor - box) emit(anchor, anchor - box, -1, bar, i);
        else if (dir === 1 && price <= anchor - reversal * box) {
          const open = anchor - (reversal - 1) * box;
          emit(open, open - box, -1, bar, i);
        } else if (dir === -1 && price >= anchor + reversal * box) {
          const open = anchor + (reversal - 1) * box;
          emit(open, open + box, 1, bar, i);
        } else break;
      }
    }
  }
  return { bars: bricks, anchor, anchorTime, brickSize: box, warmUp: start };
}

/** "10R" -> 10. Range timeframes are price units unless a tick size is given. */
export function rangeSizeFromTimeframe(timeframe, { unit = 'price', tickSize } = {}) {
  const tf = parseTimeframe(timeframe);
  if (tf.kind !== TimeframeKind.RANGE) throw new ConstructionError(`"${timeframe}" is not a range timeframe`, 'UNSUPPORTED_TIMEFRAME');
  if (unit === 'ticks') {
    if (!(tickSize > 0)) throw new ConstructionError('tickSize is required for unit "ticks"', 'INPUT_UNAVAILABLE');
    return tf.amount * tickSize;
  }
  return tf.amount;
}

/**
 * Range bars — port of upstream shekar-saham `build_range_bars`
 * (backend/app/data/forex_provider.py:433, imported unchanged under
 * upstream/shekar-saham/). Semantics preserved exactly:
 *
 * - the first bar opens at the first candle's open;
 * - each candle is fed as the path high -> low -> close (in that order);
 * - a bar closes when price reaches `low + r` (close = low + r) or
 *   `high - r` (close = high - r), repeatedly, so a large move prints several
 *   bars; the next bar opens at the previous close;
 * - closed-bar times are forced strictly increasing (+1 time unit on collision);
 * - the still-forming last bar is appended (flagged `partial: true` here).
 *
 * One deliberate, declared difference: upstream credits a leg's volume both to
 * the bar it closes and to the bar that continues (double counting). The
 * default `volumeMode: 'conserving'` credits each leg once, so total volume is
 * conserved; `volumeMode: 'upstream'` reproduces upstream numbers exactly and is
 * what the parity test in tests/reference runs.
 */
export function rangeBars(bars, { rangeSize, includePartial = true, volumeMode = 'conserving' } = {}) {
  assertValid(bars);
  if (!Number.isFinite(rangeSize) || rangeSize <= 0) {
    throw new ConstructionError('rangeSize must be a positive number');
  }
  if (volumeMode !== 'conserving' && volumeMode !== 'upstream') throw new ConstructionError('volumeMode must be conserving or upstream', 'PARAM_OUT_OF_BOUNDS');
  const r = rangeSize;
  const out = [];
  let cur = null;
  let guard = 0;

  const closeBar = (price, t, vol, i, partial = false) => {
    const bar = {
      time: t,
      open: cur.open,
      high: Math.max(cur.high, price),
      low: Math.min(cur.low, price),
      close: price,
      volume: volumeMode === 'upstream' ? Math.round((cur.volume + vol) * 1e4) / 1e4 : cur.volume,
      direction: price >= cur.open ? 1 : -1,
      sourceIndex: i,
      sourceTime: t,
      source: `range-${Math.trunc(r)}`,
    };
    if (partial) bar.partial = true;
    if (out.length && bar.time <= out[out.length - 1].time) bar.time = out[out.length - 1].time + 1;
    out.push(bar);
    cur = { time: t, open: price, high: price, low: price, close: price, volume: 0 };
  };

  for (let i = 0; i < bars.length; i += 1) {
    const candle = bars[i];
    const t = candle.time;
    const vol = (candle.volume || 0) / 3;
    if (cur === null) {
      const o = candle.open ?? candle.close;
      cur = { time: t, open: o, high: o, low: o, close: o, volume: 0 };
    }
    for (const p of [candle.high, candle.low, candle.close]) {
      for (;;) {
        if (guard > 10 * BRICK_LIMIT) throw new ConstructionError('range size too small for this series', 'PARAM_OUT_OF_BOUNDS');
        if (p >= cur.low + r) { guard += 1; closeBar(cur.low + r, t, vol, i); continue; }
        if (p <= cur.high - r) { guard += 1; closeBar(cur.high - r, t, vol, i); continue; }
        break;
      }
      cur.close = p;
      cur.high = Math.max(cur.high, p);
      cur.low = Math.min(cur.low, p);
      cur.volume += vol;
    }
  }
  if (cur !== null && includePartial) closeBar(cur.close, cur.time, 0, bars.length - 1, true);
  return out;
}

/**
 * Kagi. A single line that keeps extending in its direction and turns only
 * after a counter-move of `reversal` (absolute price, or a fraction of the
 * last extreme when `reversalType: 'percent'`). Line weight follows the
 * classic rule: it becomes yang (thick) when it rises above the previous
 * shoulder and yin (thin) when it falls below the previous waist; each point
 * carries the weight in force at that point. The last point is still forming.
 */
export function kagi(bars, { reversal, reversalType = 'absolute' } = {}) {
  assertValid(bars);
  if (!Number.isFinite(reversal) || reversal <= 0) {
    throw new ConstructionError('reversal must be a positive number');
  }
  if (reversalType === 'percent' && reversal >= 1) throw new ConstructionError('percent reversal must be a fraction in (0, 1)', 'PARAM_OUT_OF_BOUNDS');
  if (reversalType !== 'absolute' && reversalType !== 'percent') throw new ConstructionError('reversalType must be absolute or percent', 'PARAM_OUT_OF_BOUNDS');
  if (bars.length === 0) return [];
  const thr = (ref) => (reversalType === 'percent' ? ref * reversal : reversal);
  const points = [{ time: bars[0].time, value: bars[0].close, direction: 0, line: null, sourceIndex: 0 }];
  let direction = 0;
  let extreme = bars[0].close;
  let shoulder = null;
  let waist = null;
  let line = null;

  const weightFor = (value, dir) => {
    if (dir === 1 && (line === null || (shoulder !== null && value > shoulder))) line = shoulder !== null && value > shoulder ? 'yang' : line ?? 'yang';
    if (dir === -1 && (line === null || (waist !== null && value < waist))) line = waist !== null && value < waist ? 'yin' : line ?? 'yin';
    return line;
  };
  const extend = (price, i) => {
    extreme = price;
    points[points.length - 1] = { ...points.at(-1), value: price, direction, time: points.at(-1).time, line: weightFor(price, direction), sourceIndex: i };
  };
  const turn = (price, i, newDir) => {
    if (newDir === -1) shoulder = extreme;
    else waist = extreme;
    direction = newDir;
    extreme = price;
    points.push({ time: bars[i].time, value: price, direction, shoulder: true, line: weightFor(price, direction), sourceIndex: i });
  };

  for (let i = 1; i < bars.length; i += 1) {
    const price = bars[i].close;
    if (direction === 0) {
      if (price >= extreme + thr(extreme)) turn(price, i, 1);
      else if (price <= extreme - thr(extreme)) turn(price, i, -1);
      continue;
    }
    if (direction === 1) {
      if (price > extreme) extend(price, i);
      else if (price <= extreme - thr(extreme)) turn(price, i, -1);
    } else if (price < extreme) extend(price, i);
    else if (price >= extreme + thr(extreme)) turn(price, i, 1);
  }
  return points;
}

/**
 * Point & Figure. Box k has value k·boxSize. An X column extends to box k when
 * price >= k·box (floor); an O column extends to box k when price <= k·box
 * (ceil). A column reverses after `reversal` boxes of counter-move (3-box
 * reversal by default); the new column starts one box away from the old
 * extreme. The first column opens on the first move of at least one box and
 * includes the starting box. `method: 'high-low'` tests the extension side
 * first, then the reversal side, using the bar's high and low.
 */
export function pointAndFigure(bars, { boxSize, reversal = 3, method = 'close' } = {}) {
  assertValid(bars);
  if (!Number.isFinite(boxSize) || boxSize <= 0) throw new ConstructionError('boxSize must be positive');
  if (!Number.isInteger(reversal) || reversal < 1) throw new ConstructionError('reversal must be a positive integer');
  if (method !== 'close' && method !== 'high-low') throw new ConstructionError('method must be close or high-low', 'PARAM_OUT_OF_BOUNDS');
  const eps = 1e-9;
  const up = (p) => Math.floor(p / boxSize + eps);
  const down = (p) => Math.ceil(p / boxSize - eps);
  const columns = [];
  if (bars.length === 0) return columns;
  let dir = 0;
  let top = 0;
  let bottom = 0;
  const startUp = up(bars[0].close);
  const startDown = down(bars[0].close);

  const open = (direction, from, to, bar) => {
    columns.push({ direction, from, to, time: bar.time, startTime: bar.time, count: Math.abs(to - from) + 1 });
  };
  const update = (bar) => {
    const c = columns.at(-1);
    c.to = c.direction === 1 ? top : bottom;
    c.count = Math.abs(c.to - c.from) + 1;
    c.time = bar.time;
  };

  for (let i = 1; i < bars.length; i += 1) {
    const bar = bars[i];
    const hi = method === 'high-low' ? bar.high : bar.close;
    const lo = method === 'high-low' ? bar.low : bar.close;
    if (dir === 0) {
      if (up(hi) >= startUp + 1) {
        dir = 1; bottom = startUp; top = up(hi);
        open(1, startUp, top, bar);
      } else if (down(lo) <= startDown - 1) {
        dir = -1; top = startDown; bottom = down(lo);
        open(-1, startDown, bottom, bar);
      }
      continue;
    }
    if (dir === 1) {
      if (up(hi) > top) {
        top = up(hi);
        update(bar);
      } else if (down(lo) <= top - reversal) {
        dir = -1;
        bottom = down(lo);
        open(-1, top - 1, bottom, bar);
        top -= 1;
      }
    } else if (down(lo) < bottom) {
      bottom = down(lo);
      update(bar);
    } else if (up(hi) >= bottom + reversal) {
      dir = 1;
      top = up(hi);
      open(1, bottom + 1, top, bar);
      bottom += 1;
    }
  }
  return columns.map((c, i) => ({ ...c, column: i, boxSize, fromPrice: c.from * boxSize, toPrice: c.to * boxSize }));
}

/**
 * Line Break (default three-line break). The first line is drawn from the
 * first close to the first different close. While rising, a new white line
 * prints when the close exceeds the last line's high; a black reversal line
 * prints only when the close falls below the lowest low of the last
 * `lineCount` lines (all lines if fewer exist). Symmetric when falling.
 * Closes that do neither print nothing. No line ever repaints.
 */
export function lineBreak(bars, { lineCount = 3 } = {}) {
  assertValid(bars);
  if (!Number.isInteger(lineCount) || lineCount < 1) {
    throw new ConstructionError('lineCount must be a positive integer');
  }
  const lines = [];
  if (bars.length === 0) return lines;
  const base = bars[0].close;
  const push = (open, close, bar, i) => {
    lines.push({ time: bar.time, open, close, high: Math.max(open, close), low: Math.min(open, close), direction: close > open ? 1 : -1, sourceIndex: i });
  };
  for (let i = 1; i < bars.length; i += 1) {
    const bar = bars[i];
    const c = bar.close;
    if (lines.length === 0) {
      if (c !== base) push(base, c, bar, i);
      continue;
    }
    const last = lines.at(-1);
    const window = lines.slice(-lineCount);
    const hi = Math.max(...window.map((l) => l.high));
    const lo = Math.min(...window.map((l) => l.low));
    if (last.direction === 1) {
      if (c > last.high) push(last.high, c, bar, i);
      else if (c < lo) push(last.low, c, bar, i);
    } else if (c < last.low) push(last.low, c, bar, i);
    else if (c > hi) push(last.high, c, bar, i);
  }
  return lines;
}

/** OHLC bars are not trades: refuse to treat them as ticks (no fabricated trades). */
function refuseBarShapedTicks(ticks, construction) {
  if (Array.isArray(ticks) && ticks.length > 0 && ticks.every((t) => t && t.price === undefined && Number.isFinite(t.open) && Number.isFinite(t.high) && Number.isFinite(t.low))) {
    throw new ConstructionError(`${construction} needs trade ticks ({time, price, volume}); OHLC bars cannot be split into trades without fabrication`, 'INPUT_UNAVAILABLE');
  }
}

/** Volume bars: a bar closes when cumulative volume reaches the threshold (the crossing trade stays in the bar). */
export function volumeBars(ticks, { threshold } = {}) {
  assertValidTicks(ticks);
  refuseBarShapedTicks(ticks, 'volume bars');
  if (!Number.isFinite(threshold) || threshold <= 0) throw new ConstructionError('threshold must be positive');
  const out = [];
  let acc = 0;
  let bucket = [];

  const flush = (time, sourceIndex, partial) => {
    if (!bucket.length) return;
    const bar = {
      time,
      open: bucket[0].price,
      high: Math.max(...bucket.map((t) => t.price)),
      low: Math.min(...bucket.map((t) => t.price)),
      close: bucket.at(-1).price,
      volume: acc,
      direction: bucket.at(-1).price >= bucket[0].price ? 1 : -1,
      sourceIndex,
      tickCount: bucket.length,
    };
    if (partial) bar.partial = true;
    out.push(bar);
    bucket = [];
    acc = 0;
  };

  ticks.forEach((tick, i) => {
    const price = tick.price ?? tick.close;
    const size = tick.volume ?? 1;
    bucket.push({ price, size });
    acc += size;
    if (acc >= threshold) flush(tick.time, i, false);
  });
  if (bucket.length) flush(ticks.at(-1).time, ticks.length - 1, true);
  return out;
}

/** Tick bars: a bar closes every N trades; the trailing bar is partial. */
export function tickBars(ticks, { ticksPerBar } = {}) {
  assertValidTicks(ticks);
  refuseBarShapedTicks(ticks, 'tick bars');
  if (!Number.isInteger(ticksPerBar) || ticksPerBar <= 0) throw new ConstructionError('ticksPerBar must be a positive integer');
  const out = [];
  for (let i = 0; i < ticks.length; i += ticksPerBar) {
    const chunk = ticks.slice(i, i + ticksPerBar);
    const prices = chunk.map((t) => t.price ?? t.close);
    const bar = {
      time: chunk.at(-1).time,
      open: prices[0],
      high: Math.max(...prices),
      low: Math.min(...prices),
      close: prices.at(-1),
      volume: chunk.reduce((sum, t) => sum + (t.volume ?? 0), 0),
      direction: prices.at(-1) >= prices[0] ? 1 : -1,
      sourceIndex: i + chunk.length - 1,
      tickCount: chunk.length,
    };
    if (chunk.length < ticksPerBar) bar.partial = true;
    out.push(bar);
  }
  return out;
}

/**
 * Second bars: N-second wall-clock buckets built from trade ticks. Bucket time
 * is the bucket start; a bucket with no trades prints no bar (no invented
 * flat bars). Built from ticks only — 1-minute bars cannot become 5-second bars.
 */
export function secondBars(ticks, { seconds } = {}) {
  assertValidTicks(ticks);
  refuseBarShapedTicks(ticks, 'second bars');
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) throw new ConstructionError('seconds must be an integer 1..3600', 'PARAM_OUT_OF_BOUNDS');
  const step = seconds * 1000;
  const out = [];
  let cur = null;
  ticks.forEach((tick, i) => {
    const price = tick.price ?? tick.close;
    const start = Math.floor(tick.time / step) * step;
    if (!cur || cur.time !== start) {
      if (cur) out.push(cur);
      cur = { time: start, open: price, high: price, low: price, close: price, volume: 0, tickCount: 0, sourceIndex: i };
    }
    cur.high = Math.max(cur.high, price);
    cur.low = Math.min(cur.low, price);
    cur.close = price;
    cur.volume += tick.volume ?? 0;
    cur.tickCount += 1;
    cur.sourceIndex = i;
  });
  if (cur) out.push({ ...cur, partial: true });
  return out.map((b) => ({ ...b, direction: b.close >= b.open ? 1 : -1 }));
}

/**
 * Time aggregation: collapse bars into a coarser wall-clock bucket.
 * This is the only resampling that is safe without lookahead, because the
 * bucket boundary is known before the bucket is complete.
 */
export function aggregateToTimeframe(bars, timeframe) {
  assertValid(bars);
  const tf = parseTimeframe(timeframe);
  if (tf.kind !== TimeframeKind.TIME) {
    throw new ConstructionError(`"${timeframe}" is not a time timeframe`);
  }
  const out = [];
  let current = null;
  for (const bar of bars) {
    const start = bucketStartMs(bar.time, tf);
    if (!current || current.time !== start) {
      if (current) out.push(current);
      current = { time: start, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume ?? 0, sourceIndex: bar.sourceIndex ?? 0 };
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume ?? 0;
      current.sourceIndex = bar.sourceIndex ?? current.sourceIndex;
    }
  }
  if (current) out.push(current);
  return out.map((b) => ({ ...b, direction: b.close >= b.open ? 1 : -1 }));
}

function bucketStartMs(ts, tf) {
  const d = new Date(ts);
  if (tf.unit === 'M') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (tf.unit === 'W') {
    const day = d.getUTCDay();
    const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return midnight - ((day + 6) % 7) * 86400000;
  }
  const step = tf.seconds * 1000;
  return Math.floor(ts / step) * step;
}

/**
 * Dispatch by construction id. This is the single entry point the app and the
 * replay engine use, so a construction can never be applied inconsistently.
 */
export function build(construction, bars, params = {}) {
  switch (construction) {
    case 'heikin-ashi':
      return { bars: heikinAshi(bars), backtrackable: true };
    case 'renko':
      return { bars: renko(bars, params).bars, backtrackable: false };
    case 'range':
      return { bars: rangeBars(bars, params), backtrackable: false };
    case 'kagi':
      return { points: kagi(bars, params), backtrackable: false };
    case 'point-and-figure':
      return { columns: pointAndFigure(bars, params), backtrackable: false };
    case 'line-break':
      return { bars: lineBreak(bars, params), backtrackable: false };
    case 'volume-bars':
      return { bars: volumeBars(bars, params), backtrackable: false };
    case 'tick-bars':
      return { bars: tickBars(bars, params), backtrackable: false };
    case 'second-bars':
      return { bars: secondBars(bars, params), backtrackable: false };
    default:
      throw new ConstructionError(`unknown construction "${construction}"`);
  }
}

/* ------------------------------------------------------------------------ */
/* Declarations: every construction states its inputs, rules, parameters,   */
/* warm-up and backward-stepping behaviour. The API serves this catalog and */
/* buildConstruction() enforces it.                                         */
/* ------------------------------------------------------------------------ */

const num = (min, max, extra = {}) => ({ type: 'number', min, max, ...extra });
const int = (min, max, extra = {}) => ({ type: 'integer', min, max, ...extra });
const choice = (values, def) => ({ type: 'enum', values, default: def });

export const CONSTRUCTION_VERSION = 'constructions@2';

export const CONSTRUCTION_CATALOG = Object.freeze([
  {
    id: 'heikin-ashi', nameFa: 'هیکن آشی', input: 'ohlc', output: 'bars',
    params: {},
    rules: 'HAclose=(O+H+L+C)/4; HAopen=(prevHAopen+prevHAclose)/2, first=(O+C)/2; HAhigh=max(H,HAopen,HAclose); HAlow=min(L,HAopen,HAclose).',
    warmUp: 'none (first bar closed-form)', prefixStable: true, formingLast: false, backwardStep: 'exact: output[k] depends only on bars[0..k]',
  },
  {
    id: 'renko', nameFa: 'رنکو', input: 'ohlc', output: 'bars',
    params: { brickSize: num(0, Infinity, { exclusiveMin: true, requiredUnless: { boxMode: 'atr' } }), boxMode: choice(['fixed', 'atr'], 'fixed'), atrPeriod: int(1, 500, { default: 14 }), reversal: int(1, 10, { default: 1 }), useHighLow: { type: 'boolean', default: false } },
    rules: 'Brick per full box beyond the last brick close; reversal after `reversal` boxes, first reversal brick opens reversal-1 boxes from the last close (2 = traditional). ATR mode freezes box = mean TR of the first atrPeriod bars.',
    warmUp: 'fixed: 1 bar (anchor); atr: atrPeriod bars', prefixStable: true, formingLast: false, backwardStep: 'recompute from prefix; bricks are final once printed, the unfinished move is not shown',
  },
  {
    id: 'range', nameFa: 'رنج بار (10R/100R/1000R)', input: 'ohlc', output: 'bars',
    params: { rangeSize: num(0, Infinity, { exclusiveMin: true, required: true }), includePartial: { type: 'boolean', default: true }, volumeMode: choice(['conserving', 'upstream'], 'conserving') },
    rules: 'Port of upstream forex_provider.build_range_bars: path H->L->C per candle, close at low+r / high-r, next opens at previous close, strictly increasing times. "10R" = rangeSize 10 (price units).',
    warmUp: 'none', prefixStable: true, formingLast: true, backwardStep: 'recompute from prefix; only the last (partial) bar can change',
  },
  {
    id: 'kagi', nameFa: 'کاگی', input: 'ohlc', output: 'points',
    params: { reversal: num(0, Infinity, { exclusiveMin: true, required: true }), reversalType: choice(['absolute', 'percent'], 'absolute') },
    rules: 'Line extends with closes in its direction; turns after a counter-move >= reversal (absolute or fraction of the extreme). Yang above previous shoulder, yin below previous waist.',
    warmUp: 'until the first reversal-sized move', prefixStable: true, formingLast: true, backwardStep: 'recompute from prefix; the last point can extend',
  },
  {
    id: 'point-and-figure', nameFa: 'نقطه و رقم', input: 'ohlc', output: 'columns',
    params: { boxSize: num(0, Infinity, { exclusiveMin: true, required: true }), reversal: int(1, 20, { default: 3 }), method: choice(['close', 'high-low'], 'close') },
    rules: 'X extends when price >= k*box (floor), O when price <= k*box (ceil); reverse after `reversal` boxes (3-box default), new column starts one box from the extreme.',
    warmUp: 'until the first one-box move', prefixStable: true, formingLast: true, backwardStep: 'recompute from prefix; the last column can extend',
  },
  {
    id: 'line-break', nameFa: 'شکست خط', input: 'ohlc', output: 'bars',
    params: { lineCount: int(1, 10, { default: 3 }) },
    rules: 'New line in trend when close exceeds the last line extreme; reversal only beyond the extreme of the last lineCount lines.',
    warmUp: 'until the first changed close', prefixStable: true, formingLast: false, backwardStep: 'exact from prefix; lines never change',
  },
  {
    id: 'volume-bars', nameFa: 'کندل حجمی', input: 'ticks', output: 'bars',
    params: { threshold: num(0, Infinity, { exclusiveMin: true, required: true }) },
    rules: 'Bar closes when cumulative trade volume reaches the threshold; the crossing trade stays in the bar.',
    warmUp: 'none', prefixStable: true, formingLast: true, backwardStep: 'recompute from tick prefix', refusesWithoutTicks: true,
  },
  {
    id: 'tick-bars', nameFa: 'کندل تیکی', input: 'ticks', output: 'bars',
    params: { ticksPerBar: int(1, 1000000, { required: true }) },
    rules: 'Bar closes every N trades.',
    warmUp: 'none', prefixStable: true, formingLast: true, backwardStep: 'recompute from tick prefix', refusesWithoutTicks: true,
  },
  {
    id: 'second-bars', nameFa: 'کندل ثانیه‌ای', input: 'ticks', output: 'bars',
    params: { seconds: int(1, 3600, { required: true }) },
    rules: 'N-second wall-clock buckets from trade ticks; empty buckets print nothing.',
    warmUp: 'none', prefixStable: true, formingLast: true, backwardStep: 'recompute from tick prefix', refusesWithoutTicks: true,
  },
].map((c) => Object.freeze({ ...c, version: CONSTRUCTION_VERSION, deterministic: true })));

export function describeConstruction(id) {
  const c = CONSTRUCTION_CATALOG.find((x) => x.id === id);
  if (!c) throw new ConstructionError(`unknown construction "${id}"`, 'UNKNOWN_CONSTRUCTION');
  return c;
}

/** Validate params against a declared schema; returns params with defaults applied. */
export function validateParams(schema, params = {}, onError = (msg) => new ConstructionError(msg, 'PARAM_OUT_OF_BOUNDS')) {
  const out = {};
  for (const key of Object.keys(params)) if (!(key in schema)) throw onError(`unknown parameter "${key}"`);
  for (const [key, spec] of Object.entries(schema)) {
    let v = params[key];
    if (v === undefined || v === null) {
      const exempt = spec.requiredUnless && Object.entries(spec.requiredUnless).every(([k, val]) => (params[k] ?? schema[k]?.default) === val);
      if (spec.required || (spec.requiredUnless && !exempt)) throw onError(`parameter "${key}" is required`);
      if (spec.default !== undefined) out[key] = spec.default;
      continue;
    }
    if (spec.type === 'integer' || spec.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw onError(`parameter "${key}" must be a finite number`);
      if (spec.type === 'integer' && !Number.isInteger(v)) throw onError(`parameter "${key}" must be an integer`);
      if (spec.exclusiveMin ? !(v > spec.min) : v < spec.min) throw onError(`parameter "${key}"=${v} below minimum ${spec.min}`);
      if (v > spec.max) throw onError(`parameter "${key}"=${v} above maximum ${spec.max}`);
    } else if (spec.type === 'enum') {
      if (!spec.values.includes(v)) throw onError(`parameter "${key}" must be one of ${spec.values.join(', ')}`);
    } else if (spec.type === 'boolean') {
      if (typeof v !== 'boolean') throw onError(`parameter "${key}" must be boolean`);
    }
    out[key] = v;
  }
  return out;
}

/**
 * Checked entry point used by the API and the app: declared parameters only,
 * required inputs present (ticks are never synthesised from bars), and the
 * declaration returned with the result.
 */
export function buildConstruction(id, { bars, ticks } = {}, params = {}) {
  const decl = describeConstruction(id);
  const p = validateParams(decl.params, params);
  let input;
  if (decl.input === 'ticks') {
    if (!Array.isArray(ticks) || ticks.length === 0) {
      throw new ConstructionError(`${id} requires trade ticks; none were supplied and OHLC bars are never converted into invented trades`, 'INPUT_UNAVAILABLE');
    }
    input = ticks;
  } else {
    if (!Array.isArray(bars) || bars.length === 0) throw new ConstructionError(`${id} requires OHLC bars`, 'INPUT_UNAVAILABLE');
    input = bars;
  }
  const result = build(id, input, p);
  const data = result.bars ?? result.points ?? result.columns;
  const extra = id === 'renko' ? (() => { const r = renko(input, p); return { brickSize: r.brickSize, anchor: r.anchor, warmUp: r.warmUp }; })() : {};
  return {
    id,
    version: CONSTRUCTION_VERSION,
    output: decl.output,
    params: p,
    count: data.length,
    data,
    ...extra,
    declaration: { input: decl.input, rules: decl.rules, warmUp: decl.warmUp, prefixStable: decl.prefixStable, formingLast: decl.formingLast, backwardStep: decl.backwardStep },
  };
}
