import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TimeframeKind,
  TimeframeError,
  parseTimeframe,
  timeframeSeconds,
  bucketStart,
  bucketBar,
  isFiner,
  timeframeCatalog,
  validateCatalog,
} from '../src/timeframe.js';

test('parses every time family with the right kind and seconds', () => {
  assert.deepEqual(parseTimeframe('1m'), { id: '1m', kind: 'time', amount: 1, unit: 'm', seconds: 60 });
  assert.equal(parseTimeframe('4h').seconds, 14400);
  assert.equal(parseTimeframe('1D').seconds, 86400);
  assert.equal(parseTimeframe('1W').seconds, 604800);
  assert.equal(parseTimeframe('1M').seconds, null, 'months are calendar lengths, not fixed seconds');
  assert.equal(parseTimeframe('15s').seconds, 15);
});

test('keeps tick, range and volume apart from time', () => {
  assert.deepEqual(parseTimeframe('100T'), { id: '100T', kind: 'tick', amount: 100, unit: 'T', seconds: null });
  assert.equal(parseTimeframe('10R').kind, TimeframeKind.RANGE);
  assert.equal(parseTimeframe('5000V').kind, TimeframeKind.VOLUME);
  assert.equal(timeframeSeconds('100T'), null);
  assert.equal(timeframeSeconds('10R'), null);
});

test('treats a bare number as minutes, the terminal convention', () => {
  assert.equal(parseTimeframe('30').id, '30m');
  assert.equal(parseTimeframe('30').seconds, 1800);
});

test('rejects malformed and zero-or-negative tokens with a typed error', () => {
  for (const bad of ['', 'm', '0m', '-5m', '1.5h', 'abc', '1x', '  ', '1M2']) {
    assert.throws(() => parseTimeframe(bad), TimeframeError, `expected ${JSON.stringify(bad)} to fail`);
  }
});

test('bucketStart floors to the timeframe clock in UTC', () => {
  const ts = Date.UTC(2024, 4, 15, 13, 47, 31, 500);
  assert.equal(bucketStart(ts, '1h'), Date.UTC(2024, 4, 15, 13, 0, 0, 0));
  assert.equal(bucketStart(ts, '15m'), Date.UTC(2024, 4, 15, 13, 45, 0, 0));
  assert.equal(bucketStart(ts, '1D'), Date.UTC(2024, 4, 15));
  assert.equal(bucketStart(ts, '1M'), Date.UTC(2024, 4, 1));
});

test('weekly buckets start on Monday', () => {
  // 2024-05-15 is a Wednesday; the Monday of that ISO week is 2024-05-13.
  assert.equal(bucketStart(Date.UTC(2024, 4, 15, 10), '1W'), Date.UTC(2024, 4, 13));
  // A Monday maps to itself, not to the previous week.
  assert.equal(bucketStart(Date.UTC(2024, 4, 13, 0, 0, 1), '1W'), Date.UTC(2024, 4, 13));
  // A Sunday belongs to the week that started six days earlier.
  assert.equal(bucketStart(Date.UTC(2024, 4, 19, 23), '1W'), Date.UTC(2024, 4, 13));
});

test('bucketStart refuses non-time frames and non-finite input', () => {
  assert.throws(() => bucketStart(Date.now(), '100T'), TimeframeError);
  assert.throws(() => bucketStart(Number.NaN, '1h'), TypeError);
});

test('bucketBar rewrites only the time field', () => {
  const bar = { time: Date.UTC(2024, 0, 1, 9, 31), open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 };
  const bucketed = bucketBar(bar, '1h');
  assert.equal(bucketed.time, Date.UTC(2024, 0, 1, 9));
  assert.deepEqual({ ...bucketed, time: bar.time }, bar);
});

test('isFiner orders timeframes and refuses cross-family comparisons', () => {
  assert.equal(isFiner('1m', '1h'), true);
  assert.equal(isFiner('1h', '1m'), false);
  assert.equal(isFiner('1D', '1W'), true);
  assert.equal(isFiner('1W', '1D'), false);
  assert.equal(isFiner('1m', '100T'), false, 'tick frames have no clock relationship');
  assert.equal(isFiner('1M', '1D'), false);
  assert.equal(isFiner('1D', '1M'), true);
});

test('the shipped catalog is self-consistent', () => {
  const result = validateCatalog();
  assert.equal(result.ok, true, result.problems.join('; '));
  const catalog = timeframeCatalog();
  assert.ok(catalog.minutes.includes('1m'));
  assert.ok(catalog.volume.length > 0);
});

test('validateCatalog reports a mis-grouped entry instead of throwing', () => {
  const result = validateCatalog({ minutes: ['100T', '1m'] });
  assert.equal(result.ok, false);
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0], /100T parsed as tick/);
});
