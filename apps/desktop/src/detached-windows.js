'use strict';
/**
 * D10 — detached chart windows in the desktop shell.
 *
 * One BrowserWindow per detached chart, same hardened webPreferences and the
 * same app://radar origin as the main window, loading
 * app://radar/index.html?detached=<chartId>. The two renderers synchronise
 * over BroadcastChannel (apps/web/src/detach.js); this module owns what only
 * the main process can do:
 *
 *   - placement on a requested display (display-placement.js);
 *   - persistence of { chartId, bounds, displayId } in userData and restore on
 *     the next launch (a saved display that is gone → primary, clamped);
 *   - `display-removed` at runtime → affected windows move to primary, clamped;
 *   - lifecycle: user close / reattach → the main renderer is told
 *     (`detach:event` {type:'closed'}); a crashed child (render-process-gone)
 *     is logged, destroyed and reattached; quitting keeps the saved list.
 *
 * `screen` is injected (real electron.screen, or a provider in tests) and only
 * needs getAllDisplays/getPrimaryDisplay/on/removeListener.
 */
const fs = require('node:fs');
const path = require('node:path');
const { placeDetached, displayForBounds, findDisplay, relocateAfterDisplayChange, DETACHED_MIN } = require('./display-placement');

const CHART_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_WINDOWS = 16;
const SAVE_DEBOUNCE_MS = 250;

function isRect(r) {
  return Boolean(r) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k]));
}

/** Parse the saved file; anything malformed is dropped, never trusted. */
function parseDetachedState(raw) {
  let doc;
  try {
    doc = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return [];
  }
  if (!doc || doc.version !== 1 || !Array.isArray(doc.windows)) return [];
  const seen = new Set();
  const out = [];
  for (const w of doc.windows) {
    if (!w || typeof w.chartId !== 'string' || !CHART_ID.test(w.chartId) || seen.has(w.chartId)) continue;
    if (!isRect(w.bounds) || w.bounds.width < 100 || w.bounds.height < 100 || w.bounds.width > 20000 || w.bounds.height > 20000) continue;
    const displayId = Number.isFinite(w.displayId) || typeof w.displayId === 'string' ? w.displayId : null;
    seen.add(w.chartId);
    out.push({ chartId: w.chartId, bounds: { x: Math.round(w.bounds.x), y: Math.round(w.bounds.y), width: Math.round(w.bounds.width), height: Math.round(w.bounds.height) }, displayId, maximized: w.maximized === true });
    if (out.length >= MAX_WINDOWS) break;
  }
  return out;
}

class DetachedWindowManager {
  constructor({ BrowserWindow, screen, stateFile, startUrl, webPreferences, title = 'RADAR CHART', backgroundColor = '#0b0e12', log = () => {}, notify = () => {}, show = true, now = () => Date.now(), saveDebounceMs = SAVE_DEBOUNCE_MS }) {
    this.BrowserWindow = BrowserWindow;
    this.screen = screen;
    this.stateFile = stateFile;
    this.startUrl = startUrl;
    this.webPreferences = webPreferences;
    this.title = title;
    this.backgroundColor = backgroundColor;
    this.log = log;
    this.notify = notify;
    this.show = show;
    this.now = now;
    this.saveDebounceMs = saveDebounceMs;
    this.windows = new Map(); // chartId -> { win, displayId, crashed }
    this.shuttingDown = false;
    this.saveTimer = null;
    this.events = [];
    this.onDisplayRemoved = () => this.handleDisplayChange('display-removed');
    this.onDisplayMetrics = () => this.handleDisplayChange('display-metrics-changed');
    screen.on?.('display-removed', this.onDisplayRemoved);
    screen.on?.('display-metrics-changed', this.onDisplayMetrics);
  }

  record(event, chartId, detail = {}) {
    const e = { at: this.now(), event, chartId, ...detail };
    this.events.push(e);
    if (this.events.length > 200) this.events.shift();
    this.log('detached', event, chartId, JSON.stringify(detail));
    return e;
  }

  displays() {
    return { all: this.screen.getAllDisplays(), primary: this.screen.getPrimaryDisplay() };
  }

  /** Displays as the renderer may see them (ids and work areas only). */
  listDisplays() {
    const { all, primary } = this.displays();
    return all.map((d) => ({ id: d.id, primary: String(d.id) === String(primary.id), workArea: { ...d.workArea }, scaleFactor: d.scaleFactor ?? 1 }));
  }

  urlFor(chartId) {
    return `${this.startUrl}?detached=${encodeURIComponent(chartId)}`;
  }

