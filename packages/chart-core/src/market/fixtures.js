/**
 * Instrument fixtures — SYNTHETIC_OR_PAPER, verified=false.
 *
 * Tickers and company names are public identities used so Persian search can be
 * exercised realistically. Every numeric field (tick size, lot size, price
 * band, board) is a FIXTURE VALUE, not verified against TSETMC/IFB or any
 * provider; real bands are set by the regulator and change over time. This is
 * not a TSE/IFB symbol universe and must not be presented as one (D22).
 */

const FIXTURE_NOTE = 'fixture metadata — not verified against an exchange or provider';
const BAND_3 = Object.freeze({ type: 'percent', value: 0.03 });
const BAND_5 = Object.freeze({ type: 'percent', value: 0.05 });

const tse = (code, symbol, nameFa, nameEn, board, extra = {}) => ({
  id: `IR_TSE:${code}`, market: 'IR_TSE', code, symbol, symbolLatin: code, nameFa, nameEn, board, assetClass: 'equity',
  tickSize: 1, lotSize: 1, priceLimitBand: BAND_3, currency: 'IRR', sessionCalendarId: 'IR_TSE', note: FIXTURE_NOTE, ...extra,
});
const ifb = (code, symbol, nameFa, nameEn, board, extra = {}) => ({
  id: `IR_IFB:${code}`, market: 'IR_IFB', code, symbol, symbolLatin: code, nameFa, nameEn, board, assetClass: 'equity',
  tickSize: 1, lotSize: 1, priceLimitBand: BAND_5, currency: 'IRR', sessionCalendarId: 'IR_IFB', note: FIXTURE_NOTE, ...extra,
});
const fx = (code, nameFa, tickSize, extra = {}) => ({
  id: `FOREX:${code}`, market: 'FOREX', code, symbol: code, symbolLatin: code, nameFa, nameEn: code, board: 'OTC', assetClass: 'fx',
  tickSize, lotSize: 1000, priceLimitBand: null, currency: code.slice(3), sessionCalendarId: 'FOREX_24X5', note: FIXTURE_NOTE, ...extra,
});
const idx = (code, nameFa, nameEn) => ({
  id: `US_INDEX:${code}`, market: 'US_INDEX', code, symbol: code, symbolLatin: code, nameFa, nameEn, board: 'INDEX', assetClass: 'index',
  tickSize: 0.01, lotSize: 1, priceLimitBand: null, currency: 'USD', sessionCalendarId: 'US_INDEX_NYSE', note: FIXTURE_NOTE,
});

export const INSTRUMENT_FIXTURES = Object.freeze([
  tse('FOLD', 'فولاد', 'فولاد مبارکه اصفهان', 'Mobarakeh Steel', 'FIXTURE-MAIN-1'),
  tse('IKCO', 'خودرو', 'ایران‌خودرو', 'Iran Khodro', 'FIXTURE-MAIN-1', { aliases: ['ايران خودرو'] }),
  tse('SIPA', 'خساپا', 'سایپا', 'Saipa', 'FIXTURE-MAIN-1'),
  tse('PNES', 'شپنا', 'پالایش نفت اصفهان', 'Isfahan Oil Refining', 'FIXTURE-MAIN-1'),
  tse('MSMI', 'فملی', 'ملی صنایع مس ایران', 'National Iranian Copper', 'FIXTURE-MAIN-1'),
  tse('BMLT', 'وبملت', 'بانک ملت', 'Bank Mellat', 'FIXTURE-MAIN-1'),
  tse('TAMN', 'شستا', 'سرمایه‌گذاری تامین اجتماعی', 'Social Security Investment', 'FIXTURE-MAIN-1'),
  tse('GOLG', 'کگل', 'معدنی و صنعتی گل‌گهر', 'Gol-E-Gohar', 'FIXTURE-MAIN-1'),
  tse('KHABR', 'اخابر', 'مخابرات ایران', 'Telecommunication Co. of Iran', 'FIXTURE-MAIN-1'),
  ifb('ZOBH', 'ذوب', 'ذوب آهن اصفهان', 'Esfahan Steel', 'FIXTURE-IFB-1'),
  ifb('DAYB', 'دی', 'بانک دی', 'Day Bank', 'FIXTURE-IFB-1'),
  fx('EURUSD', 'یورو / دلار', 0.00001),
  fx('GBPUSD', 'پوند / دلار', 0.00001),
  fx('USDJPY', 'دلار / ین', 0.001),
  fx('XAUUSD', 'طلا / دلار', 0.01, { assetClass: 'metal', lotSize: 1 }),
  idx('SPX', 'اس‌اندپی ۵۰۰', 'S&P 500'),
  idx('NDX', 'نزدک ۱۰۰', 'Nasdaq-100'),
  idx('DJI', 'داوجونز', 'Dow Jones Industrial Average'),
]);
