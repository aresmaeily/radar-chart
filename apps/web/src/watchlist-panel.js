/**
 * «دیده‌بان‌ها» — multiple named watchlists, Persian collation sort, quick
 * switch, per-row last price / change loaded through the active data adapter
 * (the API when it answers, the labelled in-page synthetic feed otherwise).
 * Lists persist in localStorage. Prices are SYNTHETIC_OR_PAPER either way.
 */

import { comparePersian, normalizePersian, searchSymbols } from './persian.js';
import { clear, faNumber, faPercent, h } from './panel-dom.js';

export const WATCHLIST_KEY = 'radar.wave2.watchlists';
export const DEFAULT_LISTS = Object.freeze({ active: 'اصلی', lists: { اصلی: ['فولاد', 'خودرو', 'شپنا', 'فملی', 'وبملت'] } });

export function loadWatchlists(storage) {
  try {
    const raw = JSON.parse(storage?.getItem?.(WATCHLIST_KEY) ?? 'null');
    if (raw && typeof raw === 'object' && raw.lists && typeof raw.lists === 'object' && Object.keys(raw.lists).length) {
      const lists = {};
      for (const [name, syms] of Object.entries(raw.lists)) if (Array.isArray(syms)) lists[String(name).slice(0, 40)] = [...new Set(syms.map(String))].slice(0, 200);
      const active = lists[raw.active] ? raw.active : Object.keys(lists)[0];
      return { active, lists };
    }
  } catch { /* corrupted storage: start fresh */ }
  return JSON.parse(JSON.stringify(DEFAULT_LISTS));
}

