/**
 * «بک‌تست» — wired to whatever backtest surface the API actually publishes,
 * discovered from the server's OpenAPI document (no 404 probes):
 *
 *  - `/v1/backtest` + `/v1/walkforward` (+ `/v1/strategies` catalog), Agent 4's
 *    deterministic quant engine (services/quant). Mutating → `X-API-Key` with the
 *    `author` role (set in «تنظیمات», sessionStorage only). Runs on the active
 *    chart's bars (or the server's seeded synthetic series) and shows metrics, an
 *    equity curve and the trade list. Results are SYNTHETIC_OR_PAPER, never
 *    verified/live — the label comes from the server and is never upgraded here.
 *  - the AI strategy designer's backtest hook status (`/v1/ai/research/hook`);
 *  - fallback when /v1 has no backtest: the legacy research surface
 *    `POST /api/v10/strategylab/backtest` (upstream engine on its OWN seeded
 *    synthetic series, not on the chart's bars), labelled research-only.
 */

import { detectFeatures, isAuthRefusal } from './api-client.js';
import { clear, faNumber, faPercent, h, refusalBox } from './panel-dom.js';

export const LAB_TIMEFRAMES = Object.freeze(['1D', '1h', '15m', '5m', '1m']);
export const TRUST_LABEL = 'SYNTHETIC_OR_PAPER';
export const SERVER_SERIES_BARS_ESTIMATE = 400;
const DEFAULT_RSL = 'INPUT fast = 20\nINPUT slow = 50\nENTRY crossover(ema(close, fast), ema(close, slow))\nEXIT crossunder(ema(close, fast), ema(close, slow))\n';

/** Which backtest surfaces exist, from a set of published paths. Pure. */
export function backtestAvailability(routes) {
  const has = (p) => routes?.has?.(p) ?? false;
  return {
    v1: [...(routes ?? [])].some((p) => p.startsWith('/v1/') && /backtest/.test(p) && !p.startsWith('/v1/ai/')),
    walkforward: has('/v1/walkforward'),
    strategies: has('/v1/strategies'),
    designerHook: has('/v1/ai/strategy/candidates/{cid}/backtest'),
    strategyLab: has('/api/v10/strategylab/backtest'),
    envelope: has('/api/v10/chart/backtest/envelope'),
  };
}

/** Never let a result read as verified/live: anything but USER_IMPORTED shows as SYNTHETIC_OR_PAPER. Pure. */
export function displayTrust(trust) {
  return trust === 'USER_IMPORTED' ? 'USER_IMPORTED' : TRUST_LABEL;
}

/** Coerce a form value to a template param per its catalog spec. Pure. */
export function coerceParam(spec, raw) {
  if (spec?.type === 'enum') return spec.values?.includes(raw) ? raw : spec.default;
  const n = Number(raw);
  if (!Number.isFinite(n)) return spec?.default;
  const v = spec?.type === 'int' ? Math.round(n) : n;
  return Math.min(spec?.max ?? v, Math.max(spec?.min ?? v, v));
}

/**
 * A small default walk-forward grid: for each numeric param {default·0.5, default, default·1.5}
 * clamped to its bounds (de-duplicated). Shown and editable in the panel before a run. Pure.
 */
export function defaultGrid(paramsSpec) {
  const grid = {};
  for (const [name, spec] of Object.entries(paramsSpec ?? {})) {
    if (spec.type !== 'int' && spec.type !== 'float') continue;
    const vals = [0.5, 1, 1.5].map((f) => coerceParam(spec, spec.default * f));
    grid[name] = [...new Set(vals)];
  }
  return grid;
}

/** Walk-forward window sizes that fit `n` bars (server bounds: train ≥ 30, test ≥ 10). Pure. */
export function walkForwardWindows(n, { splits = 3, warmup = 50 } = {}) {
  const w = Math.max(0, Math.min(warmup, Math.floor(n * 0.2)));
  const avail = n - w;
  const train = Math.max(30, Math.floor(avail * 0.4));
  const test = Math.max(10, Math.floor((avail - train) / splits) - 1);
  return { n_splits: splits, train_bars: train, test_bars: test, warmup_bars: w, fits: train + splits * test + w <= n };
}

/** Request body for POST /v1/backtest. Pure. */
export function buildBacktestRequest({ template, params = {}, rsl = null, costs = 'tse', bars = null, source = null }) {
  const body = {
    strategy: rsl !== null ? { rsl } : { template, params },
    config: { costs: { preset: costs } },
    input_trust: TRUST_LABEL,
  };
  if (bars) body.bars = bars;
  else body.source = source;
  return body;
}

