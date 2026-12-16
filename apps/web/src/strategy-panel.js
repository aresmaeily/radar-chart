/**
 * «طراح استراتژی» — Persian natural language → AI Brain strategy designer
 * (`POST /v1/ai/strategy/design`) → clarification questions → RSL-1 program
 * preview → validation by the upstream RSL-1 compiler → candidate state machine.
 *
 * Governance shown, not hidden: approval is human-only and needs an attached
 * backtest envelope; the UI offers the decision form but the service refuses
 * (BACKTEST_EVIDENCE_REQUIRED / HUMAN_APPROVAL_REQUIRED) and the refusal is
 * displayed as such. Nothing here can promote a strategy or place an order.
 */

import { clear, faNumber, h, refusalBox } from './panel-dom.js';
import { isAuthRefusal } from './api-client.js';

export const CANDIDATE_STATES = Object.freeze([
  { id: 'needs_clarification', fa: 'نیاز به شفاف‌سازی' },
  { id: 'hypothesis_ready', fa: 'فرضیه آماده' },
  { id: 'candidate', fa: 'کاندید (RSL معتبر)' },
  { id: 'backtest_requested', fa: 'بک‌تست درخواست شد' },
  { id: 'backtest_attached', fa: 'شواهد بک‌تست پیوست شد' },
  { id: 'awaiting_human_review', fa: 'در انتظار بازبینی انسانی' },
  { id: 'approved_for_lifecycle_entry', fa: 'پذیرش برای ورود به چرخه عمر (نه ارتقا)' },
  { id: 'rejected', fa: 'رد شد' },
]);
const TERMINAL_EXTRA = Object.freeze({ rsl_invalid: 'RSL نامعتبر' });

/**
 * Clarification ids whose answer is a phrase in the strategy grammar (e.g. an
 * exit clause). The designer reads those from the request text, so the answer is
 * appended to it; every other answer travels in `answers` (e.g. timeframe, side).
 */
export const TEXT_MERGED_CLARIFICATIONS = Object.freeze(['exit_rule', 'no_strategy', 'unsupported_indicator', 'entry_conflict']);

/** Build the next design request from the base text and the user's answers. Pure. */
const REFUSAL_HINTS = Object.freeze({
  BACKTEST_EVIDENCE_REQUIRED: 'تأیید بدون پاکت شواهد بک‌تست قطعی ممکن نیست؛ ابتدا «درخواست بک‌تست».',
  HUMAN_APPROVAL_REQUIRED: 'فقط یک انسان می‌تواند تصمیم بگیرد.',
  ILLEGAL_TRANSITION: 'این گام در وضعیت فعلی کاندید مجاز نیست (ابتدا ارسال برای بازبینی انسانی).',
  SELF_REVIEW_REFUSED: 'نویسنده کاندید نمی‌تواند آن را بازبینی کند؛ کلید یک بازبین دیگر لازم است.',
  SELF_APPROVAL_REFUSED: 'نویسنده یا بازبین نمی‌تواند تأیید کند؛ کلید یک تأییدکننده مستقل لازم است.',
  DISTINCT_APPROVER_REQUIRED: 'تأییدکننده باید از نویسنده و بازبین متفاوت باشد.',
  IDENTITY_MISMATCH: 'نام اعلام‌شده با هویت کلید API یکی نیست.',
  ROLE_REQUIRED: 'کلید فعلی نقش لازم را ندارد.',
});

export function mergeAnswers(text, answers = {}) {
  const extra = [];
  const rest = {};
  for (const [id, value] of Object.entries(answers)) {
    const v = String(value ?? '').trim();
    if (!v) continue;
    if (TEXT_MERGED_CLARIFICATIONS.includes(id)) {
      // An exit answer without the keyword would be read as another entry rule.
      extra.push(id === 'exit_rule' && !/خروج|exit/i.test(v) ? `خروج ${v}` : v);
    } else rest[id] = v;
  }
  return { text: [String(text).trim(), ...extra].join(' ').trim(), answers: rest };
}

