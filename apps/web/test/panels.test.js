/**
 * Phase 3 panel rules: replay, MTF and indicator packages.
 *
 * These tests drive the controllers directly. They deliberately avoid the DOM
 * and the charting library: the question here is whether the rules are right,
 * not whether a pixel moved. The DOM wiring is covered separately in
 * app.test.js.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ReplayState,
  MtfRefusal,
  PANEL_SPEEDS,
  createReplayController,
  createMtfController,
  createPackageController,
} from '../src/panels.js';
import { rampBars, barsFromCloses } from '../../../packages/chart-core/test/fixtures.js';

/** A deterministic series of `count` daily bars. */
function makeBars(count = 200) {
  return rampBars(count, 1, 100);
}

/** Hourly bars: 10 bars per day is enough to exercise bucketing. */
function hourlyBars(count = 240) {
  const closes = Array.from({ length: count }, (_, i) => 100 + Math.sin(i / 9) * 5 + i * 0.01);
  return barsFromCloses(closes, { stepMs: 3600_000 });
}

/** A timer that only runs when the test says so. */
function manualTimer() {
  const queue = [];
  return {
    schedule: (fn) => {
      const handle = { fn };
      queue.push(handle);
      return handle;
    },
    cancel: (handle) => {
      const index = queue.indexOf(handle);
      if (index >= 0) queue.splice(index, 1);
    },
    tick() {
      const handle = queue.shift();
      if (!handle) return false;
      handle.fn();
      return true;
    },
    pending: () => queue.length,
  };
}

/* ------------------------------------------------------------------ replay */

test('replay starts paused and exposes only the bars up to the cursor', () => {
  const timer = manualTimer();
  const replay = createReplayController(timer);
  const state = replay.start({ bars: makeBars(200), startIndex: 50 });
  assert.equal(state.phase, ReplayState.PAUSED);
  assert.equal(state.total, 200);
  assert.equal(state.visibleCount, 51);
  // The visible series must be a prefix of the input, never a window.
  const all = makeBars(200);
  assert.deepEqual(state.visibleBars.map((b) => b.time), all.slice(0, 51).map((b) => b.time));
});

test('a session cannot be handed a bar series it could read ahead from', () => {
  const replay = createReplayController(manualTimer());
  const state = replay.start({ bars: makeBars(10), startIndex: 0 });
  assert.equal(state.visibleBars.length, 1);
  assert.equal(state.total, 10);
  // The visible bars are copies: mutating one cannot reach the session.
  const session = replay.getSession();
  const before = session.current.close;
  state.visibleBars[0].close = -1;
  assert.equal(session.current.close, before);
});

test('play advances one bar per tick and stops at the last bar', () => {
  const timer = manualTimer();
  const replay = createReplayController(timer);
  replay.start({ bars: makeBars(5), startIndex: 0 });

  replay.play();
  assert.equal(replay.getState().phase, ReplayState.PLAYING);
  timer.tick();
  assert.equal(replay.getState().cursor, 1);
  timer.tick();
  timer.tick();
  timer.tick();
  const finished = replay.getState();
  assert.equal(finished.cursor, 4);
  assert.equal(finished.phase, ReplayState.FINISHED);
  assert.equal(timer.pending(), 0);
});

test('pause leaves the cursor where it was and cancels the pending tick', () => {
  const timer = manualTimer();
  const replay = createReplayController(timer);
  replay.start({ bars: makeBars(20) });
  replay.play();
  timer.tick();
  const cursor = replay.getState().cursor;
  replay.pause();
  assert.equal(timer.pending(), 0);
  assert.equal(replay.getState().cursor, cursor);
  assert.equal(replay.getState().phase, ReplayState.PAUSED);
});

test('forward and backward stepping work on a time-based series', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(30), startIndex: 10 });
  assert.equal(replay.stepForward(3).cursor, 13);
  assert.equal(replay.stepBack().cursor, 12);
  assert.equal(replay.getState().refusal, null);
});

test('backward stepping on Renko is refused with a reason and no movement', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(60), seriesKind: 'renko', startIndex: 10 });
  const before = replay.getState().cursor;
  const after = replay.stepBack();
  assert.equal(after.cursor, before);
  assert.equal(after.refusal.code, 'NOT_BACKTRACKABLE');
  assert.match(after.refusal.message, /renko/);
});

test('a backward seek on a non-backtrackable series is refused', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(60), seriesKind: 'range', startIndex: 20 });
  const state = replay.seek(5);
  assert.equal(state.cursor, 20);
  assert.equal(state.refusal.code, 'NOT_BACKTRACKABLE');
});

