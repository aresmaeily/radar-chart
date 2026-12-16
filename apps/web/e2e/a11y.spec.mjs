/**
 * Keyboard, ARIA and contrast on the built app (I5: real browser, real
 * keyboard). The contrast check is our own WCAG 2.x computation over every
 * visible text node, in both themes — no external axe dependency.
 */
import { test, expect } from '@playwright/test';
import { openApp, expectNoErrors, frames } from './helpers.mjs';

/** Tab through the page, recording what receives focus and how it looks. */
async function tabWalk(page, presses = 90) {
  const seen = [];
  for (let i = 0; i < presses; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const key = el.id ? `#${el.id}` : el.dataset.tool ? `tool:${el.dataset.tool}` : el.dataset.tf ? `tf:${el.dataset.tf}` : el.dataset.symbol ? `wl:${el.closest('tr')?.dataset.symbol}` : `${el.tagName.toLowerCase()}.${el.className}`;
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1) || /inset 0px 0px 0px [12]px/.test(cs.boxShadow) || cs.boxShadow.includes('rgb');
      return { key, ring, visible: r.width > 0 && r.height > 0, name: el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim() || el.getAttribute('placeholder') || '' };
    });
    if (!info) continue;
    if (seen.length && seen[0].key === info.key && seen.length > 5) break; // wrapped around
    seen.push(info);
  }
  return seen;
}

test('Tab order follows the visual order, every stop is visible, named and shows a focus ring', async ({ page }) => {
  const { errors } = await openApp(page);
  // Start sequential navigation from the top of the document (a click would
  // move Chromium's focus-navigation starting point to wherever it landed).
  await page.evaluate(() => { document.activeElement?.blur(); window.getSelection()?.removeAllRanges(); });
  const stops = await tabWalk(page);
  const keys = stops.map((s) => s.key);
  // the skip link comes first and jumps to the charts
  expect(keys[0]).toBe('a.skip-link');
  const order = ['a.skip-link', '#symbol-search', 'tf:1m', '#timeframe-select', '#chart-type-button', '#indicators-button', '#layout-button', '#replay-button', '#theme-toggle', 'tool:cursor', '#chart-slot-chart-1', '#tab-watchlist', '#calendar-toggle', '#digits-toggle'];
  let last = -1;
  for (const k of order) {
    const i = keys.indexOf(k);
    expect(i, `${k} reachable by Tab (got ${keys.join(' › ')})`).toBeGreaterThan(-1);
    expect(i, `${k} after the previous landmark`).toBeGreaterThan(last);
    last = i;
  }
  // roving tabindex: the 17-tool toolbar is ONE tab stop, the tab list is ONE tab stop
  expect(keys.filter((k) => k.startsWith('tool:')).length).toBe(1);
  expect(keys.filter((k) => k.startsWith('#tab-')).length).toBe(1);
  for (const s of stops) {
    if (s.key === 'a.skip-link') continue;
    expect(s.visible, `${s.key} visible when focused`).toBe(true);
    expect(s.ring, `${s.key} shows a focus indicator`).toBe(true);
    expect(s.name.length, `${s.key} has an accessible name`).toBeGreaterThan(0);
  }
  // the skip link moves focus to the chart area
  // (activated twice: the second time the URL fragment is already #chart-grid,
  // so plain fragment navigation would no longer move focus)
  for (let i = 0; i < 2; i += 1) {
    await page.locator('a.skip-link').focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('chart-grid');
  }
  expectNoErrors(errors);
});

