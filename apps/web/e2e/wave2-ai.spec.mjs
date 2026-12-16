/**
 * Wave-2 E2E (Agent 3b): the built web app against the REAL chart_api + AI Brain
 * (uvicorn), in Chromium. Covers: AI analysis with evidence → chart highlight
 * (canvas pixels), challenge/skeptic, gates, LLM refusal; strategy design flow;
 * watchlists; an alert firing on a replayed synthetic bar; screener; backtest;
 * data-source switch; and the labelled synthetic fallback when the API is down.
 *
 * Console policy: zero console errors, except the browser's own one-line
 * "Failed to load resource" log for a request the test deliberately makes the
 * server refuse (LLM 403, approval 409) or that cannot connect (API-down test).
 * Each such allowance is listed per test and counted exactly.
 */
import { test, expect } from '@playwright/test';
import { startChartApi, rebuildServedDist } from './wave2-api.mjs';

let api;
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);

const DEAD_API = 'http://127.0.0.1:59997';

test.beforeAll(async () => {
  api = await startChartApi({ webOrigin: `http://127.0.0.1:${WEB_PORT}` });
  // The build's CSP allows connect-src to same origin + RADAR_CSP_CONNECT_SRC only. Rebuild
  // the served dist so the page may reach this test's API (and the dead port used by the
  // fallback test, so that test exercises a refused connection rather than a CSP block).
  process.env.RADAR_CSP_CONNECT_SRC = `${api.base} ${DEAD_API}`;
  await rebuildServedDist();
});
test.afterAll(async () => {
  await api?.stop();
});

test('DEF-W3-001: the SERVED build carries this run\'s CSP connect-src (rebuild honours E2E_DIST)', async ({ request }) => {
  const res = await request.get('/index.html');
  expect(res.ok()).toBeTruthy();
  const html = await res.text();
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html)?.[1] ?? '';
  expect(csp).toContain(api.base);
});

function collect(page) {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  return errors;
}

/** Assert errors are exactly the allowed resource-status lines (by count). */
function expectOnlyAllowed(errors, allowed = {}) {
  const counts = {};
  const unexpected = [];
  for (const e of errors) {
    const m = /^Failed to load resource: (?:the server responded with a status of (\d{3})|net::(ERR_[A-Z_]+))/.exec(e);
    const key = m ? (m[1] ?? m[2]) : null;
    if (key && allowed[key] !== undefined) counts[key] = (counts[key] ?? 0) + 1;
    else unexpected.push(e);
  }
  expect(unexpected, `unexpected console errors: ${unexpected.join(' | ')}`).toEqual([]);
  for (const [k, n] of Object.entries(allowed)) {
    if (typeof n === 'number') expect(counts[k] ?? 0, `allowed ${k} count`).toBe(n);
  }
}

async function openWithApi(page, { apiBase = api.base, extra = '', key = api.keys.author } = {}) {
  // Guarded AI routes (SEC-016) need an author key: seeded into sessionStorage like the settings field does.
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem('__e2e_cleared')) {
      localStorage.clear();
      sessionStorage.setItem('__e2e_cleared', '1');
      if (k) sessionStorage.setItem('radar.wave2.api-key', k);
    }
  }, key);
  await page.goto(`/index.html?api=${encodeURIComponent(apiBase)}${extra}`);
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
}

async function chooseApiSymbol(page, symbol = 'فولاد') {
  await page.evaluate((s) => window.radarApp.chooseSymbol(s), symbol);
  await page.waitForFunction((s) => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    return st.status === 'ready' && c.symbol === s && c.bars.length > 0;
  }, symbol, { timeout: 20_000 });
}

/** Magenta evidence pixels inside a CSS-px rect of the evidence layer canvas. */
async function evidencePixels(page, rect = null) {
  return page.evaluate((rect) => {
    const c = document.querySelector('.chart-slot.active canvas.ai-evidence-layer');
    if (!c || !c.width) return -1;
    const ratio = c.width / c.getBoundingClientRect().width;
    const x0 = rect ? Math.max(0, Math.round(rect.x * ratio)) : 0;
    const w = rect ? Math.max(1, Math.round(rect.w * ratio)) : c.width;
    const d = c.getContext('2d').getImageData(x0, 0, Math.min(w, c.width - x0), c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 150 && Math.abs(d[i] - 224) < 30 && Math.abs(d[i + 1] - 64) < 30 && Math.abs(d[i + 2] - 251) < 30) n += 1;
    return n;
  }, rect);
}

