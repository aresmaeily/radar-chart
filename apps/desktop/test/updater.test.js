'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { updatePolicy } = require('../src/updater');

test('auto-update is disabled by default with every reason listed', () => {
  const p = updatePolicy();
  assert.equal(p.enabled, false);
  assert.equal(p.wouldCheck, false);
  assert.equal(p.status, 'owner-gated');
  assert.equal(p.reasons.length, 3);
});

test('requesting updates on an unsigned build is still refused', () => {
  const p = updatePolicy({ requested: true, buildInfo: { signed: false, updateFeed: 'https://updates.example/' } });
  assert.equal(p.wouldCheck, false);
  assert.deepEqual(p.reasons, ['unsigned-build']);
});

test('http feeds are refused', () => {
  assert.deepEqual(updatePolicy({ requested: true, buildInfo: { signed: true, updateFeed: 'http://updates.example/' } }).reasons, ['no-https-feed']);
});

test('even a fully qualified request never self-enables (enabled stays false)', () => {
  const p = updatePolicy({ requested: true, buildInfo: { signed: true, updateFeed: 'https://updates.example/' } });
  assert.equal(p.wouldCheck, true);
  assert.equal(p.enabled, false);
});

test('the desktop package carries no updater dependency', () => {
  const pkg = require('../package.json');
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of ['electron-updater', 'update-electron-app', '@electron/remote']) assert.equal(name in deps, false, name);
});
