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
import {
  COLUMN_CATALOG, ColumnError, SCREENER_CONFIG_KEY, TYPE_FA, addColumn, columnRefs, defaultConfig, displayFa, normalizeConfig, removeColumn, requestColumns,
} from './screener-columns.js';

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

export function mountScreenerPanel({ root, doc, app, client, adapter, storage = null }) {
  const state = { conditions: [{ indicator: 'RSI', period: 14, op: '<', compare: 'value', value: 50 }], results: [], indicatorPath: null, running: false, config: defaultConfig(), configError: null };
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
  const theadRow = h(doc, 'tr', { id: 'screener-head' });
  const notesEl = h(doc, 'ul', { class: 'w2-list w2-hint', id: 'screener-notes', 'aria-label': 'نمادهای ارزیابی‌نشده' });

  // ---- D16 custom columns
  const colName = h(doc, 'input', { id: 'screener-col-name', type: 'text', dir: 'ltr', class: 'mono', placeholder: 'rsi14', maxlength: '24', 'aria-label': 'نام ستون (a-z0-9_)' });
  const colLabel = h(doc, 'input', { id: 'screener-col-label', type: 'text', placeholder: 'برچسب (اختیاری)', maxlength: String(COLUMN_CATALOG.max_label_len), 'aria-label': 'برچسب ستون' });
  const colExpr = h(doc, 'input', { id: 'screener-col-expr', type: 'text', dir: 'ltr', class: 'mono', placeholder: 'RSI(14) · SMA(50)/close · change_pct(5)', 'aria-label': 'عبارت ستون' });
  const colType = h(doc, 'select', { id: 'screener-col-type', 'aria-label': 'نوع ستون' }, COLUMN_CATALOG.types.map((t) => h(doc, 'option', { value: t, text: TYPE_FA[t] })));
  const colDecimals = h(doc, 'input', { id: 'screener-col-decimals', type: 'number', min: '0', max: String(COLUMN_CATALOG.max_decimals), value: '2', 'aria-label': 'تعداد اعشار' });
  const colError = h(doc, 'p', { class: 'w2-status error', id: 'screener-col-error', role: 'alert' });
  const colList = h(doc, 'ul', { class: 'w2-list', id: 'screener-columns', 'aria-label': 'ستون‌های سفارشی' });
  const sortBy = h(doc, 'select', { id: 'screener-sort', 'aria-label': 'مرتب‌سازی بر اساس', onchange: () => setSort(sortBy.value || null, sortDir.value === 'desc') });
  const sortDir = h(doc, 'select', { id: 'screener-sort-dir', 'aria-label': 'جهت مرتب‌سازی', onchange: () => setSort(sortBy.value || null, sortDir.value === 'desc') },
    h(doc, 'option', { value: 'desc', text: 'نزولی' }), h(doc, 'option', { value: 'asc', text: 'صعودی' }));
  const columnsBox = h(doc, 'details', { class: 'w2-field', id: 'screener-columns-box', open: true },
    h(doc, 'summary', { text: `ستون‌های سفارشی (حداکثر ${faNumber(COLUMN_CATALOG.max_columns, 0)})` }),
    colList,
    h(doc, 'div', { class: 'w2-row' }, colName, colLabel, colExpr, colType, colDecimals,
      h(doc, 'button', { type: 'button', class: 'button', id: 'screener-col-add', text: 'افزودن ستون', onclick: () => onAddColumn() })),
    colError,
    h(doc, 'div', { class: 'w2-row' }, 'مرتب‌سازی: ', sortBy, sortDir),
    h(doc, 'p', { class: 'w2-hint', text: `توابع: ${Object.keys(COLUMN_CATALOG.functions).join('، ')} · فیلدها مانند close، plp، tvol · عبارت غربال می‌تواند نام ستون را به کار ببرد (مثلاً rsi14 < 30). ستون‌ها فقط در غربال سمت سرور محاسبه می‌شوند.` }));

  root.appendChild(h(doc, 'div', { class: 'screener-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'غربالگر' }),
    condList,
    h(doc, 'div', { class: 'w2-row' }, ind, period, op, compare, value,
      h(doc, 'button', { type: 'button', class: 'button', id: 'screener-add', text: 'افزودن شرط', onclick: () => {
        state.conditions.push({ indicator: ind.value, period: Number(period.value) || 14, op: op.value, compare: compare.value, value: Number(value.value) });
        renderConditions();
      } })),
    serverRow,
    columnsBox,
    h(doc, 'div', { class: 'w2-row' }, runBtn),
    status, pathNote,
    h(doc, 'table', { class: 'w2-table', id: 'screener-table' },
      h(doc, 'thead', {}, theadRow),
      tbody),
    notesEl,
    h(doc, 'p', { class: 'w2-hint', text: 'روی داده ساختگی/کاغذی اجرا می‌شود؛ نتیجه‌ها توصیف بازار واقعی نیستند.' })));

  function renderConditions() {
    clear(condList);
    state.conditions.forEach((c, i) => condList.appendChild(h(doc, 'li', { dataset: { index: String(i) } }, describeCondition(c),
      h(doc, 'button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف شرط', text: '✕', onclick: () => { state.conditions.splice(i, 1); renderConditions(); } }))));
  }

  /* ---------------------------------------------------------------- D16 columns + persistence */

  function showColError(error) {
    colError.textContent = error ? error.message : '';
    colError.dataset.rule = error?.rule ?? error?.detail?.rule ?? '';
    for (const li of colList.children) li.dataset.invalid = String(Boolean(error && li.dataset.name === (error.column ?? error.detail?.column)));
  }

  function saveConfig({ toWorkspace = true } = {}) {
    state.config = { ...state.config, expression: expr.value.trim() };
    try { storage?.setItem?.(SCREENER_CONFIG_KEY, JSON.stringify(state.config)); } catch { /* storage full/blocked: workspace copy still holds it */ }
    if (toWorkspace) app.persist?.();
  }

  /** Replace the whole config (validated first; an invalid one is refused, never half-applied). */
  function applyConfig(raw, { save = true } = {}) {
    let cfg;
    try {
      cfg = normalizeConfig(raw);
    } catch (error) {
      state.configError = error;
      showColError(error);
      return { ok: false, error: { rule: error.rule, message: error.message, column: error.column } };
    }
    state.config = cfg;
    state.configError = null;
    expr.value = cfg.expression;
    showColError(null);
    renderColumns();
    if (save) saveConfig();
    return { ok: true, config: getConfig() };
  }

  function getConfig() {
    return JSON.parse(JSON.stringify({ ...state.config, expression: expr.value.trim() }));
  }

  function onAddColumn() {
    try {
      const cfg = addColumn(getConfig(), { name: colName.value.trim(), label: colLabel.value.trim() || null, expr: colExpr.value, type: colType.value, decimals: colDecimals.value === '' ? 2 : Number(colDecimals.value) });
      state.config = cfg;
      showColError(null);
      colName.value = '';
      colLabel.value = '';
      colExpr.value = '';
      renderColumns();
      saveConfig();
      return { ok: true };
    } catch (error) {
      if (!(error instanceof ColumnError)) throw error;
      showColError(error);
      return { ok: false, error };
    }
  }

  function onRemoveColumn(name, cascade = false) {
    try {
      const { config, effects } = removeColumn(getConfig(), name, { cascade });
      state.config = config;
      expr.value = config.expression;
      renderColumns();
      saveConfig();
      colError.textContent = effects.includes('expression-cleared') ? `ستون «${name}» حذف شد و عبارت غربال که به آن ارجاع داشت پاک شد.` : '';
      colError.dataset.rule = effects.join(' ');
      return { ok: true, effects };
    } catch (error) {
      if (!(error instanceof ColumnError)) throw error;
      showColError(error);
      if (error.rule === 'COLUMN_REFERENCED') {
        colError.appendChild(h(doc, 'button', { type: 'button', class: 'button ghost', id: 'screener-col-cascade', dataset: { name }, text: 'حذف و پاک‌کردن عبارت', onclick: () => onRemoveColumn(name, true) }));
      }
      return { ok: false, error };
    }
  }

  function setSort(by, descending) {
    state.config = { ...state.config, sort: { by, descending } };
    saveConfig();
  }

  function renderColumns() {
    clear(colList);
    const refs = columnRefs(expr.value, state.config.columns);
    for (const c of state.config.columns) {
      colList.appendChild(h(doc, 'li', { dataset: { name: c.name, type: c.type, referenced: String(refs.includes(c.name)) } },
        h(doc, 'code', { class: 'mono', dir: 'ltr', text: c.name }), ` ${c.label ?? ''} = `, h(doc, 'code', { class: 'mono', dir: 'ltr', text: c.expr }),
        ` (${TYPE_FA[c.type]}${c.type === 'number' || c.type === 'percent' ? `، ${faNumber(c.decimals, 0)} رقم اعشار` : ''})`,
        h(doc, 'button', { type: 'button', class: 'icon-btn screener-col-remove', 'aria-label': `حذف ستون ${c.name}`, text: '✕', onclick: () => onRemoveColumn(c.name) })));
    }
    clear(sortBy);
    const opts = [['', 'بدون مرتب‌سازی'], ['close', 'آخرین قیمت'], ['change_pct', 'درصد تغییر'], ['symbol', 'نماد'], ...state.config.columns.map((c) => [c.name, c.label || c.name])];
    for (const [v, t] of opts) sortBy.appendChild(h(doc, 'option', { value: v, text: t, selected: (state.config.sort.by ?? '') === v }));
    sortBy.value = state.config.sort.by ?? '';
    sortDir.value = state.config.sort.descending ? 'desc' : 'asc';
    if (!tbody.firstChild) renderHead();
  }

  function renderHead(cols = state.config.columns) {
    clear(theadRow);
    theadRow.append(h(doc, 'th', { text: 'نماد' }), h(doc, 'th', { text: 'آخرین' }), h(doc, 'th', { text: 'مقادیر' }));
    for (const c of cols) {
      theadRow.appendChild(h(doc, 'th', { class: 'screener-col-head', dataset: { col: c.name }, title: c.expr, tabindex: '0', 'aria-sort': state.config.sort.by === c.name ? (state.config.sort.descending ? 'descending' : 'ascending') : 'none',
        text: c.label || c.name, onclick: () => { setSort(c.name, state.config.sort.by === c.name ? !state.config.sort.descending : true); renderColumns(); run(); } }));
    }
    theadRow.appendChild(h(doc, 'th', { text: 'نتیجه' }));
  }

  /** Initial config: the workspace's screener section when the app holds one, else this panel's local key. */
  function restore() {
    const fromWorkspace = app.getScreenerConfig?.();
    let local = null;
    try { local = JSON.parse(storage?.getItem?.(SCREENER_CONFIG_KEY) ?? 'null'); } catch { local = null; }
    const r = applyConfig(fromWorkspace ?? local, { save: false });
    if (!r.ok) {
      const error = state.configError;
      applyConfig(null, { save: false });
      state.configError = error;
      showColError(error); // an unreadable saved config is reported, never half-applied
    }
  }

  /** Which path runs: server screener, server indicators, or local chart-core. Cached per mount. */
  async function probe() {
    if (state.features && !state.probeFailed) return state.features;
    try {
      state.features = detectFeatures(await client.routes());
      state.probeFailed = false;
    } catch (error) {
      // Not cached as final: a slow/unreachable server on the first probe must not hide
      // the server path for the rest of the session; the next show/run probes again.
      state.features = { screener: false, indicatorCompute: false, error: error?.code ?? 'ERROR' };
      state.probeFailed = true;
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
    const cfg = state.config;
    const payload = { expression, limit: 200 };
    if (cfg.columns.length) payload.columns = requestColumns(cfg);
    if (cfg.sort.by) { payload.sort_by = cfg.sort.by; payload.descending = cfg.sort.descending; }
    const r = await client.screener(payload);
    state.server = r;
    return (r.rows ?? []).map((row) => ({
      symbol: row.symbol ?? row.instrument_id, name: row.name, instrumentId: row.instrument_id, pass: true, close: row.close ?? null,
      changePct: row.change_pct ?? null, values: Object.values(row.evidence ?? {}), evidence: row.evidence ?? {}, columns: row.columns ?? null, source: 'server',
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
    try {
      normalizeConfig(getConfig()); // client-side check (same rules as the server) before any request
    } catch (error) {
      showColError(error);
      clear(status);
      status.appendChild(refusalBox(doc, { kind: 'refusal', code: error.code, message: error.message, detail: { rule: error.rule, column: error.column } }, 'ستون‌ها در مرورگر بررسی و رد شدند؛ درخواستی ارسال نشد.'));
      status.dataset.side = 'client';
      return [];
    }
    status.dataset.side = '';
    if (serverExpr) saveConfig();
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
          clear(notesEl);
          status.textContent = '';
          pathNote.textContent = '';
          status.dataset.side = 'server';
          if (error?.detail?.column || error?.detail?.rule) showColError({ message: error.message, rule: error.detail.rule, column: error.detail.column });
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
    const shownCols = state.indicatorPath?.kind === 'server' ? (state.server?.columns ?? []) : [];
    renderHead(shownCols);
    clear(tbody);
    clear(notesEl);
    for (const r of results) {
      tbody.appendChild(h(doc, 'tr', { class: `screener-row ${r.pass ? 'pass' : 'fail'}`, dataset: { symbol: r.symbol, pass: String(r.pass) }, tabindex: '0', onclick: () => app.chooseSymbol(r.symbol) },
        h(doc, 'td', { text: r.symbol, title: r.name ?? '' }),
        h(doc, 'td', { class: 'mono', text: faNumber(r.close) }),
        h(doc, 'td', { class: 'mono', text: r.error ? r.error : (r.evidence ? Object.entries(r.evidence).map(([k, v]) => `${k}=${faNumber(v)}`).join(' · ') : r.values.map((v) => faNumber(v)).join(' · ')) + (Number.isFinite(r.changePct) ? ` (${faPercent(r.changePct)})` : '') }),
        shownCols.map((c) => {
          const cell = r.columns?.[c.name];
          const isNull = !cell || cell.value === null || cell.value === undefined;
          return h(doc, 'td', { class: `mono screener-cell${isNull ? ' null' : ''}`, dataset: { col: c.name, null: String(isNull), value: isNull ? '' : String(cell.value) }, title: isNull ? (cell?.reason ?? 'بدون مقدار') : c.expr, 'aria-label': isNull ? `بدون مقدار: ${cell?.reason ?? ''}` : null, text: displayFa(cell) });
        }),
        h(doc, 'td', { text: r.pass ? '✓ منطبق' : '—' })));
    }
    if (state.indicatorPath?.kind === 'server') {
      for (const ne of state.server?.not_evaluable ?? []) notesEl.appendChild(h(doc, 'li', { class: 'screener-not-evaluable', dataset: { symbol: ne.symbol ?? ne.instrument_id } }, `${ne.symbol ?? ne.instrument_id}: ${ne.reason}`));
    } else if (state.config.columns.length) {
      notesEl.appendChild(h(doc, 'li', { class: 'screener-columns-skipped', text: 'ستون‌های سفارشی فقط در غربال سمت سرور محاسبه می‌شوند؛ این نتیجه از مسیر محلی است و ستون‌ها نمایش داده نشده‌اند.' }));
    }
    status.textContent = state.indicatorPath?.kind === 'server'
      ? `${faNumber(state.server?.matched ?? results.length, 0)} از ${faNumber(state.server?.universe ?? results.length, 0)} نماد منطبق‌اند (سرور).`
      : `${faNumber(results.filter((r) => r.pass).length, 0)} از ${faNumber(results.length, 0)} نماد منطبق‌اند.`;
    state.running = false;
    runBtn.disabled = false;
    return results;
  }

  // Update the referenced flags in place: re-rendering the list here would replace the ✕ button
  // the user is pressing (the blur that fires 'change' lands between mousedown and click).
  const markRefs = () => {
    const refs = columnRefs(expr.value, state.config.columns);
    for (const li of colList.children) li.dataset.referenced = String(refs.includes(li.dataset.name));
  };
  expr.addEventListener('input', markRefs);
  expr.addEventListener('change', () => { markRefs(); saveConfig(); });
  renderConditions();
  restore();
  const controller = {
    state, run, probe, getConfig, applyConfig,
    // The dock calls onShow when the tab opens: learn the server's routes then, so the
    // filter field (server-only) is usable before the first run.
    onShow: () => { probe().catch(() => {}); },
    addColumn: (c) => { colName.value = c.name ?? ''; colLabel.value = c.label ?? ''; colExpr.value = c.expr ?? ''; colType.value = c.type ?? 'number'; colDecimals.value = String(c.decimals ?? 2); return onAddColumn(); },
    removeColumn: onRemoveColumn,
  };
  // Public api (D13 workspace export/import carries this): app.getScreenerConfig / app.setScreenerConfig.
  app.registerScreenerConfig?.({ get: getConfig, set: (cfg) => applyConfig(cfg, { save: true }) });
  return controller;
}
