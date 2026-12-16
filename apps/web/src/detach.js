/**
 * D10 — detachable chart windows.
 *
 * A chart pane can be moved into its own window and back. The chart keeps its
 * id (`chart-N`) and its slot in the main layout the whole time; the main slot
 * shows a placeholder while the chart lives in the other window.
 *
 *   web      window.open(index.html?detached=<id>&owner=<token>) + BroadcastChannel
 *   desktop  window.radarDesktop.detachChart() → the Electron main process opens
 *            a BrowserWindow on app://radar/index.html?detached=<id> (placement,
 *            multi-monitor and persistence live in apps/desktop/src); the two
 *            renderers still talk over BroadcastChannel (same app://radar origin).
 *
 * Synchronised between main and child: symbol, timeframe, chart type,
 * drawings (per symbol, both ways), crosshair and visible time range (both
 * ways, following the main window's sync toggles).
 *
 * Lifecycle: closing the child (window close, the child's own button, the
 * main's "return" button) reattaches the chart; a child that stops sending
 * heartbeats (crashed, hung) is reattached by a watchdog; a chart removed from
 * the layout closes its child. Web keeps the list of detached chart ids in
 * localStorage and tries to reopen them on the next launch (popup blockers may
 * refuse that; the chart then simply stays attached and the user is told).
 *
 * The child never writes the main workspace: it runs on an in-memory storage
 * seeded with a one-chart copy of the main workspace.
 */

import { createWorkspace, serializeWorkspace } from '../../../packages/chart-core/src/workspace.js';

export const CHANNEL_NAME = 'radar-chart:detach:v1';
export const STORAGE_KEY = 'radar-chart:detached:v1';
export const WORKSPACE_KEY = 'radar-chart:workspace';
export const HEARTBEAT_MS = 1000;
export const HEARTBEAT_TIMEOUT_MS = 6000;
export const OPEN_TIMEOUT_MS = 10000;
export const MAX_DETACHED = 16;
const CHART_ID = /^[A-Za-z0-9_-]{1,64}$/;
const OWNER = /^[A-Za-z0-9_-]{1,64}$/;
const TYPES = new Set(['hello', 'snapshot', 'ping', 'bye', 'close', 'main-ready', 'state', 'drawings', 'crosshair', 'range']);
const MAX_DRAWINGS = 5000;

/** Reject anything that is not a well-formed detach message. Pure; tested in Node. */
export function validateMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return null;
  if (!TYPES.has(msg.type)) return null;
  if (msg.from !== 'main' && msg.from !== 'child') return null;
  if (typeof msg.owner !== 'string' || !OWNER.test(msg.owner)) return null;
  if (msg.type !== 'main-ready' && (typeof msg.chartId !== 'string' || !CHART_ID.test(msg.chartId))) return null;
  switch (msg.type) {
    case 'state': {
      const s = msg.state;
      if (!s || typeof s !== 'object') return null;
      for (const k of ['symbol', 'timeframe', 'chartType']) if (s[k] !== undefined && (typeof s[k] !== 'string' || s[k].length > 64)) return null;
      return msg;
    }
    case 'drawings':
      if (typeof msg.symbol !== 'string' || msg.symbol.length > 64 || !Array.isArray(msg.drawings) || msg.drawings.length > MAX_DRAWINGS) return null;
      return msg;
    case 'crosshair':
      if (msg.time !== null && !Number.isFinite(msg.time)) return null;
      return msg;
    case 'range': {
      const r = msg.range;
      if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to) || r.from > r.to) return null;
      return msg;
    }
    case 'snapshot':
      if (typeof msg.workspace !== 'string' || msg.workspace.length > 8 * 1048576) return null;
      return msg;
    default:
      return msg;
  }
}

