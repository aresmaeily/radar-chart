import test from 'node:test';
import assert from 'node:assert/strict';

import { ReplaySession, ReplayError, BACKTRACKABLE, runScript } from '../src/replay.js';
import { syntheticSeries } from '../src/data/adapter.js';

const BARS = syntheticSeries({ count: 200, seed: 77 });

function session(overrides = {}) {
  return new ReplaySession({ bars: BARS, startIndex: 10, ...overrides });
}

test('a session starts paused with exactly startIndex + 1 visible bars', () => {
  const s = session();
  assert.equal(s.state, 'paused');
  assert.equal(s.visible.length, 11);
  assert.equal(s.visible.at(-1).time, BARS[10].time);
  assert.equal(s.progress.total, 200);
});

test('the session never hands out a future bar', () => {
  const s = session();
  const leak = s.visible.find((b) => b.time > BARS[10].time);
  assert.equal(leak, undefined);
  assert.equal(Object.keys(s).includes('bars'), true, 'the full series is held privately but not exposed via visible');
});

test('stepping forward reveals exactly one new bar each time', () => {
  const s = session();
  s.stepForward();
  assert.equal(s.visible.length, 12);
  assert.equal(s.current.time, BARS[11].time);
  assert.equal(s.state, 'paused', 'stepping does not imply playing');
});

test('play and pause track state, and play refuses at the last bar', () => {
  const s = session();
  s.play();
  assert.equal(s.state, 'playing');
  s.pause();
  assert.equal(s.state, 'paused');
  s.seek(BARS.length - 1);
  assert.throws(() => s.play(), ReplayError);
  assert.throws(() => s.stepForward(), ReplayError);
});

test('time series rewind exactly', () => {
  const s = session({ seriesKind: 'time-bars' });
  assert.equal(s.backtrackable, true);
  const at12 = s.stepForward();
  s.stepForward();
  const back = s.stepBack();
  assert.equal(back.time, at12.time);
  assert.equal(s.visible.length, 12);
});

test('tick, volume and derived constructions refuse to rewind without a checkpoint', () => {
  for (const kind of Object.keys(BACKTRACKABLE).filter((k) => !BACKTRACKABLE[k])) {
    const s = session({ seriesKind: kind });
    s.stepForward();
    s.stepForward();
    assert.throws(() => s.stepBack(), (err) => err instanceof ReplayError && err.code === 'NOT_BACKTRACKABLE', `${kind} must refuse`);
  }
});

test('a stored checkpoint makes a non-backtrackable rewind legal', () => {
  const s = session({ seriesKind: 'renko' });
  s.stepForward();
  s.stepForward();
  s.stepForward();
  s.storeCheckpoint();
  assert.doesNotThrow(() => s.stepBack());
  assert.equal(s.cursor, 12);
});

test('seek forward is always allowed, backward is policed the same way', () => {
  const s = session({ seriesKind: 'time-bars' });
  s.seek(50);
  assert.equal(s.cursor, 50);
  s.seek(20);
  assert.equal(s.cursor, 20);
  assert.throws(() => s.seek(1000), ReplayError);
  assert.throws(() => s.seek(-1), ReplayError);

  const renko = session({ seriesKind: 'renko' });
  renko.seek(50);
  assert.throws(() => renko.seek(10), ReplayError);
});

test('speed is validated and recorded', () => {
  const s = session();
  s.setSpeed('5x');
  assert.equal(s.speed, '5x');
  assert.throws(() => s.setSpeed('100x'), ReplayError);
});

test('the audit trail is ordered, complete and free of wall-clock dependence in content', () => {
  const s = session();
  s.stepForward();
  s.stepBack();
  s.setSpeed('2x');
  const trail = s.auditTrail();
  assert.deepEqual(trail.map((e) => e.seq), trail.map((_, i) => i));
  assert.deepEqual(trail.map((e) => e.type), [
    'session.created',
    'cursor.forward',
    'cursor.backward',
    'session.speed',
  ]);
  for (const entry of trail) assert.equal(Number.isNaN(Date.parse(entry.at)), false);
});

test('the same script produces the same fingerprint every run', () => {
  const actions = [
    { type: 'forward' }, { type: 'forward' }, { type: 'forward' },
    { type: 'back' }, { type: 'seek', index: 40 }, { type: 'forward' },
  ];
  const a = runScript({ bars: BARS, startIndex: 10 }, actions);
  const b = runScript({ bars: BARS, startIndex: 10 }, actions);
  assert.equal(a.fingerprint, b.fingerprint);
  assert.deepEqual(a.trail.map((e) => e.type), b.trail.map((e) => e.type));
  assert.equal(a.session.cursor, b.session.cursor);
});

test('replay reproduces indicator values computed on the full series at each step', async () => {
  const { sma } = await import('../src/indicators.js');
  const closes = BARS.map((b) => b.close);
  const full = sma(closes, 10);
  const s = new ReplaySession({ bars: BARS, startIndex: 9, seriesKind: 'time-bars' });
  for (let i = 10; i < 40; i += 1) {
    s.stepForward();
    const visibleCloses = s.visible.map((b) => b.close);
    const recomputed = sma(visibleCloses, 10).at(-1);
    assert.ok(Math.abs(recomputed - full[i]) < 1e-12, `step ${i}: replay ${recomputed} vs full ${full[i]}`);
  }
});

test('invalid construction and empty series are refused at construction time', () => {
  assert.throws(() => new ReplaySession({ bars: [], seriesKind: 'time-bars' }), ReplayError);
  assert.throws(() => new ReplaySession({ bars: BARS, seriesKind: 'nonsense' }), ReplayError);
  assert.throws(() => new ReplaySession({ bars: BARS, startIndex: 999 }), ReplayError);
});

test('the session holds a copy, so mutating the caller\'s array cannot rewrite history', () => {
  const source = syntheticSeries({ count: 20, seed: 1 });
  const s = new ReplaySession({ bars: source, startIndex: 5 });
  const before = s.visible.at(-1).close;
  source[5].close = 999999;
  assert.equal(s.visible.at(-1).close, before);
});

test('nine replay speeds from 0.25x to 10x, each with a proportional cadence', async () => {
  const { REPLAY_SPEEDS, REPLAY_INTERVAL_MS, ReplaySession: Session } = await import('../src/replay.js');
  assert.equal(REPLAY_SPEEDS.length, 9);
  assert.equal(REPLAY_SPEEDS[0], '0.25x');
  assert.equal(REPLAY_SPEEDS.at(-1), '10x');
  assert.equal(REPLAY_INTERVAL_MS['1x'], 1000);
  assert.equal(REPLAY_INTERVAL_MS['0.25x'], 4000);
  assert.equal(REPLAY_INTERVAL_MS['10x'], 100);
  const bars = Array.from({ length: 5 }, (_, i) => ({ time: i * 1000, open: 1, high: 2, low: 0.5, close: 1.5 }));
  const s = new Session({ bars, startIndex: 1 });
  for (const speed of REPLAY_SPEEDS) assert.equal(s.setSpeed(speed).speed, speed);
  assert.throws(() => s.setSpeed('4x'), (e) => e.code === 'INVALID_SPEED');
  assert.throws(() => new Session({ bars, speed: '100x' }), (e) => e.code === 'INVALID_SPEED');
});