/** Equity points [{time, equity}] → canvas polyline coordinates. Pure. */
export function equityPath(points, width, height, pad = 4) {
  const ys = points.map((p) => p.equity).filter(Number.isFinite);
  if (points.length < 2 || !ys.length) return [];
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const span = hi - lo || 1;
  return points.map((p, i) => [pad + (i / (points.length - 1)) * (width - 2 * pad), pad + (1 - (p.equity - lo) / span) * (height - 2 * pad)]);
}

const METRIC_ROWS = Object.freeze([
  ['total_return', 'بازده کل', 'pct'],
  ['cagr', 'بازده سالانه (CAGR)', 'pct'],
  ['max_drawdown', 'بیشینه افت', 'pct'],
  ['sharpe', 'شارپ', 'num'],
  ['sortino', 'سورتینو', 'num'],
  ['profit_factor', 'ضریب سود', 'num'],
  ['win_rate', 'نرخ برد', 'pct'],
  ['trades', 'تعداد معاملات', 'int'],
  ['exposure', 'حضور در بازار', 'pct'],
  ['fees_and_costs', 'کارمزد و هزینه', 'num'],
  ['benchmark_buy_and_hold_return', 'خرید و نگهداری (مبنا)', 'pct'],
]);

function fmt(kind, v) {
  if (kind === 'pct') return Number.isFinite(v) ? faPercent(v * 100) : '—';
  if (kind === 'int') return faNumber(v, 0);
  return faNumber(v);
}

