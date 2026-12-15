/**
 * «غربالگر» — filter instruments by indicator conditions.
 *
 * Universe: the instrument master from the API (/v1/instruments) when the API
 * answered the handshake, else the in-page symbol list. Bars come through the
 * active data adapter. Indicator values: the API has no /v1/indicators route at
 * the integrated base (Agent 4 items 5–6 not merged), so the panel probes it and,
 * when it is absent, computes with chart-core — the same engine the API's worker
 * runs — and SAYS which path produced the numbers.
 */

import { compute } from '../../../packages/chart-core/src/indicators.js';
import { clear, faNumber, h } from './panel-dom.js';

export const SCREENER_INDICATORS = Object.freeze(['RSI', 'SMA', 'EMA', 'CCI', 'WILLIAMS_R', 'ATR', 'ADX']);
const OP_FA = Object.freeze({ '<': 'کمتر از', '>': 'بیشتر از' });

/** Last finite value of the indicator's main output. */
export function lastIndicatorValue(id, bars, period) {
  const out = compute(id, bars, { period });
  const series = out[id] ?? Object.values(out)[0];
  for (let i = series.length - 1; i >= 0; i -= 1) if (Number.isFinite(series[i])) return { value: series[i], index: i };
  return { value: null, index: -1 };
}

/**
 * Evaluate conditions on one bar series. Each condition:
 * {indicator, period, op: '<'|'>', compare: 'value'|'close', value}
 * 'close' compares the last close against the indicator (close op indicator).
 */
export function evaluateConditions(bars, conditions) {
  const last = bars?.[bars.length - 1];
  const values = [];
  let pass = Boolean(last) && conditions.length > 0;
  for (const c of conditions) {
    const { value } = lastIndicatorValue(c.indicator, bars, c.period);
    values.push(value);
    if (!Number.isFinite(value)) { pass = false; continue; }
    const ok = c.compare === 'close'
      ? (c.op === '<' ? last.close < value : last.close > value)
      : (c.op === '<' ? value < c.value : value > c.value);
    if (!ok) pass = false;
  }
  return { pass, values, close: last?.close ?? null };
}

export function describeCondition(c) {
  return c.compare === 'close'
    ? `قیمت ${OP_FA[c.op]} ${c.indicator}(${faNumber(c.period, 0)})`
    : `${c.indicator}(${faNumber(c.period, 0)}) ${OP_FA[c.op]} ${faNumber(c.value)}`;
}

