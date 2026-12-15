/**
 * Phase 3 panels: replay, multi-timeframe and indicator packages.
 *
 * These are controllers, not renderers. Each one owns the rules for its feature
 * and exposes a small, frozen snapshot that the wiring turns into DOM. That
 * split is what lets every rule here be tested in Node, with no browser and no
 * charting library: the tests drive real sessions, real resampling and a real
 * package registry and assert on the resulting state.
 *
 * Two rules are structural rather than cosmetic:
 *
 * 1. Replay never exposes a future bar. `visibleBars` is the only series the app
 *    is allowed to hand to a renderer while a session is active.
 * 2. The declarative package track (D06a) and the RSL strategy-program track
 *    (D06b) are separate collections with separate tags. Nothing installed on
 *    one track can appear on the other, and this module cannot execute an RSL
 *    program at all — programs are listed, never run, here.
 */

import { ReplaySession, ReplayError, REPLAY_SPEEDS, REPLAY_INTERVAL_MS } from '../../../packages/chart-core/src/replay.js';
import { resample, alignmentMatrix, mtfIndicator, assertNoLookahead } from '../../../packages/chart-core/src/mtf.js';
import { isFiner, parseTimeframe } from '../../../packages/chart-core/src/timeframe.js';
import {
  PackageRegistry,
  PackageValidationError,
  computePackage,
  validatePackage,
} from '../../../packages/chart-core/src/indicator-package.js';
import { sma } from '../../../packages/chart-core/src/indicators.js';

// Nine speeds, 0.25x–10x, owned by the core replay module (directive D7).
const SPEEDS = REPLAY_SPEEDS;
const SPEED_INTERVAL_MS = REPLAY_INTERVAL_MS;

function freeze(state) {
  return Object.freeze({ ...state });
}

/* ------------------------------------------------------------------ replay */

export const ReplayState = Object.freeze({
  IDLE: 'idle',
  PAUSED: 'paused',
  PLAYING: 'playing',
  FINISHED: 'finished',
});

/**
 * Drives a ReplaySession from UI events.
 *
 * The timer is injected so tests advance time explicitly instead of sleeping.
 * Every refusal is surfaced, not swallowed: a Renko session asked to step back
 * reports `NOT_BACKTRACKABLE` and its cursor does not move.
 */
