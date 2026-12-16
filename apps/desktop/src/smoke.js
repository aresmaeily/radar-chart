'use strict';
/**
 * Opt-in self-check (RADAR_DESKTOP_SMOKE=1): waits for the chart app to report
 * ready inside the real Electron renderer, inspects the isolation boundary and
 * the rendered canvas, prints one `RADAR_SMOKE <json>` line, and quits.
 * Used by test/electron-smoke.test.js; never enabled in a normal launch.
 */
const PROBE = `(async () => {
  const t0 = Date.now();
  while (!(window.radarApp && window.radarApp.getState().status === 'ready')) {
    if (Date.now() - t0 > 20000) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const canvases = [...document.querySelectorAll('#chart-grid canvas')];
  let painted = 0;
  for (const c of canvases) {
    try {
      const ctx = c.getContext('2d');
      if (!ctx || !c.width || !c.height) continue;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 16) if (d[i] !== 0) painted++;
    } catch (e) {}
  }
  let evalBlocked = false;
  try { (0, eval)('1'); } catch (e) { evalBlocked = true; }
  let inlineBlocked = true;
  const s = document.createElement('script');
  s.textContent = 'window.__inlineRan = true';
  document.body.appendChild(s);
  await new Promise((r) => setTimeout(r, 50));
  if (window.__inlineRan) inlineBlocked = false;
  // When the sidecar is on, wait for it and call it the way an API client would.
  let sidecarHealth = null;
  if (window.radarDesktop) {
    const t1 = Date.now();
    let st = await window.radarDesktop.getSidecarStatus();
    while (st.state === 'starting' && Date.now() - t1 < 30000) {
      await new Promise((r) => setTimeout(r, 250));
      st = await window.radarDesktop.getSidecarStatus();
    }
    const conn = await window.radarDesktop.getSidecarConnection();
    if (conn) {
      try {
        const res = await fetch(conn.baseUrl + '/health');
        const body = await res.json();
        sidecarHealth = { status: res.status, product: body.product, dataClass: body.data_class, gates: body.gates, connectionKeys: Object.keys(conn).sort() };
        // Authenticated write through the proxy: the renderer sends NO key; the
        // main process injects the per-launch principal's key (Agent 8 auth).
        const w = await fetch(conn.baseUrl + '/v1/lifecycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ strategy_id: 'desktop-smoke-' + Date.now() }) });
        const wb = await w.text();
        sidecarHealth.authWrite = { status: w.status, principalDesktopLocal: wb.includes('desktop-local') };
      } catch (e) {
        sidecarHealth = { error: String(e) };
      }
    }
  }
  let apiWithoutSidecar = null;
  if (!sidecarHealth) {
    try { const r = await fetch('/v1/health'); apiWithoutSidecar = r.status; } catch (e) { apiWithoutSidecar = String(e); }
  }
  return {
    sidecarHealth,
    apiWithoutSidecar,
    status: window.radarApp ? window.radarApp.getState().status : 'missing',
    origin: location.origin,
    href: location.href,
    dir: document.documentElement.dir,
    lang: document.documentElement.lang,
    title: document.title,
    hasRequire: typeof window.require !== 'undefined',
    hasProcess: typeof window.process !== 'undefined',
    desktopApi: window.radarDesktop ? Object.keys(window.radarDesktop).sort() : null,
    desktopApiFrozen: window.radarDesktop ? Object.isFrozen(window.radarDesktop) : null,
    info: window.radarDesktop ? await window.radarDesktop.getInfo() : null,
    sidecar: window.radarDesktop ? await window.radarDesktop.getSidecarStatus() : null,
    canvases: canvases.length,
    paintedSamples: painted,
    evalBlocked,
    inlineBlocked,
    trustBadge: document.getElementById('trust-badge')?.textContent ?? null,
    pwa: window.__radarPwa ?? null,
    swController: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
  };
})()`;

function runSmoke({ app, win, log }) {
  const errors = [];
  win.webContents.on('console-message', (event, ...rest) => {
    const level = event?.level ?? rest[0];
    const message = event?.message ?? rest[1];
    if (level === 'error' || level === 3) errors.push(String(message));
  });
  const finish = (result) => {
    process.stdout.write(`RADAR_SMOKE ${JSON.stringify(result)}\n`);
    setTimeout(() => app.quit(), 100);
  };
  const timer = setTimeout(() => finish({ ok: false, error: 'smoke-timeout', consoleErrors: errors }), 45000);
  win.webContents.once('did-finish-load', async () => {
    try {
      const result = await win.webContents.executeJavaScript(PROBE, true);
      // Navigation and window.open must be refused by the main process.
      await win.webContents.executeJavaScript("window.open('http://example.com/'); location.href = 'http://example.com/'; 1", true).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      result.urlAfterNavigationAttempt = win.webContents.getURL();
      result.windowCount = require('electron').BrowserWindow.getAllWindows().length;
      clearTimeout(timer);
      finish({ ok: true, ...result, consoleErrors: errors });
    } catch (err) {
      clearTimeout(timer);
      log('smoke failed', err.message);
      finish({ ok: false, error: err.message, consoleErrors: errors });
    }
  });
}

module.exports = { runSmoke };