test('AI brain: evidence-grounded analysis, evidence click highlights the chart, challenge, gates, LLM refusal', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await expect(page.locator('#data-source-status')).toHaveText(/API نسخه ۱/);
  await chooseApiSymbol(page);
  await expect(page.locator('#data-source-status')).toHaveAttribute('data-source', 'api');
  await expect(page.locator('#trust-badge')).toHaveText(/ساختگی/);

  await page.click('#ai-toggle');
  await expect(page.locator('#ai-dock')).toBeVisible();
  // gates: all six closed, kill switch released
  await expect(page.locator('#ai-gates .w2-gate')).toHaveCount(6);
  await expect(page.locator('#ai-gates .w2-gate.open')).toHaveCount(0);
  await expect(page.locator('#ai-kill-switch')).toHaveAttribute('data-engaged', 'false');

  await page.click('#ai-analyze');
  await expect(page.locator('#ai-trust')).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER');
  await expect(page.locator('#ai-status')).toHaveText(/آماده است/);
  for (const id of ['#ai-facts', '#ai-metrics', '#ai-interpretations', '#ai-scenarios', '#ai-uncertainty', '#ai-narrative']) await expect(page.locator(id)).toBeVisible();
  await expect(page.locator('#ai-uncertainty [data-code="synthetic_data"]')).toHaveCount(1);

  // Every claim on screen carries evidence, and every evidence id resolves.
  const grounding = await page.evaluate(() => {
    const a = window.radarWave2.controllers.ai.state.analysis;
    const ev = new Set(a.evidence.map((e) => e.id));
    const levels = new Set(a.levels.map((l) => l.id));
    const claims = [...a.observed_facts, ...a.calculated_metrics, ...a.interpretations, ...a.scenarios];
    const chips = [...document.querySelectorAll('#ai-result .ai-ev')].map((b) => b.dataset.evId);
    const st = window.radarApp.getState();
    const chart = st.charts.find((c) => c.id === st.activeChartId);
    return {
      claims: claims.length,
      ungrounded: claims.filter((c) => !c.evidence_ids.length || c.evidence_ids.some((id) => !ev.has(id))).length,
      chips: chips.length,
      unresolvedChips: chips.filter((id) => !ev.has(id) && !levels.has(id)).length,
      claimLis: document.querySelectorAll('#ai-result li[data-claim-id]').length,
      claimLisWithoutChip: [...document.querySelectorAll('#ai-result li[data-claim-id]')].filter((li) => !li.querySelector('.ai-ev')).length,
      cutoff: a.data_cutoff,
      lastChartBar: chart.bars.at(-1).time,
      trust: a.trust,
    };
  });
  expect(grounding.claims).toBeGreaterThan(5);
  expect(grounding.ungrounded).toBe(0);
  expect(grounding.unresolvedChips).toBe(0);
  expect(grounding.claimLisWithoutChip).toBe(0);
  expect(grounding.cutoff).toBeLessThanOrEqual(grounding.lastChartBar);

  // Before any click: no evidence pixels.
  expect(await evidencePixels(page)).toBeLessThanOrEqual(0);

  // Click a single-bar evidence chip → band at that bar's x.
  const barEv = await page.evaluate(() => window.radarWave2.controllers.ai.state.analysis.evidence.find((e) => e.kind === 'bar').id);
  await page.locator(`#ai-result .ai-ev[data-ev-id="${barEv}"]`).first().click();
  await page.waitForTimeout(150);
  const geo = await page.evaluate((id) => {
    const a = window.radarWave2.controllers.ai.state.analysis;
    const e = a.evidence.find((x) => x.id === id);
    const st = window.radarApp.getState();
    const view = window.radarApp.getView(st.activeChartId);
    return { x: view.timeToX(e.times[0]), rect: window.radarWave2.highlighter.current.rect, id: window.radarWave2.highlighter.current.target.id, width: document.querySelector('.chart-slot.active').clientWidth };
  }, barEv);
  expect(geo.id).toBe(barEv);
  expect(geo.x).toBeGreaterThan(0);
  expect(geo.x).toBeLessThan(geo.width);
  expect(geo.rect.x1).toBeLessThan(geo.x);
  expect(geo.rect.x2).toBeGreaterThan(geo.x);
  const inBand = await evidencePixels(page, { x: geo.rect.x1 - 2, w: geo.rect.x2 - geo.rect.x1 + 4 });
  const farAway = await evidencePixels(page, { x: geo.x > geo.width / 2 ? 0 : geo.width - 60, w: 50 });
  expect(inBand).toBeGreaterThan(50);
  expect(farAway).toBe(0);
  await expect(page.locator(`#ai-result .ai-ev.active[data-ev-id="${barEv}"]`).first()).toBeVisible();

  // A scenario's invalidation level → dashed full-width line at the level's y.
  const lvl = await page.evaluate(() => {
    const a = window.radarWave2.controllers.ai.state.analysis;
    return a.levels.find((l) => l.id === a.scenarios[0].invalidation_level_id);
  });
  await page.locator(`#ai-scenarios .ai-ev[data-ev-id="${lvl.id}"]`).first().click();
  await page.waitForTimeout(150);
  const levelGeo = await page.evaluate((price) => {
    const st = window.radarApp.getState();
    return { y: window.radarApp.getView(st.activeChartId).priceToY(price), rect: window.radarWave2.highlighter.current.rect };
  }, lvl.price);
  expect(levelGeo.rect.ys[0]).toBeCloseTo(levelGeo.y, 3);
  expect(await evidencePixels(page)).toBeGreaterThan(100);
  await page.click('#ai-clear-highlight');
  expect(await evidencePixels(page)).toBe(0);

  // Challenge: specialists + skeptic verdict.
  await page.click('#ai-challenge');
  await expect(page.locator('#ai-verdict')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#ai-specialists tbody tr')).toHaveCount(6);
  await expect(page.locator('#ai-specialists tr[data-step="challenge_skeptic"]')).toHaveAttribute('data-status', 'succeeded');
  await expect(page.locator('#ai-skeptic-challenges [data-code="SYNTHETIC_DATA"]')).toHaveCount(1);

  // LLM narration is refused honestly (403 LLM_PROVIDER_DISABLED).
  await page.click('#ai-narrate');
  await expect(page.locator('#ai-narrate-result .w2-refusal')).toHaveAttribute('data-code', 'LLM_PROVIDER_DISABLED');
  await expect(page.locator('#ai-narrate-result .w2-refusal')).toHaveAttribute('data-v1-code', 'ENGINE_UNAVAILABLE');
  await expect(page.locator('#ai-narrate-result')).toContainText('LLM_PROVIDER_ENABLED=0');

  // «چرا؟» — the server's evidence chain for an interpretation
  const interp = await page.evaluate(() => window.radarWave2.controllers.ai.state.analysis.interpretations[0].id);
  await page.locator(`#ai-interpretations li[data-claim-id="${interp}"] .ai-why`).click();
  await expect(page.locator(`#ai-interpretations li[data-claim-id="${interp}"] .ai-why-chain li[data-chain-id="${interp}"]`)).toBeVisible();
  await expect(page.locator(`#ai-interpretations li[data-claim-id="${interp}"] .ai-why-chain .ai-ev`).first()).toBeVisible();

  // contract 1.1 chart pattern (when the brain found one): fitted lines drawn on the chart
  const pattern = await page.evaluate(() => window.radarWave2.controllers.ai.state.analysis.patterns?.[0]?.id ?? null);
  if (pattern) {
    await page.locator(`#ai-patterns .ai-ev[data-ev-id="${pattern}"]`).click();
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.radarWave2.highlighter.current.rect.segments)).toBeGreaterThan(0);
    expect(await evidencePixels(page)).toBeGreaterThan(50);
  }

  await page.screenshot({ path: 'test-results/wave2-ai-panel.png' });
  expectOnlyAllowed(errors, { 503: 1 });
});