/** The detached chart id requested by a page URL, or null. */
export function detachedChartIdFrom(search) {
  try {
    const p = new URLSearchParams(search ?? '');
    const id = p.get('detached');
    return id && CHART_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * A one-chart workspace for the child, made from the main workspace document:
 * the chart keeps its id; links are dropped (link groups are a main-window
 * concept); every symbol's drawings travel so a symbol change in the child
 * still shows that symbol's drawings.
 */
export function childWorkspaceText(mainDoc, chartId) {
  const chart = mainDoc?.charts?.find((c) => c.id === chartId);
  if (!chart) return null;
  const ws = createWorkspace({
    layout: '1',
    title: `RADAR CHART · ${chartId}`,
    sync: mainDoc.sync ?? {},
    charts: [{ ...chart, linkSymbol: null, linkTimeframe: null, drawings: [] }],
    drawingsBySymbol: mainDoc.drawingsBySymbol ?? {},
    prefs: mainDoc.prefs ?? {},
  });
  return serializeWorkspace(ws);
}

/** A Storage-shaped in-memory map (the child must never write the main workspace). */
export function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

export function loadDetachedList(storage) {
  try {
    const doc = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
    if (!doc || doc.version !== 1 || !Array.isArray(doc.charts)) return [];
    return [...new Set(doc.charts.filter((id) => typeof id === 'string' && CHART_ID.test(id)))].slice(0, MAX_DETACHED);
  } catch {
    return [];
  }
}

function saveDetachedList(storage, ids) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ version: 1, charts: [...ids] }));
  } catch {
    /* storage full / denied: detaching still works for this session */
  }
}