export function createReplayController({ schedule, cancel, onUpdate = () => {} } = {}) {
  const setTimer = schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = cancel ?? ((handle) => clearTimeout(handle));

  let session = null;
  let phase = ReplayState.IDLE;
  let timer = null;
  let refusal = null;

  function snapshot() {
    return freeze({
      phase,
      active: session !== null,
      speed: session?.speed ?? '1x',
      cursor: session?.cursor ?? -1,
      total: session?.bars.length ?? 0,
      backtrackable: session?.backtrackable ?? null,
      seriesKind: session?.seriesKind ?? null,
      visibleBars: session ? session.visible : [],
      visibleCount: session ? session.visible.length : 0,
      refusal,
      events: session ? session.events.map((e) => ({ ...e })) : [],
    });
  }

  function publish() {
    const state = snapshot();
    onUpdate(state);
    return state;
  }

  function stopTimer() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function fail(error) {
    refusal = { code: error.code ?? 'REPLAY_ERROR', message: error.message };
    if (phase === ReplayState.PLAYING) {
      phase = ReplayState.PAUSED;
      stopTimer();
    }
    return publish();
  }

  function scheduleTick() {
    stopTimer();
    timer = setTimer(() => {
      timer = null;
      const current = session;
      if (!current || phase !== ReplayState.PLAYING) return;
      if (current.cursor >= current.bars.length - 1) {
        phase = ReplayState.FINISHED;
        return publish();
      }
      current.stepForward();
      if (current.cursor >= current.bars.length - 1) phase = ReplayState.FINISHED;
      publish();
      if (phase === ReplayState.PLAYING) scheduleTick();
    }, SPEED_INTERVAL_MS[session?.speed ?? '1x']);
  }

  return {
    start({ bars, seriesKind = 'time-bars', startIndex = 0, speed = '1x' } = {}) {
      stopTimer();
      refusal = null;
      try {
        session = new ReplaySession({ bars, seriesKind, startIndex, speed });
      } catch (error) {
        session = null;
        return fail(error instanceof ReplayError ? error : new ReplayError(String(error?.message ?? error)));
      }
      phase = ReplayState.PAUSED;
      return publish();
    },

    play() {
      if (!session) return publish();
      if (session.cursor >= session.bars.length - 1) return publish();
      phase = ReplayState.PLAYING;
      publish();
      scheduleTick();
      return snapshot();
    },

    pause() {
      if (phase === ReplayState.PLAYING) phase = ReplayState.PAUSED;
      stopTimer();
      return publish();
    },

    toggle() {
      return phase === ReplayState.PLAYING ? this.pause() : this.play();
    },

    stepForward(count = 1) {
      if (!session) return publish();
      refusal = null;
      try {
        for (let i = 0; i < Math.max(1, count); i += 1) {
          if (session.cursor >= session.bars.length - 1) break;
          session.stepForward();
        }
      } catch (error) {
        return fail(error);
      }
      if (session.cursor >= session.bars.length - 1) phase = ReplayState.FINISHED;
      return publish();
    },

    stepBack() {
      if (!session) return publish();
      refusal = null;
      try {
        session.stepBack();
      } catch (error) {
        return fail(error);
      }
      if (phase === ReplayState.FINISHED) phase = ReplayState.PAUSED;
      return publish();
    },

    seek(index) {
      if (!session) return publish();
      refusal = null;
      try {
        session.seek(index);
      } catch (error) {
        return fail(error);
      }
      phase = session.cursor >= session.bars.length - 1 ? ReplayState.FINISHED : ReplayState.PAUSED;
      return publish();
    },

    setSpeed(speed) {
      if (!SPEEDS.includes(speed)) {
        return fail(new ReplayError(`speed must be one of ${SPEEDS.join(', ')}`, 'INVALID_SPEED'));
      }
      if (session) session.setSpeed(speed);
      if (phase === ReplayState.PLAYING) scheduleTick();
      return publish();
    },

    stop() {
      stopTimer();
      session = null;
      phase = ReplayState.IDLE;
      refusal = null;
      return publish();
    },

    /** Store the current position as a valid rewind target. */
    markCheckpoint() {
      if (!session) return publish();
      session.storeCheckpoint();
      refusal = null;
      return publish();
    },

    /** Clear the last refusal without changing the cursor. */
    clearRefusal() {
      refusal = null;
      return publish();
    },

    getState: snapshot,
    getSession: () => session,
    dispose: stopTimer,
  };
}

/* --------------------------------------------------------------------- MTF */

export const MtfRefusal = Object.freeze({
  NOT_COARSER: 'MTF_TIMEFRAME_NOT_COARSER',
  NO_BARS: 'MTF_NO_BARS',
});

/**
 * Higher-timeframe alignment for one chart.
 *
 * Refuses a "higher" timeframe that is not actually coarser instead of drawing
 * something plausible. Drops the still-open bucket, and the returned rows carry
 * the alignment index so a caller cannot line a higher bar up with a base bar
 * that had not closed yet.
 */
