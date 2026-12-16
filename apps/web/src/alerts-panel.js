/**
 * «هشدارها» — price and indicator-cross alerts, stored locally and evaluated in
 * the browser whenever a chart shows a new last bar (a reload, a replay step).
 *
 * Semantics (pinned by unit tests): an alert fires on a CROSSING between the
 * previous and the newest bar, never on a level that was already beyond the
 * threshold when the alert was created; each bar can fire an alert at most once.
 *
 * Multi-timeframe alerts (D15, kind 'mtf'): rows of conditions on the chart's
 * timeframe and coarser ones (e.g. [1D] close > SMA(50) AND [60m] RSI(14) < 30),
 * evaluated with chart-core `evaluateMtfCondition` — the same code the server
 * runs — so a higher-timeframe row reads only buckets that have CLOSED by the
 * newest bar's close. They fire when the combined condition turns true.
 *
 * External notifications (push / email / SMS / webhook) are gated off by
 * EXTERNAL_NOTIFICATIONS_ENABLED=0. The panel says so and never calls them; a
 * fired alert is shown in-app only.
 */

import { compute } from '../../../packages/chart-core/src/indicators.js';
import { evaluateMtfCondition, normalizeMtfCondition, describeMtfCondition, MTF_OPS } from '../../../packages/chart-core/src/mtf-alerts.js';
import { detectFeatures, isAuthRefusal } from './api-client.js';
import { clear, faNumber, h, refusalBox } from './panel-dom.js';
import { formatDate } from './jalali.js';

export const ALERTS_KEY = 'radar.wave2.alerts';
export const ALERT_INDICATORS = Object.freeze(['SMA', 'EMA', 'RSI', 'CCI', 'WILLIAMS_R', 'ATR']);
const COND_FA = Object.freeze({ 'cross-up': 'عبور به بالا', 'cross-down': 'عبور به پایین' });
export const MTF_TIMEFRAMES = Object.freeze(['base', '15m', '1h', '4h', '1D', '1W', '1M']);
export const MTF_OPERANDS = Object.freeze(['close', 'level', 'SMA', 'EMA', 'RSI', 'CCI', 'WILLIAMS_R', 'ATR']);
const MTF_OP_FA = Object.freeze({ '>': 'بزرگ‌تر از', '<': 'کوچک‌تر از', '>=': 'بزرگ‌تر/مساوی', '<=': 'کوچک‌تر/مساوی', cross_up: 'عبور به بالا', cross_down: 'عبور به پایین' });

/** One UI row -> a chart-core leg. `timeframe: 'base'` means the chart's own timeframe. Pure. */
export function mtfLegFromRow(row, base) {
  const operand = (kind, period, level) => {
    if (kind === 'close') return 'close';
    if (kind === 'level') {
      const v = finiteLevel(level);
      if (v === null) throw new Error('سطح ردیف چند-تایم‌فریمی باید یک عدد معتبر باشد');
      return v;
    }
    if (!ALERT_INDICATORS.includes(kind)) throw new Error('اندیکاتور پشتیبانی نمی‌شود');
    const p = Number(period);
    if (!Number.isInteger(p) || p <= 0 || p > 500) throw new Error('دوره نامعتبر است');
    return { kind: 'indicator', id: kind, params: { period: p } };
  };
  if (!MTF_OPS.includes(row.op)) throw new Error('شرط نامعتبر است');
  return {
    timeframe: !row.timeframe || row.timeframe === 'base' ? base : row.timeframe,
    left: operand(row.left ?? 'close', row.leftPeriod, row.leftLevel),
    op: row.op,
    right: operand(row.right ?? 'level', row.rightPeriod, row.rightLevel),
  };
}

/** Build a local MTF alert from UI rows; validated by chart-core (timeframe nesting, operands). Pure. */
export function makeMtfAlert({ symbol, base, logic = 'all', rows, now = Date.now() }) {
  if (!symbol) throw new Error('نماد لازم است');
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('دست‌کم یک ردیف شرط لازم است');
  let condition;
  try {
    condition = normalizeMtfCondition({ base, logic, legs: rows.map((r) => mtfLegFromRow(r, base)) });
  } catch (e) {
    throw new Error(e.code === 'INVALID_TRANSFORMATION' ? `تایم‌فریم ردیف باید درشت‌تر از تایم‌فریم نمودار (${base}) باشد` : e.message);
  }
  seq += 1;
  return { id: `al-${now.toString(36)}-${seq}`, symbol: String(symbol), kind: 'mtf', condition: 'mtf', mtf: condition, value: null,
    indicator: null, period: null, target: null, createdAt: now, active: true, fired: [] };
}

