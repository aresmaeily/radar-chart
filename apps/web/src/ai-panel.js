/**
 * «تحلیل هوشمند» — the AI brain panel, and the wave-2 dock that hosts it.
 *
 * The brain is the deterministic AI Brain service (`/v1/ai/*`). This panel:
 *  - builds the analysis input from what the active chart SHOWS (visible bars
 *    window, replay prefix when replaying — never bars after the cutoff — and the
 *    chart's active indicators computed by chart-core);
 *  - renders observed facts / metrics / interpretations / scenarios with
 *    invalidation / levels / conflicts / uncertainty, each claim with clickable
 *    evidence that highlights the bar range or level on the chart;
 *  - shows the trust label, the six governance gates and the kill switch;
 *  - "چالش" runs the multi-specialist orchestration and shows the skeptic verdict;
 *  - shows refusals as refusals (LLM narration 403, API unreachable), and never
 *    fabricates an analysis when the brain is not reachable.
 */

import { compute } from '../../../packages/chart-core/src/indicators.js';
import { formatDate } from './jalali.js';
import { describeApiError, dataSourceLabel, DataSource, saveApiKey, saveDataSettings } from './api-client.js';
import { clear, faNumber, gateChips, h, refusalBox } from './panel-dom.js';
import { mountStrategyPanel } from './strategy-panel.js';
import { mountWatchlistPanel } from './watchlist-panel.js';
import { mountAlertsPanel } from './alerts-panel.js';
import { mountScreenerPanel } from './screener-panel.js';
import { mountBacktestPanel } from './backtest-panel.js';

export const AI_CONTRACT_VERSION = 'radar.ai.chart-analysis/1.1.0'; // additive over 1.0; server accepts any 1.x
export const MIN_ANALYSIS_BARS = 60;
export const MAX_ANALYSIS_BARS = 2000;
export const EVIDENCE_COLOR = '#e040fb';

const STEP_LABELS_FA = Object.freeze({
  chart_structure: 'ساختار نمودار', quant_validation: 'اعتبارسنجی کمّی', technical_analysis: 'تحلیل تکنیکال',
  market_regime: 'رژیم بازار', risk_context: 'زمینه ریسک', challenge_skeptic: 'منتقد (شکاک)',
});
const CHALLENGE_LABELS_FA = Object.freeze({
  INTERNAL_CONFLICTS: 'تعارض درونی شاخص‌ها', INADEQUATE_SAMPLE: 'نمونه ناکافی', FRAGILE_SCENARIO: 'سناریوی شکننده',
  SYNTHETIC_DATA: 'داده ساختگی است', DIRECTION_DISAGREEMENT: 'اختلاف جهت با موتور دوم',
});
const VERDICT_FA = Object.freeze({ contested: 'مورد مناقشه', supported: 'پشتیبانی‌شده', rejected: 'رد شده', inconclusive: 'بی‌نتیجه' });
const EVIDENCE_KIND_FA = Object.freeze({ bar: 'کندل', swing: 'نقطه چرخش', indicator: 'اندیکاتور', volume_profile: 'پروفایل حجم', derived: 'مشتق', input_indicator: 'اندیکاتور نمودار', data_gap: 'شکاف داده' });
const DIRECTION_FA = Object.freeze({ bullish: 'صعودی', bearish: 'نزولی', range: 'رنج' });
const PATTERN_FA = Object.freeze({ double_top: 'سقف دوقلو', double_bottom: 'کف دوقلو', head_and_shoulders: 'سر و شانه', inverse_head_and_shoulders: 'سر و شانه معکوس', ascending_triangle: 'مثلث صعودی', descending_triangle: 'مثلث نزولی', symmetrical_triangle: 'مثلث متقارن', rising_wedge: 'گوه صعودی', falling_wedge: 'گوه نزولی', ascending_channel: 'کانال صعودی', descending_channel: 'کانال نزولی', horizontal_channel: 'کانال افقی', bull_flag: 'پرچم صعودی', bear_flag: 'پرچم نزولی' });
const CONFLUENCE_FA = Object.freeze({ ALIGNED_BULLISH: 'هم‌سو صعودی', ALIGNED_BEARISH: 'هم‌سو نزولی', MIXED: 'مختلط', INSUFFICIENT_DATA: 'داده ناکافی' });
const TRUST_FA = Object.freeze({ SYNTHETIC_OR_PAPER: 'ساختگی/کاغذی — نه داده بازار', USER_IMPORTED: 'واردشده توسط کاربر — تأییدنشده', HISTORICAL: 'تاریخی تأییدشده' });

/* ------------------------------------------------------------ pure helpers */

function validBar(b) {
  return b && [b.time, b.open, b.high, b.low, b.close].every((v) => Number.isFinite(v)) && b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close);
}

/**
 * Analysis input for one chart. `bars` must already be what the chart shows
 * (the replay prefix while replaying), so nothing after the cutoff can leak.
 * `visible` is {from, to} in ms (or null for "all").
 */
