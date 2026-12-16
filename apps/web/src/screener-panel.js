/**
 * «غربالگر» — filter instruments by indicator conditions.
 *
 * Path selection (from the server's published routes, never by 404 probing):
 *  1. `POST /v1/screener` (Agent 4, upstream filter DSL) when published — the server
 *     screens its own instrument universe on seeded synthetic bars. The panel sends
 *     the expression typed by the user, or the conditions translated to the DSL.
 *     An honest refusal (bad expression, owner-gated field) is SHOWN, not papered
 *     over by a local run; only an unreachable server falls back.
 *  2. local: universe from the active data adapter, indicator values from
 *     `POST /v1/indicators/{id}` when published, else chart-core in the page (the
 *     same engine the API's worker runs). The panel SAYS which path produced the numbers.
 */

import { compute } from '../../../packages/chart-core/src/indicators.js';
import { detectFeatures } from './api-client.js';
import { clear, faNumber, faPercent, h, refusalBox } from './panel-dom.js';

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

/** Same evaluation as evaluateConditions, but with precomputed indicator values. Pure. */
export function evaluateWithValues(bars, conditions, values) {
  const last = bars?.[bars.length - 1];
  let pass = Boolean(last) && conditions.length > 0;
  conditions.forEach((c, i) => {
    const v = values[i];
    if (!Number.isFinite(v)) { pass = false; return; }
    const ok = c.compare === 'close' ? (c.op === '<' ? last.close < v : last.close > v) : (c.op === '<' ? v < c.value : v > c.value);
    if (!ok) pass = false;
  });
  return { pass, values, close: last?.close ?? null };
}

const DSL_FN = Object.freeze({ RSI: 'rsi', SMA: 'sma' });

/**
 * Translate panel conditions to the server's filter DSL (upstream filter_dsl:
 * fields + rsi()/sma()/high()/low()/avg_volume()). Returns null when a condition
 * uses an indicator the DSL does not have (then the user types an expression). Pure.
 */
export function conditionsToExpression(conditions) {
  if (!conditions?.length) return null;
  const parts = [];
  for (const c of conditions) {
    const fn = DSL_FN[c.indicator];
    const period = Number(c.period);
    if (!fn || !Number.isInteger(period) || period <= 0 || (c.op !== '<' && c.op !== '>')) return null;
    if (c.compare === 'close') parts.push(`close ${c.op} ${fn}(${period})`);
    else if (Number.isFinite(Number(c.value))) parts.push(`${fn}(${period}) ${c.op} ${Number(c.value)}`);
    else return null;
  }
  return parts.join(' and ');
}

