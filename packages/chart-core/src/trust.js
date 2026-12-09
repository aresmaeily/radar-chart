/**
 * Trust labels in the browser.
 *
 * This is a mirror of services/chart_api/trust.py, and it is deliberately a
 * mirror rather than a mapping: the browser must not be able to invent a label
 * the server would not assign. The two are kept in agreement by a test that
 * runs the same truth table through both.
 */

export const Trust = Object.freeze({
  SYNTHETIC_OR_PAPER: 'SYNTHETIC_OR_PAPER',
  USER_IMPORTED: 'USER_IMPORTED',
  HISTORICAL: 'HISTORICAL',
});

export const Provenance = Object.freeze({
  SEEDED_FIXTURE: 'SEEDED_FIXTURE',
  USER_IMPORT: 'USER_IMPORT',
  VERIFIED_PROVIDER: 'VERIFIED_PROVIDER',
  UNVERIFIED_PROVIDER: 'UNVERIFIED_PROVIDER',
});

/** Single source of truth for the label rule. No caller may override it. */
export function resolveTrust({ provenance, verified = false }) {
  if (provenance === Provenance.USER_IMPORT) return Trust.USER_IMPORTED;
  if (provenance === Provenance.VERIFIED_PROVIDER && verified === true) return Trust.HISTORICAL;
  return Trust.SYNTHETIC_OR_PAPER;
}

export const TRUST_LABELS_FA = Object.freeze({
  SYNTHETIC_OR_PAPER: 'داده ساختگی/کاغذی',
  USER_IMPORTED: 'واردشده توسط کاربر',
  HISTORICAL: 'تاریخی از ارائه‌دهنده تأییدشده',
});

export const TRUST_LABELS_EN = Object.freeze({
  SYNTHETIC_OR_PAPER: 'Synthetic or paper',
  USER_IMPORTED: 'User imported',
  HISTORICAL: 'Historical, verified provider',
});

/**
 * Wrap a series with its trust badge. Returns a frozen descriptor so a
 * downstream module cannot quietly relabel the data.
 */
export function labelSeries(series, provenance, { verified = false, providerId = null, note = '' } = {}) {
  const trust = resolveTrust({ provenance, verified });
  return Object.freeze({
    symbol: series.symbol,
    timeframe: series.timeframe,
    bars: series.bars,
    trust,
    provenance,
    verified,
    providerId,
    note,
    labelFa: TRUST_LABELS_FA[trust],
    labelEn: TRUST_LABELS_EN[trust],
  });
}