export function buildAnalysisInput({ symbol, timeframe, bars, visible = null, indicators = [], trust = 'SYNTHETIC_OR_PAPER', source = 'chart' }) {
  const clean = [];
  for (const b of bars ?? []) {
    if (!validBar(b)) continue;
    if (clean.length && b.time <= clean[clean.length - 1].time) continue;
    clean.push({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: Number.isFinite(b.volume) && b.volume >= 0 ? b.volume : 0 });
  }
  if (clean.length === 0) throw new Error('نموداری برای تحلیل بارگذاری نشده است');
  let lo = 0;
  let hi = clean.length - 1;
  if (visible && Number.isFinite(visible.from) && Number.isFinite(visible.to)) {
    while (lo < clean.length - 1 && clean[lo].time < visible.from) lo += 1;
    while (hi > lo && clean[hi].time > visible.to) hi -= 1;
  }
  // Too few visible bars → extend to the left (history only, never the future).
  if (hi - lo + 1 < MIN_ANALYSIS_BARS) lo = Math.max(0, hi - MIN_ANALYSIS_BARS + 1);
  if (hi - lo + 1 > MAX_ANALYSIS_BARS) lo = hi - MAX_ANALYSIS_BARS + 1;
  const window = clean.slice(lo, hi + 1);
  const times = new Set(window.map((b) => b.time));
  const inputs = [];
  for (const ind of indicators ?? []) {
    let out;
    try {
      // indicators are computed on the full prefix (warm-up), then cut to the window
      out = compute(ind.id, clean.slice(0, hi + 1), ind.params ?? {});
    } catch {
      continue;
    }
    for (const [key, series] of Object.entries(out)) {
      if (!Array.isArray(series) || inputs.length >= 16) continue;
      const values = [];
      clean.slice(0, hi + 1).forEach((b, i) => {
        if (!times.has(b.time)) return;
        const v = series[i];
        values.push({ time: b.time, value: Number.isFinite(v) ? v : null });
      });
      const params = Object.fromEntries(Object.entries(ind.params ?? {}).filter(([, v]) => ['number', 'string'].includes(typeof v)));
      inputs.push({ name: (key === ind.id ? ind.id : `${ind.id}.${key}`).slice(0, 40), params, values });
    }
  }
  const label = trust === 'USER_IMPORTED' ? 'USER_IMPORTED' : 'SYNTHETIC_OR_PAPER'; // the browser never asserts HISTORICAL
  return {
    contract_version: AI_CONTRACT_VERSION,
    symbol: String(symbol).slice(0, 40),
    timeframe: String(timeframe).slice(0, 16),
    primary: { timeframe: String(timeframe).slice(0, 16), bars: window, trust: label, verified: false, source: String(source).slice(0, 120) },
    indicators: inputs,
    data_cutoff: window[window.length - 1].time,
  };
}

/** Time span and prices an evidence record (or level) points at. */
export function evidenceTarget(record, { evidenceById = new Map(), barStep = 86400000 } = {}) {
  if (!record) return null;
  if (record.side && Number.isFinite(record.price)) {
    // a level: its price, over the span of the evidence it cites
    const times = (record.evidence_ids ?? []).flatMap((id) => evidenceById.get(id)?.times ?? []);
    return { kind: 'level', id: record.id, from: times.length ? Math.min(...times) : null, to: times.length ? Math.max(...times) : null, prices: [record.price], fullWidth: true, step: barStep };
  }
  if (Array.isArray(record.points) && Array.isArray(record.lines)) {
    // a chart pattern (contract 1.1): its swing points and fitted lines
    const ts = [...record.points.map((p) => p.time), ...record.lines.flatMap((l) => [l.t1, l.t2])].filter(Number.isFinite);
    return { kind: 'pattern', id: record.id, from: Math.min(...ts), to: Math.max(...ts), prices: Number.isFinite(record.invalidation_price) ? [record.invalidation_price] : [], fullWidth: false, step: barStep,
      lines: record.lines.map((l) => ({ t1: l.t1, p1: l.p1, t2: l.t2, p2: l.p2 })), points: record.points.map((p) => ({ time: p.time, price: p.price })) };
  }
  const times = (record.times ?? []).filter(Number.isFinite);
  if (!times.length) return null;
  const v = record.values ?? {};
  const prices = [];
  if (record.kind === 'bar') ['high', 'low'].forEach((k) => Number.isFinite(v[k]) && prices.push(v[k]));
  else if (record.kind === 'swing' || record.kind === 'volume_profile') Object.values(v).forEach((x) => Number.isFinite(x) && x > 0 && prices.push(x));
  return { kind: record.kind, id: record.id, from: Math.min(...times), to: Math.max(...times), prices, fullWidth: false, step: barStep };
}

/* ------------------------------------------------------------ chart highlighter */

/** Draws temporary evidence markers on a canvas layered over a chart slot. */
export class EvidenceHighlighter {
  constructor({ app, doc }) {
    this.app = app;
    this.doc = doc;
    this.current = null; // { chartId, target, rect }
    this.subscribed = new WeakSet();
  }

  layerFor(chartId) {
    const slot = this.doc.getElementById(`chart-slot-${chartId}`);
    if (!slot) return null;
    let canvas = slot.querySelector('canvas.ai-evidence-layer');
    if (!canvas) {
      canvas = this.doc.createElement('canvas');
      canvas.className = 'ai-evidence-layer';
      canvas.setAttribute('aria-hidden', 'true');
      slot.appendChild(canvas);
    }
    return { slot, canvas };
  }

  show(chartId, target) {
    const view = this.app.getView(chartId);
    if (!view || !target) return null;
    this.current = { chartId, target, rect: null };
    if (!this.subscribed.has(view)) {
      this.subscribed.add(view);
      view.subscribeViewport?.(() => this.paint());
    }
    // bring the evidence into view
    if (target.from !== null && target.to !== null && typeof view.timeToLogical === 'function') {
      const ts = view.chart.timeScale();
      const range = ts.getVisibleLogicalRange?.();
      const a = view.timeToLogical(target.from);
      const b = view.timeToLogical(target.to);
      if (range && a !== null && b !== null && (a < range.from + 1 || b > range.to - 1)) {
        const width = Math.max(40, range.to - range.from, b - a + 20);
        const mid = (a + b) / 2;
        ts.setVisibleLogicalRange?.({ from: mid - width / 2, to: mid + width / 2 });
      }
    }
    const rect = this.paint();
    // The price scale autoscales a frame after a scroll; repaint once it settled.
    const raf = this.doc.defaultView?.requestAnimationFrame?.bind(this.doc.defaultView);
    if (raf) raf(() => raf(() => this.paint()));
    return rect;
  }

  clear() {
    if (this.current) {
      const layer = this.layerFor(this.current.chartId);
      layer?.canvas.getContext('2d')?.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    }
    this.current = null;
  }