export function mountStrategyPanel({ root, doc, client, announce }) {
  const state = { text: '', answers: {}, result: null, candidate: null, validation: null, error: null, decisionError: null };
  const input = h(doc, 'textarea', { id: 'strategy-text', rows: '3', dir: 'rtl', 'aria-label': 'شرح استراتژی به زبان فارسی', placeholder: 'مثلاً: وقتی RSI زیر ۳۰ رفت بخر، خروج RSI بالای ۷۰ — یا: کراس EMA 20 و 50 روزانه با حد ضرر ۲٪' });
  const designBtn = h(doc, 'button', { type: 'button', class: 'button primary', id: 'strategy-design', text: 'طراحی', onclick: () => design(input.value, {}) });
  const out = h(doc, 'div', { class: 'strategy-result', id: 'strategy-result', 'aria-live': 'polite' });
  root.appendChild(h(doc, 'div', { class: 'strategy-panel' },
    h(doc, 'h2', { class: 'w2-title', text: 'طراح استراتژی (زبان طبیعی → RSL-1)' }),
    h(doc, 'p', { class: 'w2-hint', text: 'گرامر قالبی قطعی، نه مدل زبانی. اگر درخواست مبهم باشد، به‌جای حدس سؤال می‌پرسد.' }),
    input, h(doc, 'div', { class: 'w2-row' }, designBtn), out));

  async function design(text, answers) {
    state.text = text;
    state.answers = answers;
    const req = mergeAnswers(text, answers);
    designBtn.disabled = true;
    clear(out);
    out.appendChild(h(doc, 'p', { class: 'w2-status', text: 'در حال طراحی…' }));
    try {
      state.result = await client.ai.strategyDesign({ text: req.text, answers: req.answers }) /* SEC-016: the key's principal is the author; no body actor */;
      state.candidate = state.result.candidate_id ? state.result : null;
      state.error = null;
      render();
      announce?.(state.result.state === 'needs_clarification' ? 'طراح استراتژی سؤال دارد' : 'کاندید استراتژی ساخته شد');
    } catch (error) {
      state.error = error;
      clear(out);
      out.appendChild(refusalBox(doc, error));
    } finally {
      designBtn.disabled = false;
    }
    return state.result;
  }

  function stateMachine(current) {
    const list = h(doc, 'ol', { class: 'sm-states', id: 'strategy-states', 'aria-label': 'ماشین حالت کاندید' });
    const order = CANDIDATE_STATES.map((s) => s.id);
    const idx = order.indexOf(current);
    for (const s of CANDIDATE_STATES) {
      const i = order.indexOf(s.id);
      const cls = s.id === current ? 'current' : (idx >= 0 && i < idx && s.id !== 'rejected' ? 'done' : '');
      list.appendChild(h(doc, 'li', { class: `sm-state ${cls}`, dataset: { state: s.id }, 'aria-current': s.id === current ? 'step' : null, text: s.fa }));
    }
    if (TERMINAL_EXTRA[current]) list.appendChild(h(doc, 'li', { class: 'sm-state current bad', dataset: { state: current }, 'aria-current': 'step', text: TERMINAL_EXTRA[current] }));
    return list;
  }

  function clarificationForm(r) {
    const form = h(doc, 'form', { class: 'strategy-clarify', id: 'strategy-clarify' });
    const fields = {};
    for (const q of r.clarifications) {
      let field;
      if (q.choices?.length) {
        field = h(doc, 'select', { id: `clarify-${q.id}`, dataset: { q: q.id } }, h(doc, 'option', { value: '', text: '— انتخاب —' }), q.choices.map((c) => h(doc, 'option', { value: c, text: c })));
      } else {
        field = h(doc, 'input', { id: `clarify-${q.id}`, type: 'text', dataset: { q: q.id }, dir: 'rtl', placeholder: q.id === 'exit_rule' ? 'مثلاً: RSI بالای ۷۰ یا حد ضرر ۲٪' : '' });
      }
      fields[q.id] = field;
      form.appendChild(h(doc, 'label', { class: `w2-field ${q.blocking ? 'blocking' : ''}`, dataset: { q: q.id } },
        h(doc, 'span', { text: `${q.question_fa}${q.blocking ? ' (الزامی)' : ' (اختیاری)'}` }), field));
    }
    form.appendChild(h(doc, 'button', { type: 'submit', class: 'button primary', id: 'strategy-answer', text: 'ارسال پاسخ‌ها' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const answers = { ...state.answers };
      for (const [id, el] of Object.entries(fields)) if (el.value.trim()) answers[id] = el.value.trim();
      design(state.text, answers);
    });
    return form;
  }

  function render() {
    const r = state.result;
    clear(out);
    out.appendChild(stateMachine(r.state));
    if (r.assumptions?.length) out.appendChild(h(doc, 'p', { class: 'w2-hint', id: 'strategy-assumptions', text: `فرض‌ها: ${r.assumptions.join('؛ ')}` }));
    if (r.state === 'needs_clarification') {
      out.appendChild(h(doc, 'h3', { class: 'ai-section-title', text: 'سؤال‌های شفاف‌سازی' }));
      out.appendChild(clarificationForm(r));
      return;
    }
    const c = state.candidate ?? r;
    out.appendChild(h(doc, 'section', { class: 'ai-section', id: 'strategy-hypothesis' },
      h(doc, 'h3', { class: 'ai-section-title', text: 'فرضیه' }),
      h(doc, 'p', { text: c.hypothesis?.statement_fa ?? '' }),
      h(doc, 'p', { class: 'w2-hint', text: `ابطال‌پذیری: ${c.hypothesis?.falsification_fa ?? ''}` }),
      h(doc, 'p', { class: 'w2-hint', text: `تایم‌فریم: ${c.hypothesis?.timeframe ?? '—'}` })));
    const rsl = h(doc, 'textarea', { id: 'strategy-rsl', class: 'mono', rows: String(Math.max(4, (c.rsl ?? '').split('\n').length)), dir: 'ltr', spellcheck: 'false', 'aria-label': 'برنامه RSL-1', value: c.rsl ?? '' });
    const vbox = h(doc, 'div', { id: 'strategy-validation' });
    const renderValidation = (v) => {
      clear(vbox);
      vbox.appendChild(v?.ok
        ? h(doc, 'p', { class: 'w2-ok', dataset: { ok: 'true' }, text: `معتبر (${v.dsl_version}) · ${faNumber(v.nodes, 0)} گره · digest ${String(v.source_digest).slice(0, 12)}` })
        : h(doc, 'p', { class: 'w2-refusal refused', dataset: { ok: 'false', code: v?.code ?? '' }, text: `نامعتبر: ${v?.code ?? ''} ${v?.line ? `(سطر ${v.line}، ستون ${v.col})` : ''} — ${v?.message ?? ''}` }));
    };
    renderValidation(c.validation);
    out.appendChild(h(doc, 'section', { class: 'ai-section' },
      h(doc, 'h3', { class: 'ai-section-title', text: 'پیش‌نمایش برنامه RSL-1 (اجرا نمی‌شود؛ فقط کامپایلر بالادست اعتبارسنجی می‌کند)' }),
      rsl,
      h(doc, 'div', { class: 'w2-row' }, h(doc, 'button', { type: 'button', class: 'button', id: 'strategy-validate', text: 'اعتبارسنجی', onclick: async () => {
        try {
          state.validation = await client.ai.strategyValidate(rsl.value);
          renderValidation(state.validation);
        } catch (error) {
          clear(vbox);
          vbox.appendChild(refusalBox(doc, error));
        }
      } })),
      vbox));
    if (c.sandbox) {
      out.appendChild(h(doc, 'p', { class: 'w2-hint', id: 'strategy-sandbox', text: `اجرای آزمایشی روی ${faNumber(c.sandbox.bars, 0)} کندل ${c.sandbox.data}: ${faNumber(c.sandbox.entries, 0)} ورود، ${faNumber(c.sandbox.exits, 0)} خروج — ${c.sandbox.note}` }));
    }
    if (c.duplicate_of) out.appendChild(h(doc, 'p', { class: 'w2-hint', text: `تکراری از ${c.duplicate_of}` }));
    if (c.candidate_id) out.appendChild(actions(c));
    if (c.history?.length) {
      out.appendChild(h(doc, 'ol', { class: 'w2-history', id: 'strategy-history' }, c.history.map((e) => h(doc, 'li', { text: `${e.from} → ${e.to} · ${e.actor}${e.note ? ` · ${e.note}` : ''}` }))));
    }
  }

  function actions(c) {
    const box = h(doc, 'div', { class: 'strategy-actions' });
    const msg = h(doc, 'div', { id: 'strategy-action-result' });
    const run = async (fn) => {
      clear(msg);
      try {
        state.candidate = await fn();
        state.result = { ...state.result, ...state.candidate };
        state.decisionError = null;
        render();
      } catch (error) {
        state.decisionError = error;
        const reason = error?.aiCode ?? error?.code;
        msg.appendChild(refusalBox(doc, error, REFUSAL_HINTS[reason] ?? (isAuthRefusal(error) ? 'کلید API با نقش لازم را در «تنظیمات» وارد کنید.' : '')));
      }
    };
    // SEC-016: who decides is the principal behind the API key, never a name typed in the body.
    const who = h(doc, 'p', { class: 'w2-hint', id: 'strategy-actor-note', text: 'بازبین/تأییدکننده = هویت کلید API همین نشست (بازبینی: نقش reviewer؛ تصمیم: نقش approver، متفاوت از نویسنده و بازبین).' });
    const rationale = h(doc, 'input', { id: 'strategy-rationale', type: 'text', placeholder: 'دلیل تصمیم', 'aria-label': 'دلیل تصمیم' });
    const decide = (decision) => run(() => client.ai.candidateDecision(c.candidate_id, { decision, actor_kind: 'human', rationale: rationale.value }));
    const backtestNote = c.backtest ? h(doc, 'p', { class: 'w2-hint', id: 'strategy-backtest-status', dataset: { status: c.backtest.status ?? '' }, text: `بک‌تست: ${c.backtest.status}${c.backtest.reason ? ` — ${c.backtest.reason}` : ''}${c.backtest.message ? ` — ${c.backtest.message}` : ''}` }) : null;
    box.append(
      h(doc, 'h3', { class: 'ai-section-title', text: `کاندید ${c.candidate_id}` }),
      h(doc, 'div', { class: 'w2-row' },
        h(doc, 'button', { type: 'button', class: 'button', id: 'strategy-backtest', text: 'درخواست بک‌تست', onclick: () => run(() => client.ai.candidateBacktest(c.candidate_id)) }),
        h(doc, 'button', { type: 'button', class: 'button', id: 'strategy-review', text: 'ارسال برای بازبینی انسانی', disabled: !['candidate', 'backtest_attached'].includes(c.state), onclick: () => run(() => client.ai.candidateReview(c.candidate_id)) })),
      backtestNote,
      h(doc, 'fieldset', { class: 'menu-section strategy-decision' },
        h(doc, 'legend', { text: 'تصمیم انسانی (نیازمند شواهد بک‌تست)' }),
        who, rationale,
        h(doc, 'button', { type: 'button', class: 'button', id: 'strategy-approve', text: 'تأیید', onclick: () => decide('approve') }),
        h(doc, 'button', { type: 'button', class: 'button ghost', id: 'strategy-reject', text: 'رد', onclick: () => decide('reject') })),
      msg);
    return box;
  }

  return { state, design };
}