const legToServer = (o) => (o.kind === 'close' ? 'close' : o.kind === 'level' ? o.value : { kind: 'indicator', id: o.id, params: o.params });

/** POST /v1/alerts body for an MTF alert (the rule's timeframe is the base). Pure. */
export function toServerMtfAlert(a, { instrument, armedAt = null } = {}) {
  const body = { instrument: String(instrument ?? a.symbol), timeframe: a.mtf.base, kind: 'mtf', trigger: 'once', channels: ['in_app'],
    note: describeAlert(a).slice(0, 500),
    params: { logic: a.mtf.logic, legs: a.mtf.legs.map((l) => ({ timeframe: l.timeframe, left: legToServer(l.left), op: l.op, right: legToServer(l.right) })) } };
  if (Number.isFinite(armedAt)) body.armed_at = armedAt;
  return body;
}

export function loadAlerts(storage) {
  try {
    const raw = JSON.parse(storage?.getItem?.(ALERTS_KEY) ?? '[]');
    // DEF-W3-004: drop alerts persisted by older builds with no finite level
    const levelOk = (a) => (a.kind === 'mtf' ? Boolean(a.mtf?.legs?.length) : a.kind === 'price' || (a.kind === 'indicator' && a.target !== 'price') ? Number.isFinite(a.value) : true);
    return Array.isArray(raw) ? raw.filter((a) => a && a.id && a.symbol && a.kind && levelOk(a)) : [];
  } catch {
    return [];
  }
}

export function saveAlerts(storage, alerts) {
  try { storage?.setItem?.(ALERTS_KEY, JSON.stringify(alerts)); } catch { /* ignore */ }
}

/**
 * DEF-W3-004: a level is a real finite number. `Number(null)` and `Number('')`
 * are 0 (finite!), which used to let an empty «سطح» arm an alert at value null.
 */