test('ARIA: roles, states and relationships resolve; every control has a name', async ({ page }) => {
  const { errors } = await openApp(page);
  const report = await page.evaluate(() => {
    const problems = [];
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const nameOf = (el) => {
      const labelled = el.getAttribute('aria-labelledby');
      if (labelled) return labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
      if (el.id) { const lab = document.querySelector(`label[for="${el.id}"]`); if (lab?.textContent.trim()) return lab.textContent.trim(); }
      const wrap = el.closest('label'); if (wrap && wrap.textContent.trim()) return wrap.textContent.trim();
      return (el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim();
    };
    for (const el of document.querySelectorAll('button, input, select, textarea, [role="tab"], [role="menuitemradio"], [role="option"]')) {
      if (!visible(el) || el.closest('[aria-hidden="true"]') || el.type === 'hidden') continue;
      if (!nameOf(el)) problems.push(`no accessible name: ${el.outerHTML.slice(0, 80)}`);
    }
    for (const el of document.querySelectorAll('[aria-controls]')) {
      for (const id of el.getAttribute('aria-controls').split(/\s+/)) if (!document.getElementById(id)) problems.push(`aria-controls → missing #${id}`);
    }
    for (const el of document.querySelectorAll('[aria-labelledby]')) {
      for (const id of el.getAttribute('aria-labelledby').split(/\s+/)) if (!document.getElementById(id)) problems.push(`aria-labelledby → missing #${id}`);
    }
    for (const tab of document.querySelectorAll('[role="tab"]')) {
      if (!['true', 'false'].includes(tab.getAttribute('aria-selected'))) problems.push(`tab without aria-selected: ${tab.id}`);
    }
    const roles = {
      topbar: document.querySelector('.topbar')?.getAttribute('role'),
      drawing: document.getElementById('drawing-toolbar')?.getAttribute('role'),
      drawingOrientation: document.getElementById('drawing-toolbar')?.getAttribute('aria-orientation'),
      tablist: document.querySelector('.tabs')?.getAttribute('role'),
      dialog: document.querySelector('#indicators-dialog [role="dialog"]')?.getAttribute('aria-modal'),
      combobox: document.getElementById('symbol-search')?.getAttribute('role'),
      trust: document.getElementById('trust-badge')?.getAttribute('role'),
      main: document.getElementById('chart-grid')?.tagName,
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      toolPressed: [...document.querySelectorAll('#drawing-toolbar [data-tool]')].every((b) => ['true', 'false'].includes(b.getAttribute('aria-pressed'))),
      slotRegion: document.querySelector('.chart-slot')?.getAttribute('role'),
      slotLabel: document.querySelector('.chart-slot')?.getAttribute('aria-label'),
    };
    return { problems, roles };
  });
  expect(report.problems).toEqual([]);
  expect(report.roles).toMatchObject({ topbar: 'toolbar', drawing: 'toolbar', drawingOrientation: 'vertical', tablist: 'tablist', dialog: 'true', combobox: 'combobox', trust: 'status', main: 'MAIN', lang: 'fa', dir: 'rtl', toolPressed: true, slotRegion: 'region' });
  expect(report.roles.slotLabel).toMatch(/نمودار ۱|نمودار 1/);
  expectNoErrors(errors);
});

test('menus, dialog, toolbar and tabs are fully keyboard operable', async ({ page }) => {
  const { errors } = await openApp(page);
  const focused = () => page.evaluate(() => { const el = document.activeElement; return el?.id || el?.dataset?.tool || el?.dataset?.type || el?.tagName; });
  // chart-type menu: Enter opens on the checked item, arrows move, Enter picks, Escape restores focus
  await page.locator('#chart-type-button').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#chart-type-menu')).toBeVisible();
  await expect(page.locator('#chart-type-button')).toHaveAttribute('aria-expanded', 'true');
  expect(await focused()).toBe('candlestick');
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toBe('hollow-candles');
  await page.keyboard.press('End');
  expect(await focused()).toBe('point-and-figure');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.radarApp.getState().charts[0].chartType)).toBe('volume-candles');
  await page.locator('#chart-type-button').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#chart-type-menu')).toBeHidden();
  expect(await focused()).toBe('chart-type-button');

  // layout menu with arrows (RTL: ArrowLeft = next)
  await page.locator('#layout-button').focus();
  await page.keyboard.press('Enter');
  expect(await focused()).toBe('layout-1');
  await page.keyboard.press('ArrowLeft');
  expect(await focused()).toBe('layout-2h');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.radarApp.getState().layout === '2h');
  await page.keyboard.press('Escape');

  // indicators dialog: focus goes to search, typing filters, Enter on a result adds it, Escape returns focus
  await page.locator('#indicators-button').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#indicator-search')).toBeFocused();
  await page.keyboard.type('RSI');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focusedIndicator = await page.evaluate(() => document.activeElement?.dataset?.indicator ?? document.activeElement?.dataset?.category ?? null);
  expect(focusedIndicator).not.toBeNull();
  await page.locator('#indicator-results [data-indicator="RSI"]').focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.radarApp.getState().charts.find((c) => c.id === window.radarApp.getState().activeChartId).indicators.map((i) => i.id))).toContain('RSI');
  await page.keyboard.press('Escape');
  await expect(page.locator('#indicators-dialog')).toBeHidden();
  await expect(page.locator('#indicators-button')).toBeFocused();

  // drawing toolbar: arrows move the roving stop, Enter activates the tool, Escape returns to cursor
  await page.locator('#drawing-toolbar [data-tool="cursor"]').focus();
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toBe('trend-line');
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toBe('ray');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.radarApp.getTool())).toBe('ray');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.radarApp.getTool())).toBe('cursor');
  expect(await page.locator('#drawing-toolbar [data-tool="ray"]').getAttribute('tabindex')).toBe('0');

  // side-panel tabs: arrows switch tab and panel
  await page.locator('#tab-watchlist').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#tab-objects')).toBeFocused();
  await expect(page.locator('#tab-objects')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#pane-objects')).toBeVisible();
  await expect(page.locator('#pane-watchlist')).toBeHidden();

  // symbol search via keyboard shortcut "/" and arrow selection
  await page.locator('#chart-slot-chart-1').focus();
  await page.keyboard.press('/');
  await expect(page.locator('#symbol-search')).toBeFocused();
  await page.keyboard.type('شستا');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.radarApp.getState().charts[0].symbol === 'شستا');
  expectNoErrors(errors);
});

