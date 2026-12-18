/**
 * Deterministic bar replay.
 *
 * A replay session exposes only the bars up to `cursor`. Nothing can ask for a
 * future bar through this interface: `visible` is a slice, and the session
 * holds the full series privately. That is the mechanical guarantee behind the
 * "no lookahead during replay" claim.
 *
 * Backward stepping is honest about what it can do. Time-based series can be
 * rewound exactly, because bar i is a pure function of the tick prefix. Renko,
 * range, Kagi, Point & Figure and volume/tick bars cannot: brick 40 does not
 * tell you which tick produced it, so a rewind from a mid-brick position is
 * only valid back to a stored checkpoint. Those sessions refuse a step back and
 * say why, instead of reconstructing something that looks right and is not.
 */

export class ReplayError extends Error {
  constructor(message, code = 'REPLAY_ERROR') {
    super(message);
    this.name = 'ReplayError';
    this.code = code;
  }
}

/**
 * Nine replay speeds (owner matrix D7 / Faraz parity), expressed as a
 * multiple of the base cadence. `REPLAY_INTERVAL_MS` is the wall-clock delay
 * between bars at each speed; 1x is one bar per second.
 */
export const REPLAY_SPEEDS = Object.freeze(['0.25x', '0.5x', '1x', '1.5x', '2x', '3x', '5x', '7x', '10x']);
export const REPLAY_INTERVAL_MS = Object.freeze(Object.fromEntries(REPLAY_SPEEDS.map((s) => [s, Math.round(1000 / parseFloat(s))])));

export const BACKTRACKABLE = Object.freeze({
  'time-bars': true,
  'tick-bars': false,
  'volume-bars': false,
  renko: false,
  range: false,
  kagi: false,
  'point-and-figure': false,
  'line-break': false,
});

export class ReplaySession {
  /**
   * @param {object} options
   * @param {Array} options.bars full series (never handed out directly)
   * @param {string} options.seriesKind key of BACKTRACKABLE
   * @param {number} options.startIndex first visible bar index
   * @param {string} [options.speed] one of REPLAY_SPEEDS
   * @param {number[]} [options.checkpoints] stored prefixes usable for rewinding a non-backtrackable series
   */
  constructor({ bars, seriesKind = 'time-bars', startIndex = 0, speed = '1x', checkpoints = [] }) {
    if (!Array.isArray(bars) || bars.length === 0) throw new ReplayError('replay needs a non-empty bar series');
    if (!(seriesKind in BACKTRACKABLE)) throw new ReplayError(`unknown series kind "${seriesKind}"`);
    if (startIndex < 0 || startIndex >= bars.length) throw new ReplayError('startIndex out of range');
    if (!REPLAY_SPEEDS.includes(speed)) throw new ReplayError(`speed must be one of ${REPLAY_SPEEDS.join(', ')}`, 'INVALID_SPEED');

    this.bars = bars.map((b) => Object.freeze({ ...b }));
    this.seriesKind = seriesKind;
    this.cursor = startIndex;
    this.speed = speed;
    this.checkpoints = new Set(checkpoints);
    this.state = 'paused';
    this.events = [];
    this.#record('session.created', { startIndex, seriesKind, speed });
  }

  get backtrackable() {
    return BACKTRACKABLE[this.seriesKind] === true;
  }

  get visible() {
    return this.bars.slice(0, this.cursor + 1).map((b) => ({ ...b }));
  }

  get current() {
    return { ...this.bars[this.cursor] };
  }

  get progress() {
    return { cursor: this.cursor, total: this.bars.length, ratio: (this.cursor + 1) / this.bars.length };
  }

  #record(type, detail = {}) {
    this.events.push({
      seq: this.events.length,
      type,
      at: new Date().toISOString(),
      cursor: this.cursor,
      detail,
    });
  }

  play() {
    if (this.cursor >= this.bars.length - 1) throw new ReplayError('already at the last bar');
    this.state = 'playing';
    this.#record('session.played');
    return this;
  }

  pause() {
    this.state = 'paused';
    this.#record('session.paused');
    return this;
  }

  setSpeed(speed) {
    if (!REPLAY_SPEEDS.includes(speed)) throw new ReplayError(`speed must be one of ${REPLAY_SPEEDS.join(', ')}`, 'INVALID_SPEED');
    this.speed = speed;
    this.#record('session.speed', { speed });
    return this;
  }

  /** Advance one bar. */
  stepForward() {
    if (this.cursor >= this.bars.length - 1) throw new ReplayError('already at the last bar');
    this.cursor += 1;
    this.#record('cursor.forward', { barTime: this.bars[this.cursor].time });
    return this.current;
  }

  /**
   * Rewind one bar, or refuse with an explanation.
   * @returns {object} the now-current bar
   */
  stepBack() {
    if (this.cursor <= 0) throw new ReplayError('already at the first bar');
    if (!this.backtrackable) {
      if (!this.checkpoints.has(this.cursor)) {
        throw new ReplayError(
          `backward stepping is not available for ${this.seriesKind} without a stored checkpoint at bar ${this.cursor}`,
          'NOT_BACKTRACKABLE',
        );
      }
    }
    this.cursor -= 1;
    this.#record('cursor.backward', { barTime: this.bars[this.cursor].time });
    return this.current;
  }

  /** Jump to an absolute index. Forward jumps are always allowed. */
  seek(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.bars.length) {
      throw new ReplayError('seek target out of range');
    }
    if (index < this.cursor && !this.backtrackable && !this.checkpoints.has(this.cursor)) {
      throw new ReplayError(
        `cannot seek backwards for ${this.seriesKind} without a stored checkpoint`,
        'NOT_BACKTRACKABLE',
      );
    }
    const from = this.cursor;
    this.cursor = index;
    this.#record('cursor.seek', { from, to: index });
    return this.current;
  }

  /** Mark the current position as a valid rewind target. */
  storeCheckpoint() {
    this.checkpoints.add(this.cursor);
    this.#record('checkpoint.stored', { cursor: this.cursor });
    return this.cursor;
  }

  /** Deterministic fingerprint of everything visible, for replay-equality tests. */
  fingerprint() {
    return JSON.stringify(this.visible.map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume ?? 0]));
  }

  auditTrail() {
    return this.events.map((e) => ({ ...e, detail: { ...e.detail } }));
  }
}

/**
 * Run a whole session with a scripted action list and return the audit trail.
 * Used by tests and by the reproducibility check: two runs of the same script
 * must produce identical trails and identical fingerprints.
 */
export function runScript(options, actions) {
  const session = new ReplaySession(options);
  for (const action of actions) {
    switch (action.type) {
      case 'forward': session.stepForward(); break;
      case 'back': session.stepBack(); break;
      case 'seek': session.seek(action.index); break;
      case 'speed': session.setSpeed(action.speed); break;
      case 'play': session.play(); break;
      case 'pause': session.pause(); break;
      case 'checkpoint': session.storeCheckpoint(); break;
      default: throw new ReplayError(`unknown replay action "${action.type}"`);
    }
  }
  return { session, trail: session.auditTrail(), fingerprint: session.fingerprint() };
}
