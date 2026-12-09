/**
 * Shared test fixtures.
 *
 * Everything here is deterministic: fixed seeds, fixed arithmetic series, no
 * wall-clock, no Math.random. A test that fails here fails on any machine in
 * any timezone, which is the only kind of flaky we cannot tolerate in a charting
 * core that also backs a replay engine.
 */

export function barsFromCloses(closes, { start = Date.UTC(2024, 0, 1), stepMs = 86400000, volume = 1000 } = {}) {
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: start + i * stepMs,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume,
    };
  });
}

/** A flat series: every default indicator has a known closed-form answer. */
export function flatBars(count = 50, price = 100) {
  return Array.from({ length: count }, (_, i) => ({
    time: Date.UTC(2024, 0, 1) + i * 86400000,
    open: price,
    high: price + 1,
    low: price - 1,
    close: price,
    volume: 500,
  }));
}

/** Monotonic ramp: makes direction and slope assertions unambiguous. */
export function rampBars(count = 100, step = 1, startPrice = 100) {
  return Array.from({ length: count }, (_, i) => {
    const close = startPrice + i * step;
    const open = close - step;
    return {
      time: Date.UTC(2024, 0, 1) + i * 86400000,
      open,
      high: close + 0.5,
      low: open - 0.5,
      close,
      volume: 1000,
    };
  });
}

/** Tiny in-memory Storage shim matching the localStorage subset used by WorkspaceStore. */
export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }

  get size() {
    return this.map.size;
  }
}

/** Compare two series allowing for floating point noise, treating null as null. */
export function seriesClose(a, b, tolerance = 1e-9) {
  if (a.length !== b.length) return { equal: false, index: -1, reason: `length ${a.length} != ${b.length}` };
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === null && b[i] === null) continue;
    if (a[i] === null || b[i] === null) return { equal: false, index: i, reason: `null mismatch at ${i}` };
    if (Math.abs(a[i] - b[i]) > tolerance) {
      return { equal: false, index: i, reason: `|${a[i]} - ${b[i]}| > ${tolerance} at ${i}` };
    }
  }
  return { equal: true, index: -1, reason: '' };
}
