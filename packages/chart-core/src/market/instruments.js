/**
 * Instrument master and symbol identity.
 *
 * An instrument id is `<MARKET>:<CODE>` where CODE is the stable Latin code
 * (for Iranian equities the fixture uses the ISIN-style code, never the
 * Persian ticker, because tickers are reused and renamed). Every record carries
 * its own trust facts: fixtures are SYNTHETIC_OR_PAPER / verified=false and no
 * code path upgrades them.
 */

import { normalizePersian, comparePersian } from './persian.js';
import { getMarketCalendar } from '../calendar/sessions.js';

export const INSTRUMENT_SCHEMA_VERSION = 'instrument@1';

export class InstrumentError extends Error {
  constructor(message, code = 'INSTRUMENT_INVALID') {
    super(message);
    this.name = 'InstrumentError';
    this.code = code;
  }
}

export const MARKETS = Object.freeze({
  IR_TSE: Object.freeze({ id: 'IR_TSE', nameFa: 'بورس تهران', calendarId: 'IR_TSE', currency: 'IRR' }),
  IR_IFB: Object.freeze({ id: 'IR_IFB', nameFa: 'فرابورس', calendarId: 'IR_IFB', currency: 'IRR' }),
  FOREX: Object.freeze({ id: 'FOREX', nameFa: 'فارکس', calendarId: 'FOREX_24X5', currency: null }),
  US_INDEX: Object.freeze({ id: 'US_INDEX', nameFa: 'شاخص آمریکا', calendarId: 'US_INDEX_NYSE', currency: 'USD' }),
});

const REQUIRED = ['id', 'market', 'code', 'symbol', 'nameFa', 'tickSize', 'lotSize', 'currency', 'sessionCalendarId'];

/** Structural + semantic validation; returns the problems instead of throwing. */
export function validateInstrument(inst) {
  const problems = [];
  for (const f of REQUIRED) if (inst?.[f] === undefined || inst?.[f] === null || inst?.[f] === '') problems.push(`${f} is required`);
  if (problems.length) return { ok: false, problems };
  if (!MARKETS[inst.market]) problems.push(`unknown market ${inst.market}`);
  if (inst.id !== `${inst.market}:${inst.code}`) problems.push(`id must be "${inst.market}:${inst.code}"`);
  if (!/^[A-Z0-9._-]+$/.test(inst.code)) problems.push('code must be upper-case Latin/digits');
  if (!(inst.tickSize > 0)) problems.push('tickSize must be positive');
  if (!(Number.isInteger(inst.lotSize) && inst.lotSize > 0)) problems.push('lotSize must be a positive integer');
  const band = inst.priceLimitBand;
  if (band !== null && band !== undefined) {
    if (band.type !== 'percent' || !(band.value > 0 && band.value < 1)) problems.push('priceLimitBand must be {type:"percent", value in (0,1)} or null');
  }
  try { getMarketCalendar(inst.sessionCalendarId); } catch { problems.push(`unknown sessionCalendarId ${inst.sessionCalendarId}`); }
  if (inst.verified === true && inst.trust !== 'HISTORICAL') problems.push('verified instruments must carry HISTORICAL trust');
  if (inst.verified !== true && inst.trust && inst.trust !== 'SYNTHETIC_OR_PAPER' && inst.trust !== 'USER_IMPORTED') problems.push('unverified instrument cannot carry a verified trust label');
  return { ok: problems.length === 0, problems };
}

/** Round a price to the tick grid. mode: nearest | down | up. Uses integer tick counts to avoid float drift. */
export function roundToTick(price, tickSize, mode = 'nearest') {
  if (!(tickSize > 0) || !Number.isFinite(price)) throw new InstrumentError('roundToTick needs a finite price and positive tick');
  const ticks = price / tickSize;
  const eps = 1e-9;
  const n = mode === 'down' ? Math.floor(ticks + eps) : mode === 'up' ? Math.ceil(ticks - eps) : Math.round(ticks);
  const decimals = Math.max(0, -Math.floor(Math.log10(tickSize)) + 2);
  return Number((n * tickSize).toFixed(decimals));
}

/**
 * Daily price-limit band (دامنه نوسان) around a reference price. Limits are
 * rounded INWARD to the tick grid so a price on the boundary is always legal.
 * Returns null limits for instruments without a band (forex, indices).
 */
