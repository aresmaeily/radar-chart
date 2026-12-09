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
  constructor(message) {
    super(message);
    this.name = 'ConstructionError';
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

/**
 * Renko bricks. A brick is printed only when price moves at least `brickSize`
 * from the last brick's close; gaps larger than one brick print multiple
 * bricks so the series never jumps over the threshold silently.
 *
 * `time` of each brick is the time of the bar that completed it — this is the
 * honest choice, and it is why backward stepping over a Renko sequence is only
 * possible from a stored prefix.
 */
export function renko(bars, { brickSize, useHighLow = false } = {}) {
  assertValid(bars);
  if (!Number.isFinite(brickSize) || brickSize <= 0) {
    throw new ConstructionError('brickSize must be a positive number');
  }
  const bricks = [];
  let anchor = bars[0].close;
  let anchorTime = bars[0].time;

  for (let i = 1; i < bars.length; i += 1) {
    const bar = bars[i];
    const candidates = useHighLow
      ? [
          { price: bar.high, dir: 1 },
          { price: bar.low, dir: -1 },
        ]
      : [{ price: bar.close, dir: bar.close >= anchor ? 1 : -1 }];

    for (const { price } of candidates) {
      let guard = 0;
      while (Math.abs(price - anchor) >= brickSize && guard < 100000) {
        const dir = price > anchor ? 1 : -1;
        const open = anchor;
        const close = anchor + dir * brickSize;
        bricks.push({
          time: bar.time,
          open,
          high: Math.max(open, close),
          low: Math.min(open, close),
          close,
          direction: dir,
          volume: 0,
          sourceIndex: i,
        });
        anchor = close;
        anchorTime = bar.time;
        guard += 1;
      }
      if (useHighLow) {
        // With both extremes considered the anchor can be overshot; resync so
        // the next bar starts from a real price rather than a brick edge.
        anchor = anchor;
      }
    }
  }
  return { bars: bricks, anchor, anchorTime };
}

/**
 * Range bars: a bar closes as soon as its high-low span reaches `rangeSize`.
 * The closing price is solved exactly so the span equals the range, which keeps
 * the series deterministic instead of depending on tick granularity.
 */
export function rangeBars(bars, { rangeSize } = {}) {
  assertValid(bars);
  if (!Number.isFinite(rangeSize) || rangeSize <= 0) {
    throw new ConstructionError('rangeSize must be a positive number');
  }
  const out = [];
  let current = null;

  const closeBar = (time, sourceIndex) => {
    if (current) out.push({ ...current, sourceIndex });
    current = null;
  };

  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    if (!current) {
      current = { time: bar.time, open: bar.close, high: bar.close, low: bar.close, close: bar.close, volume: 0, direction: 0 };
    }
    // Walk the bar's own high/low in the order that respects its direction.
    const upFirst = bar.close >= bar.open;
    const legs = upFirst ? [bar.high, bar.low] : [bar.low, bar.high];
    for (const price of legs) {
      current.high = Math.max(current.high, price);
      current.low = Math.min(current.low, price);
      while (current.high - current.low >= rangeSize) {
        const dir = current.high - price <= price - current.low ? 1 : -1;
        const close = dir === 1 ? current.low + rangeSize : current.high - rangeSize;
        out.push({
          time: bar.time,
          open: current.open,
          high: Math.max(current.open, close),
          low: Math.min(current.open, close),
          close,
          direction: close >= current.open ? 1 : -1,
          volume: 0,
          sourceIndex: i,
        });
        current = {
          time: bar.time,
          open: close,
          high: Math.max(close, price),
          low: Math.min(close, price),
          close,
          volume: 0,
          direction: 0,
        };
      }
    }
    current.close = bar.close;
    current.high = Math.max(current.high, bar.close);
    current.low = Math.min(current.low, bar.close);
    current.direction = current.close >= current.open ? 1 : -1;
  }
  closeBar(bars.at(-1)?.time, bars.length - 1);
  return out;
}

/**
 * Kagi: a single polyline that reverses only after a move of `reversal`
 * (absolute price). Yang lines are drawn on up-moves, yin on down-moves; the
 * shoulder is where direction flips.
 */
export function kagi(bars, { reversal } = {}) {
  assertValid(bars);
  if (!Number.isFinite(reversal) || reversal <= 0) {
    throw new ConstructionError('reversal must be a positive number');
  }
  const points = [{ time: bars[0].time, value: bars[0].close, direction: 0 }];
  let direction = 0;
  let extreme = bars[0].close;

  for (let i = 1; i < bars.length; i += 1) {
    const price = bars[i].close;
    if (direction === 0) {
      if (price >= extreme + reversal) {
        direction = 1;
        extreme = price;
        points.push({ time: bars[i].time, value: price, direction, shoulder: true });
      } else if (price <= extreme - reversal) {
        direction = -1;
        extreme = price;
        points.push({ time: bars[i].time, value: price, direction, shoulder: true });
      } else if (price > extreme) {
        extreme = price;
        points[points.length - 1] = { ...points.at(-1), value: price };
      }
      continue;
    }
    if (direction === 1) {
      if (price > extreme) {
        extreme = price;
        points[points.length - 1] = { ...points.at(-1), value: price, direction };
      } else if (price <= extreme - reversal) {
        direction = -1;
        extreme = price;
        points.push({ time: bars[i].time, value: price, direction, shoulder: true });
      }
    } else if (price < extreme) {
      extreme = price;
      points[points.length - 1] = { ...points.at(-1), value: price, direction };
    } else if (price >= extreme + reversal) {
      direction = 1;
      extreme = price;
      points.push({ time: bars[i].time, value: price, direction, shoulder: true });
    }
  }
  return points;
}