export function createMtfController({ baseTimeframe, compute = sma, period = 20 } = {}) {
  let rows = [];
  let higherBars = [];
  let refusal = null;
  let selected = null;

  function evaluate(baseBars, higherTimeframe) {
    refusal = null;
    selected = higherTimeframe;
    if (!Array.isArray(baseBars) || baseBars.length === 0) {
      rows = [];
      higherBars = [];
      refusal = { code: MtfRefusal.NO_BARS, message: 'no base bars to align' };
      return snapshot(baseBars);
    }
    if (!isFiner(baseTimeframe, higherTimeframe)) {
      rows = [];
      higherBars = [];
      refusal = {
        code: MtfRefusal.NOT_COARSER,
        message: `${higherTimeframe} is not coarser than ${baseTimeframe}`,
      };
      return snapshot(baseBars);
    }
    try {
      higherBars = resample(baseBars, higherTimeframe);
      const values = mtfIndicator(baseBars, higherTimeframe, (series) => compute(series.map((b) => b.close), period));
      rows = alignmentMatrix(baseBars, higherTimeframe).map((row, index) => ({ ...row, value: values[index] ?? null }));
      // Only rows that actually reference a higher bucket can leak the future;
      // rows before the first close have no bucket at all. The library's guard
      // is applied to exactly those rows, so this cannot be silently relaxed.
      assertNoLookahead(rows.filter((row) => row.higherIndex !== null));
    } catch (error) {
      rows = [];
      higherBars = [];
      refusal = { code: 'MTF_COMPUTE_FAILED', message: error.message };
    }
    return snapshot(baseBars);
  }

  function snapshot(baseBars = []) {
    const closed = rows.filter((r) => r.closed).length;
    return freeze({
      baseTimeframe,
      higherTimeframe: selected,
      baseCount: baseBars.length,
      higherCount: higherBars.length,
      closedRows: closed,
      openRows: rows.length - closed,
      lastValue: rows.length ? rows[rows.length - 1].value : null,
      refusal,
      rows: rows.map((r) => ({ ...r })),
    });
  }

  return {
    select: evaluate,
    getState: () => snapshot(),
    /** Bars of the higher timeframe, for an overlay or a secondary pane. */
    getHigherBars: () => higherBars.map((b) => ({ ...b })),
    getPeriod: () => period,
    getTimeframe: () => selected,
  };
}

/* ------------------------------------------------------- indicator packages */

/**
 * Package track (D06a) and program track (D06b), kept apart.
 *
 * `install` accepts JSON text or an object, validates it, computes a preview so
 * an invalid formula fails before it is stored, and only then registers it.
 * `programs` is read-only introspection over RSL program metadata supplied by
 * the Python service; this module never parses or evaluates RSL source.
 */
export function createPackageController({ registry = new PackageRegistry(), programs = () => [] } = {}) {
  let refusal = null;
  let lastAction = null;

  function snapshot() {
    return freeze({
      packages: registry.list().map((p) => ({ ...p, track: 'package' })),
      programs: (programs() ?? []).map((p) => ({ ...p, track: 'rsl-program' })),
      refusal,
      lastAction,
    });
  }

  return {
    install(source, { bars = [] } = {}) {
      refusal = null;
      let pkg;
      try {
        pkg = typeof source === 'string' ? JSON.parse(source) : source;
      } catch (error) {
        refusal = { code: 'PACKAGE_INVALID_JSON', message: String(error.message) };
        return snapshot();
      }
      const { ok, problems } = validatePackage(pkg);
      if (!ok) {
        refusal = { code: 'PACKAGE_INVALID', message: problems.join('; '), problems };
        return snapshot();
      }
      if (bars.length) {
        try {
          computePackage(pkg, bars);
        } catch (error) {
          refusal = { code: 'PACKAGE_COMPUTE_FAILED', message: error.message };
          return snapshot();
        }
      }
      try {
        lastAction = registry.install(pkg);
      } catch (error) {
        refusal = {
          code: error instanceof PackageValidationError ? 'PACKAGE_REJECTED' : 'PACKAGE_INSTALL_FAILED',
          message: error.message,
        };
      }
      return snapshot();
    },

    remove(id) {
      refusal = null;
      try {
        lastAction = registry.remove(id);
      } catch (error) {
        refusal = { code: 'PACKAGE_NOT_INSTALLED', message: error.message };
      }
      return snapshot();
    },

    preview(id, bars) {
      refusal = null;
      try {
        return { series: registry.compute(id, bars), refusal: null };
      } catch (error) {
        refusal = { code: 'PACKAGE_PREVIEW_FAILED', message: error.message };
        return { series: [], refusal };
      }
    },

    getState: snapshot,
    getRegistry: () => registry,
  };
}

export const PANEL_SPEEDS = SPEEDS;
export const PANEL_SPEED_INTERVAL_MS = SPEED_INTERVAL_MS;
export const PANEL_TIMEFRAME_PARSE = parseTimeframe;