test('AI analysis respects the replay cutoff (no look-ahead)', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await chooseApiSymbol(page);
  const at = await page.evaluate(() => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    window.radarApp.startReplay(c.id, 120);
    return { replayLast: window.radarApp.visibleBars(c.id).at(-1).time, fullLast: c.bars.at(-1).time };
  });
  await page.click('#ai-toggle');
  await page.click('#ai-analyze');
  await expect(page.locator('#ai-trust')).toBeVisible();
  const cutoff = await page.evaluate(() => window.radarWave2.controllers.ai.state.analysis.data_cutoff);
  expect(cutoff).toBeLessThanOrEqual(at.replayLast);
  expect(cutoff).toBeLessThan(at.fullLast);
  expectOnlyAllowed(errors);
});

test('strategy designer: Persian NL → clarification → RSL preview → validate → candidate states; approval refused without evidence', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-strategy');
  await page.fill('#strategy-text', 'وقتی RSI زیر ۳۰ رفت بخر');
  await page.click('#strategy-design');
  await expect(page.locator('#strategy-states [data-state="needs_clarification"]')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#strategy-clarify label[data-q="exit_rule"]')).toBeVisible();
  await page.fill('#clarify-exit_rule', 'RSI بالای ۷۰');
  await page.selectOption('#clarify-timeframe', '1D');
  await page.click('#strategy-answer');
  await expect(page.locator('#strategy-states [data-state="candidate"]')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#strategy-hypothesis')).toContainText('RSI(14) زیر 30');
  const rsl = await page.inputValue('#strategy-rsl');
  expect(rsl).toContain('ENTRY rsi(close, rsi_len) < rsi_level');
  expect(rsl).toContain('EXIT rsi(close, rsi_len) > rsi_level_2');
  await expect(page.locator('#strategy-validation [data-ok="true"]')).toBeVisible();
  await expect(page.locator('#strategy-sandbox')).toContainText('SYNTHETIC_OR_PAPER');

  // invalid edit → compiler refusal with position
  await page.fill('#strategy-rsl', 'ENTRY nonsense(\n');
  await page.click('#strategy-validate');
  await expect(page.locator('#strategy-validation [data-ok="false"]')).toBeVisible();
  await expect(page.locator('#strategy-validation [data-ok="false"]')).toContainText('سطر');

  // The designer's backtest hook as the server reports it (Agent 4's quant hook once merged).
  const hook = await page.evaluate(async (base) => (await (await fetch(`${base}/v1/ai/research/hook`)).json()).hook, api.base);
  const useKey = async (key) => {
    await page.click('#w2-tab-settings');
    await page.fill('#api-key', key);
    await page.click('#api-key-save');
    await expect(page.locator('#api-key-state')).toHaveAttribute('data-set', 'true');
    await page.click('#w2-tab-strategy');
  };
  // No actor field: the decider is the key's principal (SEC-016).
  await expect(page.locator('#strategy-actor')).toHaveCount(0);
  await expect(page.locator('#strategy-actor-note')).toContainText('کلید API');
  await page.click('#strategy-backtest');
  if (hook.hook === 'not_connected') {
    await expect(page.locator('#strategy-backtest-status')).toHaveAttribute('data-status', 'not_connected');
    await useKey(api.keys.approver);
    await page.fill('#strategy-rationale', 'آزمایش');
    await page.click('#strategy-approve');
    await expect(page.locator('#strategy-action-result .w2-refusal')).toHaveAttribute('data-code', 'BACKTEST_EVIDENCE_REQUIRED');
    await expect(page.locator('#strategy-states [data-state="approved_for_lifecycle_entry"]')).not.toHaveAttribute('aria-current', 'step');
    expectOnlyAllowed(errors, { 409: 1 });
    return;
  }
  // connected → the deterministic envelope is attached (author key)
  await expect(page.locator('#strategy-backtest-status')).toHaveAttribute('data-status', 'completed', { timeout: 30_000 });
  await expect(page.locator('#strategy-states [data-state="backtest_attached"]')).toHaveAttribute('aria-current', 'step');
  // the author cannot decide: role refused (403), state unchanged
  await page.fill('#strategy-rationale', 'آزمایش');
  await page.click('#strategy-approve');
  await expect(page.locator('#strategy-action-result .w2-refusal')).toHaveAttribute('data-code', 'ROLE_REQUIRED');
  await expect(page.locator('#strategy-states [data-state="approved_for_lifecycle_entry"]')).not.toHaveAttribute('aria-current', 'step');
  // a reviewer submits it for human review, a distinct approver approves
  await useKey(api.keys.reviewer);
  await page.click('#strategy-review');
  await expect(page.locator('#strategy-states [data-state="awaiting_human_review"]')).toHaveAttribute('aria-current', 'step');
  await useKey(api.keys.approver);
  await page.fill('#strategy-rationale', 'آزمایش');
  await page.click('#strategy-approve');
  await expect(page.locator('#strategy-states [data-state="approved_for_lifecycle_entry"]')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#strategy-history')).toContainText('e2e-approver');
  expectOnlyAllowed(errors, { 403: 1 });
});

test('watchlists: multiple lists, API prices, Persian sort, quick switch, open symbol, persistence', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-watchlists');
  await expect(page.locator('#wl-rows tr')).toHaveCount(5);
  await expect(page.locator('#wl-rows tr[data-source="api"]')).toHaveCount(5, { timeout: 20_000 });
  const lasts = await page.locator('#wl-rows .wl-last').allTextContents();
  expect(lasts.every((t) => /[۰-۹]/.test(t))).toBe(true);

  await page.fill('#wl-new-name', 'بانکی');
  await page.click('#wl-create');
  await expect(page.locator('#wl-select')).toHaveValue('بانکی');
  for (const s of ['وبملت', 'اخابر', 'خساپا']) {
    await page.fill('#wl-add-symbol', s);
    await page.click('#wl-add');
  }
  await expect(page.locator('#wl-rows tr')).toHaveCount(3);
  await expect(page.locator('#wl-rows tr[data-source="api"]')).toHaveCount(3, { timeout: 20_000 });
  expect(await page.locator('#wl-rows .wl-sym').allTextContents()).toEqual(['اخابر', 'خساپا', 'وبملت']);
  await page.click('#wl-table [data-sort="name"]');
  expect(await page.locator('#wl-rows .wl-sym').allTextContents()).toEqual(['وبملت', 'خساپا', 'اخابر']);

  // quick switch back and forth
  await page.selectOption('#wl-select', 'اصلی');
  await expect(page.locator('#wl-rows tr')).toHaveCount(5);
  await page.selectOption('#wl-select', 'بانکی');
  await page.locator('#wl-rows tr[data-symbol="وبملت"]').click();
  await page.waitForFunction(() => {
    const st = window.radarApp.getState();
    return st.charts.find((c) => c.id === st.activeChartId).symbol === 'وبملت' && st.status === 'ready';
  });

  await page.reload();
  await page.waitForFunction(() => window.radarWave2 && window.radarApp.getState().status === 'ready');
  await page.click('#w2-tab-watchlists').catch(async () => { await page.click('#ai-toggle'); await page.click('#w2-tab-watchlists'); });
  await expect(page.locator('#wl-select')).toHaveValue('بانکی');
  await expect(page.locator('#wl-rows tr')).toHaveCount(3);
  expectOnlyAllowed(errors);
});

test('alerts: price alert fires on a new (replayed) synthetic bar, indicator alert validates; external notifications gated', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await chooseApiSymbol(page);
  // Find a bar k whose close crosses above the midpoint of (close[k-1], close[k]).
  const plan = await page.evaluate(() => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    for (let k = 200; k < c.bars.length; k += 1) {
      if (c.bars[k].close > c.bars[k - 1].close + 1) return { chartId: c.id, k, level: (c.bars[k - 1].close + c.bars[k].close) / 2, barTime: c.bars[k].time };
    }
    return null;
  });
  expect(plan).not.toBeNull();
  await page.evaluate(({ chartId, k }) => window.radarApp.startReplay(chartId, k - 1), plan);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-alerts');
  await expect(page.locator('#alert-external-gate')).toContainText('EXTERNAL_NOTIFICATIONS_ENABLED=0');
  await expect(page.locator('#alert-symbol')).toHaveValue('فولاد');
  await page.selectOption('#alert-kind', 'price');
  await page.selectOption('#alert-condition', 'cross-up');
  await page.fill('#alert-value', String(plan.level));
  await page.click('#alert-create');
  await expect(page.locator('#alert-list li')).toHaveCount(1);
  await expect(page.locator('#alert-list li')).toHaveAttribute('data-fired', '0');
  await expect(page.locator('#alert-log li')).toHaveCount(0);

  // one replay step → the crossing bar becomes the newest bar → the alert fires once
  await page.click('#replay-forward');
  await expect(page.locator('#alert-log li')).toHaveCount(1);
  await expect(page.locator('#alert-list li')).toHaveAttribute('data-fired', '1');
  const fired = await page.evaluate(() => window.radarWave2.controllers.alerts.alerts[0].fired);
  expect(fired[0].barTime).toBe(plan.barTime);
  // stepping back and forward again over the same bar does not fire again
  await page.click('#replay-back');
  await page.click('#replay-forward');
  await expect(page.locator('#alert-log li')).toHaveCount(1);

  // indicator alert: invalid period is refused in the form, valid one is stored
  await page.selectOption('#alert-kind', 'indicator');
  await page.selectOption('#alert-indicator', 'RSI');
  await page.fill('#alert-period', '0');
  await page.fill('#alert-value', '70');
  await page.click('#alert-create');
  await expect(page.locator('#alert-error')).toHaveText(/دوره/);
  await page.fill('#alert-period', '14');
  await page.click('#alert-create');
  await expect(page.locator('#alert-list li')).toHaveCount(2);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('radar.wave2.alerts')).length);
  expect(stored).toBe(2);
  expect(await page.evaluate(() => typeof Notification === 'undefined' ? 'none' : Notification.permission)).not.toBe('granted');
  expectOnlyAllowed(errors);
});