  paint() {
    if (!this.current) return null;
    const { chartId, target } = this.current;
    const view = this.app.getView(chartId);
    const layer = this.layerFor(chartId);
    if (!view || !layer) return null;
    const { slot, canvas } = layer;
    const ratio = this.doc.defaultView?.devicePixelRatio ?? 1;
    const w = slot.clientWidth;
    const hgt = slot.clientHeight;
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(hgt * ratio));
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    const spacing = view.chart.timeScale().options?.().barSpacing ?? 6;
    let x1 = null;
    let x2 = null;
    if (target.from !== null && target.to !== null) {
      const a = view.timeToX(target.from);
      const b = view.timeToX(target.to);
      if (a !== null && b !== null) {
        x1 = Math.min(a, b) - Math.max(3, spacing / 2);
        x2 = Math.max(a, b) + Math.max(3, spacing / 2);
      }
    }
    ctx.strokeStyle = EVIDENCE_COLOR;
    ctx.fillStyle = 'rgba(224, 64, 251, 0.16)';
    ctx.lineWidth = 2;
    if (x1 !== null) {
      ctx.fillRect(x1, 0, x2 - x1, hgt);
      ctx.beginPath();
      ctx.moveTo(x1, 0); ctx.lineTo(x1, hgt);
      ctx.moveTo(x2, 0); ctx.lineTo(x2, hgt);
      ctx.stroke();
    }
    const ys = [];
    for (const p of target.prices) {
      const y = view.priceToY(p);
      if (y === null || !Number.isFinite(y)) continue;
      ys.push(y);
      ctx.beginPath();
      ctx.setLineDash(target.fullWidth ? [6, 4] : []);
      ctx.moveTo(target.fullWidth || x1 === null ? 0 : x1 - 12, y);
      ctx.lineTo(target.fullWidth || x1 === null ? w : x2 + 12, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    let segments = 0;
    for (const l of target.lines ?? []) {
      const a = view.timeToX(l.t1);
      const b = view.timeToX(l.t2);
      const ya = view.priceToY(l.p1);
      const yb = view.priceToY(l.p2);
      if ([a, b, ya, yb].some((v) => v === null || !Number.isFinite(v))) continue;
      ctx.beginPath();
      ctx.moveTo(a, ya);
      ctx.lineTo(b, yb);
      ctx.stroke();
      segments += 1;
    }
    ctx.fillStyle = EVIDENCE_COLOR;
    for (const p of target.points ?? []) {
      const x = view.timeToX(p.time);
      const y = view.priceToY(p.price);
      if (x === null || y === null || !Number.isFinite(y)) continue;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    this.current.rect = { x1, x2, ys, segments, width: w, height: hgt };
    return this.current.rect;
  }
}

/* ------------------------------------------------------------ the panel */

function fmtTime(ms, app) {
  const prefs = app.getPrefs?.() ?? {};
  const model = app.getState().charts.find((c) => c.id === app.getState().activeChartId);
  const intraday = /[smh]$/.test(model?.timeframe ?? '1D');
  return formatDate(ms, { calendar: prefs.calendar ?? 'jalali', digits: prefs.digits ?? 'fa', withTime: intraday });
}

export function mountAiPanel({ root, doc, app, client, adapter, highlighter, announce }) {
  const state = { analysis: null, analysisChartId: null, orchestration: null, gates: null, killSwitch: null, error: null, narrate: null, busy: false, lastInput: null };

  const statusEl = h(doc, 'p', { class: 'w2-status', id: 'ai-status', 'aria-live': 'polite', text: 'برای تحلیل، نمودار فعال را انتخاب و «تحلیل نمودار فعال» را بزنید.' });
  const gatesEl = h(doc, 'div', { class: 'w2-gates-box', id: 'ai-gates' });
  const resultEl = h(doc, 'div', { class: 'ai-result', id: 'ai-result' });
  const challengeEl = h(doc, 'div', { class: 'ai-challenge', id: 'ai-challenge-result' });
  const narrateEl = h(doc, 'div', { class: 'ai-narrate', id: 'ai-narrate-result' });
  const analyzeBtn = h(doc, 'button', { type: 'button', class: 'button primary', id: 'ai-analyze', text: 'تحلیل نمودار فعال', onclick: () => analyze() });
  const challengeBtn = h(doc, 'button', { type: 'button', class: 'button', id: 'ai-challenge', text: 'چالش (متخصص‌ها + شکاک)', disabled: true, onclick: () => challenge() });
  const narrateBtn = h(doc, 'button', { type: 'button', class: 'button ghost', id: 'ai-narrate', text: 'روایت LLM', title: 'روایت با مدل زبانی — دروازه LLM بسته است', onclick: () => narrate() });
  const clearBtn = h(doc, 'button', { type: 'button', class: 'button ghost', id: 'ai-clear-highlight', text: 'پاک کردن نشانگر', onclick: () => { highlighter.clear(); syncHighlight(); } });

  root.appendChild(h(doc, 'div', { class: 'ai-panel' },
    h(doc, 'div', { class: 'ai-head' },
      h(doc, 'h2', { class: 'w2-title', text: 'تحلیل هوشمند' }),
      h(doc, 'span', { class: 'ai-mode', id: 'ai-mode', text: 'حالت قطعی (بدون LLM) · صرفاً مشورتی' })),
    gatesEl,
    h(doc, 'div', { class: 'w2-row' }, analyzeBtn, challengeBtn, narrateBtn, clearBtn),
    statusEl, narrateEl, resultEl, challengeEl));

  function setStatus(text, tone = '') {
    statusEl.textContent = text;
    statusEl.className = `w2-status ${tone}`;
  }

  function syncHighlight() {
    for (const el of root.querySelectorAll('.ai-ev.active')) el.classList.remove('active');
    const id = highlighter.current?.target?.id;
    if (id) for (const el of root.querySelectorAll(`.ai-ev[data-ev-id="${CSS.escape(id)}"]`)) el.classList.add('active');
  }

  async function refreshGates() {
    clear(gatesEl);
    try {
      const [g, k] = await Promise.all([client.ai.gates(), client.ai.killSwitch()]);
      state.gates = g;
      state.killSwitch = k;
      gatesEl.appendChild(gateChips(doc, g.gates));
      gatesEl.appendChild(h(doc, 'p', { class: `ai-kill ${k.engaged ? 'engaged' : 'released'}`, id: 'ai-kill-switch', dataset: { engaged: String(Boolean(k.engaged)) } },
        h(doc, 'strong', { text: 'کلید توقف اضطراری: ' }), k.engaged ? 'فعال — اجرای چندعاملی متوقف است' : 'آزاد'));
      gatesEl.appendChild(h(doc, 'p', { class: 'w2-hint', text: `LLM: ${g.llm} · AI2: ${g.ai2}` }));
    } catch (error) {
      state.gates = null;
      gatesEl.appendChild(refusalBox(doc, error, 'وضعیت دروازه‌ها از سرویس مغز دریافت نشد؛ همه دروازه‌ها بسته فرض می‌شوند.'));
    }
  }

  function activeInput() {
    const st = app.getState();
    const model = st.charts.find((c) => c.id === st.activeChartId);
    if (!model) throw new Error('نمودار فعالی وجود ندارد');
    const view = app.getView(model.id);
    let visible = null;
    const r = view?.chart?.timeScale?.().getVisibleRange?.();
    if (r && Number.isFinite(Number(r.from)) && Number.isFinite(Number(r.to))) visible = { from: Number(r.from) * 1000, to: Number(r.to) * 1000 };
    const bars = typeof app.visibleBars === 'function' ? app.visibleBars(model.id) : model.bars;
    const source = adapter?.status?.source === 'api' ? 'chart-api-v1 (seeded synthetic)' : 'in-page synthetic feed';
    return { model, input: buildAnalysisInput({ symbol: model.symbol, timeframe: model.timeframe, bars, visible, indicators: model.indicators, trust: model.trust, source }) };
  }

  async function analyze() {
    if (state.busy) return null;
    let model;
    let input;
    try {
      ({ model, input } = activeInput());
    } catch (error) {
      setStatus(error.message, 'warn');
      return null;
    }
    state.busy = true;
    analyzeBtn.disabled = true;
    setStatus('مغز در حال تحلیل نمودار فعال…');
    highlighter.clear();
    try {
      const out = await client.ai.analyze(input);
      state.analysis = out;
      state.analysisChartId = model.id;
      state.lastInput = input;
      state.error = null;
      state.orchestration = null;
      clear(challengeEl);
      renderAnalysis();
      challengeBtn.disabled = false;
      setStatus(`تحلیل ${out.symbol} · ${out.timeframe} آماده است (${faNumber(out.bars_used, 0)} کندل تا ${fmtTime(out.data_cutoff, app)}).`, 'ok');
      announce?.('تحلیل هوشمند آماده شد');
    } catch (error) {
      state.error = error;
      state.analysis = null;
      clear(resultEl);
      resultEl.appendChild(refusalBox(doc, error, error?.kind === 'unreachable'
        ? 'سرویس مغز در دسترس نیست؛ هیچ تحلیل جایگزین یا ساختگی نمایش داده نمی‌شود.'
        : 'مغز این ورودی را نپذیرفت؛ پیام بالا دلیل دقیق را می‌گوید.'));
      setStatus(describeApiError(error), 'warn');
    } finally {
      state.busy = false;
      analyzeBtn.disabled = false;
    }
    return state.analysis;
  }

  function evidenceChip(id, label) {
    return h(doc, 'button', { type: 'button', class: 'ai-ev', dataset: { evId: id }, title: id, text: label, onclick: () => highlight(id) });
  }

  function evidenceChips(ids) {
    const ev = new Map((state.analysis?.evidence ?? []).map((e) => [e.id, e]));
    return h(doc, 'span', { class: 'ai-evs' }, ids.map((id) => {
      const e = ev.get(id);
      if (!e) return evidenceChip(id, id);
      return evidenceChip(id, `${EVIDENCE_KIND_FA[e.kind] ?? e.kind} ${fmtTime(e.times[e.times.length - 1], app)}`);
    }));
  }

  function highlight(id) {
    const a = state.analysis;
    if (!a) return null;
    const evidenceById = new Map(a.evidence.map((e) => [e.id, e]));
    const record = evidenceById.get(id) ?? a.levels.find((l) => l.id === id) ?? (a.patterns ?? []).find((p) => p.id === id);
    const view = app.getView(state.analysisChartId);
    const target = evidenceTarget(record, { evidenceById, barStep: view?.barStep?.() ?? 86400000 });
    if (!target) return null;
    if (app.getState().activeChartId !== state.analysisChartId) app.dispatch({ type: 'chart/set-active', chartId: state.analysisChartId });
    const rect = highlighter.show(state.analysisChartId, target);
    syncHighlight();
    return rect;
  }

  function whyButton(itemId) {
    return h(doc, 'button', { type: 'button', class: 'ai-why', dataset: { item: itemId }, title: 'زنجیره شواهد این ادعا', text: 'چرا؟', onclick: (e) => why(itemId, e.currentTarget.closest('li')) });
  }

  function claimItem(c) {
    return h(doc, 'li', { class: `ai-claim ${c.category}`, dataset: { claimId: c.id } },
      h(doc, 'span', { class: 'ai-claim-text', title: c.statement_en, text: c.statement_fa }),
      c.confidence !== null && c.confidence !== undefined ? h(doc, 'span', { class: 'ai-conf', title: 'اطمینان (سقف ۶۵٪ — قاعده فروتنی)', text: `اطمینان ${faNumber(c.confidence * 100, 0)}٪` }) : null,
      c.provisional ? h(doc, 'span', { class: 'ai-tag', text: 'موقت' }) : null,
      c.educational ? h(doc, 'span', { class: 'ai-tag', text: 'آموزشی' }) : null,
      evidenceChips(c.evidence_ids),
      c.category === 'observed_fact' ? null : whyButton(c.id));
  }

  /** «چرا؟»: the server's evidence chain for one item (POST /v1/ai/why), rendered under it. */
  async function why(itemId, host) {
    if (!state.analysis) return null;
    const box = host?.querySelector(':scope > .ai-why-chain') ?? h(doc, 'div', { class: 'ai-why-chain', dataset: { item: itemId } });
    clear(box);
    host?.appendChild(box);
    box.appendChild(h(doc, 'p', { class: 'w2-hint', text: 'در حال ردیابی شواهد…' }));
    try {
      const out = await client.ai.why({ analysis: state.analysis, item_id: itemId });
      state.why = out;
      clear(box);
      const render = (node, depth) => {
        if (!node || depth > 4) return null;
        return h(doc, 'li', { dataset: { chainId: node.id ?? '' } },
          h(doc, 'span', { text: node.statement_fa ?? node.condition_fa ?? node.id ?? '' }),
          node.evidence_ids?.length ? evidenceChips(node.evidence_ids) : null,
          node.supported_by?.length ? h(doc, 'ul', { class: 'ai-list' }, node.supported_by.map((n) => render(n, depth + 1))) : null);
      };
      box.append(h(doc, 'p', { class: 'w2-hint', text: `زنجیره شواهد (digest ${String(out.analysis_digest).slice(0, 10)}, ${out.trust}):` }),
        h(doc, 'ul', { class: 'ai-list' }, render(out.chain, 0)));
    } catch (error) {
      clear(box);
      box.appendChild(refusalBox(doc, error));
    }
    return state.why;
  }

  function section(title, id, items) {
    if (!items.length) return null;
    return h(doc, 'section', { class: 'ai-section', id },
      h(doc, 'h3', { class: 'ai-section-title', text: `${title} (${faNumber(items.length, 0)})` }),
      h(doc, 'ul', { class: 'ai-list' }, items));
  }

  function renderAnalysis() {
    const a = state.analysis;
    clear(resultEl);
    const levels = new Map(a.levels.map((l) => [l.id, l]));
    resultEl.appendChild(h(doc, 'div', { class: `ai-trust ${a.trust === 'SYNTHETIC_OR_PAPER' ? 'synthetic' : 'imported'}`, id: 'ai-trust', role: 'note', dataset: { trust: a.trust } },
      h(doc, 'strong', { text: a.trust }), ` — ${TRUST_FA[a.trust] ?? ''}`,
      h(doc, 'div', { class: 'w2-hint', text: a.trust_note })));
    resultEl.appendChild(h(doc, 'dl', { class: 'ai-meta' },
      h(doc, 'dt', { text: 'نماد / تایم‌فریم' }), h(doc, 'dd', { text: `${a.symbol} · ${a.timeframe}` }),
      h(doc, 'dt', { text: 'برش داده (cutoff)' }), h(doc, 'dd', { id: 'ai-cutoff', text: `${fmtTime(a.data_cutoff, app)} (${a.cutoff_source === 'request' ? 'آخرین کندل نمایان' : 'آخرین کندل'})` }),
      h(doc, 'dt', { text: 'کندل‌های استفاده‌شده' }), h(doc, 'dd', { text: `${faNumber(a.bars_used, 0)}${a.bars_dropped_after_cutoff ? ` (${faNumber(a.bars_dropped_after_cutoff, 0)} پس از برش کنار گذاشته شد)` : ''}` }),
      h(doc, 'dt', { text: 'رژیم' }), h(doc, 'dd', {}, a.regime?.label_fa ?? '—', a.regime?.claim_id ? ' ' : null),
      h(doc, 'dt', { text: 'نسخه‌ها' }), h(doc, 'dd', { class: 'mono', text: `${a.contract_version} · ${a.analyzer_version} · ${a.generated_by}` })));

    const narrative = h(doc, 'ol', { class: 'ai-narrative', id: 'ai-narrative', 'aria-label': 'روایت فارسی' });
    const claimsById = new Map([...a.observed_facts, ...a.calculated_metrics, ...a.interpretations].map((c) => [c.id, c]));
    for (const line of a.narrative?.fa ?? []) {
      const ref = claimsById.get(line.ref) ?? a.scenarios.find((s) => s.id === line.ref) ?? a.conflicts.find((c) => c.id === line.ref) ?? a.uncertainty.find((u) => u.code === line.ref);
      const ids = ref?.evidence_ids ?? [];
      narrative.appendChild(h(doc, 'li', { dataset: { ref: line.ref } }, line.text, ids.length ? h(doc, 'span', { class: 'ai-evs' }, evidenceChip(ids[0], 'شاهد')) : null));
    }
    resultEl.appendChild(h(doc, 'section', { class: 'ai-section' }, h(doc, 'h3', { class: 'ai-section-title', text: 'روایت (قالب قطعی، بدون LLM)' }), narrative));

    resultEl.append(...[
      section('واقعیت‌های مشاهده‌شده', 'ai-facts', a.observed_facts.map(claimItem)),
      section('معیارهای محاسبه‌شده', 'ai-metrics', a.calculated_metrics.map(claimItem)),
      section('تفسیرها', 'ai-interpretations', a.interpretations.map(claimItem)),
      section('سناریوها و ابطال', 'ai-scenarios', a.scenarios.map((s) => {
        const lvl = levels.get(s.invalidation_level_id);
        return h(doc, 'li', { class: `ai-scenario ${s.direction}`, dataset: { scenarioId: s.id } },
          h(doc, 'strong', { text: `${DIRECTION_FA[s.direction] ?? s.direction}: ` }), s.condition_fa,
          h(doc, 'div', { class: 'ai-invalidation' }, h(doc, 'span', { text: `ابطال: ${s.invalidation_fa}` }),
            lvl ? evidenceChip(lvl.id, `سطح ${faNumber(lvl.price)}`) : null),
          h(doc, 'span', { class: 'ai-conf', text: `اطمینان ${faNumber(s.confidence * 100, 0)}٪` }),
          evidenceChips(s.evidence_ids));
      })),
      section('الگوهای نموداری', 'ai-patterns', (a.patterns ?? []).map((p) => h(doc, 'li', { class: `ai-pattern ${p.bias}`, dataset: { patternId: p.id } },
        h(doc, 'strong', { text: `${PATTERN_FA[p.kind] ?? p.kind}` }),
        ` · ${DIRECTION_FA[p.bias] ?? p.bias} · ${p.status === 'confirmed' ? 'تأییدشده' : p.status} · ابطال ${faNumber(p.invalidation_price)}`,
        h(doc, 'span', { class: 'ai-conf', text: `اطمینان ${faNumber((p.confidence ?? 0) * 100, 0)}٪` }),
        h(doc, 'span', { class: 'ai-evs' }, evidenceChip(p.id, 'رسم روی نمودار')),
        p.claim_id ? whyButton(p.claim_id) : null))),
      a.confluence && a.confluence.state ? h(doc, 'p', { class: 'ai-confluence', id: 'ai-confluence', dataset: { state: a.confluence.state } },
        h(doc, 'strong', { text: 'هم‌گرایی چندزمانی: ' }), `${CONFLUENCE_FA[a.confluence.state] ?? a.confluence.state} (امتیاز ${faNumber(a.confluence.score)})`) : null,
      a.risk && Object.keys(a.risk).length ? h(doc, 'section', { class: 'ai-section', id: 'ai-risk' },
        h(doc, 'h3', { class: 'ai-section-title', text: 'ریسک (صرفاً آموزشی، نه توصیه)' }),
        h(doc, 'p', { class: 'w2-hint', text: `حد ضرر ATR خرید ${faNumber(a.risk.atr_stop_long)} · فروش ${faNumber(a.risk.atr_stop_short)} · ریسک هر واحد ${faNumber(a.risk.risk_per_unit)}` })) : null,
      section('سطوح', 'ai-levels', a.levels.map((l) => h(doc, 'li', { class: `ai-level ${l.side}` },
        `${l.side === 'support' ? 'حمایت' : 'مقاومت'} ${faNumber(l.price)} · ${faNumber(l.touches, 0)} برخورد · ${l.method}`,
        h(doc, 'span', { class: 'ai-evs' }, evidenceChip(l.id, 'نمایش روی نمودار'))))),
      section('تعارض‌ها', 'ai-conflicts', a.conflicts.map((c) => h(doc, 'li', { class: 'ai-conflict' }, c.statement_fa, evidenceChips(c.evidence_ids)))),
      section('عدم قطعیت', 'ai-uncertainty', a.uncertainty.map((u) => h(doc, 'li', { class: 'ai-uncertainty', dataset: { code: u.code } }, u.statement_fa, u.evidence_ids.length ? evidenceChips(u.evidence_ids) : null))),
    ].filter(Boolean));
    resultEl.appendChild(h(doc, 'p', { class: 'w2-hint mono', text: `digest ${a.output_digest?.slice(0, 16) ?? ''} · advisory_only=${a.advisory_only}` }));
  }

  async function challenge() {
    if (!state.lastInput) return null;
    challengeBtn.disabled = true;
    clear(challengeEl);
    challengeEl.appendChild(h(doc, 'p', { class: 'w2-status', text: 'متخصص‌ها و شکاک در حال بررسی…' }));
    try {
      const out = await client.ai.orchestrate({ analysis_input: state.lastInput }) /* SEC-016: principal = key */;
      state.orchestration = out;
      clear(challengeEl);
      const syn = out.synthesis ?? {};
      const skeptic = out.artifacts?.challenge?.content ?? {};
      challengeEl.append(
        h(doc, 'h3', { class: 'ai-section-title', text: 'نتیجه چالش چندعاملی' }),
        h(doc, 'p', { class: `ai-verdict ${syn.challenge_verdict ?? ''}`, id: 'ai-verdict', dataset: { verdict: syn.challenge_verdict ?? '' } },
          h(doc, 'strong', { text: 'حکم شکاک: ' }), VERDICT_FA[syn.challenge_verdict] ?? syn.challenge_verdict ?? '—',
          ` · اطمینان ترکیبی ${faNumber((syn.confidence ?? 0) * 100, 0)}٪ · ${skeptic.rule ? 'شکاک فقط می‌تواند اطمینان را کاهش دهد' : ''}`),
        h(doc, 'ul', { class: 'ai-list', id: 'ai-skeptic-challenges' }, (skeptic.challenges ?? []).map((c) => h(doc, 'li', { dataset: { code: c.code } },
          h(doc, 'strong', { text: CHALLENGE_LABELS_FA[c.code] ?? c.code }), ` (${c.code}) — ${c.detail ?? ''}`))),
        h(doc, 'table', { class: 'w2-table', id: 'ai-specialists' },
          h(doc, 'thead', {}, h(doc, 'tr', {}, h(doc, 'th', { text: 'متخصص' }), h(doc, 'th', { text: 'وضعیت' }))),
          h(doc, 'tbody', {}, (out.steps ?? []).map((s) => h(doc, 'tr', { dataset: { step: s.step, status: s.status } },
            h(doc, 'td', { text: STEP_LABELS_FA[s.step] ?? s.step }), h(doc, 'td', { text: `${s.status}${s.code ? ` (${s.code})` : ''}` }))))),
        h(doc, 'p', { class: 'w2-hint', text: `وضعیت تأیید: ${out.approval_state} · اجرای ${out.provenance?.run_id ?? ''} · ${faNumber(out.calls_used, 0)} فراخوانی · ثبت در حافظه پژوهش: ${out.episode?.episode_id ? 'بله' : `خیر (${out.episode?.code ?? ''})`}` }),
        h(doc, 'p', { class: 'w2-hint', text: syn.note ?? '' }));
    } catch (error) {
      clear(challengeEl);
      challengeEl.appendChild(refusalBox(doc, error, error?.kind === 'refusal' ? 'اجرای چندعاملی توسط حاکمیت رد شد (مثلاً کلید توقف فعال است).' : ''));
    } finally {
      challengeBtn.disabled = false;
    }
    return state.orchestration;
  }

  async function narrate() {
    clear(narrateEl);
    const ids = (state.analysis?.evidence ?? []).slice(0, 5).map((e) => e.id);
    try {
      const out = await client.ai.narrate({ text: (state.analysis?.narrative?.fa?.map((l) => l.text).join(' ') ?? '').slice(0, 2000) /* NarratePayload max_length */, evidence_ids: ids });
      state.narrate = { ok: true, out };
      narrateEl.appendChild(h(doc, 'p', { text: JSON.stringify(out) }));
    } catch (error) {
      state.narrate = { ok: false, code: error.code, aiCode: error.aiCode ?? null, status: error.status };
      narrateEl.appendChild(refusalBox(doc, error, `روایت با مدل زبانی بسته است (LLM_PROVIDER_ENABLED=0). جایگزین قطعی: ${error?.detail?.deterministic_alternative ?? '/v1/ai/analyze'} — روایت بالا از قالب قطعی است.`));
    }
    return state.narrate;
  }

  // Gates are fetched when the panel is first shown, not at page load, so a
  // closed dock never sends a request.
  const onShow = () => {
    if (state.gatesRequested) return;
    state.gatesRequested = true;
    refreshGates();
  };
  return { state, analyze, challenge, narrate, highlight, refreshGates, highlighter, onShow };
}

/* ------------------------------------------------------------ settings panel */

function mountSettings({ root, doc, adapter, settings, storage, session, client, app, onChange }) {
  const select = h(doc, 'select', { id: 'data-source-select', 'aria-label': 'منبع داده' },
    h(doc, 'option', { value: DataSource.API, text: 'API (chart-api v1)', selected: settings.source === DataSource.API }),
    h(doc, 'option', { value: DataSource.SYNTHETIC, text: 'فید ساختگی درون‌صفحه', selected: settings.source === DataSource.SYNTHETIC }));
  const base = h(doc, 'input', { id: 'api-base-url', type: 'url', value: settings.baseUrl ?? '', placeholder: 'هم‌مبدأ (خالی) یا http://127.0.0.1:8000', 'aria-label': 'نشانی API', dir: 'ltr' });
  const status = h(doc, 'p', { class: 'w2-status', id: 'data-source-detail', 'aria-live': 'polite' });
  const apply = h(doc, 'button', { type: 'button', class: 'button primary', id: 'data-source-apply', text: 'اعمال و بارگذاری دوباره' });
  apply.addEventListener('click', async () => {
    const urlChanged = (settings.baseUrl ?? '') !== base.value.trim();
    settings.source = select.value;
    settings.baseUrl = base.value.trim();
    saveDataSettings(storage, settings);
    if (urlChanged) {
      status.textContent = 'نشانی API تغییر کرد؛ صفحه دوباره بارگذاری می‌شود…';
      doc.defaultView?.location?.reload();
      return;
    }
    await adapter.prefetch();
    onChange?.();
    app.clearSeriesCache?.(); // DEF-W3-007 memo must not outlive a source change
    for (const c of app.getState().charts) app.loadFor(c.id);
  });
  // API key: sessionStorage only (cleared when the tab closes), never logged, never echoed back.
  const keyInput = h(doc, 'input', { id: 'api-key', type: 'password', autocomplete: 'off', spellcheck: 'false', dir: 'ltr', placeholder: client?.hasApiKey?.() ? '•••••• (ذخیره در همین نشست)' : 'X-API-Key', 'aria-label': 'کلید API' });
  const keyState = h(doc, 'p', { class: 'w2-hint', id: 'api-key-state', 'aria-live': 'polite' });
  const renderKey = () => {
    const on = Boolean(client?.hasApiKey?.());
    keyState.textContent = on
      ? 'کلید API برای این نشست تنظیم است و فقط روی مسیرهای محافظت‌شده (بک‌تست، واک‌فوروارد، هشدار سرور، اقدام‌های AI) فرستاده می‌شود.'
      : 'کلید API تنظیم نشده؛ مسیرهای محافظت‌شده با AUTH_INVALID رد می‌شوند.';
    keyState.dataset.set = String(on);
  };
  const saveKey = h(doc, 'button', { type: 'button', class: 'button', id: 'api-key-save', text: 'ذخیره کلید', onclick: () => {
    const v = keyInput.value.trim();
    if (!v) return;
    client?.setApiKey?.(v);
    saveApiKey(session, v);
    keyInput.value = '';
    renderKey();
  } });
  const clearKey = h(doc, 'button', { type: 'button', class: 'button ghost', id: 'api-key-clear', text: 'پاک‌کردن کلید', onclick: () => {
    client?.setApiKey?.(null);
    saveApiKey(session, null);
    keyInput.value = '';
    renderKey();
  } });
  renderKey();
  root.appendChild(h(doc, 'div', { class: 'w2-settings' },
    h(doc, 'h2', { class: 'w2-title', text: 'تنظیمات منبع داده' }),
    h(doc, 'label', { class: 'w2-field' }, 'منبع داده نمودار ', select),
    h(doc, 'label', { class: 'w2-field' }, 'نشانی API ', base),
    h(doc, 'div', { class: 'w2-row' }, apply),
    status,
    h(doc, 'label', { class: 'w2-field' }, 'کلید API (نقش author) ', keyInput),
    h(doc, 'div', { class: 'w2-row' }, saveKey, clearKey),
    keyState,
    h(doc, 'p', { class: 'w2-hint', text: 'هر دو منبع داده ساختگی/کاغذی (SYNTHETIC_OR_PAPER) می‌دهند. داده زنده بازار با دروازه LIVE_MARKET_DATA_ENABLED بسته است.' })));
  return {
    render(s) {
      status.textContent = `${dataSourceLabel(s)}${s.contractVersion ? ` · قرارداد ${s.contractVersion}` : ''}`;
    },
  };
}

/* ------------------------------------------------------------ the dock */

export const DOCK_TABS = Object.freeze([
  { id: 'ai', fa: 'تحلیل هوشمند' },
  { id: 'strategy', fa: 'طراح استراتژی' },
  { id: 'watchlists', fa: 'دیده‌بان‌ها' },
  { id: 'alerts', fa: 'هشدارها' },
  { id: 'screener', fa: 'غربالگر' },
  { id: 'backtest', fa: 'بک‌تست' },
  { id: 'settings', fa: 'تنظیمات' },
]);
const DOCK_KEY = 'radar.wave2.dock';

/** The panels the dock hosts besides the AI brain and settings. */
export const WAVE2_PANELS = Object.freeze({
  strategy: mountStrategyPanel,
  watchlists: mountWatchlistPanel,
  alerts: mountAlertsPanel,
  screener: mountScreenerPanel,
  backtest: mountBacktestPanel,
});

/**
 * Mount the wave-2 dock. `panels` maps tab id → mount function
 * ({root, doc, app, client, adapter, storage, dock}) => controller.
 */
export function mountAiDock({ doc, app, client, adapter, settings, storage, session = null, panels = WAVE2_PANELS }) {
  const dockEl = doc.getElementById('ai-dock');
  const toggle = doc.getElementById('ai-toggle');
  const sourceEl = doc.getElementById('data-source-status');
  const appEl = doc.getElementById('app');
  if (!dockEl || !toggle) return null;
  let prefs = {};
  try { prefs = JSON.parse(storage?.getItem?.(DOCK_KEY) ?? '{}') ?? {}; } catch { prefs = {}; }

  const live = h(doc, 'div', { class: 'sr-only', id: 'w2-live', 'aria-live': 'polite' });
  const tablist = h(doc, 'div', { class: 'tabs w2-tabs', role: 'tablist', 'aria-label': 'پنل‌های هوشمند' });
  const body = h(doc, 'div', { class: 'w2-body' });
  dockEl.append(tablist, body, live);
  const announce = (text) => { live.textContent = text; };

  const highlighter = new EvidenceHighlighter({ app, doc });
  const dock = { app, client, adapter, settings, highlighter, announce, panes: {}, controllers: {}, open, close, select, toggle: () => (dockEl.hidden ? open() : close()) };

  for (const tab of DOCK_TABS) {
    const btn = h(doc, 'button', { type: 'button', role: 'tab', id: `w2-tab-${tab.id}`, 'aria-controls': `w2-pane-${tab.id}`, 'aria-selected': 'false', tabindex: '-1', text: tab.fa, onclick: () => select(tab.id) });
    tablist.appendChild(btn);
    const pane = h(doc, 'section', { class: 'w2-pane', id: `w2-pane-${tab.id}`, role: 'tabpanel', 'aria-labelledby': `w2-tab-${tab.id}`, hidden: true });
    body.appendChild(pane);
    dock.panes[tab.id] = pane;
  }
  tablist.addEventListener('keydown', (event) => {
    const ids = DOCK_TABS.map((t) => t.id);
    const cur = ids.indexOf(prefs.tab ?? 'ai');
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      // RTL: ArrowLeft moves to the next tab
      const next = (cur + (event.key === 'ArrowLeft' ? 1 : -1) + ids.length) % ids.length;
      select(ids[next]);
      doc.getElementById(`w2-tab-${ids[next]}`)?.focus();
      event.preventDefault();
    }
  });

  function persistPrefs() {
    try { storage?.setItem?.(DOCK_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  }

  function resizeCharts() {
    const win = doc.defaultView;
    const run = () => { for (const c of app.getState().charts) app.getView(c.id)?.resize?.(); dock.highlighter.paint(); };
    if (win?.requestAnimationFrame) win.requestAnimationFrame(run);
    else run();
  }

  function open(tab) {
    dockEl.hidden = false;
    appEl?.classList.add('ai-open');
    toggle.setAttribute('aria-pressed', 'true');
    prefs.open = true;
    if (tab) select(tab);
    else dock.controllers[prefs.tab ?? 'ai']?.onShow?.();
    persistPrefs();
    resizeCharts();
  }

  function close() {
    dockEl.hidden = true;
    appEl?.classList.remove('ai-open');
    toggle.setAttribute('aria-pressed', 'false');
    prefs.open = false;
    persistPrefs();
    resizeCharts();
  }

  function select(id) {
    for (const tab of DOCK_TABS) {
      const on = tab.id === id;
      const btn = doc.getElementById(`w2-tab-${tab.id}`);
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      dock.panes[tab.id].hidden = !on;
    }
    prefs.tab = id;
    persistPrefs();
    if (!dockEl.hidden) dock.controllers[id]?.onShow?.();
  }

  toggle.addEventListener('click', () => dock.toggle());
  doc.addEventListener('keydown', (event) => {
    if (event.altKey && (event.key === 'a' || event.key === 'A' || event.key === 'ش')) {
      dock.toggle();
      event.preventDefault();
    }
  });

  const settingsCtl = mountSettings({ root: dock.panes.settings, doc, adapter, settings, storage, session: session ?? doc.defaultView?.sessionStorage ?? null, client, app, onChange: () => renderSource(adapter.status) });
  dock.controllers.settings = settingsCtl;
  function renderSource(status) {
    if (sourceEl) {
      sourceEl.textContent = dataSourceLabel(status);
      sourceEl.className = `sb-item data-source ${status?.source ?? 'pending'}`;
      sourceEl.dataset.source = status?.source ?? 'pending';
      sourceEl.title = status?.reason || dataSourceLabel(status);
    }
    settingsCtl.render(status);
    const key = `${status?.mode}|${status?.source === 'synthetic-fallback' ? 'down' : 'up'}`;
    if (key !== lastSourceKey) {
      lastSourceKey = key;
      for (const ctl of Object.values(dock.controllers)) ctl?.onSourceChange?.(status);
    }
  }
  let lastSourceKey = null;
  const previous = adapter.onStatus;
  adapter.onStatus = (s) => { previous?.(s); renderSource(s); };
  renderSource(adapter.status);

  dock.controllers.ai = mountAiPanel({ root: dock.panes.ai, doc, app, client, adapter, highlighter, announce });
  for (const [id, mount] of Object.entries(panels)) {
    try {
      dock.controllers[id] = mount({ root: dock.panes[id], doc, app, client, adapter, storage, dock, announce });
    } catch (error) {
      dock.panes[id].appendChild(refusalBox(doc, { kind: 'refusal', code: 'PANEL_MOUNT_FAILED', message: error?.message ?? String(error) }));
    }
  }

  // Clear stale evidence markers when the analysed chart changes symbol/timeframe.
  let lastKey = null;
  app.subscribe?.((st) => {
    const ai = dock.controllers.ai?.state;
    const model = st.charts.find((c) => c.id === ai?.analysisChartId);
    const key = model ? `${model.symbol}|${model.timeframe}` : null;
    if (lastKey && key !== lastKey && highlighter.current) highlighter.clear();
    lastKey = key;
  });

  select(prefs.tab && DOCK_TABS.some((t) => t.id === prefs.tab) ? prefs.tab : 'ai');
  if (prefs.open) open();
  else close();
  return dock;
}