function randomToken(win) {
  const bytes = new Uint8Array(9);
  (win?.crypto ?? globalThis.crypto).getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function chartKey(model) {
  return model ? `${model.symbol}|${model.timeframe}|${model.chartType}` : '';
}

const fa = (app) => (app.getState().locale ?? 'fa') === 'fa';

/* ================================================================ main side */

/**
 * The main window's half. `app` is the mountApp api (needs api.d10 hooks).
 * `desktop` is window.radarDesktop when running inside the Electron shell.
 */
export function createDetachHost({ app, win, doc, storage, desktop = null, channel = null, owner = null, setInterval: si = globalThis.setInterval, clearInterval: ci = globalThis.clearInterval, now = () => Date.now() }) {
  if (!app?.d10) throw new Error('createDetachHost needs the D10 hooks of mountApp');
  const desktopMode = Boolean(desktop && typeof desktop.detachChart === 'function');
  const ownerId = owner ?? (desktopMode ? 'desktop' : ownerToken(win));
  const bc = channel ?? new win.BroadcastChannel(CHANNEL_NAME);
  const detached = new Map(); // chartId -> { window, openedAt, lastPing, hello, sentKey, appliedKey }
  const known = new Map(); // symbol -> JSON of the drawings both sides agree on
  const subscribed = new WeakSet();
  const log = [];
  const t = (a, b) => (fa(app) ? a : b);

  function post(type, chartId, extra = {}) {
    bc.postMessage({ type, from: 'main', owner: ownerId, chartId, ...extra });
  }

  function record(event, chartId, detail = '') {
    log.push({ at: now(), event, chartId, detail });
    if (log.length > 200) log.shift();
  }

  function persistList() {
    if (!desktopMode) saveDetachedList(storage, detached.keys());
  }

  function slotOf(chartId) {
    return doc.getElementById(`chart-slot-${chartId}`);
  }

  function syncPlaceholders() {
    for (const model of app.getState().charts) {
      const slot = slotOf(model.id);
      if (!slot) continue;
      let btn = slot.querySelector(':scope > .d10-detach-btn');
      if (!btn) {
        btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'd10-detach-btn';
        btn.textContent = '⧉';
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          detach(slot.dataset.chartId);
        });
        slot.appendChild(btn);
      }
      btn.title = t('جدا کردن نمودار در پنجره جدید', 'Detach chart into a new window');
      btn.setAttribute('aria-label', btn.title);
      btn.hidden = detached.has(model.id);
      let ph = slot.querySelector(':scope > .d10-placeholder');
      if (detached.has(model.id)) {
        if (!ph) {
          ph = doc.createElement('div');
          ph.className = 'd10-placeholder';
          ph.setAttribute('role', 'status');
          const text = doc.createElement('p');
          text.className = 'd10-placeholder-text';
          const back = doc.createElement('button');
          back.type = 'button';
          back.className = 'd10-reattach-btn';
          back.addEventListener('click', (event) => {
            event.stopPropagation();
            reattach(model.id, 'reattach-button');
          });
          ph.appendChild(text);
          ph.appendChild(back);
          slot.appendChild(ph);
        }
        ph.querySelector('.d10-placeholder-text').textContent = detached.get(model.id).hello
          ? t(`نمودار ${model.symbol} · ${model.timeframe} در پنجرهٔ جداگانه باز است`, `${model.symbol} · ${model.timeframe} is open in a separate window`)
          : t('در حال باز کردن پنجرهٔ جداگانه…', 'Opening the separate window…');
        ph.querySelector('.d10-reattach-btn').textContent = t('بازگرداندن به این‌جا', 'Return here');
        slot.classList.add('d10-detached');
      } else if (ph) {
        ph.remove();
        slot.classList.remove('d10-detached');
      }
    }
  }

  function subscribeViews() {
    for (const model of app.getState().charts) {
      const view = app.getView(model.id);
      if (!view || subscribed.has(view)) continue;
      subscribed.add(view);
      const id = model.id;
      view.subscribeCrosshair((p) => {
        if (detached.size === 0 || app.d10.hoverChartId() !== id) return;
        for (const cid of detached.keys()) post('crosshair', cid, { time: p ? p.time : null });
      });
      view.subscribeVisibleRange((range) => {
        if (detached.size === 0 || !range || app.d10.hoverChartId() !== id || !app.getState().sync.timeRange) return;
        for (const cid of detached.keys()) post('range', cid, { range: { from: Number(range.from), to: Number(range.to) } });
      });
    }
  }

  function sendState(chartId, entry) {
    const model = app.getState().charts.find((c) => c.id === chartId);
    const key = chartKey(model);
    if (!model || key === entry.sentKey || key === entry.appliedKey) {
      entry.sentKey = key;
      return;
    }
    entry.sentKey = key;
    post('state', chartId, { state: { symbol: model.symbol, timeframe: model.timeframe, chartType: model.chartType } });
  }

  function onRender() {
    const ids = new Set(app.getState().charts.map((c) => c.id));
    for (const id of [...detached.keys()]) if (!ids.has(id)) reattach(id, 'chart-removed-from-layout');
    syncPlaceholders();
    subscribeViews();
    for (const [id, entry] of detached) if (entry.hello) sendState(id, entry);
  }

  function snapshotFor(chartId) {
    const text = childWorkspaceText(app.d10.workspaceDocument(), chartId);
    return text;
  }

  async function detach(chartId, { displayId } = {}) {
    const model = app.getState().charts.find((c) => c.id === chartId);
    if (!model) return { ok: false, reason: 'unknown-chart' };
    if (detached.has(chartId)) return { ok: false, reason: 'already-detached' };
    if (detached.size >= MAX_DETACHED) return { ok: false, reason: 'too-many' };
    let handle = null;
    if (desktopMode) {
      const res = await desktop.detachChart(displayId === undefined ? { chartId } : { chartId, displayId });
      if (!res?.ok) {
        app.d10.toast(t('باز کردن پنجرهٔ جدا ممکن نشد', 'Could not open the detached window'));
        record('open-refused', chartId, res?.reason ?? '');
        return { ok: false, reason: res?.reason ?? 'refused' };
      }
    } else {
      // noopener: the child gets its own browsing context group (and renderer
      // process), so a crashed or hung child cannot take the main window down.
      // window.open then returns null by design; a popup blocker is detected by
      // the missing handshake (OPEN_TIMEOUT_MS → 'failed-to-open').
      const url = `index.html?detached=${encodeURIComponent(chartId)}&owner=${encodeURIComponent(ownerId)}`;
      win.open(url, '_blank', 'popup=yes,width=960,height=640,noopener');
    }
    detached.set(chartId, { window: handle, openedAt: now(), lastPing: 0, hello: false, sentKey: chartKey(model), appliedKey: null });
    record('detached', chartId);
    persistList();
    syncPlaceholders();
    return { ok: true, chartId };
  }

  function reattach(chartId, reason = 'closed') {
    const entry = detached.get(chartId);
    if (!entry) return false;
    detached.delete(chartId);
    record('reattached', chartId, reason);
    persistList();
    if (reason !== 'closed' && reason !== 'desktop-closed') post('close', chartId);
    if (entry.window && !entry.window.closed) {
      try { entry.window.close(); } catch { /* already gone */ }
    }
    if (desktopMode && reason !== 'desktop-closed') Promise.resolve(desktop.closeDetached?.({ chartId })).catch(() => {});
    if (reason === 'crashed' || reason === 'unresponsive') app.d10.toast(t('پنجرهٔ جدا از کار افتاد؛ نمودار به جای خود برگشت', 'The detached window failed; the chart is back in its slot'));
    if (reason === 'failed-to-open') app.d10.toast(t('پنجرهٔ جدا باز نشد (شاید مسدودکنندهٔ پاپ‌آپ)؛ نمودار در جای خود ماند', 'The detached window did not open (pop-up blocker?); the chart stays here'));
    if (app.getView(chartId)) app.d10.refresh(chartId);
    syncPlaceholders();
    return true;
  }

  function applyState(chartId, entry, s) {
    entry.appliedKey = `${s.symbol}|${s.timeframe}|${s.chartType}`;
    app.d10.setChart(chartId, s);
    const model = app.getState().charts.find((c) => c.id === chartId);
    entry.sentKey = chartKey(model);
  }

  function onMessage(event) {
    const msg = validateMessage(event?.data);
    if (!msg || msg.from !== 'child' || msg.owner !== ownerId) return;
    const id = msg.chartId;
    const entry = detached.get(id);
    switch (msg.type) {
      case 'hello': {
        if (!app.getState().charts.some((c) => c.id === id)) {
          post('close', id);
          return;
        }
        const e = entry ?? { window: null, openedAt: now(), lastPing: 0, hello: false, sentKey: null, appliedKey: null };
        if (!entry) {
          detached.set(id, e);
          record('adopted', id); // a child that outlived a main reload, or a desktop restore
          persistList();
        }
        e.hello = true;
        e.lastPing = now();
        e.sentKey = chartKey(app.getState().charts.find((c) => c.id === id));
        post('snapshot', id, { workspace: snapshotFor(id) });
        syncPlaceholders();
        return;
      }
      case 'ping':
        if (entry) entry.lastPing = now();
        else post('main-ready', id);
        return;
      case 'bye':
        reattach(id, 'closed');
        return;
      case 'state':
        if (entry) applyState(id, entry, msg.state);
        return;
      case 'drawings': {
        if (!entry) return;
        const json = JSON.stringify(msg.drawings);
        if (known.get(msg.symbol) === json) return;
        try {
          const applied = app.d10.setDrawings(msg.symbol, msg.drawings);
          known.set(msg.symbol, JSON.stringify(applied));
          // other children showing this symbol follow too
          for (const cid of detached.keys()) if (cid !== id) post('drawings', cid, { symbol: msg.symbol, drawings: applied });
        } catch (error) {
          record('drawings-refused', id, String(error?.message ?? error));
        }
        return;
      }
      case 'crosshair':
        if (!entry || !app.getState().sync.crosshair) return;
        for (const model of app.getState().charts) {
          const view = app.getView(model.id);
          if (!view) continue;
          if (msg.time === null) view.hideCrosshair();
          else view.showCrosshairAt(msg.time);
        }
        return;
      case 'range':
        if (!entry || !app.getState().sync.timeRange) return;
        for (const model of app.getState().charts) app.getView(model.id)?.setVisibleRange(msg.range);
        return;
      default:
    }
  }

  function watchdog() {
    const t0 = now();
    for (const [id, entry] of [...detached]) {
      if (entry.window && entry.window.closed) reattach(id, 'closed');
      else if (entry.hello && t0 - entry.lastPing > HEARTBEAT_TIMEOUT_MS) reattach(id, 'unresponsive');
      else if (!entry.hello && t0 - entry.openedAt > OPEN_TIMEOUT_MS) reattach(id, 'failed-to-open');
    }
  }

  bc.addEventListener('message', onMessage);
  const unsubscribeRender = app.subscribe(onRender);
  const unsubscribeDrawings = app.d10.onDrawingsChanged((symbol, list) => {
    if (detached.size === 0) return;
    const json = JSON.stringify(list);
    if (known.get(symbol) === json) return;
    known.set(symbol, json);
    for (const cid of detached.keys()) post('drawings', cid, { symbol, drawings: list });
  });
  const timer = si(watchdog, HEARTBEAT_MS);
  let unsubscribeDesktop = null;
  if (desktopMode && typeof desktop.onDetachEvent === 'function') {
    unsubscribeDesktop = desktop.onDetachEvent((ev) => {
      if (!ev || typeof ev.chartId !== 'string') return;
      if (ev.type === 'closed') {
        if (ev.reason === 'crashed') reattach(ev.chartId, 'crashed');
        else reattach(ev.chartId, 'desktop-closed');
        record('desktop-event', ev.chartId, ev.reason ?? '');
      }
    });
  }
  const unload = () => {
    if (!desktopMode) for (const id of detached.keys()) post('close', id);
  };
  win.addEventListener?.('pagehide', unload);

  onRender();
  post('main-ready', undefined);

  /** Web relaunch: reopen what was detached last time (may be refused by a popup blocker). */
  async function restore() {
    if (desktopMode) return []; // the Electron main process restores (with bounds and display)
    const ids = loadDetachedList(storage).filter((id) => app.getState().charts.some((c) => c.id === id));
    saveDetachedList(storage, []);
    const out = [];
    for (const id of ids) out.push({ chartId: id, ...(await detach(id)) });
    return out;
  }

  return {
    ownerId,
    detach,
    reattach,
    restore,
    isDetached: (id) => detached.has(id),
    list: () => [...detached.keys()],
    log,
    watchdog,
    destroy() {
      ci(timer);
      bc.removeEventListener('message', onMessage);
      unsubscribeRender?.();
      unsubscribeDrawings?.();
      unsubscribeDesktop?.();
      win.removeEventListener?.('pagehide', unload);
    },
  };
}