export function finiteLevel(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

let seq = 0;
/** Validate and build an alert. kind: 'price' | 'indicator'; target for indicator: 'level' | 'price'. */
export function makeAlert({ symbol, kind = 'price', condition = 'cross-up', value = null, indicator = null, period = 14, target = 'level', now = Date.now() }) {
  if (!symbol) throw new Error('نماد لازم است');
  if (!COND_FA[condition]) throw new Error('شرط نامعتبر است');
  if (kind !== 'price' && kind !== 'indicator') throw new Error('نوع هشدار نامعتبر است');
  if (kind === 'price' && finiteLevel(value) === null) throw new Error('سطح قیمت لازم است و باید یک عدد معتبر (متناهی) باشد');
  if (kind === 'indicator') {
    if (!ALERT_INDICATORS.includes(indicator)) throw new Error('اندیکاتور پشتیبانی نمی‌شود');
    if (!Number.isInteger(Number(period)) || Number(period) <= 0 || Number(period) > 500) throw new Error('دوره نامعتبر است');
    if (target === 'level' && finiteLevel(value) === null) throw new Error('سطح اندیکاتور لازم است و باید یک عدد معتبر (متناهی) باشد');
  }
  seq += 1;
  return {
    id: `al-${now.toString(36)}-${seq}`,
    symbol: String(symbol),
    kind,
    condition,
    value: finiteLevel(value),
    indicator: kind === 'indicator' ? indicator : null,
    period: kind === 'indicator' ? Number(period) : null,
    target: kind === 'indicator' ? target : null,
    createdAt: now,
    active: true,
    fired: [],
  };
}

function crossed(condition, prevA, prevB, curA, curB) {
  if (![prevA, prevB, curA, curB].every(Number.isFinite)) return false;
  return condition === 'cross-up' ? prevA <= prevB && curA > curB : prevA >= prevB && curA < curB;
}

/**
 * Evaluate one alert against the bars a chart shows. `lastSeen` is the newest
 * bar time this alert already saw on this chart (null = first sight). The first
 * sight, and a jump backwards (e.g. a replay starting earlier), only set the
 * baseline; a bar time that already fired never fires again. Pure.
 */
export function evaluateAlert(alert, bars, lastSeen = null) {
  if (!alert.active || !Array.isArray(bars) || bars.length < 2) return { fire: false };
  const n = bars.length;
  const cur = bars[n - 1];
  const prev = bars[n - 2];
  if (lastSeen === null || lastSeen === undefined || cur.time < lastSeen) return { fire: false, barTime: cur.time, baseline: true };
  if (cur.time === lastSeen) return { fire: false, barTime: cur.time };
  if ((alert.fired ?? []).some((f) => f.barTime === cur.time)) return { fire: false, barTime: cur.time };
  if (alert.kind === 'mtf') {
    let rows;
    try {
      rows = evaluateMtfCondition(bars, alert.mtf).rows;
    } catch (e) {
      return { fire: false, barTime: cur.time, error: e.code ?? 'MTF_FAILED' };
    }
    const now = rows[n - 1];
    const fire = now.ok === true && rows[n - 2].ok !== true;
    return { fire, barTime: cur.time, detail: { close: cur.close, legs: now.legs } };
  }
  if (alert.kind === 'price') {
    const fire = crossed(alert.condition, prev.close, alert.value, cur.close, alert.value);
    return { fire, barTime: cur.time, detail: { close: cur.close, prevClose: prev.close, level: alert.value } };
  }
  let series;
  try {
    const out = compute(alert.indicator, bars, { period: alert.period });
    series = out[alert.indicator] ?? Object.values(out)[0];
  } catch {
    return { fire: false, barTime: cur.time, error: 'INDICATOR_FAILED' };
  }
  const iPrev = series?.[n - 2];
  const iCur = series?.[n - 1];
  const fire = alert.target === 'price'
    ? crossed(alert.condition, prev.close, iPrev, cur.close, iCur) // price crosses the indicator line
    : crossed(alert.condition, iPrev, alert.value, iCur, alert.value); // indicator crosses a level
  return { fire, barTime: cur.time, detail: { indicator: iCur, prevIndicator: iPrev, close: cur.close, level: alert.value } };
}

/**
 * Map a panel alert to the server's rule shape (POST /v1/alerts, services/quant/alerts).
 * The server's indicator-vs-close form compares the INDICATOR against close, so the
 * panel's "price crosses above the line" is the server's indicator crossing DOWN through
 * close — the direction is flipped. `armedAt` (the newest bar the chart shows) keeps the
 * panel's semantics: only crossings after creation fire. Pure.
 */
export function toServerAlert(a, { instrument, timeframe = '1D', armedAt = null } = {}) {
  const dir = a.condition === 'cross-up' ? 'up' : 'down';
  const base = { instrument: String(instrument ?? a.symbol), timeframe, trigger: 'once', channels: ['in_app'], note: describeAlert(a).slice(0, 500) };
  if (Number.isFinite(armedAt)) base.armed_at = armedAt;
  if (a.kind === 'price') return { ...base, kind: 'price', params: { level: a.value, direction: dir } };
  const indicator = { id: a.indicator, params: { period: a.period } };
  if (a.target === 'price') return { ...base, kind: 'indicator', params: { indicator, other: 'close', direction: dir === 'up' ? 'down' : 'up' } };
  return { ...base, kind: 'indicator', params: { indicator, level: a.value, direction: dir } };
}

const SERVER_EVENT_FA = Object.freeze({ mtf_condition_met: 'شرط چند-تایم‌فریمی برقرار شد', cross_up: 'عبور به بالا', cross_down: 'عبور به پایین', break_up: 'شکست سقف کانال', break_down: 'شکست کف کانال', enter: 'ورود به کانال', pct_move: 'حرکت درصدی' });

export function describeAlert(a) {
  if (a.kind === 'mtf') return `${a.symbol}: ${describeMtfCondition(a.mtf)}`;
  const cond = COND_FA[a.condition];
  if (a.kind === 'price') return `${a.symbol}: قیمت ${cond} ${faNumber(a.value)}`;
  if (a.target === 'price') return `${a.symbol}: قیمت ${cond} ${a.indicator}(${faNumber(a.period, 0)})`;
  return `${a.symbol}: ${a.indicator}(${faNumber(a.period, 0)}) ${cond} ${faNumber(a.value)}`;
}

export function mountAlertsPanel({ root, doc, app, client, storage, announce, dock = null }) {
  let alerts = loadAlerts(storage);
  const log = []; // in-app notifications (newest first)
  const seen = new Map(); // `${alertId}|${chartId}` -> newest bar time evaluated
  let externalGate = null; // null unknown, false closed

  const symbol = h(doc, 'input', { id: 'alert-symbol', type: 'text', 'aria-label': 'نماد هشدار' });
  const kind = h(doc, 'select', { id: 'alert-kind', 'aria-label': 'نوع هشدار' }, h(doc, 'option', { value: 'price', text: 'قیمت' }), h(doc, 'option', { value: 'indicator', text: 'اندیکاتور' }));
  const indicator = h(doc, 'select', { id: 'alert-indicator', 'aria-label': 'اندیکاتور' }, ALERT_INDICATORS.map((i) => h(doc, 'option', { value: i, text: i })));
  const period = h(doc, 'input', { id: 'alert-period', type: 'number', min: '1', max: '500', value: '14', 'aria-label': 'دوره' });
  const target = h(doc, 'select', { id: 'alert-target', 'aria-label': 'مقایسه با' }, h(doc, 'option', { value: 'level', text: 'با سطح' }), h(doc, 'option', { value: 'price', text: 'قیمت با خط اندیکاتور' }));
  const condition = h(doc, 'select', { id: 'alert-condition', 'aria-label': 'شرط' }, Object.entries(COND_FA).map(([v, t]) => h(doc, 'option', { value: v, text: t })));
  const value = h(doc, 'input', { id: 'alert-value', type: 'number', step: 'any', 'aria-label': 'سطح', placeholder: 'سطح' });
  const err = h(doc, 'p', { class: 'w2-status', id: 'alert-error', 'aria-live': 'polite' });
  const list = h(doc, 'ul', { class: 'w2-list', id: 'alert-list' });
  const logEl = h(doc, 'ol', { class: 'w2-list alert-log', id: 'alert-log', 'aria-live': 'assertive' });
  const gateEl = h(doc, 'p', { class: 'w2-gate-note', id: 'alert-external-gate', text: 'اعلان بیرونی (پوش/ایمیل/پیامک/وب‌هوک): بسته — EXTERNAL_NOTIFICATIONS_ENABLED=0. هشدارها فقط درون برنامه نمایش داده می‌شوند.' });
  const indFields = h(doc, 'span', { class: 'alert-ind-fields', hidden: true }, indicator, period, target);
  // ---- server alerts (/v1/alerts, Agent 4): shown only when the server publishes them
  const serverToggle = h(doc, 'input', { id: 'alert-server', type: 'checkbox', 'aria-label': 'ثبت روی سرور' });
  const serverList = h(doc, 'ul', { class: 'w2-list', id: 'alert-server-list' });
  const serverInbox = h(doc, 'ol', { class: 'w2-list', id: 'alert-server-inbox' });
  const serverStatus = h(doc, 'div', { class: 'w2-status', id: 'alert-server-status', 'aria-live': 'polite' });
  const serverEval = h(doc, 'button', { type: 'button', class: 'button', id: 'alert-server-evaluate', text: 'ارزیابی سرور روی کندل‌های نمودار فعال', onclick: () => evaluateServer() });
  const serverSection = h(doc, 'div', { class: 'alerts-server', id: 'alert-server-section', hidden: true },
    h(doc, 'h3', { class: 'ai-section-title', text: 'هشدارهای سرور (/v1/alerts)' }),
    h(doc, 'p', { class: 'w2-hint', text: 'ثبت، حذف و ارزیابی به کلید API با نقش author نیاز دارد («تنظیمات»). تحویل فقط درون برنامه؛ کانال‌های بیرونی با دروازه بسته‌اند.' }),
    serverList,
    h(doc, 'div', { class: 'w2-row' }, serverEval),
    serverStatus,
    h(doc, 'h4', { class: 'ai-section-title', text: 'صندوق رویداد سرور' }),
    serverInbox);
  const server = { features: null, rules: [], inbox: [], lastEvaluation: null };
  // ---- multi-timeframe condition rows (D15)
  const mtfRowsEl = h(doc, 'ol', { class: 'w2-list mtf-rows', id: 'alert-mtf-rows' });
  const mtfLogic = h(doc, 'select', { id: 'alert-mtf-logic', 'aria-label': 'ترکیب شرط‌ها' }, h(doc, 'option', { value: 'all', text: 'همه (و)' }), h(doc, 'option', { value: 'any', text: 'هرکدام (یا)' }));
  const mtfErr = h(doc, 'p', { class: 'w2-status', id: 'alert-mtf-error', 'aria-live': 'polite' });
  const mtfRows = [];
  function addMtfRow(init = {}) {
    const n = mtfRows.length;
    const opt = (list, labels = {}) => list.map((v) => h(doc, 'option', { value: v, text: labels[v] ?? v }));
    const tfLabels = { base: 'تایم‌فریم نمودار' };
    const opLabels = { close: 'بسته', level: 'سطح' };
    const tf = h(doc, 'select', { class: 'mtf-tf', 'aria-label': `تایم‌فریم ردیف ${n + 1}` }, opt(MTF_TIMEFRAMES, tfLabels));
    const left = h(doc, 'select', { class: 'mtf-left', 'aria-label': `عملوند چپ ردیف ${n + 1}` }, opt(MTF_OPERANDS.filter((x) => x !== 'level'), opLabels));
    const leftPeriod = h(doc, 'input', { class: 'mtf-left-period', type: 'number', min: '1', max: '500', value: '14', 'aria-label': `دوره چپ ردیف ${n + 1}` });
    const op = h(doc, 'select', { class: 'mtf-op', 'aria-label': `شرط ردیف ${n + 1}` }, opt(MTF_OPS, MTF_OP_FA));
    const right = h(doc, 'select', { class: 'mtf-right', 'aria-label': `عملوند راست ردیف ${n + 1}` }, opt(MTF_OPERANDS, opLabels));
    const rightPeriod = h(doc, 'input', { class: 'mtf-right-period', type: 'number', min: '1', max: '500', value: '50', 'aria-label': `دوره راست ردیف ${n + 1}` });
    const rightLevel = h(doc, 'input', { class: 'mtf-right-level', type: 'number', step: 'any', placeholder: 'سطح', 'aria-label': `سطح ردیف ${n + 1}` });
    for (const [el, v] of [[tf, init.timeframe ?? 'base'], [left, init.left ?? 'close'], [leftPeriod, init.leftPeriod], [op, init.op ?? '>'], [right, init.right ?? 'level'], [rightPeriod, init.rightPeriod], [rightLevel, init.rightLevel]]) {
      if (v !== undefined && v !== null) el.value = String(v);
    }
    const sync = () => {
      leftPeriod.hidden = left.value === 'close';
      rightPeriod.hidden = right.value === 'close' || right.value === 'level';
      rightLevel.hidden = right.value !== 'level';
    };
    left.addEventListener('change', sync);
    right.addEventListener('change', sync);
    const row = { tf, left, leftPeriod, op, right, rightPeriod, rightLevel };
    const li = h(doc, 'li', { class: 'mtf-row', dataset: { row: String(n) } }, tf, left, leftPeriod, op, right, rightPeriod, rightLevel,
      h(doc, 'button', { type: 'button', class: 'icon-btn mtf-remove', 'aria-label': `حذف ردیف ${n + 1}`, text: '✕', onclick: () => {
        const k = mtfRows.indexOf(row);
        if (k >= 0) mtfRows.splice(k, 1);
        if (typeof li.remove === 'function') li.remove(); else li.parentNode?.removeChild(li);
      } }));
    row.li = li;
    mtfRows.push(row);
    mtfRowsEl.appendChild(li);
    sync();
    return row;
  }
  const readMtfRows = () => mtfRows.map((r) => ({ timeframe: r.tf.value, left: r.left.value, leftPeriod: r.leftPeriod.value, op: r.op.value,
    right: r.right.value, rightPeriod: r.rightPeriod.value, rightLevel: r.rightLevel.value }));
  const mtfSection = h(doc, 'div', { class: 'alerts-mtf', id: 'alert-mtf-section' },
    h(doc, 'h3', { class: 'ai-section-title', text: 'هشدار چند-تایم‌فریمی' }),
    h(doc, 'p', { class: 'w2-hint', text: 'هر ردیف روی تایم‌فریم خودش سنجیده می‌شود؛ ردیف تایم‌فریم بالاتر فقط کندلِ بسته‌شده را می‌بیند (بدون نگاه به آینده).' }),
    mtfRowsEl,
    h(doc, 'div', { class: 'w2-row' }, mtfLogic,
      h(doc, 'button', { type: 'button', class: 'button', id: 'alert-mtf-add', text: 'افزودن ردیف شرط', onclick: () => addMtfRow() }),
      h(doc, 'button', { type: 'button', class: 'button primary', id: 'alert-mtf-create', text: 'ساخت هشدار چند-تایم‌فریمی', onclick: () => createMtf() })),
    mtfErr);

  const syncKind = () => {
    indFields.hidden = kind.value !== 'indicator';
    value.disabled = kind.value === 'indicator' && target.value === 'price';
  };
  kind.addEventListener('change', syncKind);
  target.addEventListener('change', syncKind);

  root.appendChild(h(doc, 'div', { class: 'alerts-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'هشدارها' }),
    gateEl,
    h(doc, 'form', { class: 'alert-form', id: 'alert-form', novalidate: true, onsubmit: (e) => { e.preventDefault(); create(); } },
      h(doc, 'div', { class: 'w2-row' }, symbol, kind, condition),
      h(doc, 'div', { class: 'w2-row' }, indFields, value),
      h(doc, 'div', { class: 'w2-row' },
        h(doc, 'label', { class: 'w2-field', id: 'alert-server-toggle', hidden: true }, serverToggle, ' همچنین روی سرور ثبت شود'),
        h(doc, 'button', { type: 'submit', class: 'button primary', id: 'alert-create', text: 'ساخت هشدار' }))),
    err,
    mtfSection,
    h(doc, 'h3', { class: 'ai-section-title', text: 'هشدارهای فعال' }), list,
    h(doc, 'h3', { class: 'ai-section-title', text: 'رویدادها' }), logEl,
    serverSection,
    h(doc, 'p', { class: 'w2-hint', text: 'ارزیابی سمت مرورگر روی هر کندل تازه (بارگذاری یا گام بازپخش). عبور بین کندل قبلی و آخرین کندل شرط شلیک است.' })));

  function fillSymbol() {
    const st = app.getState();
    const m = st.charts.find((c) => c.id === st.activeChartId);
    if (m && !symbol.value) symbol.value = m.symbol;
  }

  function create() {
    err.textContent = '';
    try {
      const a = makeAlert({ symbol: symbol.value.trim(), kind: kind.value, condition: condition.value, value: value.value === '' ? null : value.value, indicator: indicator.value, period: period.value, target: target.value });
      value.setAttribute?.('aria-invalid', 'false');
      alerts = [...alerts, a];
      saveAlerts(storage, alerts);
      evaluateAll(app.getState());
      render();
      if (serverToggle.checked && server.features?.alerts) createServer(a);
      return a;
    } catch (error) {
      err.textContent = error.message;
      err.className = 'w2-status warn';
      if (/سطح/.test(error.message)) value.setAttribute?.('aria-invalid', 'true');
      return null;
    }
  }

  function createMtf() {
    mtfErr.textContent = '';
    mtfErr.className = 'w2-status';
    try {
      fillSymbol();
      const chart = activeChart();
      const a = makeMtfAlert({ symbol: symbol.value.trim() || chart?.symbol, base: chart?.timeframe ?? '1D', logic: mtfLogic.value || 'all', rows: readMtfRows() });
      alerts = [...alerts, a];
      saveAlerts(storage, alerts);
      evaluateAll(app.getState());
      render();
      mtfErr.textContent = `هشدار چند-تایم‌فریمی ساخته شد: ${describeAlert(a)}`;
      if (serverToggle.checked && server.features?.alerts) createServer(a);
      return a;
    } catch (error) {
      mtfErr.textContent = error.message;
      mtfErr.className = 'w2-status warn';
      return null;
    }
  }

  function remove(id) {
    alerts = alerts.filter((a) => a.id !== id);
    saveAlerts(storage, alerts);
    render();
  }

  function render() {
    clear(list);
    for (const a of alerts) {
      list.appendChild(h(doc, 'li', { class: `alert-item ${a.fired.length ? 'fired' : ''}`, dataset: { alertId: a.id, fired: String(a.fired.length) } },
        h(doc, 'span', { text: describeAlert(a) }),
        h(doc, 'span', { class: 'w2-hint', text: a.fired.length ? ` · ${faNumber(a.fired.length, 0)} بار شلیک` : ' · در انتظار' }),
        h(doc, 'button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف هشدار', text: '✕', onclick: () => remove(a.id) })));
    }
    clear(logEl);
    for (const e of log.slice(0, 50)) logEl.appendChild(h(doc, 'li', { class: 'alert-event', dataset: { alertId: e.alertId }, text: e.text }));
  }

  /** Evaluate every alert against every chart showing its symbol. */
  function evaluateAll(st) {
    let changed = false;
    for (const chart of st.charts ?? []) {
      const bars = typeof app.visibleBars === 'function' ? app.visibleBars(chart.id) : chart.bars;
      if (!bars?.length) continue;
      for (const a of alerts) {
        if (a.symbol !== chart.symbol || !a.active) continue;
        if (a.kind === 'mtf' && a.mtf?.base !== chart.timeframe) continue; // an MTF alert is bound to its base timeframe
        const key = `${a.id}|${chart.id}`;
        const r = evaluateAlert(a, bars, seen.has(key) ? seen.get(key) : null);
        if (r.barTime !== undefined) seen.set(key, r.barTime);
        if (r.fire) {
          a.fired.push({ barTime: r.barTime, at: Date.now(), chartId: chart.id, detail: r.detail });
          const prefs = app.getPrefs?.() ?? {};
          const when = formatDate(r.barTime, { calendar: prefs.calendar ?? 'jalali', digits: prefs.digits ?? 'fa', withTime: /[smh]$/.test(chart.timeframe) });
          const text = `🔔 ${describeAlert(a)} — کندل ${when} (بسته ${faNumber(r.detail?.close)}) · ${chart.timeframe}`;
          log.unshift({ alertId: a.id, text, barTime: r.barTime });
          announce?.(text);
          changed = true;
          // Deliberately no Notification API / webhook / email: EXTERNAL_NOTIFICATIONS_ENABLED=0.
        }
      }
    }
    if (changed) {
      saveAlerts(storage, alerts);
      render();
    }
  }

  function activeChart() {
    const st = app.getState();
    return st.charts.find((c) => c.id === st.activeChartId) ?? st.charts[0];
  }

  const instrumentFor = (symbol) => dock?.adapter?.apiIdFor?.(symbol) ?? symbol;

  function showServerError(error, what) {
    clear(serverStatus);
    serverStatus.appendChild(refusalBox(doc, error, isAuthRefusal(error) ? `${what}: کلید API با نقش author را در «تنظیمات» وارد کنید.` : what));
  }

  async function createServer(a) {
    const chart = activeChart();
    const bars = chart && chart.symbol === a.symbol ? app.visibleBars?.(chart.id) ?? [] : [];
    const armedAt = bars.length ? bars[bars.length - 1].time : null;
    const spec = a.kind === 'mtf'
      ? toServerMtfAlert(a, { instrument: instrumentFor(a.symbol), armedAt })
      : toServerAlert(a, { instrument: instrumentFor(a.symbol), timeframe: chart?.timeframe ?? '1D', armedAt });
    try {
      const rule = await client.alerts.create(spec);
      a.serverId = rule?.id ?? null;
      saveAlerts(storage, alerts);
      clear(serverStatus);
      serverStatus.textContent = `هشدار روی سرور ثبت شد (${rule?.id ?? '—'}).`;
      await refreshServer();
      return rule;
    } catch (error) {
      showServerError(error, 'ثبت هشدار روی سرور ناموفق بود');
      return null;
    }
  }

  function renderServer() {
    clear(serverList);
    for (const r of server.rules) {
      serverList.appendChild(h(doc, 'li', { class: 'alert-server-item', dataset: { alertId: r.id, status: r.status, lifecycle: r.lifecycle ?? '', fired: String(r.fired_count ?? 0) } },
        h(doc, 'span', { class: 'mono', text: `${r.instrument} · ${r.kind} ${JSON.stringify(r.params)} · ${r.lifecycle ?? r.status} · ${faNumber(r.fired_count ?? 0, 0)} بار` }),
        r.lifecycle === 'triggered' && client.alerts.acknowledge
          ? h(doc, 'button', { type: 'button', class: 'button alert-server-ack', 'aria-label': 'تأیید رویداد هشدار سرور', text: 'تأیید', onclick: () => lifecycleServer(r.id, 'acknowledge') })
          : null,
        (r.lifecycle === 'created' || r.lifecycle === 'armed' || r.lifecycle === 'triggered') && client.alerts.disable
          ? h(doc, 'button', { type: 'button', class: 'button alert-server-disable', 'aria-label': 'غیرفعال‌کردن هشدار سرور', text: 'غیرفعال', onclick: () => lifecycleServer(r.id, 'disable') })
          : null,
        h(doc, 'button', { type: 'button', class: 'icon-btn', 'aria-label': 'حذف هشدار سرور', text: '✕', onclick: () => removeServer(r.id) })));
    }
    clear(serverInbox);
    for (const e of [...server.inbox].reverse().slice(0, 50)) {
      const prefs = app.getPrefs?.() ?? {};
      const when = formatDate(e.bar_time, { calendar: prefs.calendar ?? 'jalali', digits: prefs.digits ?? 'fa' });
      serverInbox.appendChild(h(doc, 'li', { class: 'alert-server-event', dataset: { alertId: e.alert_id, event: e.event, trust: e.trust ?? 'SYNTHETIC_OR_PAPER' },
        text: `🔔 ${e.message_fa ?? `${e.instrument}: ${SERVER_EVENT_FA[e.event] ?? e.event}`} — کندل ${when} · ${e.trust ?? 'SYNTHETIC_OR_PAPER'}` }));
    }
  }

  async function refreshServer() {
    try {
      const [list, inbox] = await Promise.all([client.alerts.list(), server.features?.alertsInbox ? client.alerts.inbox(100) : Promise.resolve({ events: [] })]);
      server.rules = list?.alerts ?? [];
      server.inbox = inbox?.events ?? [];
      renderServer();
    } catch (error) {
      showServerError(error, 'فهرست هشدارهای سرور دریافت نشد');
    }
  }

  /** Lifecycle actions (author key): triggered -> acknowledged, created/armed/triggered -> disabled; refusals shown as-is. */
  async function lifecycleServer(id, action) {
    try {
      const rule = await client.alerts[action](id);
      clear(serverStatus);
      serverStatus.textContent = `وضعیت هشدار ${id}: ${rule?.lifecycle ?? '—'}`;
      await refreshServer();
      return rule;
    } catch (error) {
      showServerError(error, action === 'acknowledge' ? 'تأیید هشدار سرور ناموفق بود' : 'غیرفعال‌کردن هشدار سرور ناموفق بود');
      return null;
    }
  }

  async function removeServer(id) {
    try {
      await client.alerts.remove(id);
      await refreshServer();
    } catch (error) {
      showServerError(error, 'حذف هشدار سرور ناموفق بود');
    }
  }

  /** Evaluate the server rules of the active chart's instrument on the bars the chart shows (replay cutoff respected). */
  async function evaluateServer() {
    const chart = activeChart();
    if (!chart) return null;
    const instrument = instrumentFor(chart.symbol);
    const ids = server.rules.filter((r) => r.instrument === instrument && r.status === 'active').map((r) => r.id);
    if (!ids.length) {
      clear(serverStatus);
      serverStatus.textContent = 'هشدار فعال سرور برای نماد نمودار فعال وجود ندارد.';
      return null;
    }
    const bars = (app.visibleBars?.(chart.id) ?? []).map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: Number.isFinite(b.volume) ? b.volume : 0 }));
    try {
      const out = await client.alerts.evaluate({ ids, bars: { [instrument]: bars } });
      server.lastEvaluation = out;
      clear(serverStatus);
      serverStatus.textContent = `${faNumber(out?.evaluated ?? 0, 0)} هشدار ارزیابی شد؛ ${faNumber((out?.events ?? []).length, 0)} رویداد (${out?.trust ?? 'SYNTHETIC_OR_PAPER'}).`;
      for (const e of out?.events ?? []) announce?.(`🔔 ${e.message_fa ?? e.event}`);
      await refreshServer();
      return out;
    } catch (error) {
      showServerError(error, 'ارزیابی سرور ناموفق بود');
      return null;
    }
  }

  async function probeServer() {
    try {
      server.features = detectFeatures(await client.routes());
    } catch {
      server.features = { alerts: false };
    }
    const on = Boolean(server.features.alerts);
    serverSection.hidden = !on;
    const toggleLabel = serverToggle.parentNode;
    if (toggleLabel) toggleLabel.hidden = !on;
    serverEval.disabled = !server.features.alertsEvaluate;
    if (on) await refreshServer();
    return server.features;
  }

  async function checkGate() {
    try {
      const g = await client.ai.gates();
      externalGate = Boolean(g?.gates?.external_notifications);
      gateEl.dataset.open = String(externalGate);
      if (externalGate) gateEl.textContent = 'دروازه اعلان بیرونی باز گزارش شد، اما این نسخه هیچ کانال بیرونی ندارد؛ هشدارها فقط درون برنامه‌اند.';
    } catch { /* unknown → stays closed in the UI */ }
  }

  app.subscribe?.((st) => evaluateAll(st));
  syncKind();
  addMtfRow({ timeframe: '1D', left: 'close', op: '>', right: 'SMA', rightPeriod: 50 });
  render();
  let shown = false;
  return {
    get alerts() { return alerts; },
    log,
    create,
    remove,
    evaluateAll,
    server,
    createServer,
    createMtf,
    lifecycleServer,
    addMtfRow,
    mtfRows,
    evaluateServer,
    refreshServer,
    probeServer,
    onShow() { fillSymbol(); if (!shown) { shown = true; checkGate(); probeServer(); } },
  };
}
