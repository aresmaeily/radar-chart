/**
 * Persian text for the web app — a thin adapter over chart-core's canonical
 * Persian normalisation (packages/chart-core/src/market/persian.js), digit
 * maps (calendar/jalali.js) and instrument search (market/instruments.js
 * InstrumentMaster.search). Wave 2 replaced the app's private copies so search
 * ranking, letter folding (Arabic Yeh/Kaf, ZWNJ, diacritics, Persian/Arabic
 * digits) and collation are one implementation across app, API and tests.
 *
 * What stays here: number/percent display with the user's digit preference,
 * and the bridge from the app's light symbol records ({id, name, market}) to
 * canonical instrument records so InstrumentMaster can rank them.
 */

import { normalizePersian as coreNormalize, comparePersian, sortPersian, formatPersianNumber } from '../../../packages/chart-core/src/market/persian.js';
import { InstrumentMaster } from '../../../packages/chart-core/src/market/instruments.js';
import { INSTRUMENT_FIXTURES } from '../../../packages/chart-core/src/market/fixtures.js';
import { toLatinDigits as coreToLatin, toPersianDigits as coreToPersian } from '../../../packages/chart-core/src/calendar/jalali.js';

export { comparePersian, sortPersian };

/** Persian digits plus Persian decimal (٫) and thousands (٬) separators, for display. */
export function toPersianDigits(value) {
  return coreToPersian(String(value)).replace(/\./g, '٫').replace(/,/g, '٬');
}

/** ASCII digits and separators back from Persian/Arabic-Indic input. */
export function toLatinDigits(value) {
  return coreToLatin(String(value)).replace(/٫/g, '.').replace(/٬/g, ',');
}

/** Canonical search form (chart-core). */
export function normalizePersian(value) {
  return coreNormalize(String(value ?? ''));
}

const FIXTURE_BY_SYMBOL = new Map(INSTRUMENT_FIXTURES.map((f) => [f.symbol, f]));
const MARKET_OF = { TSE: 'IR_TSE', IFB: 'IR_IFB' };
const masters = new WeakMap();

/**
 * Canonical instrument records for the app's symbol list. A symbol that has a
 * chart-core fixture keeps the fixture's identity (code, Latin ticker, English
 * name, aliases) so "FOLD" or "Mobarakeh" find فولاد; any other symbol gets a
 * synthetic code. Records stay SYNTHETIC_OR_PAPER / verified=false.
 */
function masterFor(symbols) {
  let entry = masters.get(symbols);
  if (entry) return entry;
  const master = new InstrumentMaster();
  const back = new Map();
  symbols.forEach((s, i) => {
    const fixture = FIXTURE_BY_SYMBOL.get(s.id);
    const market = fixture?.market ?? MARKET_OF[s.market] ?? 'IR_TSE';
    const code = fixture?.code ?? `APP${i}`;
    const record = fixture
      ? { ...fixture, id: `${market}:${code}`, nameFa: s.name || fixture.nameFa, aliases: [...(fixture.aliases ?? []), s.name].filter(Boolean) }
      : { id: `${market}:${code}`, market, code, symbol: s.id, nameFa: s.name || s.id, nameEn: s.nameEn, tickSize: 1, lotSize: 1, currency: 'IRR', sessionCalendarId: market === 'IR_IFB' ? 'IR_IFB' : 'IR_TSE' };
    try {
      const inst = master.add(record);
      back.set(inst.id, s);
    } catch {
      // a symbol the canonical model refuses is still listed, just not ranked
    }
  });
  entry = { master, back };
  masters.set(symbols, entry);
  return entry;
}

/**
 * Rank symbols for a query with chart-core's InstrumentMaster.search
 * (exact ticker, ticker prefix, name word prefix, substrings; Persian
 * collation for ties). An empty query lists the first `limit` symbols.
 */
export function searchSymbols(symbols, query, limit = 20) {
  if (!normalizePersian(query)) return symbols.slice(0, limit);
  const { master, back } = masterFor(symbols);
  return master.search(query, { limit }).map((r) => back.get(r.instrument.id)).filter(Boolean);
}

/** Format a number with grouping and the chosen digit set. */
export function formatNumber(value, { digits = 'fa', decimals = null } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  const places = decimals ?? (abs >= 1000 ? 0 : abs >= 1 ? 2 : 4);
  if (digits === 'fa') return formatPersianNumber(Number(value), { fractionDigits: places }).replace('−', '-');
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
}

export function formatPercent(value, { digits = 'fa' } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const text = `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}%`;
  return digits === 'fa' ? toPersianDigits(text) : text;
}

export function digitsFor(value, digits) {
  return digits === 'fa' ? toPersianDigits(value) : String(value);
}
