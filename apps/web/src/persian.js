/**
 * Persian text helpers: digits, normalisation for search, number formatting.
 *
 * Search normalisation folds the characters Iranian users type interchangeably
 * (Arabic Yeh/Kaf vs Persian, Teh Marbuta, Alef variants, ZWNJ, tatweel,
 * diacritics, Persian/Arabic-Indic digits) so "فولاد", "فولاد" typed with an
 * Arabic keyboard, and "فولاد" with a stray ZWNJ all match the same symbol.
 */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toPersianDigits(value) {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]).replace(/\./g, '٫').replace(/,/g, '٬');
}

export function toLatinDigits(value) {
  return String(value)
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}

/** Fold a string for comparison: Persian letters, Latin digits, no joiners, lower case. */
export function normalizePersian(value) {
  return toLatinDigits(String(value ?? ''))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[\u064B-\u065F\u0670]/g, '') // harakat
    .replace(/\u0640/g, '') // tatweel
    .replace(/[\u200C\u200D\u200E\u200F]/g, '') // ZWNJ, ZWJ, direction marks
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Rank symbols for a query. Exact id match first, then prefix of id, then
 * prefix of name, then substring. Ties keep catalogue order.
 */
export function searchSymbols(symbols, query, limit = 20) {
  const q = normalizePersian(query);
  if (!q) return symbols.slice(0, limit);
  const scored = [];
  symbols.forEach((s, index) => {
    const id = normalizePersian(s.id);
    const name = normalizePersian(s.name ?? '');
    let score = -1;
    if (id === q) score = 0;
    else if (id.startsWith(q)) score = 1;
    else if (name.startsWith(q)) score = 2;
    else if (id.includes(q)) score = 3;
    else if (name.includes(q)) score = 4;
    if (score >= 0) scored.push({ s, score, index });
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.slice(0, limit).map((x) => x.s);
}

/** Persian-aware collation for sorting lists of names. */
export function comparePersian(a, b) {
  return normalizePersian(a).localeCompare(normalizePersian(b), 'fa');
}

/** Format a number with grouping and the chosen digit set. */
export function formatNumber(value, { digits = 'fa', decimals = null } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  const places = decimals ?? (abs >= 1000 ? 0 : abs >= 1 ? 2 : 4);
  const text = Number(value).toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
  return digits === 'fa' ? toPersianDigits(text) : text;
}

export function formatPercent(value, { digits = 'fa' } = {}) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const text = `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(2)}%`;
  return digits === 'fa' ? toPersianDigits(text) : text;
}

export function digitsFor(value, digits) {
  return digits === 'fa' ? toPersianDigits(value) : String(value);
}
