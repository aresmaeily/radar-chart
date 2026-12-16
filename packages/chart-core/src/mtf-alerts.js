/**
 * Multi-timeframe alert conditions (D15) — one implementation for the server
 * alert engine (engine op `alerts.mtf`) and the browser panel.
 *
 * A condition is a list of legs combined with `all` (AND) or `any` (OR), e.g.
 *   1D close > SMA(50)   AND   60m RSI(14) < 30          (base timeframe 60m)
 * Each leg is evaluated on its own timeframe. A leg on a HIGHER timeframe than
 * the base reads only the last higher bucket that had CLOSED by the instant the
 * base bar is known (its close), via `mtfAlign` (closed-bucket-only alignment,
 * availability 'at-base-close'). Before the first higher bucket closes the leg
 * is `null` (unavailable), never a guess. Every row carries the bucket identity
 * (start, end, availableAt, base-bar range) so an alert can be traced to the
 * exact bars it used, and every row is re-checked here:
 *   higherEnd <= availableAt  and  lastBaseIndexOfBucket <= baseIndex,
 * otherwise the evaluation is refused (LOOKAHEAD) instead of returning data.
 *
 * Cross operators on a higher leg compare higher bucket j-1 with j (j = the
 * bucket aligned at the base bar); the cross state persists while j is the
 * latest closed bucket. On the base leg they compare base bar i-1 with i.
 */

import { mtfAlign } from './mtf.js';
import { computeIndicator } from './indicators/specs.js';
import { parseCustomTimeframe, planResample } from './timeframe.js';

export const MTF_OPS = Object.freeze(['>', '<', '>=', '<=', 'cross_up', 'cross_down']);
export const MTF_MAX_LEGS = 6;

export class MtfAlertError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message);
    this.code = code;
  }
}

function operand(x, what) {
  if (x === 'close' || (x && x.kind === 'close')) return { kind: 'close' };
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) throw new MtfAlertError(`${what} level must be a finite number`);
    return { kind: 'level', value: x };
  }
  if (x && x.kind === 'level') {
    if (typeof x.value !== 'number' || !Number.isFinite(x.value)) throw new MtfAlertError(`${what} level must be a finite number`);
    return { kind: 'level', value: x.value };
  }
  if (x && (x.kind === 'indicator' || typeof x.id === 'string') && typeof x.id === 'string') {
    return { kind: 'indicator', id: x.id, params: { ...(x.params ?? {}) }, output: x.output ?? null };
  }
  throw new MtfAlertError(`${what} must be 'close', a finite number, or {kind:'indicator', id, params}`);
}

/** Normalise and validate a condition; throws MtfAlertError. Pure. */
export function normalizeMtfCondition(spec) {
  const base = spec?.base;
  if (typeof base !== 'string' || !base) throw new MtfAlertError('base timeframe is required');
  try { parseCustomTimeframe(base); } catch (e) { throw new MtfAlertError(`base: ${e.message}`, 'UNSUPPORTED_TIMEFRAME'); }
  const logic = spec.logic ?? 'all';
  if (logic !== 'all' && logic !== 'any') throw new MtfAlertError("logic must be 'all' or 'any'");
  const legs = spec.legs;
  if (!Array.isArray(legs) || legs.length < 1 || legs.length > MTF_MAX_LEGS) throw new MtfAlertError(`legs must be 1..${MTF_MAX_LEGS} conditions`);
  const out = legs.map((leg, k) => {
    const timeframe = leg?.timeframe ?? base;
    if (timeframe !== base) {
      let plan;
      try { plan = planResample(base, timeframe); } catch (e) { throw new MtfAlertError(`leg ${k}: ${timeframe} is not a coarser timeframe of ${base} (${e.message})`, 'INVALID_TRANSFORMATION'); }
      if (plan.label === 'native') throw new MtfAlertError(`leg ${k}: ${timeframe} equals the base`, 'INVALID_TRANSFORMATION');
    }
    if (!MTF_OPS.includes(leg?.op)) throw new MtfAlertError(`leg ${k}: op must be one of ${MTF_OPS.join(' ')}`);
    const left = operand(leg.left, `leg ${k} left`);
    const right = operand(leg.right, `leg ${k} right`);
    if (left.kind === 'level' && right.kind === 'level') throw new MtfAlertError(`leg ${k}: comparing two constants is not a condition`);
    return { timeframe, left, op: leg.op, right };
  });
  return { base, logic, legs: out };
}

function seriesFor(op, bars, compute) {
  if (op.kind === 'close') return bars.map((b) => b.close);
  if (op.kind === 'level') return bars.map(() => op.value);
  const res = compute(op.id, bars, op.params);
  const outputs = res.outputs ?? res;
  const name = op.output ?? Object.keys(outputs)[0];
  const s = outputs[name];
  if (!Array.isArray(s)) throw new MtfAlertError(`indicator ${op.id} has no series output "${name}"`, 'INVALID_INPUT');
  return s;
}

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

