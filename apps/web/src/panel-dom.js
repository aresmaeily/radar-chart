/**
 * Tiny DOM helpers shared by the wave-2 panels. Data is only ever inserted with
 * textContent / attributes (never innerHTML), so API text cannot inject markup.
 */

export function h(doc, tag, props = {}, ...children) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? doc.createTextNode(String(child)) : child);
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function faDigits(value) {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]);
}

/** Persian-digit number with grouping; null/NaN → '—'. */
export function faNumber(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  const text = n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
  return faDigits(text).replace(/,/g, '٬').replace(/\./g, '٫');
}

export function faPercent(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${faNumber(Math.abs(value), 2)}٪`;
}

// Gates without a label here (e.g. the job-runner gate, whose name independence.test.js
// keeps out of browser sources) are shown under the server's own key.
export const GATE_LABELS_FA = Object.freeze({
  ai2_enabled: 'AI2 (پژوهش روی داده واقعی)',
  live_market_data: 'داده زنده بازار',
  broker_orders: 'سفارش کارگزاری',
  external_notifications: 'اعلان بیرونی',
  llm_provider: 'ارائه‌دهنده LLM',
});

/** Render a gates dict as chips; every closed gate reads "بسته". */
export function gateChips(doc, gates) {
  return h(doc, 'ul', { class: 'w2-gates', 'aria-label': 'دروازه‌های حاکمیتی' },
    Object.entries(gates ?? {}).map(([k, open]) => h(doc, 'li', { class: `w2-gate ${open ? 'open' : 'closed'}`, dataset: { gate: k } },
      h(doc, 'span', { class: 'w2-gate-name', text: GATE_LABELS_FA[k] ?? k }),
      h(doc, 'span', { class: 'w2-gate-state', text: open ? 'باز' : 'بسته' }))));
}

/** Retry hint seconds (≥1, whole) or null — DEF-W3-006; mirrors api-client retryAfterSeconds. */
function retrySecs(error) {
  const ra = error?.retryAfter;
  return typeof ra === 'number' && Number.isFinite(ra) ? Math.max(1, Math.ceil(ra)) : null;
}

/** A refusal/unreachable box. */
export function refusalBox(doc, error, extra = '') {
  const secs = retrySecs(error);
  const unreachable = error?.kind === 'unreachable';
  const reason = error?.aiCode ?? error?.code ?? 'ERROR';
  return h(doc, 'div', { class: `w2-refusal ${unreachable ? 'unreachable' : 'refused'}`, role: 'alert', dataset: { code: reason, v1Code: error?.code ?? 'ERROR', status: String(error?.status ?? '') } },
    h(doc, 'strong', { text: unreachable ? 'در دسترس نیست' : 'رد شد' }),
    h(doc, 'code', { class: 'w2-code', text: error?.aiCode ? `${error.code} · ${error.aiCode}` : (error?.code ?? 'ERROR') }),
    secs !== null ? h(doc, 'span', { class: 'w2-hint w2-retry', text: ` تلاش دوباره پس از ${faDigits(secs)} ثانیه` }) : null,
    h(doc, 'span', { text: error?.message ? ` ${error.message}` : '' }),
    extra ? h(doc, 'p', { class: 'w2-hint', text: extra }) : null);
}