/** Last finite value of an indicator output series. Pure. */
export function lastFinite(series) {
  for (let i = (series?.length ?? 0) - 1; i >= 0; i -= 1) if (Number.isFinite(series[i])) return series[i];
  return null;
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
  const expr = h(doc, 'input', { id: 'screener-expr', type: 'text', dir: 'ltr', class: 'mono', placeholder: 'rsi(14) < 30 and close > sma(50)', 'aria-label': 'عبارت غربال سرور (اختیاری)' });
  const presetsEl = h(doc, 'div', { class: 'w2-row', id: 'screener-presets', hidden: true });
  const serverRow = h(doc, 'div', { class: 'w2-field', id: 'screener-server', hidden: true }, 'عبارت غربال سرور (خالی = شرط‌های بالا) ', expr, presetsEl);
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
    serverRow,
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

  /** Which path runs: server screener, server indicators, or local chart-core. Cached per mount. */
  async function probe() {
    if (state.features) return state.features;
    try {
      state.features = detectFeatures(await client.routes());
    } catch (error) {
      state.features = { screener: false, indicatorCompute: false, error: error?.code ?? 'ERROR' };
    }
    if (state.features.screener) {
      serverRow.hidden = false;
      if (state.features.screenerFields) {
        try {
          const f = await client.screenerFields();
          state.fields = f;
          clear(presetsEl);
          for (const p of f?.presets ?? []) presetsEl.appendChild(h(doc, 'button', { type: 'button', class: 'button ghost', dataset: { preset: p.id }, text: p.nameFa ?? p.id, title: p.expr, onclick: () => { expr.value = p.expr; } }));
          presetsEl.hidden = !(f?.presets ?? []).length;
        } catch { /* presets are a convenience */ }
      }
    }
    return state.features;
  }

  async function runServer(expression) {
    const r = await client.screener({ expression, limit: 200 });
    state.server = r;
    return (r.rows ?? []).map((row) => ({
      symbol: row.symbol ?? row.instrument_id, name: row.name, instrumentId: row.instrument_id, pass: true, close: row.close ?? null,
      changePct: row.change_pct ?? null, values: Object.values(row.evidence ?? {}), evidence: row.evidence ?? {}, source: 'server',
    }));
  }

  async function indicatorValues(series) {
    if (!state.features?.indicatorCompute) return null;
    const bars = series.bars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: Number.isFinite(b.volume) ? b.volume : 0 }));
    return Promise.all(state.conditions.map(async (c) => {
      const r = await client.indicator(c.indicator, { bars, params: { period: c.period }, input_trust: 'SYNTHETIC_OR_PAPER' });
      return lastFinite(r?.outputs?.[c.indicator] ?? Object.values(r?.outputs ?? {})[0]);
    }));
  }

  async function runLocal() {
    const universe = adapter.listSymbols?.() ?? app.getState().symbols ?? [];
    const results = [];
    let serverValues = 0;
    let localValues = 0;
    await Promise.all(universe.map(async (s) => {
      try {
        const series = await adapter.getSeries({ symbol: s.id, timeframe: '1D', limit: 300 });
        let r = null;
        if (state.features?.indicatorCompute && series.dataSource === 'api') {
          try {
            r = evaluateWithValues(series.bars, state.conditions, await indicatorValues(series));
            serverValues += 1;
          } catch { r = null; }
        }
        if (!r) { r = evaluateConditions(series.bars, state.conditions); localValues += 1; }
        results.push({ symbol: s.id, name: s.name, ...r, source: series.dataSource ?? 'synthetic' });
      } catch (error) {
        results.push({ symbol: s.id, name: s.name, pass: false, values: [], close: null, error: error?.message ?? String(error) });
      }
    }));
    return { results, serverValues, localValues };
  }

  function setPath(kind, text) {
    state.indicatorPath = { api: kind !== 'local', kind, text };
    pathNote.textContent = text;
    pathNote.dataset.api = String(kind !== 'local');
    pathNote.dataset.path = kind;
  }

  async function run() {
    if (state.running) return state.results;
    const features = await probe();
    const serverExpr = features.screener ? (expr.value.trim() || conditionsToExpression(state.conditions)) : null;
    if (!serverExpr && !state.conditions.length) return state.results;
    state.running = true;
    runBtn.disabled = true;
    status.textContent = 'در حال غربال…';
    status.className = 'w2-status';
    state.error = null;
    state.serverDown = null;
    let results = null;
    if (serverExpr) {
      try {
        results = await runServer(serverExpr);
        setPath('server', `غربال سمت سرور (POST /v1/screener، DSL بالادست) با عبارت «${serverExpr}» روی جهان نمادهای سرور؛ داده ساختگی/کاغذی تا ${state.server?.as_of ?? '—'} — غربال تاریخی point-in-time نیست.`);
      } catch (error) {
        if (error?.kind !== 'unreachable') {
          state.results = [];
          state.error = error;
          clear(tbody);
          status.textContent = '';
          pathNote.textContent = '';
          status.appendChild(refusalBox(doc, error, 'سرور عبارت غربال را نپذیرفت؛ نتیجه‌ای ساخته نشد.'));
          state.running = false;
          runBtn.disabled = false;
          return [];
        }
        results = null; // unreachable → local fallback below, and say so
        state.serverDown = error.code;
      }
    }
    if (!results) {
      const local = await runLocal();
      results = local.results;
      if (local.serverValues && !local.localValues) setPath('server-indicators', 'مقادیر اندیکاتور از API (POST /v1/indicators/{id}) روی کندل‌های هر نماد محاسبه شد.');
      else if (state.features?.indicatorCompute) setPath('local', `مسیر /v1/indicators موجود است اما برای ${faNumber(local.localValues, 0)} نماد (نماد محلی یا خطا) مقادیر با chart-core محلی محاسبه شد.`);
      else setPath('local', `مسیر /v1/indicators در API موجود نیست (${state.features?.error ?? 'ROUTE_NOT_IN_OPENAPI'})؛ مقادیر با chart-core محلی (همان موتور کارگر API) محاسبه شد.`);
      if (state.serverDown) pathNote.textContent = `سرور غربال در دسترس نبود (${state.serverDown})؛ ${pathNote.textContent}`;
    }
    if (state.indicatorPath?.kind !== 'server') results.sort((a, b) => Number(b.pass) - Number(a.pass) || a.symbol.localeCompare(b.symbol, 'fa'));
    state.results = results;
    clear(tbody);
    for (const r of results) {
      tbody.appendChild(h(doc, 'tr', { class: `screener-row ${r.pass ? 'pass' : 'fail'}`, dataset: { symbol: r.symbol, pass: String(r.pass) }, tabindex: '0', onclick: () => app.chooseSymbol(r.symbol) },
        h(doc, 'td', { text: r.symbol, title: r.name ?? '' }),
        h(doc, 'td', { class: 'mono', text: faNumber(r.close) }),
        h(doc, 'td', { class: 'mono', text: r.error ? r.error : (r.evidence ? Object.entries(r.evidence).map(([k, v]) => `${k}=${faNumber(v)}`).join(' · ') : r.values.map((v) => faNumber(v)).join(' · ')) + (Number.isFinite(r.changePct) ? ` (${faPercent(r.changePct)})` : '') }),
        h(doc, 'td', { text: r.pass ? '✓ منطبق' : '—' })));
    }
    status.textContent = state.indicatorPath?.kind === 'server'
      ? `${faNumber(state.server?.matched ?? results.length, 0)} از ${faNumber(state.server?.universe ?? results.length, 0)} نماد منطبق‌اند (سرور).`
      : `${faNumber(results.filter((r) => r.pass).length, 0)} از ${faNumber(results.length, 0)} نماد منطبق‌اند.`;
    state.running = false;
    runBtn.disabled = false;
    return results;
  }

  renderConditions();
  return { state, run, probe };
}