test('a renko series may rewind to a stored checkpoint', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(60), seriesKind: 'renko', startIndex: 20 });
  // Without a checkpoint at the current position, the rewind is refused.
  assert.equal(replay.seek(10).refusal.code, 'NOT_BACKTRACKABLE');
  // After marking one, the same rewind is allowed, and only to that point.
  replay.markCheckpoint();
  const state = replay.seek(10);
  assert.equal(state.refusal, null);
  assert.equal(state.cursor, 10);
});

test('seek beyond the series is refused, not clamped silently', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(10), startIndex: 3 });
  const state = replay.seek(999);
  assert.equal(state.cursor, 3);
  assert.equal(state.refusal.code, 'REPLAY_ERROR');
});

test('speeds are validated against the supported set', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(10) });
  // Directive D7: nine speeds from 0.25x to 10x (was 1x/2x/5x/10x).
  assert.deepEqual(PANEL_SPEEDS, ['0.25x', '0.5x', '1x', '1.5x', '2x', '3x', '5x', '7x', '10x']);
  assert.equal(replay.setSpeed('2x').speed, '2x');
  const refused = replay.setSpeed('37x');
  assert.equal(refused.refusal.code, 'INVALID_SPEED');
  assert.equal(refused.speed, '2x');
});

test('the replay event record grows with the session and is readable', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(10) });
  const before = replay.getState().events.length;
  replay.stepForward(2);
  const events = replay.getState().events;
  assert.ok(events.length > before);
  assert.ok(events.every((e) => typeof e.type === 'string' && e.at));
});

test('stopping clears the session and returns to idle', () => {
  const replay = createReplayController(manualTimer());
  replay.start({ bars: makeBars(10) });
  const state = replay.stop();
  assert.equal(state.phase, ReplayState.IDLE);
  assert.equal(state.active, false);
  assert.equal(state.visibleCount, 0);
});

test('an empty series is rejected rather than producing an empty session', () => {
  const replay = createReplayController(manualTimer());
  const state = replay.start({ bars: [] });
  assert.equal(state.active, false);
  assert.equal(state.refusal.code, 'REPLAY_ERROR');
});

/* --------------------------------------------------------------------- MTF */

test('MTF resamples a coarser timeframe and drops the open bucket', () => {
  const mtf = createMtfController({ baseTimeframe: '1h', period: 3 });
  const base = hourlyBars(240);
  const state = mtf.select(base, '1D');
  assert.equal(state.refusal, null);
  assert.equal(state.higherTimeframe, '1D');
  assert.ok(state.higherCount > 0);
  assert.ok(state.higherCount * 24 <= base.length);
});

test('MTF refuses a target that is not coarser than the base', () => {
  const mtf = createMtfController({ baseTimeframe: '1D' });
  const state = mtf.select(hourlyBars(240), '1h');
  assert.equal(state.refusal.code, MtfRefusal.NOT_COARSER);
  assert.deepEqual(state.rows, []);
});

test('MTF refuses an empty base series honestly', () => {
  const mtf = createMtfController({ baseTimeframe: '1h' });
  assert.equal(mtf.select([], '1D').refusal.code, MtfRefusal.NO_BARS);
});

test('every MTF row that references a higher bucket is marked closed', () => {
  const mtf = createMtfController({ baseTimeframe: '1h', period: 2 });
  const state = mtf.select(hourlyBars(240), '4h');
  const referencing = state.rows.filter((r) => r.higherIndex !== null);
  assert.ok(referencing.length > 0);
  assert.equal(referencing.every((r) => r.closed === true), true);
  // Early rows have no bucket yet; they must say so rather than guess.
  assert.equal(state.rows[0].higherIndex, null);
  assert.equal(state.rows[0].value, null);
});

test('the MTF value never changes before its bucket has closed', () => {
  const mtf = createMtfController({ baseTimeframe: '1h', period: 2 });
  const base = hourlyBars(240);
  const state = mtf.select(base, '1D');
  for (const row of state.rows) {
    if (row.higherIndex === null) {
      assert.equal(row.value, null, `row ${row.baseIndex} invented a value before its bucket closed`);
    } else {
      assert.ok(row.higherEnd <= row.baseTime, `row ${row.baseIndex} used an unclosed bucket`);
    }
  }
});

/* ------------------------------------------------------- indicator packages */