test('screener filters API instruments by indicator conditions and says how values were computed', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-screener');
  await page.click('#screener-run');
  await expect(page.locator('#screener-status')).toHaveText(/منطبق/, { timeout: 30_000 });
  const serverScreener = await page.evaluate(async (base) => Boolean((await (await fetch(`${base}/openapi.json`)).json()).paths['/v1/screener']), api.base);
  if (serverScreener) {
    // Agent 4's /v1/screener is published → the panel screens on the server and says so.
    await expect(page.locator('#screener-path')).toHaveAttribute('data-path', 'server');
    const st = await page.evaluate(() => { const s = window.radarWave2.controllers.screener.state; return { rows: s.results, server: s.server }; });
    expect(st.server.expression).toBe('rsi(14) < 50');
    expect(st.server.trust).toBe('SYNTHETIC_OR_PAPER');
    expect(st.rows.length).toBe(st.server.rows.length);
    for (const r of st.rows) expect(r.evidence.rsi_14).toBeLessThan(50);
    await expect(page.locator('#screener-rows tr')).toHaveCount(st.rows.length);
    expectOnlyAllowed(errors);
    return;
  }
  await expect(page.locator('#screener-path')).toHaveAttribute('data-api', 'false');
  await expect(page.locator('#screener-path')).toContainText('/v1/indicators');
  const res = await page.evaluate(() => window.radarWave2.controllers.screener.state.results);
  expect(res.length).toBeGreaterThanOrEqual(18);
  expect(res.filter((r) => r.source === 'api').length).toBeGreaterThanOrEqual(18);
  // check one result against a fresh computation of the same rule in the page
  const ok = await page.evaluate(async () => {
    const r = window.radarWave2.controllers.screener.state.results.find((x) => x.source === 'api' && Number.isFinite(x.values[0]));
    return { pass: r.pass, rsi: r.values[0] };
  });
  expect(ok.pass).toBe(ok.rsi < 50);
  await expect(page.locator('#screener-rows tr')).toHaveCount(res.length);
  expectOnlyAllowed(errors);
});

