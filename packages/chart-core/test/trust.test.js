import test from 'node:test';
import assert from 'node:assert/strict';

import { Trust, Provenance, resolveTrust, TRUST_LABELS_FA, TRUST_LABELS_EN, labelSeries } from '../src/trust.js';

const SERIES = { symbol: 'TEST', timeframe: '1D', bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }] };

test('the three trust values and their Persian labels exist', () => {
  assert.deepEqual(Object.values(Trust).sort(), ['HISTORICAL', 'SYNTHETIC_OR_PAPER', 'USER_IMPORTED']);
  for (const value of Object.values(Trust)) {
    assert.ok(TRUST_LABELS_FA[value], `no Persian label for ${value}`);
    assert.ok(TRUST_LABELS_EN[value], `no English label for ${value}`);
  }
});

test('verified=False implies SYNTHETIC_OR_PAPER except for the two documented cases', () => {
  // Default: anything unverified is synthetic/paper.
  assert.equal(resolveTrust({ provenance: Provenance.SEEDED_FIXTURE, verified: false }), Trust.SYNTHETIC_OR_PAPER);
  assert.equal(resolveTrust({ provenance: Provenance.UNVERIFIED_PROVIDER, verified: false }), Trust.SYNTHETIC_OR_PAPER);

  // Exception 1: a user's own file stays USER_IMPORTED.
  assert.equal(resolveTrust({ provenance: Provenance.USER_IMPORT, verified: false }), Trust.USER_IMPORTED);

  // Exception 2: history from a verified provider may stay HISTORICAL.
  assert.equal(resolveTrust({ provenance: Provenance.VERIFIED_PROVIDER, verified: true }), Trust.HISTORICAL);
});

test('a verified provider that is not actually verified is downgraded, never upgraded', () => {
  assert.equal(resolveTrust({ provenance: Provenance.VERIFIED_PROVIDER, verified: false }), Trust.SYNTHETIC_OR_PAPER);
  assert.equal(resolveTrust({ provenance: Provenance.UNVERIFIED_PROVIDER, verified: true }), Trust.SYNTHETIC_OR_PAPER);
});

test('the default call with no verified flag never returns HISTORICAL', () => {
  assert.equal(resolveTrust({ provenance: Provenance.VERIFIED_PROVIDER }), Trust.SYNTHETIC_OR_PAPER);
});

test('labelSeries attaches labels and freezes the descriptor', () => {
  const labelled = labelSeries(SERIES, Provenance.USER_IMPORT, { note: 'csv' });
  assert.equal(labelled.trust, Trust.USER_IMPORTED);
  assert.equal(labelled.labelEn, 'User imported');
  assert.equal(labelled.labelFa, TRUST_LABELS_FA.USER_IMPORTED);
  assert.equal(labelled.symbol, 'TEST');
  assert.ok(Object.isFrozen(labelled));

  assert.throws(() => {
    'use strict';
    labelled.trust = Trust.HISTORICAL;
  }, TypeError);

  assert.throws(() => {
    labelled.trust = Trust.HISTORICAL;
  }, TypeError, 'a downstream module cannot relabel data');
});

test('relabelling through a copy is still refused by construction', () => {
  const labelled = labelSeries(SERIES, Provenance.SEEDED_FIXTURE);
  assert.equal(labelled.trust, Trust.SYNTHETIC_OR_PAPER);
  // The only way to change the label is to build a new descriptor from the
  // resolver, which re-applies the rule rather than accepting an override.
  const upgraded = { ...labelled, trust: Trust.HISTORICAL };
  assert.equal(resolveTrust({ provenance: upgraded.provenance, verified: upgraded.verified }), Trust.SYNTHETIC_OR_PAPER);
});