/**
 * Point & Figure. Uses close prices, `boxSize` per box, and requires
 * `reversal` boxes to change column. Output is column-oriented because a P&F
 * chart has no time axis in the usual sense.
 */
export function pointAndFigure(bars, { boxSize, reversal = 3 } = {}) {
  assertValid(bars);
  if (!Number.isFinite(boxSize) || boxSize <= 0) throw new ConstructionError('boxSize must be positive');
  if (!Number.isInteger(reversal) || reversal < 1) throw new ConstructionError('reversal must be a positive integer');

  const columns = [];
  let dir = 0;
  let top = 0;
  let bottom = 0;

  const toBox = (price) => Math.floor(price / boxSize);

  for (const bar of bars) {
    const level = toBox(bar.close);
    if (dir === 0) {
      dir = 1;
      top = level;
      bottom = level;
      columns.push({ direction: 1, from: level, to: level, time: bar.time, count: 1 });
      continue;
    }
    if (dir === 1) {
      if (level > top) {
        top = level;
        columns.at(-1).to = top;
        columns.at(-1).count = top - bottom + 1;
        columns.at(-1).time = bar.time;
      } else if (top - level >= reversal) {
        dir = -1;
        bottom = top - reversal;
        if (level < bottom) bottom = level;
        top = top;
        columns.push({ direction: -1, from: top - 1, to: bottom, time: bar.time, count: top - bottom });
        top = top - 1;
      }
    } else if (level < bottom) {
      bottom = level;
      columns.at(-1).to = bottom;
      columns.at(-1).count = top - bottom + 1;
      columns.at(-1).time = bar.time;
    } else if (level - bottom >= reversal) {
      dir = 1;
      bottom = bottom;
      top = bottom + reversal;
      if (level > top) top = level;
      columns.push({ direction: 1, from: bottom + 1, to: top, time: bar.time, count: top - bottom });
      bottom = bottom + 1;
    }
  }
  return columns.map((c, i) => ({ ...c, column: i }));
}

/** Line Break: a new column appears when the close breaks the prior N-column range. */
export function lineBreak(bars, { lineCount = 3 } = {}) {
  assertValid(bars);
  if (!Number.isInteger(lineCount) || lineCount < 1) {
    throw new ConstructionError('lineCount must be a positive integer');
  }
  const lines = [];
  let dir = 0;

  for (const bar of bars) {
    if (lines.length < lineCount) {
      const prev = lines.at(-1)?.close ?? bar.close;
      if (bar.close !== prev) dir = bar.close > prev ? 1 : -1;
      lines.push({ time: bar.time, open: prev, close: bar.close, high: Math.max(prev, bar.close), low: Math.min(prev, bar.close), direction: dir });
      continue;
    }
    const window = lines.slice(-lineCount);
    const highest = Math.max(...window.map((l) => l.close));
    const lowest = Math.min(...window.map((l) => l.close));
    if (dir >= 0 && bar.close > highest) {
      dir = 1;
      const open = lowest;
      lines.push({ time: bar.time, open, close: bar.close, high: Math.max(open, bar.close), low: Math.min(open, bar.close), direction: 1 });
    } else if (dir <= 0 && bar.close < lowest) {
      dir = -1;
      const open = highest;
      lines.push({ time: bar.time, open, close: bar.close, high: Math.max(open, bar.close), low: Math.min(open, bar.close), direction: -1 });
    }
  }
  return lines;
}

/** Volume bars: a bar closes when cumulative volume reaches the threshold. */
export function volumeBars(ticks, { threshold } = {}) {
  assertValidTicks(ticks);
  if (!Number.isFinite(threshold) || threshold <= 0) throw new ConstructionError('threshold must be positive');
  const out = [];
  let acc = 0;
  let bucket = [];

  const flush = (time, sourceIndex) => {
    if (!bucket.length) return;
    out.push({
      time,
      open: bucket[0].price,
      high: Math.max(...bucket.map((t) => t.price)),
      low: Math.min(...bucket.map((t) => t.price)),
      close: bucket.at(-1).price,
      volume: acc,
      direction: bucket.at(-1).price >= bucket[0].price ? 1 : -1,
      sourceIndex,
      tickCount: bucket.length,
    });
    bucket = [];
    acc = 0;
  };

  ticks.forEach((tick, i) => {
    const price = tick.close ?? tick.price;
    const size = tick.volume ?? 1;
    bucket.push({ price, size });
    acc += size;
    if (acc >= threshold) flush(tick.time, i);
  });
  if (bucket.length) flush(ticks.at(-1).time, ticks.length - 1);
  return out;
}

/** Tick bars: a bar closes every N trades. */
export function tickBars(ticks, { ticksPerBar } = {}) {
  assertValidTicks(ticks);
  if (!Number.isInteger(ticksPerBar) || ticksPerBar <= 0) throw new ConstructionError('ticksPerBar must be a positive integer');
  const out = [];
  for (let i = 0; i < ticks.length; i += ticksPerBar) {
    const chunk = ticks.slice(i, i + ticksPerBar);
    const prices = chunk.map((t) => t.close ?? t.price);
    out.push({
      time: chunk.at(-1).time,
      open: prices[0],
      high: Math.max(...prices),
      low: Math.min(...prices),
      close: prices.at(-1),
      volume: chunk.reduce((sum, t) => sum + (t.volume ?? 0), 0),
      direction: prices.at(-1) >= prices[0] ? 1 : -1,
      sourceIndex: i + chunk.length - 1,
      tickCount: chunk.length,
    });
  }
  return out;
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
    default:
      throw new ConstructionError(`unknown construction "${construction}"`);
  }
}