export function saveWatchlists(storage, data) {
  try { storage?.setItem?.(WATCHLIST_KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

/** Pure list operations (return a new object). */
export const ops = {
  addList(data, name) {
    const n = String(name ?? '').trim().slice(0, 40);
    if (!n || data.lists[n]) return data;
    return { active: n, lists: { ...data.lists, [n]: [] } };
  },
  removeList(data, name) {
    if (!data.lists[name] || Object.keys(data.lists).length <= 1) return data;
    const lists = { ...data.lists };
    delete lists[name];
    return { active: data.active === name ? Object.keys(lists)[0] : data.active, lists };
  },
  switchTo(data, name) {
    return data.lists[name] ? { ...data, active: name } : data;
  },
  addSymbol(data, symbol) {
    const s = String(symbol ?? '').trim();
    const cur = data.lists[data.active] ?? [];
    if (!s || cur.includes(s)) return data;
    return { ...data, lists: { ...data.lists, [data.active]: [...cur, s] } };
  },
  removeSymbol(data, symbol) {
    return { ...data, lists: { ...data.lists, [data.active]: (data.lists[data.active] ?? []).filter((x) => x !== symbol) } };
  },
};

/** Sort rows: by 'name' (Persian collation), 'change' or 'last'; dir 1|-1. Unknown values sort last. */
export function sortRows(rows, key = 'name', dir = 1) {
  const val = (r) => (key === 'name' ? r.symbol : r[key]);
  return [...rows].sort((a, b) => {
    if (key === 'name') return dir * comparePersian(a.symbol, b.symbol);
    const x = val(a);
    const y = val(b);
    const xn = Number.isFinite(x);
    const yn = Number.isFinite(y);
    if (!xn || !yn) return xn ? -1 : yn ? 1 : 0;
    return dir * (x - y);
  });
}

/**
 * DEF-W3-005: resolve typed text to a KNOWN instrument of the catalogue
 * (`app.getState().symbols`: the API's /v1/instruments when connected, the
 * in-page list otherwise). An exact id/name match wins; otherwise the best
 * search hit is accepted only when the typed text is part of its id or name
 * (so "فول" → فولاد). Anything else → null (refused). Pure.
 */
export function resolveSymbol(symbols, raw) {
  const q = normalizePersian(String(raw ?? '').trim());
  if (!q || !Array.isArray(symbols) || !symbols.length) return null;
  const norm = (v) => normalizePersian(String(v ?? ''));
  const exact = symbols.find((s) => norm(s.id) === q || norm(s.name) === q);
  if (exact) return exact.id;
  const hit = searchSymbols(symbols, raw, 1)[0];
  if (hit && (norm(hit.id).includes(q) || norm(hit.name).includes(q))) return hit.id;
  return null;
}

export const isKnownSymbol = (symbols, id) => Array.isArray(symbols) && symbols.some((s) => s.id === id);

export function quoteFromBars(bars) {
  const last = bars?.[bars.length - 1];
  const prev = bars?.[bars.length - 2];
  if (!last) return { last: null, change: null };
  return { last: last.close, change: prev ? ((last.close - prev.close) / prev.close) * 100 : null };
}

export function mountWatchlistPanel({ root, doc, app, adapter, storage }) {
  let data = loadWatchlists(storage);
  const quotes = new Map(); // symbol -> {last, change, source, error}
  let sort = { key: 'name', dir: 1 };
  let loadToken = 0;

  const select = h(doc, 'select', { id: 'wl-select', 'aria-label': 'انتخاب دیده‌بان' });
  const newName = h(doc, 'input', { id: 'wl-new-name', type: 'text', placeholder: 'نام فهرست جدید', 'aria-label': 'نام فهرست جدید' });
  const addSym = h(doc, 'input', { id: 'wl-add-symbol', type: 'search', placeholder: 'افزودن نماد…', 'aria-label': 'افزودن نماد', list: 'wl-symbols' });
  const datalist = h(doc, 'datalist', { id: 'wl-symbols' });
  const tbody = h(doc, 'tbody', { id: 'wl-rows' });
  const note = h(doc, 'p', { class: 'w2-hint', id: 'wl-note' });
  const err = h(doc, 'p', { class: 'w2-status', id: 'wl-error', role: 'alert', 'aria-live': 'polite' });
  const sortBtn = (key, label) => h(doc, 'button', { type: 'button', class: 'th-sort', dataset: { sort: key }, text: label, onclick: () => { sort = { key, dir: sort.key === key ? -sort.dir : 1 }; renderRows(); } });

  root.appendChild(h(doc, 'div', { class: 'watchlist-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'دیده‌بان‌ها' }),
    h(doc, 'div', { class: 'w2-row' }, select,
      h(doc, 'button', { type: 'button', class: 'button ghost', id: 'wl-delete', text: 'حذف فهرست', onclick: () => { data = ops.removeList(data, data.active); commit(); } })),
    h(doc, 'div', { class: 'w2-row' }, newName,
      h(doc, 'button', { type: 'button', class: 'button', id: 'wl-create', text: 'فهرست جدید', onclick: () => { data = ops.addList(data, newName.value); newName.value = ''; commit(); } })),
    h(doc, 'form', { class: 'w2-row', id: 'wl-add-form', onsubmit: (e) => { e.preventDefault(); addSymbol(addSym.value); } }, addSym, datalist,
      h(doc, 'button', { type: 'submit', class: 'button', id: 'wl-add', text: 'افزودن' })),
    err,
    h(doc, 'table', { class: 'w2-table watchlist-table', id: 'wl-table' },
      h(doc, 'thead', {}, h(doc, 'tr', {}, h(doc, 'th', {}, sortBtn('name', 'نماد')), h(doc, 'th', {}, sortBtn('last', 'آخرین')), h(doc, 'th', {}, sortBtn('change', 'تغییر')), h(doc, 'th', { text: '' }))),
      tbody),
    note));
  select.addEventListener('change', () => { data = ops.switchTo(data, select.value); commit(); });

  function addSymbol(raw) {
    const text = String(raw ?? '').trim();
    err.textContent = '';
    addSym.setAttribute?.('aria-invalid', 'false');
    if (!text) return null;
    const symbol = resolveSymbol(app.getState().symbols ?? [], text);
    if (!symbol) {
      // DEF-W3-005: refuse instead of persisting a non-instrument row
      err.textContent = `نماد «${text.slice(0, 40)}» در فهرست نمادها نیست و افزوده نشد.`;
      err.className = 'w2-status warn';
      addSym.setAttribute?.('aria-invalid', 'true');
      return null;
    }
    data = ops.addSymbol(data, symbol);
    addSym.value = '';
    commit();
    return symbol;
  }

  function commit() {
    saveWatchlists(storage, data);
    render();
    loadQuotes();
  }

  function render() {
    clear(select);
    for (const name of Object.keys(data.lists).sort(comparePersian)) select.appendChild(h(doc, 'option', { value: name, text: `${name} (${faNumber(data.lists[name].length, 0)})`, selected: name === data.active }));
    clear(datalist);
    for (const s of app.getState().symbols ?? []) datalist.appendChild(h(doc, 'option', { value: s.id, text: s.name ?? s.id }));
    renderRows();
  }

  function renderRows() {
    clear(tbody);
    const rows = (data.lists[data.active] ?? []).map((symbol) => ({ symbol, ...(quotes.get(symbol) ?? {}) }));
    for (const r of sortRows(rows, sort.key, sort.dir)) {
      const tone = r.change > 0 ? 'up' : r.change < 0 ? 'down' : '';
      tbody.appendChild(h(doc, 'tr', { dataset: { symbol: r.symbol, source: r.source ?? '', unknown: r.unknown ? '1' : '' }, tabindex: '0', class: 'wl-row', onclick: () => app.chooseSymbol(r.symbol), onkeydown: (e) => { if (e.key === 'Enter') app.chooseSymbol(r.symbol); } },
        h(doc, 'td', { class: 'wl-sym', text: r.symbol, title: r.error ?? r.source ?? '' }),
        h(doc, 'td', { class: 'wl-last mono', text: r.error ? '—' : faNumber(r.last, 2) }),
        h(doc, 'td', { class: `wl-change mono ${tone}`, text: r.unknown ? 'ناشناخته' : r.error ? 'خطا' : faPercent(r.change) }),
        h(doc, 'td', {}, h(doc, 'button', { type: 'button', class: 'icon-btn wl-remove', 'aria-label': `حذف ${r.symbol}`, text: '✕', onclick: (e) => { e.stopPropagation(); data = ops.removeSymbol(data, r.symbol); commit(); } }))));
    }
    const sources = new Set([...quotes.values()].map((q) => q.source).filter(Boolean));
    note.textContent = `قیمت‌ها ساختگی/کاغذی‌اند (SYNTHETIC_OR_PAPER)، نه قیمت بازار · منبع: ${[...sources].map((s) => (s === 'api' ? 'API v1' : 'فید ساختگی درون‌صفحه')).join('، ') || '—'}`;
  }

  async function loadQuotes() {
    const token = ++loadToken;
    const symbols = [...(data.lists[data.active] ?? [])];
    const known = app.getState().symbols ?? [];
    await Promise.all(symbols.map(async (symbol) => {
      if (!known.length) {
        quotes.set(symbol, { last: null, change: null, source: null, error: 'فهرست نمادها هنوز بارگذاری نشده است' });
        return;
      }
      if (!isKnownSymbol(known, symbol)) {
        // DEF-W3-005: a row saved by an older build for a non-instrument never gets a (demo) price
        quotes.set(symbol, { last: null, change: null, source: null, error: 'نماد ناشناخته', unknown: true });
        return;
      }
      try {
        const series = await adapter.getSeries({ symbol, timeframe: '1D', limit: 30 });
        quotes.set(symbol, { ...quoteFromBars(series.bars), source: series.dataSource === 'api' ? 'api' : 'synthetic', error: null });
      } catch (error) {
        quotes.set(symbol, { last: null, change: null, source: null, error: error?.message ?? String(error) });
      }
    }));
    if (token === loadToken) renderRows();
  }

  render();
  let loaded = false;
  return {
    get data() { return data; },
    quotes,
    addSymbol,
    loadQuotes,
    onShow() { if (!loaded) { loaded = true; loadQuotes(); } },
    onSourceChange() { if (loaded) loadQuotes(); },
  };
}