export function mountBacktestPanel({ root, doc, app, client, dock }) {
  const state = { availability: null, features: null, catalog: null, result: null, walkforward: null, error: null, probed: false, equity: [] };
  const availEl = h(doc, 'div', { id: 'backtest-availability' });
  const authNote = h(doc, 'p', { class: 'w2-hint', id: 'backtest-auth-note' });

  // ---- /v1 form
  const template = h(doc, 'select', { id: 'bt-template', 'aria-label': 'قالب استراتژی' });
  const paramsEl = h(doc, 'div', { class: 'w2-row', id: 'bt-params' });
  const costs = h(doc, 'select', { id: 'bt-costs', 'aria-label': 'مدل هزینه' });
  const dataSel = h(doc, 'select', { id: 'bt-data', 'aria-label': 'داده ورودی' },
    h(doc, 'option', { value: 'chart', text: 'کندل‌های نمودار فعال' }),
    h(doc, 'option', { value: 'server', text: 'سری ساختگی سرور (۲ سال)' }));
  dataSel.value = 'chart';
  const grid = h(doc, 'input', { id: 'bt-grid', type: 'text', dir: 'ltr', class: 'mono', 'aria-label': 'شبکه پارامتر واک‌فوروارد (JSON)' });
  const runV1 = h(doc, 'button', { type: 'button', class: 'button primary', id: 'bt-run-backtest', text: 'اجرای بک‌تست', onclick: () => runBacktest() });
  const runWf = h(doc, 'button', { type: 'button', class: 'button', id: 'bt-run-walkforward', text: 'اجرای واک‌فوروارد', onclick: () => runWalkForward() });
  const v1Section = h(doc, 'div', { class: 'bt-v1', id: 'backtest-v1', hidden: true },
    h(doc, 'div', { class: 'w2-row' }, template, costs, dataSel),
    paramsEl,
    h(doc, 'label', { class: 'w2-field' }, 'شبکه واک‌فوروارد ', grid),
    h(doc, 'div', { class: 'w2-row' }, runV1, runWf),
    authNote);

  // ---- RSL (shared: /v1 «rsl» strategy, and the legacy lab)
  const rsl = h(doc, 'textarea', { id: 'backtest-rsl', class: 'mono', rows: '5', dir: 'ltr', spellcheck: 'false', 'aria-label': 'برنامه RSL-1 برای بک‌تست', value: DEFAULT_RSL });
  const useCand = h(doc, 'button', { type: 'button', class: 'button ghost', id: 'backtest-use-candidate', text: 'برداشتن RSL از طراح استراتژی', onclick: () => {
    const src = dock?.controllers?.strategy?.state?.candidate?.rsl;
    if (src) rsl.value = src;
  } });

  // ---- legacy lab form
  const tf = h(doc, 'select', { id: 'backtest-timeframe', 'aria-label': 'تایم‌فریم' }, LAB_TIMEFRAMES.map((t) => h(doc, 'option', { value: t, text: t })));
  const count = h(doc, 'input', { id: 'backtest-count', type: 'number', min: '50', max: '1000', value: '300', 'aria-label': 'تعداد کندل' });
  const runBtn = h(doc, 'button', { type: 'button', class: 'button', id: 'backtest-run', text: 'اجرای بک‌تست پژوهشی (آزمایشگاه قدیمی)', disabled: true, onclick: () => run() });
  const labSection = h(doc, 'div', { class: 'bt-lab', id: 'backtest-lab' },
    h(doc, 'div', { class: 'w2-row' }, tf, count),
    h(doc, 'div', { class: 'w2-row' }, runBtn));

  const out = h(doc, 'div', { id: 'backtest-result', 'aria-live': 'polite' });

  root.appendChild(h(doc, 'div', { class: 'backtest-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'بک‌تست' }),
    availEl,
    v1Section,
    rsl,
    h(doc, 'div', { class: 'w2-row' }, useCand),
    labSection,
    out));

  template.addEventListener('change', () => renderParams());

  /** The RSL box is shown when something can run it: the /v1 «rsl» strategy or the legacy lab. */
  function syncRsl() {
    const v1Ready = !v1Section.hidden;
    rsl.hidden = v1Ready && template.value !== '__rsl__' && !state.availability?.strategyLab;
  }

  function templateSpec() {
    return state.catalog?.templates?.[template.value] ?? null;
  }

  function renderParams() {
    clear(paramsEl);
    const spec = templateSpec();
    const isRsl = template.value === '__rsl__';
    syncRsl();
    runWf.disabled = isRsl || !state.features?.walkforward || !Object.keys(defaultGrid(spec?.params)).length;
    if (!spec) { grid.value = ''; return; }
    for (const [name, p] of Object.entries(spec.params ?? {})) {
      const input = p.type === 'enum'
        ? h(doc, 'select', { id: `bt-param-${name}`, 'aria-label': name }, p.values.map((v) => h(doc, 'option', { value: v, text: v, selected: v === p.default })))
        : h(doc, 'input', { id: `bt-param-${name}`, type: 'number', step: p.type === 'int' ? '1' : 'any', min: String(p.min ?? ''), max: String(p.max ?? ''), value: String(p.default), 'aria-label': name });
      paramsEl.appendChild(h(doc, 'label', { class: 'w2-field' }, `${name} `, input));
    }
    grid.value = JSON.stringify(defaultGrid(spec.params));
  }

  function readParams() {
    const spec = templateSpec();
    const params = {};
    for (const [name, p] of Object.entries(spec?.params ?? {})) {
      const el = doc.getElementById(`bt-param-${name}`);
      params[name] = coerceParam(p, el?.value);
    }
    return params;
  }

  function activeChart() {
    const st = app.getState();
    return st.charts.find((c) => c.id === st.activeChartId) ?? st.charts[0];
  }

  function inputData() {
    const chart = activeChart();
    if (dataSel.value === 'chart') {
      const bars = (app.visibleBars?.(chart?.id) ?? []).map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: Number.isFinite(b.volume) ? b.volume : 0 }));
      return { bars, source: null, label: `${chart?.symbol ?? ''} · ${chart?.timeframe ?? ''} · ${faNumber(bars.length, 0)} کندل نمودار` };
    }
    const to = new Date(Date.UTC(2026, 11, 1));
    const from = new Date(to.getTime() - 730 * 86400000);
    const known = dock?.adapter?.instruments;
    if (Array.isArray(known) && !known.some((i) => i.id === chart?.symbol || i.apiId === chart?.symbol)) {
      // A local demo symbol: the server cannot generate its series. Say so instead of sending a request that can only 404.
      throw Object.assign(new Error(`نماد ${chart?.symbol} در فهرست نمادهای API نیست؛ «کندل‌های نمودار فعال» را انتخاب کنید یا نماد API باز کنید.`), { kind: 'refusal', code: 'NOT_AN_API_INSTRUMENT' });
    }
    const instrument = dock?.adapter?.apiIdFor?.(chart?.symbol) ?? chart?.symbol;
    return { bars: null, source: { instrument, timeframe: '1D', from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10), seed: 7 }, label: `${instrument} · سری ساختگی سرور` };
  }

  function renderAuthNote() {
    authNote.textContent = client.hasApiKey?.()
      ? 'کلید API برای مسیرهای محافظت‌شده تنظیم است.'
      : 'بک‌تست و واک‌فوروارد به کلید API با نقش author نیاز دارند؛ آن را در «تنظیمات» وارد کنید (فقط در همین نشست نگه داشته می‌شود).';
    authNote.dataset.key = String(Boolean(client.hasApiKey?.()));
  }

  async function probe() {
    clear(availEl);
    let routes;
    try {
      routes = await client.routes();
    } catch (error) {
      state.availability = null;
      availEl.appendChild(refusalBox(doc, error, 'فهرست مسیرهای API دریافت نشد؛ بک‌تست در دسترس نیست.'));
      return null;
    }
    const a = backtestAvailability(routes);
    state.availability = a;
    state.features = detectFeatures(routes);
    if (state.features.strategies) {
      try { state.catalog = await client.strategies(); } catch (error) { state.catalog = null; state.catalogError = error; }
    }
    const hook = { connected: false, name: 'not_connected', reason: '' };
    if (a.designerHook) {
      try {
        const info = (await client.ai.researchHook())?.hook ?? {};
        hook.name = String(info.hook ?? 'unknown');
        hook.reason = String(info.reason ?? '');
        hook.connected = hook.name !== 'not_connected' && hook.name !== 'unknown';
      } catch (error) {
        hook.reason = error?.reason ?? error?.code ?? '';
      }
    }
    state.hook = hook;
    const v1Ready = state.features.backtest && Boolean(state.catalog?.templates);
    availEl.appendChild(h(doc, 'ul', { class: 'w2-list backtest-avail' },
      h(doc, 'li', { dataset: { surface: 'v1', available: String(a.v1) }, text: a.v1
        ? `بک‌تست /v1: موجود (موتور قطعی services.quant${state.features.walkforward ? ' + واک‌فوروارد' : ''}) — نتیجه ${TRUST_LABEL}`
        : 'مسیر بک‌تست در /v1: وجود ندارد — Owner-gated / هنوز در دسترس نیست' }),
      h(doc, 'li', { dataset: { surface: 'designer', available: String(hook.connected), hook: hook.name }, text: hook.connected
        ? `اتصال بک‌تست طراح استراتژی: ${hook.name} — نتیجه به‌صورت پاکت شواهد به کاندید پیوست می‌شود`
        : `اتصال بک‌تست طراح استراتژی (پاکت شواهد برای تأیید): وصل نیست (${hook.name}${hook.reason ? ` — ${hook.reason}` : ''}) — تأیید کاندید ممکن نیست` }),
      h(doc, 'li', { dataset: { surface: 'strategylab', available: String(a.strategyLab) }, text: `آزمایشگاه پژوهشی قدیمی /api/v10/strategylab/backtest: ${a.strategyLab ? 'موجود (موتور قطعی بالادست روی سری ساختگی خودش)' : 'وجود ندارد'}` })));

    v1Section.hidden = !v1Ready;
    if (v1Ready) {
      clear(template);
      for (const [id, t] of Object.entries(state.catalog.templates)) template.appendChild(h(doc, 'option', { value: id, text: `${t.nameFa ?? id} (${id})` }));
      template.appendChild(h(doc, 'option', { value: '__rsl__', text: 'برنامه RSL-1 (متن پایین)' }));
      template.value = Object.keys(state.catalog.templates)[0] ?? '__rsl__';
      clear(costs);
      const presets = Object.keys(state.catalog.cost_presets ?? { none: {} });
      for (const id of presets) costs.appendChild(h(doc, 'option', { value: id, text: id === 'tse' ? 'tse (کارمزد بورس — PROVISIONAL)' : id, selected: id === 'tse' }));
      costs.value = presets.includes('tse') ? 'tse' : presets[0];
      renderParams();
      renderAuthNote();
    } else if (state.features.backtest) {
      availEl.appendChild(refusalBox(doc, state.catalogError ?? { kind: 'refusal', code: 'CATALOG_MISSING' }, 'کاتالوگ /v1/strategies دریافت نشد.'));
    }
    labSection.hidden = !a.strategyLab;
    runBtn.disabled = !a.strategyLab;
    syncRsl();
    return a;
  }

  function trustBanner(trust, note) {
    const shown = displayTrust(trust);
    return h(doc, 'p', { class: 'ai-trust synthetic', id: 'backtest-trust', dataset: { trust: shown }, text: `${shown} — ${note}` });
  }

  function drawEquity(canvas, points) {
    const ctx = canvas.getContext?.('2d');
    const coords = equityPath(points, Number(canvas.width), Number(canvas.height));
    canvas.dataset.points = String(coords.length);
    if (!ctx || coords.length < 2) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const up = points[points.length - 1].equity >= points[0].equity;
    ctx.strokeStyle = up ? '#26a69a' : '#ef5350';
    ctx.lineWidth = 2;
    ctx.beginPath();
    coords.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }

  function fail(error) {
    state.error = error;
    clear(out);
    out.appendChild(refusalBox(doc, error, isAuthRefusal(error) ? 'کلید API با نقش author را در «تنظیمات» وارد کنید.' : ''));
  }

  async function runBacktest() {
    if (!state.features?.backtest) return null;
    clear(out);
    runV1.disabled = true;
    out.appendChild(h(doc, 'p', { class: 'w2-status', text: 'در حال اجرای بک‌تست…' }));
    try {
      const data = inputData();
      const isRsl = template.value === '__rsl__';
      const body = buildBacktestRequest({ template: isRsl ? null : template.value, params: isRsl ? {} : readParams(), rsl: isRsl ? rsl.value : null, costs: costs.value, bars: data.bars, source: data.source });
      const r = await client.backtest(body);
      state.result = r;
      state.error = null;
      renderBacktest(r, data.label);
    } catch (error) {
      fail(error);
    } finally {
      runV1.disabled = false;
    }
    return state.result;
  }

  function renderBacktest(r, inputLabel) {
    clear(out);
    const m = r.metrics ?? {};
    const canvas = h(doc, 'canvas', { id: 'bt-equity', width: '560', height: '140', role: 'img', 'aria-label': 'منحنی سرمایه' });
    state.equity = r.equity ?? [];
    const tbody = h(doc, 'tbody', {});
    for (const t of (r.trades ?? []).slice(0, 200)) {
      tbody.appendChild(h(doc, 'tr', { class: `bt-trade ${t.net_pnl >= 0 ? 'win' : 'loss'}` },
        h(doc, 'td', { text: t.side === 'LONG' ? 'خرید' : t.side }),
        h(doc, 'td', { class: 'mono', text: faNumber(t.entry_price) }),
        h(doc, 'td', { class: 'mono', text: faNumber(t.exit_price) }),
        h(doc, 'td', { class: 'mono', text: faPercent(t.return_pct) }),
        h(doc, 'td', { class: 'mono', text: faNumber(t.holding_bars, 0) }),
        h(doc, 'td', { text: t.exit_reason ?? '' })));
    }
    out.append(
      trustBanner(r.trust, `داده ساختگی/کاغذی؛ نتیجه پژوهشی است، نه عملکرد واقعی. ورودی: ${inputLabel}`),
      h(doc, 'dl', { class: 'ai-meta', id: 'backtest-metrics', dataset: { runId: r.run_id ?? '' } },
        h(doc, 'dt', { text: 'موتور' }), h(doc, 'dd', { class: 'mono', text: `${r.engine_version ?? ''} · ${faNumber(r.bars, 0)} کندل` }),
        h(doc, 'dt', { text: 'استراتژی' }), h(doc, 'dd', { class: 'mono', text: `${r.strategy?.name ?? r.strategy?.kind ?? ''} ${JSON.stringify(r.strategy?.params ?? {})}` }),
        h(doc, 'dt', { text: 'هزینه' }), h(doc, 'dd', { text: `${r.costs?.preset ?? ''}${r.costs?.source?.status ? ` (${r.costs.source.status})` : ''}` }),
        METRIC_ROWS.flatMap(([k, label, kind]) => (k in m ? [h(doc, 'dt', { text: label }), h(doc, 'dd', { dataset: { metric: k }, text: fmt(kind, m[k]) })] : [])),
        h(doc, 'dt', { text: 'digest' }), h(doc, 'dd', { class: 'mono', text: String(r.result_digest ?? '').slice(0, 16) })),
      h(doc, 'h3', { class: 'ai-section-title', text: 'منحنی سرمایه' }),
      canvas,
      h(doc, 'h3', { class: 'ai-section-title', text: `معاملات (${faNumber((r.trades ?? []).length, 0)})` }),
      h(doc, 'table', { class: 'w2-table', id: 'bt-trades' },
        h(doc, 'thead', {}, h(doc, 'tr', {}, ['جهت', 'ورود', 'خروج', 'بازده', 'کندل', 'دلیل خروج'].map((t) => h(doc, 'th', { text: t })))),
        tbody),
      h(doc, 'h3', { class: 'ai-section-title', text: 'محدودیت‌ها (از موتور)' }),
      h(doc, 'ul', { class: 'w2-list', id: 'backtest-limitations' }, (r.limitations ?? []).map((l) => h(doc, 'li', { text: l }))),
      h(doc, 'p', { class: 'w2-hint', text: 'مبنای هیچ تصمیم واقعی نیست. کارمزدهای TSE موقت (PROVISIONAL) هستند.' }));
    drawEquity(canvas, state.equity);
  }

  async function runWalkForward() {
    if (!state.features?.walkforward || template.value === '__rsl__') return null;
    clear(out);
    runWf.disabled = true;
    out.appendChild(h(doc, 'p', { class: 'w2-status', text: 'در حال اجرای واک‌فوروارد…' }));
    try {
      let g;
      try { g = JSON.parse(grid.value || '{}'); } catch { throw Object.assign(new Error('شبکه پارامتر باید JSON معتبر باشد'), { kind: 'refusal', code: 'INVALID_GRID' }); }
      const data = inputData();
      // Server series: 2 calendar years of TSE sessions ≈ 470 bars (fewer with holidays); size
      // the windows for 400 so the folds fit — the first live run with 480 was refused.
      const n = data.bars ? data.bars.length : SERVER_SERIES_BARS_ESTIMATE;
      const win = walkForwardWindows(n);
      const body = { template: template.value, grid: g, config: { costs: { preset: costs.value } }, mode: 'rolling', objective: 'sharpe', n_splits: win.n_splits, train_bars: win.train_bars, test_bars: win.test_bars, warmup_bars: win.warmup_bars };
      if (data.bars) body.bars = data.bars; else body.source = data.source;
      const r = await client.walkforward(body);
      state.walkforward = r;
      state.error = null;
      renderWalkForward(r, data.label);
    } catch (error) {
      fail(error);
    } finally {
      runWf.disabled = false;
    }
    return state.walkforward;
  }

  const wfeText = (v) => (v === null || v === undefined ? 'تعریف‌نشده (IS ≤ ۰)' : faNumber(v));

  function renderWalkForward(r, inputLabel) {
    clear(out);
    const s = r.summary ?? {};
    const tbody = h(doc, 'tbody', {});
    const timing = Object.fromEntries((r.timing?.per_fold ?? []).map((t) => [t.fold, t]));
    for (const f of r.folds ?? []) {
      tbody.appendChild(h(doc, 'tr', { class: 'wf-fold', dataset: { fold: String(f.fold) } },
        h(doc, 'td', { text: faNumber(f.fold + 1, 0) }),
        h(doc, 'td', { class: 'mono', text: JSON.stringify(f.selected_params ?? {}) }),
        h(doc, 'td', { class: 'mono', text: faPercent((f.is_metrics?.total_return ?? NaN) * 100) }),
        h(doc, 'td', { class: 'mono', text: faPercent((f.oos_metrics?.total_return ?? NaN) * 100) }),
        h(doc, 'td', { class: 'mono', text: faNumber(f.oos_metrics?.sharpe) }),
        h(doc, 'td', { class: 'mono', dataset: { metric: 'wfe' }, text: wfeText(f.wfe) }),
        h(doc, 'td', { class: 'mono', text: f.oos_execution ? `${faNumber(f.oos_execution.trades, 0)} · ${faNumber(f.oos_execution.fees_and_costs, 0)}` : '—' }),
        h(doc, 'td', { class: 'mono', text: timing[f.fold] ? `${faNumber(timing[f.fold].is_selection_ms, 0)}/${faNumber(timing[f.fold].oos_eval_ms, 0)}` : '—' }),
        h(doc, 'td', { class: 'mono', dataset: { metric: 'oos_eval_count' }, text: faNumber(f.oos_eval_count, 0) })));
    }
    const rob = r.robustness;
    const a = r.assumptions;
    out.append(
      trustBanner(r.trust, `واک‌فوروارد ${r.mode ?? ''} روی ${inputLabel}؛ فقط نتایج خارج از نمونه (OOS) معتبرند.`),
      h(doc, 'dl', { class: 'ai-meta', id: 'wf-summary', dataset: { runId: r.run_id ?? '' } },
        h(doc, 'dt', { text: 'تعداد بخش' }), h(doc, 'dd', { text: faNumber((r.folds ?? []).length, 0) }),
        h(doc, 'dt', { text: 'بازده زنجیره‌ای OOS' }), h(doc, 'dd', { dataset: { metric: 'oos_chained_return' }, text: faPercent((s.oos_chained_return ?? NaN) * 100) }),
        h(doc, 'dt', { text: 'بخش‌های OOS مثبت' }), h(doc, 'dd', { text: faNumber(s.oos_positive_folds, 0) }),
        h(doc, 'dt', { text: 'کارایی WFO (بازده هر کندل)' }), h(doc, 'dd', { text: faNumber(s.wfo_efficiency) }),
        h(doc, 'dt', { text: 'WFE سالانه (میانگین)' }), h(doc, 'dd', { dataset: { metric: 'wfe' }, text: wfeText(s.wfe) }),
        h(doc, 'dt', { text: 'WFE سالانه (تجمیعی)' }), h(doc, 'dd', { dataset: { metric: 'wfe_pooled' }, text: wfeText(s.wfe_pooled) }),
        h(doc, 'dt', { text: 'نقاط شبکه' }), h(doc, 'dd', { text: faNumber(r.grid_points, 0) }),
        r.result_digest ? [h(doc, 'dt', { text: 'digest (تکرارپذیر)' }), h(doc, 'dd', { class: 'mono', id: 'wf-digest', text: String(r.result_digest).slice(0, 16) })] : null,
        r.seed !== undefined ? [h(doc, 'dt', { text: 'seed' }), h(doc, 'dd', { class: 'mono', text: String(r.seed) })] : null),
      h(doc, 'table', { class: 'w2-table', id: 'wf-folds' },
        h(doc, 'thead', {}, h(doc, 'tr', {}, ['بخش', 'پارامتر انتخابی', 'بازده IS', 'بازده OOS', 'شارپ OOS', 'WFE', 'معاملات · هزینه OOS', 'زمان IS/OOS (ms)', 'دفعات OOS'].map((t) => h(doc, 'th', { text: t })))),
        tbody),
      s.wfe_definition ? h(doc, 'p', { class: 'w2-hint', id: 'wf-wfe-def', text: `WFE = بازده سالانه‌شده OOS ÷ بازده سالانه‌شده IS؛ وقتی IS ≤ ۰ باشد «تعریف‌نشده» است. (${s.wfe_definition})` }) : null,
      s.multiple_testing_note ? h(doc, 'p', { class: 'w2-hint', id: 'wf-note', text: s.multiple_testing_note }) : null,
      a ? h(doc, 'div', { id: 'wf-assumptions' },
        h(doc, 'h3', { class: 'ai-section-title', text: 'فرض‌های هزینه، لغزش و نقدشوندگی' }),
        h(doc, 'ul', { class: 'w2-list' },
          h(doc, 'li', { dataset: { fee: a.fee_status ?? '' }, text: `کارمزد خرید ${faNumber(a.costs?.buy_commission_pct)}٪ · فروش ${faNumber(a.costs?.sell_commission_pct)}٪ — ${a.fee_status === 'PROVISIONAL' ? 'موقت (PROVISIONAL، سقف‌های قانونی نقل‌شده از کارگزاران)' : a.fee_status}` }),
          h(doc, 'li', { text: `اسپرد ${faNumber(a.slippage?.spread_pct)}٪ · لغزش ${faNumber(a.slippage?.slippage_pct)}٪` }),
          h(doc, 'li', { text: `سقف حجم ${faNumber((a.liquidity?.volume_cap_pct ?? NaN) * 100)}٪ کندل اجرا · دامنه نوسان: ${a.liquidity?.price_limits}` }),
          h(doc, 'li', { text: `اجرا: ${a.execution?.fill_policy} · تأخیر ${faNumber(a.execution?.latency_bars, 0)} کندل · تسویه: ${a.settlement}` }))) : null,
      rob ? h(doc, 'div', { id: 'wf-robustness' },
        h(doc, 'h3', { class: 'ai-section-title', text: 'استحکام (حساسیت پارامتر و مونت‌کارلو)' }),
        h(doc, 'p', { class: 'w2-hint', text: `پارامتر پایه ${JSON.stringify(rob.base_params)} · بازده زنجیره‌ای OOS پایه ${faPercent((rob.base_oos_chained_return ?? NaN) * 100)} · پایداری علامت ${rob.sign_stability === null || rob.sign_stability === undefined ? '—' : faPercent(rob.sign_stability * 100)}` }),
        h(doc, 'table', { class: 'w2-table', id: 'wf-robust-grid' },
          h(doc, 'thead', {}, h(doc, 'tr', {}, ['پارامتر', 'تغییر', 'مقدار', 'بازده OOS', 'اختلاف با پایه'].map((t) => h(doc, 'th', { text: t })))),
          h(doc, 'tbody', {}, (rob.grid ?? []).map((g) => h(doc, 'tr', { class: 'wf-robust-row', dataset: { skipped: String(Boolean(g.skipped)) } },
            h(doc, 'td', { text: g.param }), h(doc, 'td', { class: 'mono', text: `${g.pct > 0 ? '+' : ''}${faNumber(g.pct, 0)}٪` }),
            h(doc, 'td', { class: 'mono', text: String(g.value) }),
            h(doc, 'td', { class: 'mono', text: g.skipped ? 'نامعتبر' : faPercent(g.oos_chained_return * 100) }),
            h(doc, 'td', { class: 'mono', text: g.skipped ? '—' : faPercent(g.delta_vs_base * 100) }))))),
        h(doc, 'p', { class: 'w2-hint', id: 'wf-mc', text: rob.monte_carlo_oos_trades?.refused
          ? `مونت‌کارلو اجرا نشد: ${rob.monte_carlo_oos_trades.message}`
          : `مونت‌کارلو (${faNumber(rob.monte_carlo_oos_trades?.iterations, 0)} تکرار، seed ${rob.monte_carlo_oos_trades?.seed}) روی ${faNumber(rob.monte_carlo_oos_trades?.trades, 0)} معامله OOS: بازده صدک ۵/۵۰/۹۵ = ${[5, 50, 95].map((q) => faPercent((rob.monte_carlo_oos_trades?.total_return?.[q] ?? NaN) * 100)).join(' / ')} · احتمال زیان ${faPercent((rob.monte_carlo_oos_trades?.prob_loss ?? NaN) * 100)}` }),
        h(doc, 'p', { class: 'w2-hint', text: 'تشخیصی است: اجراهای تغییر‌یافته هرگز در انتخاب پارامتر استفاده نمی‌شوند.' })) : null);
  }

  /** Legacy research lab (used only when /v1 has no backtest, or on demand). */
  function symbolForLab() {
    const m = activeChart();
    return (dock?.adapter?.apiIdFor?.(m?.symbol) ?? m?.symbol ?? 'FOLD').split(':').pop().slice(0, 32);
  }

  async function run() {
    clear(out);
    runBtn.disabled = true;
    out.appendChild(h(doc, 'p', { class: 'w2-status', text: 'در حال اجرای بک‌تست…' }));
    try {
      const r = await client.strategyLabBacktest({ source: rsl.value, symbol: symbolForLab(), timeframe: tf.value, count: Number(count.value) || 300 });
      state.result = r;
      state.error = null;
      clear(out);
      const rep = r.report ?? {};
      out.append(
        trustBanner(r.data_trust_label, r.synthetic_note ?? ''),
        h(doc, 'dl', { class: 'ai-meta', id: 'backtest-metrics' },
          h(doc, 'dt', { text: 'موتور' }), h(doc, 'dd', { class: 'mono', text: `${r.engine_version} · مدل اجرا ${r.execution_model_version}` }),
          h(doc, 'dt', { text: 'نماد / کندل‌ها' }), h(doc, 'dd', { text: `${r.symbol} · ${r.timeframe} · ${faNumber(r.bars_used, 0)} کندل (سری ساختگی آزمایشگاه، نه کندل‌های نمودار)` }),
          h(doc, 'dt', { text: 'بازده کل' }), h(doc, 'dd', { text: `${faNumber(rep.total_return_pct)}٪` }),
          h(doc, 'dt', { text: 'بیشینه افت' }), h(doc, 'dd', { text: `${faNumber(rep.max_drawdown_pct)}٪` }),
          h(doc, 'dt', { text: 'شارپ' }), h(doc, 'dd', { text: faNumber(rep.sharpe) }),
          h(doc, 'dt', { text: 'معاملات' }), h(doc, 'dd', { text: faNumber(r.trades_count, 0) }),
          h(doc, 'dt', { text: 'digest' }), h(doc, 'dd', { class: 'mono', text: String(r.result_digest).slice(0, 16) })),
        h(doc, 'h3', { class: 'ai-section-title', text: 'محدودیت‌ها (از موتور)' }),
        h(doc, 'ul', { class: 'w2-list', id: 'backtest-limitations' }, (r.limitations ?? []).map((l) => h(doc, 'li', { text: l }))),
        h(doc, 'p', { class: 'w2-hint', text: 'این نتیجه به کاندید طراح پیوست نمی‌شود (اتصال وجود ندارد) و مبنای هیچ تصمیم واقعی نیست.' }));
    } catch (error) {
      fail(error);
    } finally {
      runBtn.disabled = !state.availability?.strategyLab;
    }
    return state.result;
  }

  return {
    state,
    probe,
    run,
    runBacktest,
    runWalkForward,
    onShow() { renderAuthNote(); if (!state.probed) { state.probed = true; probe(); } },
  };
}
