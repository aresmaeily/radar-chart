/**
 * Timeframe and interval model.
 *
 * Three families are supported and they are not interchangeable:
 *   time  — wall-clock buckets ("1m", "1h", "1D", "1W", "1M", "1s"…)
 *   tick  — N trades per bar ("100T")
 *   range — fixed price range per bar ("10R")
 *
 * Volume bars are a fourth construction but they are not a timeframe: they are
 * a construction applied to a tick/volume stream, requested as "NV" where N is
 * the volume threshold. Keeping that distinction explicit prevents the classic
 * bug of treating a volume bar as if it had a wall-clock bucket.
 */

export const TimeframeKind = Object.freeze({
  TIME: 'time',
  TICK: 'tick',
  RANGE: 'range',
  VOLUME: 'volume',
});

const UNIT_SECONDS = Object.freeze({
  s: 1,
  m: 60,
  h: 3600,
  D: 86400,
  W: 604800,
});

const MONTH_SECONDS = 30 * 86400; // nominal only; months use calendar arithmetic

const TIME_RE = /^(\d+)([smhDWM])$/;
const TICK_RE = /^(\d+)T$/;
const RANGE_RE = /^(\d+)R$/;
const VOLUME_RE = /^(\d+)V$/;

export class TimeframeError extends Error {
  constructor(value, reason) {
    super(`invalid timeframe "${value}": ${reason}`);
    this.name = 'TimeframeError';
    this.value = value;
    this.reason = reason;
  }
}

/**
 * Parse one timeframe token into a described object.
 * @param {string} value
 * @returns {{id:string, kind:string, amount:number, unit:string, seconds:number|null}}
 */
export function parseTimeframe(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TimeframeError(String(value), 'must be a non-empty string');
  }
  const raw = value.trim();

  let m = TIME_RE.exec(raw);
  if (m) {
    const amount = Number(m[1]);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new TimeframeError(raw, 'amount must be a positive integer');
    }
    const unit = m[2];
    const seconds = unit === 'M' ? null : amount * UNIT_SECONDS[unit];
    return { id: raw, kind: TimeframeKind.TIME, amount, unit, seconds };
  }

  m = TICK_RE.exec(raw);
  if (m) {
    const amount = Number(m[1]);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new TimeframeError(raw, 'tick count must be a positive integer');
    }
    return { id: raw, kind: TimeframeKind.TICK, amount, unit: 'T', seconds: null };
  }

  m = RANGE_RE.exec(raw);
  if (m) {
    const amount = Number(m[1]);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new TimeframeError(raw, 'range size must be a positive integer');
    }
    return { id: raw, kind: TimeframeKind.RANGE, amount, unit: 'R', seconds: null };
  }

  m = VOLUME_RE.exec(raw);
  if (m) {
    const amount = Number(m[1]);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new TimeframeError(raw, 'volume threshold must be a positive integer');
    }
    return { id: raw, kind: TimeframeKind.VOLUME, amount, unit: 'V', seconds: null };
  }

  // A bare number is a minute count, matching the common terminal convention.
  if (/^\d+$/.test(raw)) {
    const amount = Number(raw);
    if (amount > 0) {
      return { id: `${amount}m`, kind: TimeframeKind.TIME, amount, unit: 'm', seconds: amount * 60 };
    }
  }

  throw new TimeframeError(raw, 'unrecognised unit (expected s, m, h, D, W, M, T, R or V)');
}

/** Seconds per bar for a time timeframe; null for tick/range/volume. */
export function timeframeSeconds(value) {
  const tf = parseTimeframe(value);
  if (tf.kind !== TimeframeKind.TIME) return null;
  return tf.seconds === null ? MONTH_SECONDS : tf.seconds;
}

/**
 * Bucket start instant for a timestamp, in the timeframe's own clock.
 * Weekly buckets start on Monday (TSE convention), monthly on the 1st.
 * @param {number} ts epoch milliseconds
 * @param {string} timeframe
 */
export function bucketStart(ts, timeframe) {
  const tf = parseTimeframe(timeframe);
  if (tf.kind !== TimeframeKind.TIME) {
    throw new TimeframeError(timeframe, 'derive buckets only from a time timeframe');
  }
  if (!Number.isFinite(ts)) throw new TypeError('ts must be a finite epoch millisecond value');

  const date = new Date(ts);
  if (tf.unit === 'M') {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  }
  if (tf.unit === 'W') {
    const day = date.getUTCDay();
    const mondayOffset = (day + 6) % 7; // Monday = 0
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return midnight - mondayOffset * 86400000;
  }
  const step = tf.seconds * 1000;
  return Math.floor(ts / step) * step;
}

/**
 * Apply the bucket rule to a bar, treating the bar's own timestamp as the
 * period start and clamping to the session-friendly floor.
 */
export function bucketBar(bar, timeframe) {
  return { ...bar, time: bucketStart(bar.time, timeframe) };
}

/** Is `child` strictly finer than `parent`? Used to reject impossible resampling. */
export function isFiner(child, parent) {
  const a = parseTimeframe(child);
  const b = parseTimeframe(parent);
  if (a.kind !== b.kind) return false;
  if (a.kind !== TimeframeKind.TIME) return false;
  if (a.unit === 'M' || b.unit === 'M') {
    const av = a.unit === 'M' ? a.amount * MONTH_SECONDS : a.seconds;
    const bv = b.unit === 'M' ? b.amount * MONTH_SECONDS : b.seconds;
    return av < bv;
  }
  return a.seconds < b.seconds;
}

/** All timeframes this product exposes in a picker, grouped for the UI. */
export function timeframeCatalog() {
  return {
    seconds: ['1s', '5s', '15s', '30s'],
    minutes: ['1m', '3m', '5m', '10m', '15m', '30m'],
    hours: ['1h', '2h', '3h', '4h'],
    days: ['1D', '1W', '1M'],
    ticks: ['10T', '100T', '1000T'],
    ranges: ['10R', '100R', '1000R'],
    volume: ['100V', '1000V', '10000V'],
  };
}

/** Validate every entry of a catalog; used by the startup self-check. */
export function validateCatalog(catalog = timeframeCatalog()) {
  const bad = [];
  for (const [group, list] of Object.entries(catalog)) {
    for (const tf of list) {
      try {
        const parsed = parseTimeframe(tf);
        const expected = {
          seconds: TimeframeKind.TIME,
          minutes: TimeframeKind.TIME,
          hours: TimeframeKind.TIME,
          days: TimeframeKind.TIME,
          ticks: TimeframeKind.TICK,
          ranges: TimeframeKind.RANGE,
          volume: TimeframeKind.VOLUME,
        }[group];
        if (parsed.kind !== expected) bad.push(`${tf} parsed as ${parsed.kind}, expected ${expected}`);
      } catch (err) {
        bad.push(`${tf}: ${err.message}`);
      }
    }
  }
  return { ok: bad.length === 0, problems: bad };
}
