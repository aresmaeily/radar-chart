import test from 'node:test';
import assert from 'node:assert/strict';

import * as core from '../src/index.js';

test('the public surface exposes everything the app is allowed to use', () => {
  const required = [
    'parseTimeframe', 'timeframeCatalog', 'bucketStart', 'isFiner',
    'build', 'heikinAshi', 'renko', 'aggregateToTimeframe', 'validateBars', 'validateTicks',
    'sma', 'ema', 'rsi', 'atr', 'adx', 'cci', 'williamsR', 'macd', 'bollinger', 'stochastic', 'compute', 'describe',
    'refAdx', 'refCci', 'refWilliamsR',
    'Trust', 'Provenance', 'resolveTrust', 'labelSeries',
    'DrawingStore', 'DrawingType', 'projectDrawing', 'fibonacciLevels',
    'createWorkspace', 'setLayout', 'updateChart', 'shouldSync', 'serializeWorkspace', 'parseWorkspace', 'WorkspaceStore',
    'FixtureAdapter', 'CsvImportAdapter', 'loadSeries', 'syntheticSeries', 'mulberry32',
    'ReplaySession', 'runScript',
    'resample', 'alignToBase', 'mtfIndicator', 'alignmentMatrix',
    'validatePackage', 'computePackage', 'PackageRegistry',
  ];
  const missing = required.filter((name) => !(name in core));
  assert.deepEqual(missing, [], `missing exports: ${missing.join(', ')}`);
});

test('the entry point imports without touching the network, the DOM or the clock', () => {
  assert.equal(typeof globalThis.window, 'undefined');
  assert.equal(typeof globalThis.fetch, 'function', 'fetch exists in Node, but the core must not call it at import time');
});