function ownerToken(win) {
  try {
    const s = win.sessionStorage;
    let v = s.getItem('radar-chart:detach-owner');
    if (!v || !OWNER.test(v)) {
      v = randomToken(win);
      s.setItem('radar-chart:detach-owner', v);
    }
    return v;
  } catch {
    return randomToken(win);
  }
}

/* =============================================================== child side */

/**
 * The child window's half, in two steps: `prepare()` (before mountApp) asks
 * the main window for the chart and returns the in-memory storage to mount
 * with; `attach(app)` wires sync after mounting.
 */
export function createDetachChild({ win, doc, chartId, owner, channel = null, setInterval: si = globalThis.setInterval, clearInterval: ci = globalThis.clearInterval, timeoutMs = 8000 }) {
  const bc = channel ?? new win.BroadcastChannel(CHANNEL_NAME);
  const known = new Map();
  let app = null;
  let snapshotSeen = false;
  let sentKey = null;
  let appliedKey = null;
  let hover = false;
  let closing = false;
  const queue = [];

  const post = (type, extra = {}) => bc.postMessage({ type, from: 'child', owner, chartId, ...extra });

  function prepare() {
    doc.documentElement.classList.add('radar-detached');
    return new Promise((resolve) => {
      let done = false;
      const finish = (text) => {
        if (done) return;
        done = true;
        ci(helloTimer);
        resolve(text ? memoryStorage({ [WORKSPACE_KEY]: text }) : null);
      };
      const onSnap = (event) => {
        const msg = validateMessage(event?.data);
        if (!msg || msg.from !== 'main' || msg.owner !== owner) return;
        if (msg.chartId !== chartId) return;
        if (msg.type === 'snapshot') {
          snapshotSeen = true;
          bc.removeEventListener('message', onSnap);
          finish(msg.workspace);
        } else if (msg.type === 'close') {
          finish(null);
        }
      };
      bc.addEventListener('message', onSnap);
      post('hello');
      const helloTimer = si(() => post('hello'), 250);
      setTimeout(() => finish(null), timeoutMs);
    });
  }

  function onMessage(event) {
    const msg = validateMessage(event?.data);
    if (!msg || msg.from !== 'main' || msg.owner !== owner) return;
    if (msg.type === 'main-ready') {
      post('hello');
      return;
    }
    if (msg.chartId !== chartId) return;
    if (!app) {
      queue.push(msg);
      return;
    }
    switch (msg.type) {
      case 'close':
        closing = true;
        win.close();
        return;
      case 'snapshot':
        return; // already mounted: later state arrives as 'state'/'drawings'
      case 'state': {
        appliedKey = `${msg.state.symbol}|${msg.state.timeframe}|${msg.state.chartType}`;
        app.d10.setChart(chartId, msg.state);
        sentKey = chartKey(app.getState().charts[0]);
        return;
      }
      case 'drawings': {
        const json = JSON.stringify(msg.drawings);
        if (known.get(msg.symbol) === json) return;
        try {
          known.set(msg.symbol, JSON.stringify(app.d10.setDrawings(msg.symbol, msg.drawings)));
        } catch { /* refused document: keep ours */ }
        return;
      }
      case 'crosshair': {
        if (!app.getState().sync.crosshair) return;
        const view = app.getView(chartId);
        if (msg.time === null) view?.hideCrosshair();
        else view?.showCrosshairAt(msg.time);
        return;
      }
      case 'range':
        if (app.getState().sync.timeRange) app.getView(chartId)?.setVisibleRange(msg.range);
        return;
      default:
    }
  }

  function attach(mounted) {
    app = mounted;
    const t = (a, b) => (fa(app) ? a : b);
    const model = app.getState().charts[0];
    sentKey = chartKey(model);
    doc.title = `${model.symbol} · ${model.timeframe} — ${t('پنجرهٔ جدا', 'detached')} — رادار چارت`;
    bc.addEventListener('message', onMessage);
    const slot = doc.getElementById(`chart-slot-${chartId}`);
    if (slot) {
      slot.addEventListener('pointerenter', () => { hover = true; });
      slot.addEventListener('pointerleave', () => { hover = false; });
      const back = doc.createElement('button');
      back.type = 'button';
      back.className = 'd10-detach-btn d10-return-btn';
      back.textContent = '⤶';
      back.title = t('بازگرداندن نمودار به پنجرهٔ اصلی', 'Return the chart to the main window');
      back.setAttribute('aria-label', back.title);
      back.addEventListener('click', (event) => {
        event.stopPropagation();
        closing = true;
        post('bye');
        win.close();
      });
      slot.appendChild(back);
    }
    const view = app.getView(chartId);
    view?.subscribeCrosshair((p) => {
      if (hover) post('crosshair', { time: p ? p.time : null });
    });
    view?.subscribeVisibleRange((range) => {
      if (hover && range && app.getState().sync.timeRange) post('range', { range: { from: Number(range.from), to: Number(range.to) } });
    });
    app.subscribe((state) => {
      const m = state.charts[0];
      const key = chartKey(m);
      doc.title = `${m.symbol} · ${m.timeframe} — ${t('پنجرهٔ جدا', 'detached')} — رادار چارت`;
      if (key === sentKey || key === appliedKey) {
        sentKey = key;
        return;
      }
      sentKey = key;
      post('state', { state: { symbol: m.symbol, timeframe: m.timeframe, chartType: m.chartType } });
    });
    app.d10.onDrawingsChanged((symbol, list) => {
      const json = JSON.stringify(list);
      if (known.get(symbol) === json) return;
      known.set(symbol, json);
      post('drawings', { symbol, drawings: list });
    });
    const beat = si(() => post('ping'), HEARTBEAT_MS);
    win.addEventListener('pagehide', () => {
      ci(beat);
      if (!closing) post('bye');
      closing = true;
    });
    for (const msg of queue.splice(0)) onMessage({ data: msg });
    post('ping');
    return { snapshotSeen };
  }

  return { prepare, attach, get app() { return app; } };
}

/**
 * Page bootstrap helper used by index.html. Returns { mode, storage, ready,
 * attach(app) } — `ready` resolves before mountApp may run.
 */
export function bootDetach({ win, doc }) {
  const chartId = detachedChartIdFrom(win.location.search);
  const desktop = win.radarDesktop ?? null;
  const hasChannel = typeof win.BroadcastChannel === 'function';
  if (chartId && hasChannel) {
    const params = new URLSearchParams(win.location.search);
    const owner = desktop ? 'desktop' : params.get('owner');
    if (owner && OWNER.test(owner)) {
      const child = createDetachChild({ win, doc, chartId, owner });
      return {
        mode: 'child',
        chartId,
        ready: child.prepare(),
        attach(app) {
          win.radarDetach = { mode: 'child', chartId, child };
          return child.attach(app);
        },
      };
    }
  }
  return {
    mode: 'main',
    ready: Promise.resolve(null),
    attach(app) {
      if (!hasChannel || !app?.d10) return null;
      const host = createDetachHost({ app, win, doc, storage: win.localStorage, desktop });
      win.radarDetach = { mode: 'main', host };
      host.restore();
      return host;
    },
  };
}