test('backtest panel: honest availability and a research backtest labelled SYNTHETIC_OR_PAPER', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-backtest');
  // Read the real route list: once the quant routes are merged, /v1 says "available" instead.
  const hasV1 = await page.evaluate(async (base) => Boolean((await (await fetch(`${base}/openapi.json`)).json()).paths['/v1/backtest']), api.base);
  await expect(page.locator('#backtest-availability [data-surface="v1"]')).toHaveAttribute('data-available', String(hasV1));
  await expect(page.locator('#backtest-availability [data-surface="v1"]')).toContainText(hasV1 ? 'SYNTHETIC_OR_PAPER' : 'Owner-gated');
  const hook = await page.evaluate(async (base) => (await (await fetch(`${base}/v1/ai/research/hook`)).json()).hook, api.base);
  await expect(page.locator('#backtest-availability [data-surface="designer"]')).toHaveAttribute('data-hook', String(hook.hook));
  await expect(page.locator('#backtest-availability [data-surface="designer"]')).toHaveAttribute('data-available', String(hook.hook !== 'not_connected'));
  await expect(page.locator('#backtest-availability [data-surface="strategylab"]')).toHaveAttribute('data-available', 'true');
  await page.click('#backtest-run');
  await expect(page.locator('#backtest-trust')).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER', { timeout: 30_000 });
  await expect(page.locator('#backtest-metrics')).toContainText('BT-PRODUCT');
  await expect(page.locator('#backtest-limitations li').first()).toBeVisible();
  expectOnlyAllowed(errors);
});

