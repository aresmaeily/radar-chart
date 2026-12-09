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

import { TimeframeKind, parseTimeframe } from './timeframe.js';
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