function compare(op, a, b, pa, pb) {
  if (!fin(a) || !fin(b)) return null;
  switch (op) {
    case '>': return a > b;
    case '<': return a < b;
    case '>=': return a >= b;
    case '<=': return a <= b;
    case 'cross_up': return fin(pa) && fin(pb) ? pa <= pb && a > b : null;
    case 'cross_down': return fin(pa) && fin(pb) ? pa >= pb && a < b : null;
    default: return null;
  }
}

/**
 * Evaluate a condition on every base bar. `bars` must be CLOSED base bars
 * (drop a forming last bar before calling). Returns per-bar `ok` (true / false /
 * null = not yet computable) with per-leg evidence and alignment provenance.
 */
export function evaluateMtfCondition(bars, spec, { calendarId = null, compute = computeIndicator } = {}) {
  const cond = normalizeMtfCondition(spec);
  if (!Array.isArray(bars) || bars.length === 0) throw new MtfAlertError('bars are required', 'INPUT_UNAVAILABLE');
  const legData = cond.legs.map((leg, k) => {
    if (leg.timeframe === cond.base) {
      return { leg, higher: false, l: seriesFor(leg.left, bars, compute), r: seriesFor(leg.right, bars, compute) };
    }
    let al;
    try { al = mtfAlign(bars, { base: cond.base, higher: leg.timeframe, calendarId }); } catch (e) { throw new MtfAlertError(`leg ${k}: ${e.message}`, e.code ?? 'INVALID_TRANSFORMATION'); }
    return { leg, higher: true, al, l: seriesFor(leg.left, al.higher, compute), r: seriesFor(leg.right, al.higher, compute) };
  });
  const rows = bars.map((bar, i) => {
    const legs = legData.map((d, k) => {
      if (!d.higher) {
        const ok = compare(d.leg.op, d.l[i], d.r[i], d.l[i - 1], d.r[i - 1]);
        return { leg: k, timeframe: d.leg.timeframe, ok, left: d.l[i] ?? null, right: d.r[i] ?? null };
      }
      const row = d.al.rows[i];
      if (!row || !row.closed) return { leg: k, timeframe: d.leg.timeframe, ok: null, left: null, right: null, higherIndex: null };
      // Explicit no-lookahead enforcement: the bucket must have closed by the time the base bar is known.
      if (row.higherEnd > row.availableAt || row.higherBaseRange[1] > i) {
        throw new MtfAlertError(`look-ahead refused at base bar ${i}: ${d.leg.timeframe} bucket ends ${row.higherEnd} > available ${row.availableAt}`, 'LOOKAHEAD');
      }
      const j = row.higherIndex;
      const ok = compare(d.leg.op, d.l[j], d.r[j], d.l[j - 1], d.r[j - 1]);
      return { leg: k, timeframe: d.leg.timeframe, ok, left: d.l[j] ?? null, right: d.r[j] ?? null, higherIndex: j,
        higherStart: row.higherStart, higherEnd: row.higherEnd, availableAt: row.availableAt, higherBaseRange: row.higherBaseRange };
    });
    const vals = legs.map((x) => x.ok);
    let ok;
    if (cond.logic === 'all') ok = vals.includes(false) ? false : (vals.includes(null) ? null : true);
    else ok = vals.includes(true) ? true : (vals.includes(null) ? null : false);
    return { index: i, time: bar.time, ok, legs };
  });
  return {
    condition: cond,
    rows,
    provenance: {
      base: cond.base,
      availability: 'at-base-close',
      rule: 'a higher-timeframe leg uses only the last bucket whose end <= the base bar close; unavailable before the first bucket closes',
      legs: legData.map((d) => (d.higher ? { timeframe: d.leg.timeframe, ...d.al.provenance } : { timeframe: d.leg.timeframe, native: true })),
    },
  };
}

/** Describe a condition in Persian for UI/messages. Pure. */
export function describeMtfCondition(spec) {
  const c = normalizeMtfCondition(spec);
  const opFa = { '>': '>', '<': '<', '>=': '≥', '<=': '≤', cross_up: 'عبور به بالای', cross_down: 'عبور به پایینِ' };
  const od = (o) => (o.kind === 'close' ? 'بسته' : o.kind === 'level' ? String(o.value) : `${o.id}(${Object.values(o.params).join(',')})`);
  return c.legs.map((l) => `[${l.timeframe}] ${od(l.left)} ${opFa[l.op]} ${od(l.right)}`).join(c.logic === 'all' ? ' و ' : ' یا ');
}