export function priceLimits(instrument, referencePrice) {
  const band = instrument.priceLimitBand;
  if (!band) return { upper: null, lower: null, reference: referencePrice, band: null };
  if (!(referencePrice > 0)) throw new InstrumentError('reference price must be positive', 'PRICE_LIMIT_REFERENCE');
  return {
    upper: roundToTick(referencePrice * (1 + band.value), instrument.tickSize, 'down'),
    lower: roundToTick(referencePrice * (1 - band.value), instrument.tickSize, 'up'),
    reference: referencePrice,
    band: band.value,
  };
}

export function isWithinPriceLimits(instrument, referencePrice, price) {
  const { upper, lower } = priceLimits(instrument, referencePrice);
  if (upper === null) return true;
  return price <= upper + 1e-9 && price >= lower - 1e-9;
}

export class InstrumentMaster {
  constructor(instruments = []) {
    this.version = INSTRUMENT_SCHEMA_VERSION;
    this._byId = new Map();
    this._index = [];
    for (const inst of instruments) this.add(inst);
  }

  add(raw) {
    const inst = Object.freeze({ trust: 'SYNTHETIC_OR_PAPER', verified: false, provenance: 'SEEDED_FIXTURE', aliases: [], ...raw });
    const { ok, problems } = validateInstrument(inst);
    if (!ok) throw new InstrumentError(`invalid instrument ${raw?.id}: ${problems.join('; ')}`);
    if (this._byId.has(inst.id)) throw new InstrumentError(`duplicate instrument ${inst.id}`, 'INSTRUMENT_DUPLICATE');
    this._byId.set(inst.id, inst);
    const keys = [inst.symbol, inst.code, inst.symbolLatin, inst.isin, ...(inst.aliases ?? [])].filter(Boolean).map((k) => normalizePersian(k, { keepSpaces: false }));
    const names = [inst.nameFa, inst.nameEn].filter(Boolean).map((n) => normalizePersian(n));
    this._index.push({ inst, keys, names });
    return inst;
  }

  get(id) {
    const inst = this._byId.get(id);
    if (!inst) throw new InstrumentError(`instrument ${id} not found`, 'INSTRUMENT_NOT_FOUND');
    return inst;
  }

  has(id) { return this._byId.has(id); }

  list({ market } = {}) {
    const all = [...this._byId.values()].filter((i) => !market || i.market === market);
    return all.sort((a, b) => comparePersian(a.symbol, b.symbol));
  }

  /** Resolve an exact identity: id, ISIN, code, Latin symbol or (normalised) Persian ticker. */
  resolve(query, { market } = {}) {
    if (this._byId.has(query)) return this._byId.get(query);
    const q = normalizePersian(query, { keepSpaces: false });
    const hits = this._index.filter((e) => (!market || e.inst.market === market) && e.keys.includes(q));
    if (hits.length === 1) return hits[0].inst;
    if (hits.length > 1) throw new InstrumentError(`ambiguous symbol "${query}": ${hits.map((h) => h.inst.id).join(', ')}`, 'INSTRUMENT_AMBIGUOUS');
    throw new InstrumentError(`instrument "${query}" not found`, 'INSTRUMENT_NOT_FOUND');
  }

  /**
   * Ranked search. Score: exact ticker 100, ticker prefix 80, name word prefix 60,
   * ticker substring 40, name substring 30. Ties sort in Persian order.
   */
  search(query, { limit = 20, market } = {}) {
    const q = normalizePersian(query);
    const qTight = q.replace(/ /g, '');
    if (!qTight) return [];
    const results = [];
    for (const { inst, keys, names } of this._index) {
      if (market && inst.market !== market) continue;
      let score = 0;
      if (keys.includes(qTight)) score = 100;
      else if (keys.some((k) => k.startsWith(qTight))) score = 80;
      else if (names.some((n) => n.split(' ').some((w) => w.startsWith(q)) || n.startsWith(q) || n.replace(/ /g, '').startsWith(qTight))) score = 60;
      else if (keys.some((k) => k.includes(qTight))) score = 40;
      else if (names.some((n) => n.includes(q) || n.replace(/ /g, '').includes(qTight))) score = 30;
      if (score > 0) results.push({ instrument: inst, score });
    }
    results.sort((a, b) => b.score - a.score || comparePersian(a.instrument.symbol, b.instrument.symbol));
    return results.slice(0, limit);
  }
}