  /**
   * Open (or focus) the window for a chart.
   * @returns {{ok:boolean, reason?:string, chartId?:string, bounds?:object, displayId?:any, fallback?:string|null}}
   */
  open(chartId, { displayId, bounds, maximized = false, restoring = false } = {}) {
    if (typeof chartId !== 'string' || !CHART_ID.test(chartId)) return { ok: false, reason: 'invalid-chart-id' };
    if (this.shuttingDown) return { ok: false, reason: 'shutting-down' };
    const existing = this.windows.get(chartId);
    if (existing && !existing.win.isDestroyed()) {
      existing.win.show?.();
      existing.win.focus?.();
      return { ok: true, chartId, existing: true, bounds: existing.win.getBounds(), displayId: existing.displayId, fallback: null };
    }
    if (this.windows.size >= MAX_WINDOWS) return { ok: false, reason: 'too-many' };
    const { all, primary } = this.displays();
    const placed = placeDetached({ bounds, displayId }, all, primary);
    const win = new this.BrowserWindow({
      ...placed.bounds,
      minWidth: DETACHED_MIN.width,
      minHeight: DETACHED_MIN.height,
      show: false,
      title: `${this.title} — ${chartId}`,
      backgroundColor: this.backgroundColor,
      autoHideMenuBar: true,
      webPreferences: this.webPreferences,
    });
    const entry = { win, displayId: placed.displayId, crashed: false };
    this.windows.set(chartId, entry);
    win.once('ready-to-show', () => {
      if (maximized) win.maximize();
      if (this.show) win.show();
    });
    const track = () => {
      if (win.isDestroyed()) return;
      const d = displayForBounds(win.getBounds(), this.screen.getAllDisplays());
      if (d) entry.displayId = d.id;
      this.scheduleSave();
    };
    win.on('move', track);
    win.on('resize', track);
    win.on('closed', () => {
      if (this.windows.get(chartId) !== entry) return;
      this.windows.delete(chartId);
      if (this.shuttingDown) return; // quitting: keep the saved list for the next launch
      if (entry.crashed) return; // already reported
      this.record('closed', chartId, { reason: entry.closeReason ?? 'user-closed' });
      this.saveNow();
      this.notify({ type: 'closed', chartId, reason: entry.closeReason ?? 'user-closed' });
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      if (details?.reason === 'clean-exit') return;
      entry.crashed = true;
      this.record('crashed', chartId, { reason: details?.reason ?? 'unknown', exitCode: details?.exitCode ?? null });
      this.windows.delete(chartId);
      this.saveNow();
      this.notify({ type: 'closed', chartId, reason: 'crashed', detail: details?.reason ?? 'unknown' });
      if (!win.isDestroyed()) win.destroy();
    });
    win.on('unresponsive', () => this.record('unresponsive', chartId));
    win.loadURL(this.urlFor(chartId));
    this.record(restoring ? 'restored' : 'opened', chartId, { bounds: placed.bounds, displayId: placed.displayId, fallback: placed.fallback });
    this.saveNow();
    return { ok: true, chartId, bounds: placed.bounds, displayId: placed.displayId, fallback: placed.fallback };
  }

  /** Close a chart's window because the main renderer took it back. */
  close(chartId, reason = 'reattach') {
    const entry = this.windows.get(chartId);
    if (!entry) return { ok: false, reason: 'not-open' };
    if (this.shuttingDown) return { ok: true, chartId, deferred: true };
    entry.closeReason = reason;
    if (!entry.win.isDestroyed()) entry.win.close();
    return { ok: true, chartId };
  }

  list() {
    return [...this.windows.entries()].filter(([, e]) => !e.win.isDestroyed()).map(([chartId, e]) => ({ chartId, bounds: e.win.getBounds(), displayId: e.displayId }));
  }

  /** Re-open what was detached at the last quit (bounds + display, with fallback). */
  restore() {
    const saved = this.load();
    const out = [];
    for (const w of saved) out.push(this.open(w.chartId, { bounds: w.bounds, displayId: w.displayId, maximized: w.maximized, restoring: true }));
    return out;
  }

  load() {
    try {
      return parseDetachedState(fs.readFileSync(this.stateFile, 'utf8'));
    } catch {
      return [];
    }
  }

  snapshot() {
    return {
      version: 1,
      windows: [...this.windows.entries()]
        .filter(([, e]) => !e.win.isDestroyed())
        .map(([chartId, e]) => ({
          chartId,
          bounds: e.win.isMaximized?.() || e.win.isFullScreen?.() ? e.win.getNormalBounds() : e.win.getBounds(),
          displayId: e.displayId,
          maximized: Boolean(e.win.isMaximized?.()),
        })),
    };
  }

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), this.saveDebounceMs);
  }

  /** Atomic write (tmp + rename). During shutdown the file is frozen. */
  saveNow() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.shuttingDown) return false;
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      const tmp = `${this.stateFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.snapshot()));
      fs.renameSync(tmp, this.stateFile);
      return true;
    } catch (err) {
      this.log('detached state not saved', err.message);
      return false;
    }
  }

  /** A display went away (or changed): windows on a missing display move to primary, clamped. */
  handleDisplayChange(cause) {
    if (this.shuttingDown) return [];
    const { all, primary } = this.displays();
    const current = [...this.windows.entries()].filter(([, e]) => !e.win.isDestroyed()).map(([key, e]) => ({ key, bounds: e.win.getBounds(), displayId: e.displayId }));
    const moves = relocateAfterDisplayChange(current, all, primary);
    for (const m of moves) {
      const entry = this.windows.get(m.key);
      if (!entry) continue;
      if (entry.win.isFullScreen?.()) entry.win.setFullScreen(false);
      if (entry.win.isMaximized?.()) entry.win.unmaximize();
      entry.win.setBounds(m.to.bounds);
      entry.displayId = m.to.displayId;
      this.record('moved-to-primary', m.key, { cause, from: m.from, to: m.to.bounds, displayId: m.to.displayId });
      this.notify({ type: 'moved', chartId: m.key, displayId: m.to.displayId, reason: cause });
    }
    // windows still on an existing display: keep their tracked display current
    for (const [, e] of this.windows) {
      if (e.win.isDestroyed() || findDisplay(all, e.displayId)) continue;
      const d = displayForBounds(e.win.getBounds(), all);
      if (d) e.displayId = d.id;
    }
    if (moves.length) this.saveNow();
    return moves;
  }

  /** Quit / main window closing: freeze the saved list, then close children. */
  beginShutdown() {
    if (this.shuttingDown) return;
    this.saveNow();
    this.shuttingDown = true;
    this.screen.removeListener?.('display-removed', this.onDisplayRemoved);
    this.screen.removeListener?.('display-metrics-changed', this.onDisplayMetrics);
    for (const [, e] of this.windows) if (!e.win.isDestroyed()) e.win.close();
  }
}

module.exports = { DetachedWindowManager, parseDetachedState, CHART_ID, MAX_WINDOWS };
