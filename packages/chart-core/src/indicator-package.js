/**
 * Declarative JSON indicator packages — Track A.
 *
 * This is deliberately *not* a scripting runtime. A package is a JSON document
 * that composes a fixed set of primitives; there is no expression language, no
 * `eval`, no function body, and therefore no sandbox to escape. The safety
 * property comes from the format, not from a jail around arbitrary code.
 *
 * Track B (RSL strategy programs) is a different thing entirely and lives in
 * engines/strategy_dsl on the Python side. The two must not be merged: a
 * package computes a series, a strategy decides and trades.
 *
 * Package shape:
 *   {
 *     "id": "MY_OSC", "name": "...", "version": "1.0.0",
 *     "inputs": [{"id":"period","type":"int","default":14,"min":2,"max":500}],
 *     "steps": [
 *       {"op":"source","field":"close","as":"px"},
 *       {"op":"sma","of":"px","period":"$period","as":"ma"},
 *       {"op":"sub","a":"px","b":"ma","as":"diff"}
 *     ],
 *     "output": "diff"
 *   }
 */

export const ALLOWED_OPS = Object.freeze([
  'source', 'sma', 'ema', 'rsi', 'atr', 'stdev', 'highest', 'lowest',
  'add', 'sub', 'mul', 'div', 'abs', 'shift',
]);

export const LIMITS = Object.freeze({
  maxSteps: 32,
  maxInputs: 12,
  maxPeriod: 5000,
  maxIdLength: 64,
  maxNameLength: 120,
});

export class PackageValidationError extends Error {
  constructor(problems) {
    super(`invalid indicator package: ${problems.join('; ')}`);
    this.name = 'PackageValidationError';
    this.problems = problems;
  }
}

