/**
 * Persian text normalisation, search and collation.
 *
 * Iranian symbol search breaks in predictable ways: Arabic Yeh/Kaf (ي ك) typed
 * on Arabic keyboards vs Persian (ی ک), zero-width non-joiners inside names
 * (خودرو‌ساز), Persian or Arabic-Indic digits, diacritics and tatweel. Search
 * therefore compares normalised forms, and sorting uses an explicit Persian
 * alphabet so the order does not depend on the host ICU build.
 */

const CHAR_MAP = new Map([
  ['ي', 'ی'], ['ى', 'ی'], ['ئ', 'ی'], ['ك', 'ک'], ['ة', 'ه'], ['ۀ', 'ه'],
  ['أ', 'ا'], ['إ', 'ا'], ['ٱ', 'ا'], ['آ', 'ا'], ['ؤ', 'و'],
]);
const ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g; // ZWSP, ZWNJ, ZWJ, LRM/RLM, bidi controls
const DIACRITICS = /[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g; // harakat, superscript alef, Quranic marks, tatweel

/** Digits only: Persian (۰-۹) and Arabic-Indic (٠-٩) to ASCII. */
export function normalizeDigits(text) {
  return String(text ?? '').replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

/**
 * Canonical search form. Not for display: it drops ZWNJ and folds آ to ا.
 * @param {string} text
 * @param {{keepSpaces?: boolean}} [opts]
 */
export function normalizePersian(text, { keepSpaces = true } = {}) {
  let s = normalizeDigits(text).normalize('NFC');
  s = s.replace(ZERO_WIDTH, '').replace(DIACRITICS, '');
  s = Array.from(s, (ch) => CHAR_MAP.get(ch) ?? ch).join('');
  s = s.toLowerCase().replace(/\s+/g, ' ').trim();
  return keepSpaces ? s : s.replace(/ /g, '');
}

/** Display-safe cleanup: fixes Arabic Yeh/Kaf and digits but keeps ZWNJ and آ. */
export function toPersianDisplay(text) {
  return Array.from(String(text ?? '').normalize('NFC'), (ch) => (ch === 'ي' || ch === 'ى' ? 'ی' : ch === 'ك' ? 'ک' : ch)).join('');
}

/** Persian alphabet order (آ sorts with ا at the secondary level). */
const ALPHABET = 'اآبپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی';
const RANK = new Map(Array.from(ALPHABET, (ch, i) => [ch, i]));

function sortKey(text) {
  const base = normalizePersian(text);
  const primary = [];
  for (const ch of base) {
    if (RANK.has(ch)) primary.push(100 + RANK.get(ch));
    else if (/[0-9]/.test(ch)) primary.push(10 + Number(ch));
    else if (ch === ' ') primary.push(1);
    else primary.push(200 + ch.codePointAt(0));
  }
  return primary;
}

/** Comparator: Persian alphabetical order, digits before letters, Latin after Persian. */
export function comparePersian(a, b) {
  const ka = sortKey(a);
  const kb = sortKey(b);
  const n = Math.min(ka.length, kb.length);
  for (let i = 0; i < n; i += 1) if (ka[i] !== kb[i]) return ka[i] - kb[i];
  if (ka.length !== kb.length) return ka.length - kb.length;
  // Tie-break on the raw string so the order is total and deterministic.
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

export function sortPersian(items, pick = (x) => x) {
  return [...items].sort((x, y) => comparePersian(pick(x), pick(y)));
}

/** Persian digit formatting with Persian thousands separator (٬) and decimal (٫). */
export function formatPersianNumber(value, { fractionDigits = 0 } = {}) {
  if (!Number.isFinite(value)) return '—';
  const fixed = Math.abs(value).toFixed(fractionDigits);
  const [int, frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  const s = (value < 0 ? '−' : '') + grouped + (frac ? `٫${frac}` : '');
  return s.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}