const VALID_PACKAGE = {
  id: 'SmaSpread',
  name: 'SMA spread',
  version: '1.0.0',
  inputs: [{ id: 'fast', type: 'int', default: 5, min: 1, max: 200 }],
  steps: [
    { op: 'source', field: 'close', as: 'px' },
    { op: 'sma', of: 'px', period: '$fast', as: 'fastSma' },
    { op: 'sma', of: 'px', period: 21, as: 'slowSma' },
    { op: 'sub', a: 'fastSma', b: 'slowSma', as: 'spread' },
  ],
  output: 'spread',
};

test('a valid package installs on the package track only', () => {
  const packages = createPackageController({ programs: () => [{ id: 'RSL_MOMENTUM', version: '2' }] });
  const state = packages.install(VALID_PACKAGE);
  assert.equal(state.refusal, null);
  assert.deepEqual(state.packages.map((p) => p.id), ['SmaSpread']);
  assert.equal(state.packages[0].track, 'package');
  assert.deepEqual(state.programs.map((p) => p.id), ['RSL_MOMENTUM']);
  assert.equal(state.programs[0].track, 'rsl-program');
});

test('installing the same version twice is refused', () => {
  const packages = createPackageController();
  packages.install(VALID_PACKAGE);
  const state = packages.install(VALID_PACKAGE);
  assert.equal(state.refusal.code, 'PACKAGE_REJECTED');
  assert.equal(state.packages.length, 1);
});

test('an invalid package is rejected with its problems, and nothing is stored', () => {
  const packages = createPackageController();
  const state = packages.install({ id: 'x', name: '', version: 'nope', steps: [] });
  assert.equal(state.refusal.code, 'PACKAGE_INVALID');
  assert.ok(state.refusal.problems.length >= 3);
  assert.deepEqual(state.packages, []);
});

test('malformed JSON is a refusal, not an exception in the UI', () => {
  const packages = createPackageController();
  const state = packages.install('{ not json');
  assert.equal(state.refusal.code, 'PACKAGE_INVALID_JSON');
  assert.deepEqual(state.packages, []);
});

test('a package whose formula cannot compute is refused before it is stored', () => {
  const packages = createPackageController();
  const broken = {
    ...VALID_PACKAGE,
    id: 'BrokenPkg',
    steps: [{ op: 'source', field: 'close', as: 'px' }, { op: 'sma', of: 'px', period: 0, as: 'x' }],
    output: 'x',
  };
  const state = packages.install(broken, { bars: makeBars(50) });
  assert.ok(state.refusal);
  assert.deepEqual(state.packages, []);
});

test('an installed package computes a series from the registry', () => {
  const packages = createPackageController();
  packages.install(VALID_PACKAGE);
  const { series, refusal } = packages.preview('SmaSpread', makeBars(120));
  assert.equal(refusal, null);
  assert.equal(series.length, 120);
  assert.ok(series.some((v) => v !== null));
});

test('removing a package empties the track and reports the action', () => {
  const packages = createPackageController();
  packages.install(VALID_PACKAGE);
  const state = packages.remove('SmaSpread');
  assert.deepEqual(state.packages, []);
  assert.equal(state.lastAction.action, 'removed');
});

test('removing a package that is not installed is refused', () => {
  const packages = createPackageController();
  assert.equal(packages.remove('Nope').refusal.code, 'PACKAGE_NOT_INSTALLED');
});

test('a package upgrade replaces the version and reports it', () => {
  const packages = createPackageController();
  packages.install(VALID_PACKAGE);
  const state = packages.install({ ...VALID_PACKAGE, version: '1.1.0' });
  assert.equal(state.refusal, null);
  assert.equal(state.packages[0].version, '1.1.0');
  assert.equal(state.lastAction.action, 'upgraded');
});

test('the package track cannot run an RSL program', async () => {
  const source = await import('node:fs/promises').then((fs) =>
    fs.readFile(new URL('../src/panels.js', import.meta.url), 'utf8'),
  );
  // No evaluation surface may exist here: the module must not reference eval,
  // Function, or a strategy runtime import.
  assert.equal(/\beval\s*\(/.test(source), false);
  assert.equal(/new\s+Function\s*\(/.test(source), false);
  assert.equal(/strategy_dsl|strategy-dsl/.test(source), false);
});

test('panel snapshots are frozen copies, not live internals', () => {
  const packages = createPackageController();
  packages.install(VALID_PACKAGE);
  const state = packages.getState();
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.packages[0]), false); // plain copy, mutation cannot reach the registry
  state.packages.push({ id: 'ghost', version: '9.9.9', track: 'package' });
  assert.deepEqual(packages.getState().packages.map((p) => p.id), ['SmaSpread']);
});