const ID_RE = /^[A-Za-z][A-Za-z0-9_]{2,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

function isParamRef(value) {
  return typeof value === 'string' && value.startsWith('$');
}

/** Validate structure, types, resource limits and reference integrity. */
export function validatePackage(pkg) {
  const problems = [];
  if (!pkg || typeof pkg !== 'object') return { ok: false, problems: ['package must be an object'] };

  if (typeof pkg.id !== 'string' || !ID_RE.test(pkg.id)) problems.push('id must match ^[A-Za-z][A-Za-z0-9_]{2,63}$');
  if (typeof pkg.name !== 'string' || pkg.name.length === 0 || pkg.name.length > LIMITS.maxNameLength) {
    problems.push('name must be a non-empty string');
  }
  if (typeof pkg.version !== 'string' || !SEMVER_RE.test(pkg.version)) problems.push('version must be semver x.y.z');

  const inputs = pkg.inputs ?? [];
  if (!Array.isArray(inputs)) problems.push('inputs must be an array');
  else {
    if (inputs.length > LIMITS.maxInputs) problems.push(`at most ${LIMITS.maxInputs} inputs are allowed`);
    for (const input of inputs) {
      if (typeof input.id !== 'string') problems.push('every input needs an id');
      if (!['int', 'float', 'bool'].includes(input.type)) problems.push(`input ${input.id}: type must be int, float or bool`);
      if (input.type === 'int' || input.type === 'float') {
        if (typeof input.default !== 'number') problems.push(`input ${input.id}: numeric default required`);
        if (input.min !== undefined && typeof input.min !== 'number') problems.push(`input ${input.id}: min must be numeric`);
        if (input.max !== undefined && typeof input.max !== 'number') problems.push(`input ${input.id}: max must be numeric`);
      }
      if (typeof input.max === 'number' && input.max > LIMITS.maxPeriod) problems.push(`input ${input.id}: max exceeds ${LIMITS.maxPeriod}`);
    }
  }

  const steps = pkg.steps;
  if (!Array.isArray(steps) || steps.length === 0) problems.push('steps must be a non-empty array');
  else if (steps.length > LIMITS.maxSteps) problems.push(`at most ${LIMITS.maxSteps} steps are allowed`);

  if (Array.isArray(steps)) {
    const produced = new Set();
    steps.forEach((step, i) => {
      if (!step || typeof step !== 'object') { problems.push(`step ${i} must be an object`); return; }
      if (!ALLOWED_OPS.includes(step.op)) { problems.push(`step ${i}: op "${step.op}" is not allowed`); return; }
      if (typeof step.as !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(step.as)) {
        problems.push(`step ${i}: "as" must be a simple identifier`);
      }
      for (const refField of ['of', 'a', 'b', 'source']) {
        const ref = step[refField];
        if (typeof ref === 'string' && !ref.startsWith('$') && !produced.has(ref)) {
          problems.push(`step ${i}: "${ref}" is used before it is produced`);
        }
      }
      if (['sma', 'ema', 'rsi', 'atr', 'stdev', 'highest', 'lowest'].includes(step.op)) {
        const period = step.period;
        const isRef = isParamRef(period);
        const isNumber = typeof period === 'number' && Number.isInteger(period) && period > 0;
        if (!isRef && !isNumber) problems.push(`step ${i}: period must be a positive integer or a $input reference`);
        if (isNumber && period > LIMITS.maxPeriod) problems.push(`step ${i}: period exceeds ${LIMITS.maxPeriod}`);
      }
      if (typeof step.as === 'string') produced.add(step.as);
    });
    if (typeof pkg.output !== 'string' || !produced.has(pkg.output)) {
      problems.push('output must reference a value produced by the steps');
    }
  }

  return { ok: problems.length === 0, problems };
}

export function assertPackage(pkg) {
  const { ok, problems } = validatePackage(pkg);
  if (!ok) throw new PackageValidationError(problems);
  return pkg;
}

function resolveInputs(pkg, provided = {}) {
  const values = {};
  for (const input of pkg.inputs ?? []) {
    const raw = provided[input.id] ?? input.default;
    if (input.type === 'int' && !Number.isInteger(raw)) throw new PackageValidationError([`input ${input.id} must be an integer`]);
    if (input.type === 'float' && typeof raw !== 'number') throw new PackageValidationError([`input ${input.id} must be a number`]);
    if (input.type === 'bool' && typeof raw !== 'boolean') throw new PackageValidationError([`input ${input.id} must be a boolean`]);
    if (typeof input.min === 'number' && raw < input.min) throw new PackageValidationError([`input ${input.id} below min`]);
    if (typeof input.max === 'number' && raw > input.max) throw new PackageValidationError([`input ${input.id} above max`]);
    values[input.id] = raw;
  }
  return values;
}

function periodOf(step, inputs) {
  if (isParamRef(step.period)) {
    const key = step.period.slice(1);
    const value = inputs[key];
    if (!Number.isInteger(value)) throw new PackageValidationError([`period reference ${step.period} is not an integer input`]);
    return value;
  }
  return step.period;
}

function alignSeries(output, length) {
  const out = new Array(length).fill(null);
  for (let i = 0; i < Math.min(output.length, length); i += 1) out[i] = output[i];
  return out;
}

/**
 * Execute a validated package over a bar series. Returns a series of the same
 * length as the input, with `null` during warm-up. No primitive looks forward.
 */
export function computePackage(pkg, bars, provided = {}) {
  assertPackage(pkg);
  const inputs = resolveInputs(pkg, provided);
  const scope = new Map();
  const len = bars.length;
  const closes = bars.map((b) => b.close);

  const smaLocal = (values, period) => values.map((_, i) => {
    if (i + 1 < period) return null;
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) sum += values[j];
    return sum / period;
  });
  const emaLocal = (values, period) => {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let seed = 0;
    for (let i = 0; i < period; i += 1) seed += values[i];
    out[period - 1] = seed / period;
    const k = 2 / (period + 1);
    for (let i = period; i < values.length; i += 1) out[i] = values[i] * k + out[i - 1] * (1 - k);
    return out;
  };

  for (const step of pkg.steps) {
    let result;
    switch (step.op) {
      case 'source': {
        const field = step.field ?? 'close';
        if (!['open', 'high', 'low', 'close', 'volume'].includes(field)) {
          throw new PackageValidationError([`source field "${field}" is not allowed`]);
        }
        result = bars.map((b) => b[field] ?? 0);
        break;
      }
      case 'sma': result = smaLocal(scope.get(step.of) ?? closes, periodOf(step, inputs)); break;
      case 'ema': result = emaLocal(scope.get(step.of) ?? closes, periodOf(step, inputs)); break;
      case 'stdev': {
        const src = scope.get(step.of) ?? closes;
        const period = periodOf(step, inputs);
        result = src.map((_, i) => {
          if (i + 1 < period) return null;
          const window = src.slice(i - period + 1, i + 1);
          const mean = window.reduce((a, b) => a + b, 0) / period;
          const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
          return Math.sqrt(variance);
        });
        break;
      }
      case 'rsi': {
        const src = scope.get(step.of) ?? closes;
        const period = periodOf(step, inputs);
        const gains = src.map((v, i) => (i === 0 ? 0 : Math.max(v - src[i - 1], 0)));
        const losses = src.map((v, i) => (i === 0 ? 0 : Math.max(src[i - 1] - v, 0)));
        const avgG = smaLocal(gains, period);
        const avgL = smaLocal(losses, period);
        result = src.map((_, i) => {
          if (avgG[i] === null) return null;
          if (avgL[i] === 0) return avgG[i] === 0 ? 50 : 100;
          return 100 - 100 / (1 + avgG[i] / avgL[i]);
        });
        break;
      }
      case 'highest':
      case 'lowest': {
        const src = scope.get(step.of) ?? closes;
        const period = periodOf(step, inputs);
        const pick = step.op === 'highest' ? Math.max : Math.min;
        result = src.map((_, i) => {
          if (i + 1 < period) return null;
          return pick(...src.slice(i - period + 1, i + 1));
        });
        break;
      }
      case 'add': result = merge(scope.get(step.a), scope.get(step.b), len, (x, y) => x + y); break;
      case 'sub': result = merge(scope.get(step.a), scope.get(step.b), len, (x, y) => x - y); break;
      case 'mul': result = merge(scope.get(step.a), scope.get(step.b), len, (x, y) => x * y); break;
      case 'div': result = merge(scope.get(step.a), scope.get(step.b), len, (x, y) => (y === 0 ? null : x / y)); break;
      case 'abs': result = (scope.get(step.of) ?? []).map((v) => (v === null ? null : Math.abs(v))); break;
      case 'shift': {
        const src = scope.get(step.of) ?? [];
        const by = isParamRef(step.period) ? inputs[step.period.slice(1)] : step.period ?? 1;
        result = src.map((_, i) => (i - by < 0 ? null : src[i - by]));
        break;
      }
      case 'atr': {
        const period = periodOf(step, inputs);
        const tr = bars.map((b, i) => {
          if (i === 0) return b.high - b.low;
          const pc = bars[i - 1].close;
          return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
        });
        const out = new Array(len).fill(null);
        if (len >= period) {
          let sum = 0;
          for (let i = 0; i < period; i += 1) sum += tr[i];
          out[period - 1] = sum / period;
          for (let i = period; i < len; i += 1) out[i] = (out[i - 1] * (period - 1) + tr[i]) / period;
        }
        result = out;
        break;
      }
      default:
        throw new PackageValidationError([`op ${step.op} is allowed by schema but not implemented`]);
    }
    scope.set(step.as, alignSeries(result, len));
  }
  return scope.get(pkg.output);
}