export function mountScreenerPanel({ root, doc, app, client, adapter }) {
  const state = { conditions: [{ indicator: 'RSI', period: 14, op: '<', compare: 'value', value: 50 }], results: [], indicatorPath: null, running: false };
  const condList = h(doc, 'ul', { class: 'w2-list', id: 'screener-conditions' });
  const ind = h(doc, 'select', { id: 'screener-indicator', 'aria-label': 'اندیکاتور' }, SCREENER_INDICATORS.map((i) => h(doc, 'option', { value: i, text: i })));
  const period = h(doc, 'input', { id: 'screener-period', type: 'number', min: '1', max: '500', value: '14', 'aria-label': 'دوره' });
  const op = h(doc, 'select', { id: 'screener-op', 'aria-label': 'عملگر' }, Object.entries(OP_FA).map(([v, t]) => h(doc, 'option', { value: v, text: t })));
  const compare = h(doc, 'select', { id: 'screener-compare', 'aria-label': 'مقایسه' }, h(doc, 'option', { value: 'value', text: 'عدد' }), h(doc, 'option', { value: 'close', text: 'قیمت پایانی' }));
  const value = h(doc, 'input', { id: 'screener-value', type: 'number', step: 'any', value: '50', 'aria-label': 'مقدار' });
  const runBtn = h(doc, 'button', { type: 'button', class: 'button primary', id: 'screener-run', text: 'اجرای غربال', onclick: () => run() });
  const pathNote = h(doc, 'p', { class: 'w2-hint', id: 'screener-path' });
  const status = h(doc, 'p', { class: 'w2-status', id: 'screener-status', 'aria-live': 'polite' });
  const tbody = h(doc, 'tbody', { id: 'screener-rows' });

  root.appendChild(h(doc, 'div', { class: 'screener-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'غربالگر' }),
    condList,
    h(doc, 'div', { class: 'w2-row' }, ind, period, op, compare, value,
      h(doc, 'button', { type: 'button', class: 'button', id: 'screener-add', text: 'افزودن شرط', onclick: () => {
        state.conditions.push({ indicator: ind.value, period: Number(period.value) || 14, op: op.value, compare: compare.value, value: Number(value.value) });
        renderConditions();
      } })),
    h(doc, 'div', { class: 'w2-row' }, runBtn),
    status, pathNote,
    h(doc, 'table', { class: 'w2-table', id: 'screener-table' },
      h(doc, 'thead', {}, h(doc, 'tr', {}, h(doc, 'th', { text: 'نماد' }), h(doc, 'th', { text: 'آخرین' }), h(doc, 'th', { text: 'مقادیر' }), h(doc, 'th', { text: 'نتیجه' }))),
      tbody),
    h(doc, 'p', { class: 'w2-hint', text: 'روی داده ساختگی/کاغذی اجرا می‌شود؛ نتیجه‌ها توصیف بازار واقعی نیستند.' })));

  function renderConditions() {
    clear(condList);
    state.conditions.forEach((c, i) => condList.appendChild(h(doc, 'li', { dataset: { index: String(i) } }, describeCondition(c),
      h(doc, 'button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف شرط', text: '✕', onclick: () => { state.conditions.splice(i, 1); renderConditions(); } }))));
  }

  async function probeIndicatorsApi() {
    if (state.indicatorPath) return state.indicatorPath;
    try {
      const routes = await client.routes();
      if (!routes.has('/v1/indicators')) throw Object.assign(new Error('route not published'), { code: 'ROUTE_NOT_IN_OPENAPI' });
      state.indicatorPath = { api: true, text: 'کاتالوگ /v1/indicators در API موجود است؛ مقادیر فعلاً با chart-core محلی (همان موتور) محاسبه می‌شوند تا قرارداد مسیر محاسبه منتشر شود.' };
    } catch (error) {
      state.indicatorPath = { api: false, code: error?.code, text: `مسیر /v1/indicators در API موجود نیست (${error?.code ?? 'خطا'})؛ مقادیر با chart-core محلی (همان موتور کارگر API) محاسبه شد.` };
    }
    return state.indicatorPath;
  }

  async function run() {
    if (state.running || !state.conditions.length) return state.results;
    state.running = true;
    runBtn.disabled = true;
    status.textContent = 'در حال غربال…';
    const path = await probeIndicatorsApi();
    pathNote.textContent = path.text;
    pathNote.dataset.api = String(path.api);
    const universe = adapter.listSymbols?.() ?? app.getState().symbols ?? [];
    const results = [];
    await Promise.all(universe.map(async (s) => {
      try {
        const series = await adapter.getSeries({ symbol: s.id, timeframe: '1D', limit: 300 });
        const r = evaluateConditions(series.bars, state.conditions);
        results.push({ symbol: s.id, name: s.name, ...r, source: series.dataSource ?? 'synthetic' });
      } catch (error) {
        results.push({ symbol: s.id, name: s.name, pass: false, values: [], close: null, error: error?.message ?? String(error) });
      }
    }));
    results.sort((a, b) => Number(b.pass) - Number(a.pass) || a.symbol.localeCompare(b.symbol, 'fa'));
    state.results = results;
    clear(tbody);
    for (const r of results) {
      tbody.appendChild(h(doc, 'tr', { class: `screener-row ${r.pass ? 'pass' : 'fail'}`, dataset: { symbol: r.symbol, pass: String(r.pass) }, tabindex: '0', onclick: () => app.chooseSymbol(r.symbol) },
        h(doc, 'td', { text: r.symbol, title: r.name ?? '' }),
        h(doc, 'td', { class: 'mono', text: faNumber(r.close) }),
        h(doc, 'td', { class: 'mono', text: r.error ? r.error : r.values.map((v) => faNumber(v)).join(' · ') }),
        h(doc, 'td', { text: r.pass ? '✓ منطبق' : '—' })));
    }
    status.textContent = `${faNumber(results.filter((r) => r.pass).length, 0)} از ${faNumber(results.length, 0)} نماد منطبق‌اند.`;
    state.running = false;
    runBtn.disabled = false;
    return results;
  }

  renderConditions();
  return { state, run };
}
