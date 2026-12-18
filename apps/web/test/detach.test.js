import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMessage, detachedChartIdFrom, childWorkspaceText, memoryStorage, loadDetachedList, STORAGE_KEY, WORKSPACE_KEY } from '../src/detach.js';
import { createWorkspace, parseWorkspace } from '../../../packages/chart-core/src/workspace.js';

const base = { from: 'child', owner: 'abc123', chartId: 'chart-2' };

test('validateMessage accepts well-formed messages and refuses everything else', () => {
  assert.ok(validateMessage({ ...base, type: 'ping' }));
  assert.ok(validateMessage({ ...base, type: 'state', state: { symbol: 'X', timeframe: '1h', chartType: 'line' } }));
  assert.ok(validateMessage({ ...base, type: 'crosshair', time: null }));
  assert.ok(validateMessage({ ...base, type: 'range', range: { from: 1, to: 2 } }));
  assert.ok(validateMessage({ from: 'main', owner: 'abc', type: 'main-ready' }));
  for (const bad of [
    null, [], 'x', { ...base, type: 'eval' }, { ...base, type: 'ping', from: 'other' },
    { ...base, type: 'ping', owner: 'a b' }, { ...base, type: 'ping', chartId: '../x' },
    { ...base, type: 'state', state: { symbol: 5 } }, { ...base, type: 'crosshair', time: 'now' },
    { ...base, type: 'range', range: { from: 3, to: 2 } }, { ...base, type: 'range', range: { from: NaN, to: 2 } },
    { ...base, type: 'drawings', symbol: 'X', drawings: 'no' }, { ...base, type: 'drawings', symbol: 'X', drawings: new Array(5001).fill({}) },
    { ...base, type: 'snapshot', workspace: 7 },
  ]) assert.equal(validateMessage(bad), null, JSON.stringify(bad)?.slice(0, 80));
});

test('detachedChartIdFrom reads only a safe chart id', () => {
  assert.equal(detachedChartIdFrom('?detached=chart-3&owner=x'), 'chart-3');
  assert.equal(detachedChartIdFrom('?detached=%3Cscript%3E'), null);
  assert.equal(detachedChartIdFrom(''), null);
});

test('childWorkspaceText keeps the chart id, drops links, carries every symbol’s drawings', () => {
  const main = createWorkspace({
    layout: '2h',
    charts: [
      { id: 'chart-1', symbol: 'A', timeframe: '1D', linkSymbol: 'A' },
      { id: 'chart-2', symbol: 'B', timeframe: '1h', chartType: 'line', linkSymbol: 'A' },
    ],
    drawingsBySymbol: { A: [], B: [] },
  });
  const ws = parseWorkspace(childWorkspaceText(main, 'chart-2'));
  assert.equal(ws.layout, '1');
  assert.deepEqual(ws.charts.map((c) => [c.id, c.symbol, c.timeframe, c.chartType, c.linkSymbol]), [['chart-2', 'B', '1h', 'line', null]]);
  assert.equal(childWorkspaceText(main, 'chart-9'), null);
});

test('memory storage is isolated; detached list parsing is defensive', () => {
  const s = memoryStorage({ [WORKSPACE_KEY]: '{}' });
  assert.equal(s.getItem(WORKSPACE_KEY), '{}');
  s.setItem('k', 1);
  assert.equal(s.getItem('k'), '1');
  assert.equal(s.length, 2);
  s.setItem(STORAGE_KEY, JSON.stringify({ version: 1, charts: ['chart-1', 'chart-1', '<x>', 5, 'chart-4'] }));
  assert.deepEqual(loadDetachedList(s), ['chart-1', 'chart-4']);
  s.setItem(STORAGE_KEY, 'not json');
  assert.deepEqual(loadDetachedList(s), []);
});