function merge(a = [], b = [], len, fn) {
  const out = new Array(len).fill(null);
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    out[i] = x === null || x === undefined || y === null || y === undefined ? null : fn(x, y);
  }
  return out;
}

/** In-memory install registry with explicit version handling. */
export class PackageRegistry {
  constructor() {
    this.installed = new Map();
  }

  install(pkg) {
    assertPackage(pkg);
    const existing = this.installed.get(pkg.id);
    if (existing && existing.version === pkg.version) {
      throw new PackageValidationError([`package ${pkg.id}@${pkg.version} is already installed`]);
    }
    this.installed.set(pkg.id, Object.freeze(structuredClone(pkg)));
    return { id: pkg.id, version: pkg.version, action: existing ? 'upgraded' : 'installed' };
  }

  remove(id) {
    if (!this.installed.has(id)) throw new PackageValidationError([`package ${id} is not installed`]);
    this.installed.delete(id);
    return { id, action: 'removed' };
  }

  list() {
    return [...this.installed.values()].map((p) => ({ id: p.id, name: p.name, version: p.version }));
  }

  get(id) {
    return this.installed.get(id) ?? null;
  }

  compute(id, bars, params = {}) {
    const pkg = this.get(id);
    if (!pkg) throw new PackageValidationError([`package ${id} is not installed`]);
    return computePackage(pkg, bars, params);
  }
}
