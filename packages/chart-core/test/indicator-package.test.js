import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_OPS,
  LIMITS,
  PackageValidationError,
  validatePackage,
  assertPackage,
  computePackage,
  PackageRegistry,
} from '../src/indicator-package.js';
import { sma } from '../src/indicators.js';
import { syntheticSeries } from '../src/data/adapter.js';

const BARS = syntheticSeries({ count: 120, seed: 64 });

const PRICE_MINUS_SMA = {
  id: 'PRICE_MINUS_SMA',
  name: 'Distance from SMA',
  version: '1.0.0',
  inputs: [{ id: 'period', type: 'int', default: 20, min: 2, max: 300 }],
  steps: [
    { op: 'source', field: 'close', as: 'px' },
    { op: 'sma', of: 'px', period: '$period', as: 'ma' },
    { op: 'sub', a: 'px', b: 'ma', as: 'diff' },
  ],
  output: 'diff',
};

test('a well-formed package validates', () => {
  const result = validatePackage(PRICE_MINUS_SMA);
  assert.equal(result.ok, true, result.problems.join('; '));
  assert.equal(assertPackage(PRICE_MINUS_SMA).id, 'PRICE_MINUS_SMA');
});

test('the schema rejects the mistakes that matter', () => {
  const cases = [
    [{ ...PRICE_MINUS_SMA, id: 'bad id' }, /id must match/],
    [{ ...PRICE_MINUS_SMA, version: '1.0' }, /semver/],
    [{ ...PRICE_MINUS_SMA, steps: [] }, /non-empty/],
    [{ ...PRICE_MINUS_SMA, output: 'missing' }, /output must reference/],
    [{ ...PRICE_MINUS_SMA, steps: [{ op: 'eval', as: 'x' }] }, /not allowed/],
    [{ ...PRICE_MINUS_SMA, steps: [{ op: 'sma', of: 'px', period: 5, as: 'x' }] }, /used before it is produced/],
    [{ ...PRICE_MINUS_SMA, steps: [{ op: 'sma', of: 'px', period: 0, as: 'ma' }], output: 'ma' }, /positive integer/],
    [{ ...PRICE_MINUS_SMA, steps: [{ op: 'sma', of: 'px', period: LIMITS.maxPeriod + 1, as: 'ma' }], output: 'ma' }, /exceeds/],
  ];
  for (const [pkg, pattern] of cases) {
    const result = validatePackage(pkg);
    assert.equal(result.ok, false, `expected ${JSON.stringify(pattern)} to fail`);
    assert.match(result.problems.join(' '), pattern);
  }
});

test('resource limits are enforced, not documented and ignored', () => {
  const tooManySteps = {
    ...PRICE_MINUS_SMA,
    steps: Array.from({ length: LIMITS.maxSteps + 1 }, (_, i) => ({ op: 'source', field: 'close', as: `s${i}` })),
    output: 's0',
  };
  assert.match(validatePackage(tooManySteps).problems.join(' '), /at most/);

  const tooManyInputs = {
    ...PRICE_MINUS_SMA,
    inputs: Array.from({ length: LIMITS.maxInputs + 1 }, (_, i) => ({ id: `p${i}`, type: 'int', default: 5 })),
  };
  assert.match(validatePackage(tooManyInputs).problems.join(' '), /inputs/);
});

test('there is no expression language: any unknown op is refused', () => {
  assert.ok(ALLOWED_OPS.every((op) => typeof op === 'string'));
  for (const op of ['eval', 'exec', 'function', 'require', 'import', 'while']) {
    assert.equal(ALLOWED_OPS.includes(op), false, `${op} must not be an op`);
  }
  assert.throws(
    () => computePackage({ ...PRICE_MINUS_SMA, steps: [{ op: 'eval', as: 'x' }], output: 'x' }, BARS),
    PackageValidationError,
  );
});

test('computePackage reproduces the same result as the hand-written kernel', () => {
  const out = computePackage(PRICE_MINUS_SMA, BARS, { period: 20 });
  const expected = sma(BARS.map((b) => b.close), 20).map((ma, i) => (ma === null ? null : BARS[i].close - ma));
  assert.equal(out.length, BARS.length);
  for (let i = 0; i < out.length; i += 1) {
    if (expected[i] === null) assert.equal(out[i], null);
    else assert.ok(Math.abs(out[i] - expected[i]) < 1e-9, `index ${i}`);
  }
});

test('parameters are validated against their declared bounds', () => {
  assert.throws(() => computePackage(PRICE_MINUS_SMA, BARS, { period: 1 }), PackageValidationError);
  assert.throws(() => computePackage(PRICE_MINUS_SMA, BARS, { period: 2.5 }), PackageValidationError);
  assert.throws(() => computePackage(PRICE_MINUS_SMA, BARS, { period: 1000 }), PackageValidationError);
});

test('division by zero yields null rather than Infinity', () => {
  const pkg = {
    id: 'RATIO',
    name: 'Ratio',
    version: '0.1.0',
    steps: [
      { op: 'source', field: 'volume', as: 'v' },
      { op: 'source', field: 'close', as: 'c' },
      { op: 'div', a: 'v', b: 'c', as: 'r' },
    ],
    output: 'r',
  };
  const flat = BARS.map((b) => ({ ...b, volume: 0, close: 0 }));
  const out = computePackage(pkg, flat);
  assert.ok(out.every((v) => v === null));
});

test('shift never reaches forward in time', () => {
  const pkg = {
    id: 'LAG',
    name: 'Lag',
    version: '0.1.0',
    steps: [
      { op: 'source', field: 'close', as: 'px' },
      { op: 'shift', of: 'px', period: 1, as: 'prev' },
    ],
    output: 'prev',
  };
  const out = computePackage(pkg, BARS);
  assert.equal(out[0], null);
  assert.equal(out[5], BARS[4].close);
});

test('a package cannot read a field the renderer does not have', () => {
  const pkg = { ...PRICE_MINUS_SMA, steps: [{ op: 'source', field: 'secret', as: 's' }], output: 's' };
  assert.throws(() => computePackage(pkg, BARS), PackageValidationError);
});

test('registry installs, upgrades, lists, removes and computes', () => {
  const registry = new PackageRegistry();
  assert.deepEqual(registry.install(PRICE_MINUS_SMA), { id: 'PRICE_MINUS_SMA', version: '1.0.0', action: 'installed' });
  assert.throws(() => registry.install(PRICE_MINUS_SMA), PackageValidationError, 'same version twice is refused');

  const v2 = { ...PRICE_MINUS_SMA, version: '1.1.0' };
  assert.equal(registry.install(v2).action, 'upgraded');
  assert.deepEqual(registry.list(), [{ id: 'PRICE_MINUS_SMA', name: 'Distance from SMA', version: '1.1.0' }]);
  assert.equal(registry.compute('PRICE_MINUS_SMA', BARS).length, BARS.length);
  assert.deepEqual(registry.remove('PRICE_MINUS_SMA'), { id: 'PRICE_MINUS_SMA', action: 'removed' });
  assert.throws(() => registry.compute('PRICE_MINUS_SMA', BARS), PackageValidationError);
});

test('installed packages are frozen copies, so later mutation cannot change behaviour', () => {
  const registry = new PackageRegistry();
  registry.install(PRICE_MINUS_SMA);
  const original = JSON.stringify(registry.get('PRICE_MINUS_SMA'));
  PRICE_MINUS_SMA.steps.push({ op: 'source', field: 'volume', as: 'v' });
  assert.equal(JSON.stringify(registry.get('PRICE_MINUS_SMA')), original);
});
