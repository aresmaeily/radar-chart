/**
 * «بک‌تست» — wired to whatever backtest surface the API actually publishes.
 *
 * At the integrated base the situation is (and the panel says it):
 *  - `/v1` has NO backtest route;
 *  - the AI strategy designer's backtest hook answers `not_connected`, so a
 *    candidate can never get a backtest envelope and therefore never be approved;
 *  - the legacy research surface `POST /api/v10/strategylab/backtest` runs the
 *    upstream deterministic engine (BT-PRODUCT) on its OWN seeded synthetic series
 *    for a symbol — not on the chart's bars. The panel can run it on an RSL
 *    program and labels the result SYNTHETIC_OR_PAPER, research-only.
 * Route availability is discovered from the server's OpenAPI document.
 */

import { clear, faNumber, h, refusalBox } from './panel-dom.js';

export const LAB_TIMEFRAMES = Object.freeze(['1D', '1h', '15m', '5m', '1m']);
const DEFAULT_RSL = 'INPUT fast = 20\nINPUT slow = 50\nENTRY crossover(ema(close, fast), ema(close, slow))\nEXIT crossunder(ema(close, fast), ema(close, slow))\n';

/** Which backtest surfaces exist, from a set of published paths. Pure. */
export function backtestAvailability(routes) {
  const has = (p) => routes?.has?.(p) ?? false;
  return {
    v1: [...(routes ?? [])].some((p) => p.startsWith('/v1/') && /backtest/.test(p) && !p.startsWith('/v1/ai/')),
    designerHook: has('/v1/ai/strategy/candidates/{cid}/backtest'),
    strategyLab: has('/api/v10/strategylab/backtest'),
    envelope: has('/api/v10/chart/backtest/envelope'),
  };
}

export function mountBacktestPanel({ root, doc, app, client, dock }) {
  const state = { availability: null, result: null, error: null, probed: false };
  const availEl = h(doc, 'div', { id: 'backtest-availability' });
  const rsl = h(doc, 'textarea', { id: 'backtest-rsl', class: 'mono', rows: '5', dir: 'ltr', spellcheck: 'false', 'aria-label': 'برنامه RSL-1 برای بک‌تست', value: DEFAULT_RSL });
  const tf = h(doc, 'select', { id: 'backtest-timeframe', 'aria-label': 'تایم‌فریم' }, LAB_TIMEFRAMES.map((t) => h(doc, 'option', { value: t, text: t })));
  const count = h(doc, 'input', { id: 'backtest-count', type: 'number', min: '50', max: '1000', value: '300', 'aria-label': 'تعداد کندل' });
  const runBtn = h(doc, 'button', { type: 'button', class: 'button primary', id: 'backtest-run', text: 'اجرای بک‌تست پژوهشی', disabled: true, onclick: () => run() });
  const useCand = h(doc, 'button', { type: 'button', class: 'button ghost', id: 'backtest-use-candidate', text: 'برداشتن RSL از طراح استراتژی', onclick: () => {
    const src = dock?.controllers?.strategy?.state?.candidate?.rsl;
    if (src) rsl.value = src;
  } });
  const out = h(doc, 'div', { id: 'backtest-result', 'aria-live': 'polite' });

  root.appendChild(h(doc, 'div', { class: 'backtest-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'بک‌تست' }),
    availEl,
    rsl,
    h(doc, 'div', { class: 'w2-row' }, tf, count, useCand),
    h(doc, 'div', { class: 'w2-row' }, runBtn),
    out));

  async function probe() {
    clear(availEl);
    try {
      state.availability = backtestAvailability(await client.routes());
    } catch (error) {
      state.availability = null;
      availEl.appendChild(refusalBox(doc, error, 'فهرست مسیرهای API دریافت نشد؛ بک‌تست در دسترس نیست.'));
      return null;
    }
    const a = state.availability;
    // The designer's hook status comes from the brain itself when it publishes it.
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
    availEl.appendChild(h(doc, 'ul', { class: 'w2-list backtest-avail' },
      h(doc, 'li', { dataset: { surface: 'v1', available: String(a.v1) }, text: `مسیر بک‌تست در /v1: ${a.v1 ? 'موجود' : 'وجود ندارد — Owner-gated / هنوز در دسترس نیست'}` }),
      h(doc, 'li', { dataset: { surface: 'designer', available: String(hook.connected), hook: hook.name }, text: hook.connected
        ? `اتصال بک‌تست طراح استراتژی: ${hook.name} — نتیجه به‌صورت پاکت شواهد به کاندید پیوست می‌شود`
        : `اتصال بک‌تست طراح استراتژی (پاکت شواهد برای تأیید): وصل نیست (${hook.name}${hook.reason ? ` — ${hook.reason}` : ''}) — تأیید کاندید ممکن نیست` }),
      h(doc, 'li', { dataset: { surface: 'strategylab', available: String(a.strategyLab) }, text: `آزمایشگاه پژوهشی قدیمی /api/v10/strategylab/backtest: ${a.strategyLab ? 'موجود (موتور قطعی بالادست روی سری ساختگی خودش)' : 'وجود ندارد'}` })));
    runBtn.disabled = !a.strategyLab;
    return a;
  }

  function symbolForLab() {
    const st = app.getState();
    const m = st.charts.find((c) => c.id === st.activeChartId);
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
        h(doc, 'p', { class: 'ai-trust synthetic', id: 'backtest-trust', dataset: { trust: r.data_trust_label }, text: `${r.data_trust_label} — ${r.synthetic_note ?? ''}` }),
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
      state.error = error;
      clear(out);
      out.appendChild(refusalBox(doc, error));
    } finally {
      runBtn.disabled = !state.availability?.strategyLab;
    }
    return state.result;
  }

  return {
    state,
    probe,
    run,
    onShow() { if (!state.probed) { state.probed = true; probe(); } },
  };
}