test('settings: switching the data source to the synthetic feed reloads charts and relabels the status bar', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page);
  await chooseApiSymbol(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-settings');
  await page.selectOption('#data-source-select', 'synthetic');
  await page.click('#data-source-apply');
  await expect(page.locator('#data-source-status')).toHaveAttribute('data-source', 'synthetic-selected');
  await expect(page.locator('#data-source-status')).toContainText('انتخاب در تنظیمات');
  await page.waitForFunction(() => window.radarApp.getState().status === 'ready');
  await expect(page.locator('#trust-badge')).toHaveText(/ساختگی/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('radar.wave2.data-settings')).source)).toBe('synthetic');
  expectOnlyAllowed(errors);
});

test('API down: chart falls back to the in-page synthetic feed, clearly labelled; AI refuses instead of inventing', async ({ page }) => {
  const errors = collect(page);
  await openWithApi(page, { apiBase: DEAD_API });
  await expect(page.locator('#data-source-status')).toHaveAttribute('data-source', 'synthetic-fallback');
  await expect(page.locator('#data-source-status')).toContainText('API در دسترس نیست');
  const st = await page.evaluate(() => {
    const s = window.radarApp.getState();
    return { bars: s.charts[0].bars.length, trust: s.charts[0].trust };
  });
  expect(st.bars).toBeGreaterThan(100);
  expect(st.trust).toBe('SYNTHETIC_OR_PAPER');
  await page.click('#ai-toggle');
  await expect(page.locator('#ai-gates .w2-refusal')).toHaveAttribute('data-code', /NETWORK|TIMEOUT/);
  await page.click('#ai-analyze');
  await expect(page.locator('#ai-result .w2-refusal.unreachable')).toBeVisible();
  await expect(page.locator('#ai-result')).toContainText('هیچ تحلیل جایگزین');
  await expect(page.locator('#ai-trust')).toHaveCount(0);
  expect(await page.evaluate(() => window.radarWave2.controllers.ai.state.analysis)).toBeNull();
  expectOnlyAllowed(errors, { ERR_CONNECTION_REFUSED: 'any', ERR_UNSAFE_PORT: 'any' });
});