/** WCAG relative luminance contrast of every visible text run, against its effective background. */
async function contrastFailures(page) {
  return page.evaluate(() => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
    const bgOf = (el) => {
      const layers = [];
      for (let n = el; n; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
      }
      let out = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i -= 1) out = blend(layers[i], out);
      return out;
    };
    const failures = [];
    let checked = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = t.textContent.trim();
      if (!text) continue;
      const el = t.parentElement;
      if (!el || el.closest('[hidden], [aria-hidden="true"], .sr-only, option, script, style, canvas')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      if (el.closest('button:disabled, [aria-disabled="true"]')) continue; // WCAG 1.4.3 exempts inactive controls
      let fg = parse(cs.color);
      if (!fg) continue;
      const bg = bgOf(el);
      if (fg.a < 1) fg = blend(fg, bg);
      // opacity on ancestors fades the text toward the background
      let op = 1;
      for (let n = el; n; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
      if (op < 1) fg = blend({ ...fg, a: op }, bg);
      const l1 = L(fg);
      const l2 = L(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const need = large ? 3 : 4.5;
      checked += 1;
      if (ratio + 1e-6 < need) failures.push({ text: text.slice(0, 30), ratio: Math.round(ratio * 100) / 100, need, fg: cs.color, where: el.className || el.tagName });
    }
    return { checked, failures };
  });
}

for (const theme of ['dark', 'light']) {
  test(`text contrast meets WCAG AA (4.5:1, 3:1 large) everywhere visible — ${theme} theme`, async ({ page }) => {
    const { errors } = await openApp(page);
    if (theme === 'light') await page.locator('#theme-toggle').click();
    await frames(page, 2);
    await expect(page.locator('#app')).toHaveAttribute('data-theme', theme);
    // include the replay bar, the objects/data tabs and an open menu
    await page.locator('#replay-button').click();
    let result = await contrastFailures(page);
    expect(result.checked).toBeGreaterThan(40);
    expect(result.failures, JSON.stringify(result.failures)).toEqual([]);
    await page.locator('#chart-type-button').click();
    result = await contrastFailures(page);
    expect(result.failures, JSON.stringify(result.failures)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.locator('#indicators-button').click();
    result = await contrastFailures(page);
    expect(result.failures, JSON.stringify(result.failures)).toEqual([]);
    await page.keyboard.press('Escape');
    for (const tab of ['objects', 'data', 'tools']) {
      await page.locator(`#tab-${tab}`).click();
      result = await contrastFailures(page);
      expect(result.failures, `${tab}: ${JSON.stringify(result.failures)}`).toEqual([]);
    }
    expectNoErrors(errors);
  });
}
