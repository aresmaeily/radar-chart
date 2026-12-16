/**
 * Application wiring for the RADAR CHART web product.
 *
 * Rules that a test would want to check live in the state machine (ui-state),
 * the chart core (packages/chart-core) and the controllers (panels,
 * drawing-overlay). This file turns state into DOM and DOM events into
 * actions. Its dependencies (document, chart factory, adapters, storage) are
 * injected, so the whole wiring runs against a DOM stub in Node and against the
 * real page in Chromium (apps/web/e2e).
 *
 * Persian-first: the page is RTL, dates are Jalali (Asia/Tehran) and digits are
 * Persian by default; both are user preferences persisted with the workspace.
 * Trust: the status bar always shows the series' trust label; synthetic data
 * is labelled synthetic/paper everywhere, never "live".
 */

import {
  Status,
  CHART_TYPES,
  initialState,
  reducer,
  chartById,
  statusMessage,
  trustBadge,
  timeframeOptions,
  indicatorCatalog,
  linkedTargets,
} from './ui-state.js';
import { ChartView, DERIVED_TYPES } from './chart-view.js';
import { DrawingOverlay, TOOLS, TOOL_BY_SHORTCUT } from './drawing-overlay.js';
import { chartFormatters, formatDate } from './jalali.js';
import { searchSymbols, formatNumber, formatPercent, digitsFor, toLatinDigits } from './persian.js';
import { loadSeries } from '../../../packages/chart-core/src/data/adapter.js';
import { DrawingStore, DrawingHistory, DrawingType, DrawingError, exportDrawings, importDrawings, MAX_IMPORT_DRAWINGS } from '../../../packages/chart-core/src/drawings.js';
import { LAYOUTS, LINK_GROUPS, createWorkspace, defaultPrefs, parseWorkspace, serializeWorkspace, WorkspaceStore } from '../../../packages/chart-core/src/workspace.js';
import { parseTimeframe, parseCustomTimeframe, timeframeSeconds, CUSTOM_INTERVAL_BOUNDS } from '../../../packages/chart-core/src/timeframe.js';
import { Trust } from '../../../packages/chart-core/src/trust.js';
import { phaseAt, getMarketCalendar } from '../../../packages/chart-core/src/calendar/sessions.js';
import { createMtfController, createPackageController, createReplayController, PANEL_SPEEDS } from './panels.js';
import { mountWorkspaceIO } from './workspace-io.js';

/** Every id the wiring expects to find in index.html. */
export const REQUIRED_IDS = Object.freeze([
  'app', 'chart-grid', 'status-line', 'trust-badge',
  'symbol-select', 'symbol-search', 'symbol-results',
  'timeframe-select', 'timeframe-quick', 'tf-custom-input', 'tf-custom-apply',
  'chart-type-select', 'chart-type-button', 'chart-type-label', 'chart-type-menu',
  'layout-buttons', 'layout-button', 'layout-label', 'layout-menu',
  'layout-1', 'layout-2v', 'layout-2h', 'layout-3', 'layout-4', 'layout-6', 'layout-8', 'layout-12', 'layout-16',
  'link-symbol', 'link-timeframe', 'workspace-export', 'workspace-import-input',
  'indicators-button', 'indicators-dialog', 'indicators-close', 'indicator-search', 'indicator-categories', 'indicator-results',
  'indicator-select', 'indicator-add', 'indicator-list',
  'drawing-toolbar', 'import-input', 'import-label', 'reset-button', 'toast',
  'state-overlay', 'state-message', 'locale-toggle', 'theme-toggle', 'digits-toggle', 'calendar-toggle',
  'undo-button', 'redo-button', 'screenshot-button',
  'sync-crosshair', 'sync-time-range',
  'right-panel', 'tab-watchlist', 'tab-objects', 'tab-data', 'tab-tools',
  'pane-watchlist', 'pane-objects', 'pane-data', 'pane-tools',
  'watchlist', 'object-tree', 'drawings-export', 'drawings-import-input', 'data-window',
  'status-symbol', 'status-crosshair', 'status-tz',
  'replay-button', 'replay-bar', 'replay-pick', 'replay-stop', 'replay-sync',
  'replay-start', 'replay-toggle', 'replay-forward', 'replay-back', 'replay-speed', 'replay-seek', 'replay-status',
  'mtf-select', 'mtf-apply', 'mtf-status',
  'package-input', 'package-install', 'package-list', 'package-status', 'program-list',
]);

/**
 * Chart type to replay series kind. Time-based rendering replays exactly; the
 * derived constructions cannot be rewound mid-brick, and the replay engine says
 * so instead of inventing a bar.
 */
const SERIES_KIND = Object.freeze({
  renko: 'renko',
  range: 'range',
  kagi: 'kagi',
  'point-and-figure': 'point-and-figure',
  'line-break': 'line-break',
});

export const CHART_TYPE_LABELS = Object.freeze({
  candlestick: { fa: 'شمعی', en: 'Candles', icon: '▮' },
  'hollow-candles': { fa: 'شمعی توخالی', en: 'Hollow candles', icon: '▯' },
  'volume-candles': { fa: 'شمعی حجمی', en: 'Volume candles', icon: '▆' },
  'ohlc-bars': { fa: 'میله‌ای OHLC', en: 'OHLC bars', icon: '┤' },
  line: { fa: 'خطی', en: 'Line', icon: '╱' },
  area: { fa: 'ناحیه‌ای', en: 'Area', icon: '◭' },
  baseline: { fa: 'خط مبنا', en: 'Baseline', icon: '⫠' },
  'heikin-ashi': { fa: 'هیکن آشی', en: 'Heikin-Ashi', icon: '▮' },
  renko: { fa: 'رنکو', en: 'Renko', icon: '▤' },
  range: { fa: 'رنج بار', en: 'Range bars', icon: '▥' },
  'line-break': { fa: 'شکست خط', en: 'Line break', icon: '▦' },
  kagi: { fa: 'کاگی', en: 'Kagi', icon: '⌐' },
  'point-and-figure': { fa: 'نقطه و شکل', en: 'Point & Figure', icon: '✕' },
});

/** DEF-W3-008: largest drawings file the import reads (a 5 000-drawing export is ~1.5 MB). */
const DRAWINGS_IMPORT_MAX_BYTES = 5 * 1048576;
/** DEF-W3-008: object-tree rows rendered at most (newest first). */
const OBJECT_TREE_MAX_ROWS = 300;
const QUICK_TIMEFRAMES = Object.freeze(['1m', '5m', '15m', '1h', '4h', '1D', '1W']);

const INDICATOR_CATEGORIES = Object.freeze([
  { id: 'all', fa: 'همه', en: 'All' },
  { id: 'trend', fa: 'روند', en: 'Trend' },
  { id: 'momentum', fa: 'مومنتوم', en: 'Momentum' },
  { id: 'volatility', fa: 'نوسان', en: 'Volatility' },
]);
const INDICATOR_CATEGORY = Object.freeze({ SMA: 'trend', EMA: 'trend', ADX: 'trend', BOLLINGER: 'volatility', ATR: 'volatility', RSI: 'momentum', CCI: 'momentum', WILLIAMS_R: 'momentum', MACD: 'momentum', STOCHASTIC: 'momentum' });

const LAYOUT_LABELS = Object.freeze({ '1': '1', '2h': '2', '2v': '2', '3': '3', '4': '4', '6': '6', '8': '8', '12': '12', '16': '16' });
const TYPE_LABELS_FA = Object.freeze(Object.fromEntries(TOOLS.map((t) => [t.id, t.fa])));

export function mountApp({
  document: doc,
  createChart,
  adapters,
  storage,
  locale = 'fa',
  autoLoad = true,
  programs = () => [],
}) {
  if (!doc) throw new Error('mountApp needs a document');
  if (!Array.isArray(adapters) || adapters.length === 0) throw new Error('mountApp needs at least one data adapter');

  const byId = (id) => {
    const el = doc.getElementById(id);
    if (!el) throw new Error(`missing required element #${id}`);
    return el;
  };
  for (const id of REQUIRED_IDS) byId(id);

  const win = doc.defaultView ?? null;
  let state = initialState({ locale });
  let prefs = defaultPrefs({ locale });
  const views = new Map(); // chartId -> { view, overlay, slot, host, legend, ctxBar, renderKey }
  const library = new Map(); // symbol -> DrawingStore
  const history = new DrawingHistory();
  const store = new WorkspaceStore(storage);
  const listeners = [];
  let activeTool = 'cursor';
  let selection = { chartId: null, ids: [] };
  let hoverChartId = null;
  let replayActiveFor = null;
  let replayPicking = false;
  let replaySync = true;
  let replayVersion = 0;
  let toastTimer = null;
  let lastCrosshair = null;
  const watchCache = new Map();

  const grid = byId('chart-grid');
  const overlayElement = byId('state-overlay');
  const appElement = byId('app');

  const on = (el, type, handler, options) => {
    el.addEventListener(type, handler, options);
    listeners.push({ el, type, handler, options });
  };

  const fa = () => state.locale === 'fa';
  const t = (faText, enText) => (fa() ? faText : enText);
  const num = (value, decimals = null) => formatNumber(value, { digits: prefs.digits, decimals });

  function el(tag, { className, text, attrs, dataset } = {}, children = []) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, String(v));
    for (const [k, v] of Object.entries(dataset ?? {})) node.dataset[k] = v;
    for (const child of children) if (child) node.appendChild(child);
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function toast(message) {
    const box = byId('toast');
    box.textContent = message;
    box.className = 'toast visible';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      box.className = 'toast';
    }, 3000);
  }

  /* ------------------------------------------------------------ drawings */

  function symbolOf(chartId) {
    return chartById(state, chartId)?.symbol ?? state.symbol;
  }

  function libraryStore(symbol) {
    if (!library.has(symbol)) library.set(symbol, new DrawingStore());
    return library.get(symbol);
  }

  /** The drawing store a chart shows: the library entry for its symbol. */
  function drawingStoreFor(chartId) {
    return libraryStore(symbolOf(chartId));
  }

  function commitDrawings(symbol, next, label = '') {
    const before = libraryStore(symbol);
    if (before === next) return;
    library.set(symbol, next);
    history.record(symbol, before, next, label);
    afterDrawingsChanged(symbol);
  }

  function afterDrawingsChanged(symbol) {
    const current = libraryStore(symbol);
    for (const [id, entry] of views) {
      if (symbolOf(id) !== symbol) continue;
      entry.overlay.selection = entry.overlay.selection.filter((sid) => current.get(sid));
      entry.view.renderDrawings(current.list());
      entry.overlay.schedulePaint();
    }
    if (selection.ids.length) selection = { ...selection, ids: selection.ids.filter((sid) => current.get(sid)) };
    persist();
    renderObjectTree();
    renderUndo();
    renderContextBars();
  }

  function setTool(tool) {
    activeTool = tool;
    for (const entry of views.values()) entry.overlay.cancel();
    renderToolbar();
    for (const entry of views.values()) entry.slot.classList.toggle('drawing-mode', tool !== 'cursor');
  }

  function undo() {
    const entry = history.undo();
    if (!entry) return;
    library.set(entry.key, entry.store);
    afterDrawingsChanged(entry.key);
  }

  function redo() {
    const entry = history.redo();
    if (!entry) return;
    library.set(entry.key, entry.store);
    afterDrawingsChanged(entry.key);
  }

  function selectedDrawings() {
    if (!selection.chartId) return [];
    const s = drawingStoreFor(selection.chartId);
    return selection.ids.map((id) => s.get(id)).filter(Boolean);
  }

  function applyToSelection(fn, label) {
    if (!selection.chartId || selection.ids.length === 0) return false;
    const symbol = symbolOf(selection.chartId);
    let next = libraryStore(symbol);
    try {
      for (const d of selectedDrawings()) next = fn(next, d);
    } catch (error) {
      if (error instanceof DrawingError) {
        toast(error.message.includes('locked') ? t('ترسیم قفل است', 'Drawing is locked') : error.message);
        return false;
      }
      throw error;
    }
    commitDrawings(symbol, next, label);
    return true;
  }

  function deleteSelection() {
    const locked = selectedDrawings().filter((d) => d.locked);
    if (locked.length) {
      toast(t('ترسیم قفل‌شده حذف نمی‌شود؛ ابتدا قفل را باز کنید', 'Unlock the drawing before deleting it'));
      return false;
    }
    if (!selection.chartId || selection.ids.length === 0) return false;
    const symbol = symbolOf(selection.chartId);
    commitDrawings(symbol, libraryStore(symbol).removeMany(selection.ids), 'delete');
    selection = { chartId: selection.chartId, ids: [] };
    for (const entry of views.values()) entry.overlay.selection = [];
    renderContextBars();
    return true;
  }

  /* ------------------------------------------------------------- loading */

  function dispatch(action) {
    state = reducer(state, action);
    render();
    return state;
  }

  /*
   * DEF-W3-007: one series request per (adapter source, symbol, timeframe,
   * limit). Concurrent identical requests share one promise (16 charts + the
   * side watchlist used to fetch every /v1/bars twice), and a finished result
   * is reused for a few seconds. The key carries the adapter's source mode and
   * API state, so switching the data source never serves the old source.
   */
  const SERIES_MEMO_MS = 5000;
  const seriesShared = new Map(); // key -> { promise, at }
  const adapterIds = new WeakMap();
  let adapterSeq = 0;
  function sharedSeries(adapter, request) {
    if (!adapterIds.has(adapter)) adapterIds.set(adapter, (adapterSeq += 1));
    const key = [adapterIds.get(adapter), adapter?.mode ?? '', adapter?.apiDown ? 'down' : '', request.symbol, request.timeframe, request.limit].join('|');
    const now = Date.now();
    const hit = seriesShared.get(key);
    if (hit && (hit.pending || now - hit.at < SERIES_MEMO_MS)) return hit.promise;
    const entry = { pending: true, at: now, promise: null };
    entry.promise = loadSeries(adapter, request).then(
      (series) => { entry.pending = false; entry.at = Date.now(); return series; },
      (error) => { seriesShared.delete(key); throw error; },
    );
    seriesShared.set(key, entry);
    if (seriesShared.size > 200) for (const [k, v] of seriesShared) if (!v.pending && Date.now() - v.at >= SERIES_MEMO_MS) seriesShared.delete(k);
    return entry.promise;
  }
  function clearSeriesCache() {
    seriesShared.clear();
  }

  // DEF-W3-007: charts whose series is on its way (their slot shows a loading cue)
  const loadingCharts = new Map(); // chartId -> request token
  let loadSeq = 0;

  async function loadFor(chartId) {
    const model = chartById(state, chartId);
    if (!model) return;
    const token = (loadSeq += 1);
    loadingCharts.set(chartId, token);
    const done = () => { if (loadingCharts.get(chartId) === token) loadingCharts.delete(chartId); };
    dispatch({ type: 'load/start' });
    try {
      const series = await sharedSeries(pickAdapter(model), {
        symbol: model.symbol,
        timeframe: model.timeframe,
        limit: 1500,
      });
      done();
      if (!chartById(state, chartId)) return;
      // New data under a running replay would desynchronise the session from
      // what is drawn: end the replay instead of silently mixing series.
      if (chartId === replayActiveFor && replay.getState().active) {
        stopReplay();
        showReplayBar(false);
        toast(t('بازپخش به‌دلیل تغییر داده متوقف شد', 'Replay stopped: the data changed'));
      }
      dispatch({ type: 'load/success', chartId, series });
      persist();
    } catch (error) {
      done();
      dispatch({ type: 'load/error', message: error?.message ?? String(error) });
    }
  }

  /** DEF-W3-007: a slot waiting for its first series says so (text + aria-busy), never a blank box. */
  function syncSlotLoading(entry, model) {
    const busy = loadingCharts.has(model.id) && !(model.bars?.length > 0);
    entry.slot.setAttribute('aria-busy', busy ? 'true' : 'false');
    entry.slot.classList.toggle('loading', busy);
    if (busy && !entry.loadingEl) {
      entry.loadingEl = el('div', { className: 'slot-loading', attrs: { role: 'status' }, text: t('در حال بارگذاری داده…', 'Loading data…') });
      entry.slot.appendChild(entry.loadingEl);
    } else if (!busy && entry.loadingEl) {
      entry.loadingEl.parentNode?.removeChild(entry.loadingEl);
      entry.loadingEl = null;
    }
  }

  function pickAdapter(model) {
    // The CSV adapter is only valid for the symbol it was built from; anything
    // else falls through to the first provider-ish adapter in the list.
    const csv = adapters.find((a) => a.sourceKind === 'user-import' && a.symbol === model.symbol);
    return csv ?? adapters.find((a) => a.sourceKind !== 'user-import') ?? adapters[0];
  }

  function setOverlay(kind, message) {
    if (!kind) {
      overlayElement.className = 'state-overlay hidden';
      overlayElement.setAttribute('aria-hidden', 'true');
      return;
    }
    overlayElement.className = `state-overlay ${kind}`;
    overlayElement.setAttribute('aria-hidden', 'false');
    byId('state-message').textContent = message;
  }

  const replay = createReplayController({ onUpdate: (snapshot) => renderReplay(snapshot) });
  const mtf = createMtfController({ baseTimeframe: state.timeframe });
  const packages = createPackageController({ programs });

  function activeModel() {
    return chartById(state, state.activeChartId);
  }

  function tfMs(timeframe) {
    try {
      return (timeframeSeconds(timeframe) ?? 86400) * 1000;
    } catch {
      return 86400000;
    }
  }

  /** The replay clock: the moment the last visible replay bar closes. */
  function replayNow() {
    const snapshot = replay.getState();
    if (!snapshot.active || !replayActiveFor || !snapshot.visibleBars.length) return null;
    const source = chartById(state, replayActiveFor);
    return snapshot.visibleBars.at(-1).time + tfMs(source?.timeframe ?? '1D');
  }

  /**
   * Bars a chart may show. The replaying chart shows the session's visible
   * prefix. With multi-chart sync on (Faraz/TradingView multi-chart replay),
   * every other chart — whatever its symbol or timeframe — shows only bars
   * that have fully closed by the replay clock, so a coarser timeframe never
   * leaks a bar that is still open and no chart ever shows the future.
   */
  function barsForRender(model) {
    const snapshot = replay.getState();
    if (!snapshot.active || !replayActiveFor || !snapshot.visibleBars.length) return model.bars;
    if (model.id === replayActiveFor) return snapshot.visibleBars;
    if (!replaySync) return model.bars;
    const now = replayNow();
    const step = tfMs(model.timeframe);
    let hi = model.bars.length;
    while (hi > 0 && model.bars[hi - 1].time + step > now) hi -= 1;
    return hi === model.bars.length ? model.bars : model.bars.slice(0, hi);
  }

  /**
   * During replay the newest visible bar must stay on screen: if it fell out
   * of the visible logical range, scroll (keeping the zoom) so it sits at the
   * right edge with the usual right margin.
   */
  function followReplayCursor(view) {
    const ts = view.chart.timeScale();
    const range = ts.getVisibleLogicalRange?.();
    const last = view.renderedBars.length - 1;
    if (!range || last < 0) return;
    if (last >= range.from && last <= range.to - 1) return;
    const width = range.to - range.from;
    ts.setVisibleLogicalRange?.({ from: last + 4 - width, to: last + 4 });
  }

  /* -------------------------------------------------------------- replay */

  function renderReplay(snapshot) {
    const status = byId('replay-status');
    if (!snapshot.active) {
      status.textContent = replayPicking
        ? t('روی نمودار کلیک کنید تا نقطه شروع بازپخش انتخاب شود', 'Click the chart to choose the replay start')
        : t('بازپخش فعال نیست', 'Replay is off');
    } else {
      const refusal = snapshot.refusal ? ` — ${snapshot.refusal.code}: ${snapshot.refusal.message}` : '';
      const bar = snapshot.visibleBars.at(-1);
      const when = bar ? formatDate(bar.time, { calendar: prefs.calendar, digits: prefs.digits, withTime: tfMs(activeModel()?.timeframe ?? '1D') < 86400000 }) : '';
      const phase = { paused: t('مکث', 'paused'), playing: t('در حال پخش', 'playing'), finished: t('پایان', 'finished') }[snapshot.phase] ?? snapshot.phase;
      status.textContent = `${phase} · ${when} · ${digitsFor(snapshot.cursor + 1, prefs.digits)}/${digitsFor(snapshot.total, prefs.digits)} · ${snapshot.speed}${refusal}`;
    }
    status.className = `panel-status${snapshot.refusal ? ' warn' : ''}`;
    byId('replay-toggle').textContent = snapshot.phase === 'playing' ? t('توقف', 'Pause') : t('پخش', 'Play');
    byId('replay-toggle').setAttribute('aria-pressed', String(snapshot.phase === 'playing'));
    byId('replay-back').disabled = !snapshot.active;
    byId('replay-forward').disabled = !snapshot.active;
    byId('replay-toggle').disabled = !snapshot.active;
    byId('replay-seek').disabled = !snapshot.active;
    byId('replay-seek').max = String(Math.max(0, snapshot.total - 1));
    byId('replay-seek').value = String(Math.max(0, snapshot.cursor));
    byId('replay-speed').value = snapshot.speed;
    byId('replay-pick').setAttribute('aria-pressed', String(replayPicking));
    replayVersion += 1;
    if (snapshot.active) renderCharts();
  }

  function startReplay(chartId, startIndex) {
    const model = chartById(state, chartId);
    if (!model || !Array.isArray(model.bars) || model.bars.length === 0) {
      toast(t('ابتدا داده بارگذاری کنید', 'Load data first'));
      return null;
    }
    replayPicking = false;
    replayActiveFor = chartId;
    const seriesKind = SERIES_KIND[model.chartType] ?? 'time-bars';
    const speed = PANEL_SPEEDS.includes(byId('replay-speed').value) ? byId('replay-speed').value : '1x';
    const index = Math.max(0, Math.min(model.bars.length - 1, startIndex));
    const snapshot = replay.start({ bars: model.bars, seriesKind, startIndex: index, speed });
    if (snapshot.refusal) toast(snapshot.refusal.message);
    showReplayBar(true);
    render();
    return snapshot;
  }

  function stopReplay() {
    replay.stop();
    replayActiveFor = null;
    replayPicking = false;
    replayVersion += 1;
    render();
  }

  function showReplayBar(show) {
    const bar = byId('replay-bar');
    bar.hidden = !show;
    byId('replay-button').setAttribute('aria-pressed', String(show));
    appElement.classList.toggle('replay-on', show);
  }

  /* ------------------------------------------------------------- panels */

  function renderMtf() {
    const snapshot = mtf.getState();
    const status = byId('mtf-status');
    if (!snapshot.higherTimeframe) {
      status.textContent = t('تایم‌فریم بالاتر را انتخاب کنید', 'Pick a higher timeframe');
    } else if (snapshot.refusal) {
      status.textContent = snapshot.refusal.message;
    } else {
      status.textContent = `${snapshot.higherTimeframe}: ${snapshot.higherCount} ${t('کندل بسته', 'closed bars')} · ${snapshot.closedRows}/${snapshot.baseCount} ${t('ردیف هم‌تراز', 'rows aligned')}`;
    }
    status.className = `panel-status${snapshot.refusal ? ' warn' : ''}`;
  }

  function renderPackages() {
    const snapshot = packages.getState();
    const list = byId('package-list');
    clear(list);
    for (const pkg of snapshot.packages) {
      const chip = el('span', { className: 'chip', text: `${pkg.id}@${pkg.version}`, dataset: { track: 'package' } });
      const remove = el('button', { className: 'chip-remove', text: '×', attrs: { type: 'button', 'aria-label': `${t('حذف بسته', 'Remove package')} ${pkg.id}` } });
      on(remove, 'click', () => {
        packages.remove(pkg.id);
        render();
      });
      chip.appendChild(remove);
      list.appendChild(chip);
    }

    const programList = byId('program-list');
    clear(programList);
    for (const program of snapshot.programs) {
      const chip = el('span', { className: 'chip readonly', text: `${program.id}${program.version ? `@${program.version}` : ''}`, dataset: { track: 'rsl-program' } });
      chip.setAttribute('title', t('برنامه RSL — فقط نمایش', 'RSL program — display only'));
      programList.appendChild(chip);
    }

    const status = byId('package-status');
    if (snapshot.refusal) {
      status.textContent = snapshot.refusal.message;
      status.className = 'panel-status warn';
    } else if (snapshot.lastAction) {
      status.textContent = `${snapshot.lastAction.action}: ${snapshot.lastAction.id}@${snapshot.lastAction.version}`;
      status.className = 'panel-status';
    } else {
      status.textContent = '';
      status.className = 'panel-status';
    }
  }

  function renderPanels() {
    renderReplay(replay.getState());
    renderMtf();
    renderPackages();
  }

  /* ------------------------------------------------------------- render */

  function render() {
    byId('status-line').textContent = digitsFor(statusMessage(state), prefs.digits);

    const badge = trustBadge(state);
    const badgeEl = byId('trust-badge');
    badgeEl.textContent = badge ? badge.label : '';
    badgeEl.className = `trust-badge ${badge?.tone ?? 'synthetic'}`;
    badgeEl.setAttribute('title', badge?.note || t('برچسب اعتماد داده', 'Data trust label'));

    for (const layout of Object.keys(LAYOUTS)) {
      byId(`layout-${layout}`).setAttribute('aria-pressed', String(state.layout === layout));
      byId(`layout-${layout}`).setAttribute('aria-checked', String(state.layout === layout));
    }
    grid.className = `chart-grid layout-${state.layout}`;
    renderCharts();
    renderIndicators();
    renderToolbar();
    renderOverlay();
    renderPanels();
    renderTopbar();
    renderStatusbar();
    renderObjectTree();
    renderUndo();
  }

  function renderOverlay() {
    if (state.status === Status.ERROR) setOverlay('error', stateMessageForError());
    else if (state.status === Status.EMPTY) setOverlay('empty', statusMessage(state));
    else if (state.status === Status.LOADING) setOverlay('loading', statusMessage(state));
    else if (state.status === Status.IDLE) setOverlay('empty', statusMessage(state));
    else setOverlay(null);
  }

  function stateMessageForError() {
    const hint = t('می‌توانید یک فایل CSV وارد کنید یا تایم‌فریم دیگری انتخاب کنید.', 'You can import a CSV file or choose another timeframe.');
    return `${statusMessage(state)} — ${hint}`;
  }

  function appearanceFor(model) {
    let intraday = false;
    try {
      intraday = (timeframeSeconds(model.timeframe) ?? 86400) < 86400;
    } catch {
      intraday = false;
    }
    return { theme: prefs.theme, formatters: chartFormatters({ calendar: prefs.calendar, digits: prefs.digits, intraday }) };
  }

  function localPoint(event, slot) {
    const rect = typeof slot.getBoundingClientRect === 'function' ? slot.getBoundingClientRect() : null;
    if (rect && typeof event.clientX === 'number') return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    return { x: event.offsetX ?? 0, y: event.offsetY ?? 0 };
  }

  function createSlot(model) {
    const slot = el('div', { className: 'chart-slot', dataset: { chartId: model.id }, attrs: { id: `chart-slot-${model.id}`, role: 'region', tabindex: '0' } });
    const host = el('div', { className: 'chart-host' });
    const legend = el('div', { className: 'chart-legend', attrs: { 'aria-live': 'off' } });
    const ctxBar = el('div', { className: 'drawing-ctx', attrs: { role: 'toolbar', 'aria-label': t('ویرایش ترسیم', 'Edit drawing') } });
    ctxBar.hidden = true;
    slot.appendChild(host);
    grid.appendChild(slot);
    const view = new ChartView({ container: host, createChart, model, ...appearanceFor(model) });
    const overlay = new DrawingOverlay({
      doc,
      slot,
      getView: () => view,
      getStore: () => drawingStoreFor(model.id),
      commit: (next, label) => commitDrawings(symbolOf(model.id), next, label),
      getTool: () => activeTool,
      setTool,
      getPrefs: () => ({ ...prefs, locale: state.locale }),
      toast,
      onSelectionChange: (ids) => {
        selection = { chartId: model.id, ids };
        for (const [id, other] of views) if (id !== model.id && other.overlay.selection.length) {
          other.overlay.selection = [];
          other.overlay.schedulePaint();
        }
        renderContextBars();
        renderObjectTree();
      },
    });
    slot.appendChild(legend);
    slot.appendChild(ctxBar);
    const entry = { view, overlay, slot, host, legend, ctxBar, renderKey: null, appearanceKey: null };
    views.set(model.id, entry);

    let blockMouse = false;
    // Controls that live inside the slot (context bar, text editor, legend
    // buttons) must receive their own clicks: the overlay never sees them, so
    // pressing "lock" does not first deselect the drawing it should lock.
    const fromControl = (event) => Boolean(event.target?.closest?.('.drawing-ctx, .text-editor, button, input, select, label, .d10-placeholder'));
    on(slot, 'pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      if (fromControl(event)) return;
      dispatchActive(model.id);
      if (replayPicking) {
        blockMouse = true;
        event.preventDefault?.();
        event.stopPropagation?.();
        return;
      }
      const consumed = overlay.pointerDown(localPoint(event, slot), { shift: Boolean(event.shiftKey) });
      if (consumed) {
        blockMouse = true;
        event.preventDefault?.();
        event.stopPropagation?.();
        slot.setPointerCapture?.(event.pointerId);
      }
    }, { capture: true });
    const blocker = (event) => {
      if (blockMouse || activeTool !== 'cursor') {
        event.stopPropagation?.();
        event.preventDefault?.();
      }
    };
    on(slot, 'mousedown', blocker, { capture: true });
    on(slot, 'touchstart', blocker, { capture: true, passive: false });
    on(slot, 'pointermove', (event) => {
      hoverChartId = model.id;
      const p = localPoint(event, slot);
      overlay.replayPickX = replayPicking ? p.x : null;
      if (overlay.pointerMove(p)) {
        event.preventDefault?.();
        event.stopPropagation?.();
      }
    }, { capture: true });
    on(slot, 'pointerup', (event) => {
      overlay.pointerUp(localPoint(event, slot));
      slot.releasePointerCapture?.(event.pointerId);
      setTimeout(() => {
        blockMouse = false;
      }, 0);
    });
    on(slot, 'pointerenter', () => {
      hoverChartId = model.id;
    });
    on(slot, 'pointerleave', () => {
      if (hoverChartId === model.id) hoverChartId = null;
      overlay.hover = null;
      overlay.schedulePaint();
      for (const [id, other] of views) if (id !== model.id) other.view.hideCrosshair();
    });
    on(slot, 'click', (event) => {
      if (fromControl(event)) return;
      handleChartClick(model.id, event);
    });
    on(slot, 'dblclick', (event) => {
      if (fromControl(event)) return;
      const hit = overlay.hitTest(localPoint(event, slot));
      if (hit?.type === DrawingType.TEXT) overlay.editText(hit.id);
    });
    on(slot, 'focus', () => dispatchActive(model.id));

    view.subscribeCrosshair(handleCrosshair(model.id));
    view.subscribeVisibleRange(handleRange(model.id));
    view.subscribeViewport(() => overlay.schedulePaint());
    return entry;
  }

  function dispatchActive(chartId) {
    if (state.activeChartId !== chartId) dispatch({ type: 'chart/set-active', chartId });
  }

  function renderCharts() {
    const wanted = new Set(state.charts.map((c) => c.id));
    for (const [id, entry] of views) {
      if (!wanted.has(id)) {
        entry.overlay.destroy();
        entry.view.destroy();
        entry.slot.parentNode?.removeChild(entry.slot);
        views.delete(id);
      }
    }

    state.charts.forEach((model, index) => {
      const entry = views.get(model.id) ?? createSlot(model);
      const { slot, view } = entry;
      slot.classList.toggle('active', model.id === state.activeChartId);
      slot.dataset.index = String(index + 1);
      slot.setAttribute('aria-label', `${t('نمودار', 'Chart')} ${index + 1}: ${model.symbol} ${model.timeframe}`);
      view.model = model;
      syncSlotLoading(entry, model);

      const appearance = appearanceFor(model);
      const appearanceKey = `${prefs.theme}|${prefs.calendar}|${prefs.digits}|${model.timeframe}`;
      if (entry.appearanceKey !== appearanceKey) {
        view.setAppearance(appearance);
        entry.appearanceKey = appearanceKey;
      }

      if (state.status === Status.READY && Array.isArray(model.bars) && model.bars.length > 0) {
        const bars = barsForRender(model);
        const replaying = replay.getState().active;
        const key = [bars === model.bars ? model.bars : `replay:${replayVersion}:${bars.length}`, model.chartType, JSON.stringify(model.indicators), model.bars];
        const prev = entry.renderKey;
        const changed = !prev || key.some((k, i) => k !== prev[i]);
        if (changed && bars.length > 0) {
          const dataChanged = !prev || prev[3] !== model.bars;
          // A chart-type change can replace the bar sequence (renko, kagi, …):
          // the old logical range means nothing there, so refit instead.
          const typeChanged = Boolean(prev) && prev[1] !== model.chartType;
          const refit = (dataChanged || typeChanged) && !replaying;
          const saved = !refit ? view.chart.timeScale().getVisibleLogicalRange?.() : null;
          try {
            view.render({ ...model, bars, fit: refit });
          } catch (error) {
            toast(error?.message ?? String(error));
          }
          if (saved) view.chart.timeScale().setVisibleLogicalRange?.(saved);
          if (replaying && bars !== model.bars) followReplayCursor(view);
          entry.renderKey = key;
          view.renderDrawings(drawingStoreFor(model.id).list());
        }
      }
      renderLegend(model.id);
      entry.overlay.schedulePaint();
    });
  }

  function lastBarInfo(chartId, index = null) {
    const entry = views.get(chartId);
    if (!entry) return null;
    const bars = entry.view.renderedBars;
    if (!bars.length) return null;
    const i = index === null ? bars.length - 1 : Math.max(0, Math.min(bars.length - 1, index));
    const bar = bars[i];
    const prev = bars[i - 1];
    return { bar, index: i, change: prev ? ((bar.close - prev.close) / prev.close) * 100 : null, values: entry.view.valuesAt(i) };
  }

  function renderLegend(chartId, index = null) {
    const entry = views.get(chartId);
    const model = chartById(state, chartId);
    if (!entry || !model) return;
    const legend = entry.legend;
    clear(legend);
    const label = CHART_TYPE_LABELS[model.chartType]?.[fa() ? 'fa' : 'en'] ?? model.chartType;
    const title = el('div', { className: 'legend-title' }, [
      el('strong', { text: model.symbol }),
      el('span', { text: ` · ${model.timeframe} · ${label}` }),
    ]);
    if (model.trust === Trust.SYNTHETIC_OR_PAPER) title.appendChild(el('span', { className: 'legend-trust', text: t('ساختگی', 'synthetic') }));
    if (DERIVED_TYPES.includes(model.chartType)) title.appendChild(el('span', { className: 'legend-note', text: t('ساخت مشتق — فقط نمایش', 'derived — display only') }));
    if (model.linkSymbol) title.appendChild(el('span', { className: 'legend-link', text: model.linkSymbol, attrs: { title: t('گروه پیوند نماد', 'Symbol link group') } }));
    legend.appendChild(title);
    const info = lastBarInfo(chartId, index);
    if (info) {
      const { bar, change } = info;
      const up = bar.close >= bar.open;
      const ohlc = el('div', { className: `legend-ohlc ${up ? 'up' : 'down'}` });
      for (const [k, v] of [[t('ب', 'O'), bar.open], [t('بیش', 'H'), bar.high], [t('کم', 'L'), bar.low], [t('پ', 'C'), bar.close]]) {
        ohlc.appendChild(el('span', { className: 'k', text: k }));
        ohlc.appendChild(el('span', { className: 'v', text: num(v) }));
      }
      if (change !== null) ohlc.appendChild(el('span', { className: 'v chg', text: formatPercent(change, { digits: prefs.digits }) }));
      legend.appendChild(ohlc);
    }
    const chips = el('div', { className: 'legend-indicators' });
    for (const entryInd of model.indicators) {
      const chip = el('span', { className: 'legend-chip', text: `${entryInd.id} ${Object.values(entryInd.params).join(' ')}` });
      const remove = el('button', { className: 'chip-remove', text: '×', attrs: { type: 'button', 'aria-label': `${t('حذف', 'Remove')} ${entryInd.id}` } });
      on(remove, 'click', (event) => {
        event.stopPropagation?.();
        dispatch({ type: 'indicator/remove', chartId, indicatorId: entryInd.id });
        persist();
      });
      chip.appendChild(remove);
      chips.appendChild(chip);
    }
    legend.appendChild(chips);
  }

  function handleCrosshair(originId) {
    return (point) => {
      const entry = views.get(originId);
      if (!entry) return;
      if (originId !== hoverChartId) return; // only the chart under the pointer drives sync
      if (!point) {
        lastCrosshair = null;
        renderLegend(originId);
        renderStatusbar();
        for (const [id, other] of views) if (id !== originId) other.view.hideCrosshair();
        return;
      }
      const index = entry.view.nearestBarIndex(point.time);
      lastCrosshair = { chartId: originId, time: point.time, index };
      renderLegend(originId, index);
      renderDataWindow(originId, index);
      renderStatusbar();
      if (state.sync.crosshair) {
        for (const [id, other] of views) if (id !== originId) other.view.showCrosshairAt(point.time);
      }
      entry.overlay.schedulePaint();
    };
  }

  function handleRange(originId) {
    return (range) => {
      if (originId !== hoverChartId || !state.sync.timeRange) return;
      for (const [id, entry] of views) {
        if (id === originId) continue;
        entry.view.setVisibleRange(range);
      }
    };
  }

  function handleChartClick(chartId, event) {
    dispatchActive(chartId);
    const entry = views.get(chartId);
    if (!entry) return;
    const p = localPoint(event, entry.slot);
    if (replayPicking) {
      const time = entry.view.xToTime(p.x);
      if (time === null) return;
      startReplay(chartId, entry.view.nearestBarIndex(time));
      entry.overlay.replayPickX = null;
      return;
    }
    if (activeTool === 'cursor') return;
    const result = entry.overlay.click(p);
    if (result.refused === 'outside') toast(t('روی ناحیه نمودار کلیک کنید', 'Click inside the chart'));
    else if (result.waiting) toast(t(`نقطه بعدی را انتخاب کنید (${digitsFor(result.waiting, prefs.digits)} مانده)`, `Pick the next point (${result.waiting} left)`));
  }

  /* --------------------------------------------------------- side panels */

  function renderIndicators() {
    const select = byId('indicator-select');
    if (select.childElementCount === 0) {
      for (const item of indicatorCatalog()) {
        const option = el('option', { text: fa() ? item.nameFa : item.name });
        option.value = item.id;
        select.appendChild(option);
      }
    }

    const list = byId('indicator-list');
    clear(list);
    const active = activeModel();
    for (const entry of active?.indicators ?? []) {
      const chip = el('span', { className: 'chip', text: entry.id });
      const remove = el('button', { className: 'chip-remove', text: '×', attrs: { type: 'button', 'aria-label': `${t('حذف', 'Remove')} ${entry.id}` } });
      on(remove, 'click', () => {
        dispatch({ type: 'indicator/remove', indicatorId: entry.id });
        persist();
      });
      chip.appendChild(remove);
      list.appendChild(chip);
    }
    renderIndicatorResults();
  }

  let indicatorCategory = 'all';
  function renderIndicatorResults() {
    const cats = byId('indicator-categories');
    if (cats.childElementCount === 0) {
      for (const cat of INDICATOR_CATEGORIES) {
        const b = el('button', { className: 'cat', text: cat.fa, attrs: { type: 'button', role: 'tab' }, dataset: { category: cat.id } });
        on(b, 'click', () => {
          indicatorCategory = cat.id;
          renderIndicatorResults();
        });
        cats.appendChild(b);
      }
    }
    for (const b of cats.children) {
      b.setAttribute('aria-selected', String(b.dataset.category === indicatorCategory));
      b.classList.toggle('active', b.dataset.category === indicatorCategory);
    }
    const query = String(byId('indicator-search').value ?? '');
    const all = indicatorCatalog().filter((i) => indicatorCategory === 'all' || INDICATOR_CATEGORY[i.id] === indicatorCategory);
    const matches = query ? searchSymbols(all.map((i) => ({ ...i, name: `${i.nameFa} ${i.name}` })), query, 50) : all;
    const results = byId('indicator-results');
    clear(results);
    const activeIds = new Set((activeModel()?.indicators ?? []).map((i) => i.id));
    for (const item of matches) {
      const li = el('li', { attrs: { role: 'option', 'aria-selected': String(activeIds.has(item.id)) } });
      const button = el('button', { className: 'indicator-item', attrs: { type: 'button' }, dataset: { indicator: item.id } }, [
        el('span', { className: 'ind-name', text: item.nameFa }),
        el('span', { className: 'ind-en', text: item.name }),
        el('span', { className: 'ind-pane', text: item.pane === 'overlay' ? t('روی نمودار', 'overlay') : t('پنجره جدا', 'own pane') }),
        el('span', { className: 'ind-check', text: activeIds.has(item.id) ? '✓' : '' }),
      ]);
      on(button, 'click', () => {
        if (activeIds.has(item.id)) dispatch({ type: 'indicator/remove', indicatorId: item.id });
        else dispatch({ type: 'indicator/add', indicatorId: item.id });
        persist();
      });
      li.appendChild(button);
      results.appendChild(li);
    }
    if (matches.length === 0) results.appendChild(el('li', { className: 'empty', text: t('موردی یافت نشد', 'No match') }));
  }

  function renderToolbar() {
    const toolbar = byId('drawing-toolbar');
    if (toolbar.childElementCount === 0) {
      let lastGroup = null;
      TOOLS.forEach((tool, i) => {
        if (lastGroup && tool.group !== lastGroup && ['lines', 'channels', 'fib', 'shapes', 'annotations', 'measure'].includes(tool.group) && tool.group !== 'channels') {
          toolbar.appendChild(el('span', { className: 'tool-sep', attrs: { 'aria-hidden': 'true' } }));
        }
        lastGroup = tool.group;
        const button = el('button', { className: 'tool', attrs: { type: 'button', tabindex: i === 0 ? '0' : '-1' }, dataset: { tool: tool.id } }, [
          el('span', { className: 'icon', text: tool.icon, attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'sr-only', text: tool.fa }),
        ]);
        button.setAttribute('aria-label', `${tool.fa} / ${tool.en}${tool.shortcut ? ` (${tool.shortcut})` : ''}`);
        button.setAttribute('title', `${tool.fa}${tool.shortcut ? ` — ${tool.shortcut}` : ''}`);
        on(button, 'click', () => setTool(activeTool === tool.id && tool.id !== 'cursor' ? 'cursor' : tool.id));
        toolbar.appendChild(button);
      });
      toolbar.appendChild(el('span', { className: 'tool-sep', attrs: { 'aria-hidden': 'true' } }));
      const magnet = el('button', { className: 'tool', attrs: { type: 'button', id: 'magnet-toggle', tabindex: '-1', 'aria-label': t('آهنربا (چسبیدن به OHLC)', 'Magnet (snap to OHLC)'), title: t('آهنربا', 'Magnet') } }, [el('span', { className: 'icon', text: '🧲', attrs: { 'aria-hidden': 'true' } })]);
      on(magnet, 'click', () => {
        prefs = { ...prefs, magnet: !prefs.magnet };
        persist();
        renderToolbar();
      });
      toolbar.appendChild(magnet);
      const hideAll = el('button', { className: 'tool', attrs: { type: 'button', id: 'drawings-hide-all', tabindex: '-1', 'aria-label': t('پنهان/نمایش همه ترسیم‌ها', 'Hide/show all drawings'), title: t('پنهان کردن همه', 'Hide all') } }, [el('span', { className: 'icon', text: '◐', attrs: { 'aria-hidden': 'true' } })]);
      on(hideAll, 'click', () => {
        const symbol = symbolOf(state.activeChartId);
        const current = libraryStore(symbol);
        const anyVisible = current.list().some((d) => !d.hidden);
        let next = current;
        for (const d of current.list()) next = next.setHidden(d.id, anyVisible);
        commitDrawings(symbol, next, 'hide-all');
      });
      toolbar.appendChild(hideAll);
      const clearAll = el('button', { className: 'tool', attrs: { type: 'button', id: 'drawings-clear', tabindex: '-1', 'aria-label': t('حذف همه ترسیم‌های قفل‌نشده', 'Remove all unlocked drawings'), title: t('حذف همه', 'Remove all') } }, [el('span', { className: 'icon', text: '🗑', attrs: { 'aria-hidden': 'true' } })]);
      on(clearAll, 'click', () => {
        const symbol = symbolOf(state.activeChartId);
        const current = libraryStore(symbol);
        commitDrawings(symbol, current.removeMany(current.list().filter((d) => !d.locked).map((d) => d.id)), 'clear');
      });
      toolbar.appendChild(clearAll);
      on(toolbar, 'keydown', (event) => rovingKeys(event, toolbar, 'vertical'));
    }
    for (const button of toolbar.children ?? []) {
      if (button.dataset?.tool) {
        const isActive = button.dataset.tool === activeTool;
        button.setAttribute?.('aria-pressed', String(isActive));
        button.classList?.toggle('active', isActive);
      }
      if (button.id === 'magnet-toggle') {
        button.setAttribute('aria-pressed', String(Boolean(prefs.magnet)));
        button.classList.toggle('active', Boolean(prefs.magnet));
      }
    }
  }

  /** Arrow-key navigation inside a toolbar/tablist/menu (roving tabindex). */
  function rovingKeys(event, container, orientation = 'horizontal') {
    const items = kids(container).filter((c) => c.tagName === 'BUTTON' && !c.disabled && !c.hidden);
    const current = items.indexOf(doc.activeElement);
    if (current < 0) return;
    const rtl = (doc.documentElement?.getAttribute?.('dir') ?? 'rtl') === 'rtl';
    const nextKeys = orientation === 'vertical' ? ['ArrowDown'] : [rtl ? 'ArrowLeft' : 'ArrowRight'];
    const prevKeys = orientation === 'vertical' ? ['ArrowUp'] : [rtl ? 'ArrowRight' : 'ArrowLeft'];
    let target = null;
    if (nextKeys.includes(event.key)) target = items[(current + 1) % items.length];
    else if (prevKeys.includes(event.key)) target = items[(current - 1 + items.length) % items.length];
    else if (event.key === 'Home') target = items[0];
    else if (event.key === 'End') target = items.at(-1);
    if (!target) return;
    event.preventDefault?.();
    for (const item of items) item.setAttribute('tabindex', item === target ? '0' : '-1');
    target.focus?.();
  }

  function renderContextBars() {
    for (const [chartId, entry] of views) {
      const bar = entry.ctxBar;
      const mine = selection.chartId === chartId && selection.ids.length > 0;
      bar.hidden = !mine;
      clear(bar);
      if (!mine) continue;
      const items = selectedDrawings();
      if (!items.length) {
        bar.hidden = true;
        continue;
      }
      const first = items[0];
      const label = el('span', { className: 'ctx-label', text: items.length > 1 ? `${digitsFor(items.length, prefs.digits)} ${t('ترسیم', 'drawings')}` : (TYPE_LABELS_FA[first.type] ?? first.type) });
      bar.appendChild(label);
      const color = el('input', { attrs: { type: 'color', 'aria-label': t('رنگ', 'Colour'), title: t('رنگ', 'Colour') }, dataset: { action: 'color' } });
      color.value = first.style.color.length === 7 ? first.style.color : '#2962ff';
      on(color, 'input', (event) => applyToSelection((s, d) => s.updateStyle(d.id, { color: event.target.value }), 'style'));
      bar.appendChild(color);
      const width = el('select', { attrs: { 'aria-label': t('ضخامت', 'Width') }, dataset: { action: 'width' } });
      for (const w of [1, 2, 3, 4]) {
        const o = el('option', { text: `${digitsFor(w, prefs.digits)}px` });
        o.value = String(w);
        width.appendChild(o);
      }
      width.value = String(Math.round(first.style.width));
      on(width, 'change', (event) => applyToSelection((s, d) => s.updateStyle(d.id, { width: Number(event.target.value) }), 'style'));
      bar.appendChild(width);
      const dash = el('select', { attrs: { 'aria-label': t('نوع خط', 'Line style') }, dataset: { action: 'dash' } });
      for (const [v, f, e] of [['solid', 'پیوسته', 'solid'], ['dashed', 'خط‌چین', 'dashed'], ['dotted', 'نقطه‌چین', 'dotted']]) {
        const o = el('option', { text: t(f, e) });
        o.value = v;
        dash.appendChild(o);
      }
      dash.value = first.style.dash;
      on(dash, 'change', (event) => applyToSelection((s, d) => s.updateStyle(d.id, { dash: event.target.value }), 'style'));
      bar.appendChild(dash);
      const button = (action, icon, labelFa, labelEn, fn, pressed = null) => {
        const b = el('button', { className: 'ctx-btn', text: icon, attrs: { type: 'button', 'aria-label': t(labelFa, labelEn), title: t(labelFa, labelEn) }, dataset: { action } });
        if (pressed !== null) b.setAttribute('aria-pressed', String(pressed));
        on(b, 'click', (event) => {
          event.stopPropagation?.();
          fn();
        });
        bar.appendChild(b);
        return b;
      };
      if (items.length === 1 && first.type === DrawingType.TEXT) button('edit-text', '✎', 'ویرایش متن', 'Edit text', () => entry.overlay.editText(first.id));
      const allLocked = items.every((d) => d.locked);
      button('lock', allLocked ? '🔒' : '🔓', allLocked ? 'باز کردن قفل' : 'قفل', allLocked ? 'Unlock' : 'Lock', () => applyToSelection((s, d) => s.lock(d.id, !allLocked), 'lock'), allLocked);
      button('hide', '👁', 'پنهان کردن', 'Hide', () => applyToSelection((s, d) => s.setHidden(d.id, true), 'hide'));
      button('clone', '⧉', 'کپی', 'Clone', () => {
        const symbol = symbolOf(chartId);
        let next = libraryStore(symbol);
        const ids = [];
        const step = entry.view.barStep() * 3;
        for (const d of items) {
          next = next.clone(d.id, { deltaTime: step });
          ids.push(next.lastId());
        }
        commitDrawings(symbol, next, 'clone');
        entry.overlay.select(ids);
      });
      const grouped = items.length > 0 && items.every((d) => d.groupId && d.groupId === first.groupId);
      if (grouped) button('ungroup', '⊟', 'لغو گروه', 'Ungroup', () => applyToSelection((s, d) => (d.id === first.id ? s.ungroup(first.groupId) : s), 'ungroup'));
      else if (items.length > 1) button('group', '⊞', 'گروه کردن', 'Group', () => {
        const symbol = symbolOf(chartId);
        commitDrawings(symbol, libraryStore(symbol).group(items.map((d) => d.id)), 'group');
      });
      button('delete', '✕', 'حذف (Del)', 'Delete (Del)', () => deleteSelection());
    }
  }

  function renderObjectTree() {
    const tree = byId('object-tree');
    clear(tree);
    const chartId = state.activeChartId;
    const s = drawingStoreFor(chartId);
    const list = s.list();
    if (list.length === 0) {
      tree.appendChild(el('li', { className: 'empty', text: t('ترسیمی برای این نماد نیست', 'No drawings for this symbol') }));
      return;
    }
    // DEF-W3-008: the tree lists the newest OBJECT_TREE_MAX_ROWS (plus any selected
    // drawing); thousands of DOM rows would block the main thread after an import.
    const newestFirst = [...list].reverse();
    const shown = newestFirst.slice(0, OBJECT_TREE_MAX_ROWS);
    if (selection.chartId === chartId) for (const d of newestFirst.slice(OBJECT_TREE_MAX_ROWS)) if (selection.ids.includes(d.id)) shown.push(d);
    for (const d of shown) {
      const selected = selection.chartId === chartId && selection.ids.includes(d.id);
      const li = el('li', { className: `obj${selected ? ' selected' : ''}${d.hidden ? ' hidden-obj' : ''}`, dataset: { drawingId: d.id, type: d.type } });
      const name = el('button', { className: 'obj-name', text: `${TYPE_LABELS_FA[d.type] ?? d.type}${d.text ? ` «${d.text}»` : ''}${d.groupId ? ` · ${t('گروه', 'group')}` : ''}`, attrs: { type: 'button', 'aria-pressed': String(selected) } });
      on(name, 'click', () => {
        const entry = views.get(chartId);
        entry?.overlay.select([d.id]);
      });
      const vis = el('button', { className: 'obj-btn', text: d.hidden ? '◌' : '👁', attrs: { type: 'button', 'aria-label': d.hidden ? t('نمایش', 'Show') : t('پنهان', 'Hide'), 'aria-pressed': String(!d.hidden) }, dataset: { action: 'visibility' } });
      on(vis, 'click', () => commitDrawings(symbolOf(chartId), drawingStoreFor(chartId).setHidden(d.id, !d.hidden), 'visibility'));
      const lock = el('button', { className: 'obj-btn', text: d.locked ? '🔒' : '🔓', attrs: { type: 'button', 'aria-label': d.locked ? t('باز کردن قفل', 'Unlock') : t('قفل', 'Lock'), 'aria-pressed': String(d.locked) }, dataset: { action: 'lock' } });
      on(lock, 'click', () => commitDrawings(symbolOf(chartId), drawingStoreFor(chartId).lock(d.id, !d.locked), 'lock'));
      const del = el('button', { className: 'obj-btn', text: '✕', attrs: { type: 'button', 'aria-label': t('حذف', 'Delete') }, dataset: { action: 'delete' } });
      on(del, 'click', () => {
        if (d.locked) {
          toast(t('ترسیم قفل‌شده حذف نمی‌شود', 'Locked drawings are not deleted'));
          return;
        }
        commitDrawings(symbolOf(chartId), drawingStoreFor(chartId).remove(d.id), 'delete');
      });
      li.appendChild(name);
      li.appendChild(vis);
      li.appendChild(lock);
      li.appendChild(del);
      tree.appendChild(li);
    }
    const more = list.length - shown.length;
    if (more > 0) {
      tree.appendChild(el('li', { className: 'empty obj-more', text: t(`و ${digitsFor(more, prefs.digits)} ترسیم قدیمی‌تر (برای کارایی فهرست نمی‌شوند؛ همه روی نمودار رسم می‌شوند)`, `and ${more} older drawings (not listed for performance; all are drawn on the chart)`) }));
    }
  }

  function renderDataWindow(chartId, index) {
    const dl = byId('data-window');
    clear(dl);
    const info = lastBarInfo(chartId, index);
    const model = chartById(state, chartId);
    if (!info || !model) return;
    const { bar, change } = info;
    const intraday = tfMs(model.timeframe) < 86400000;
    const rows = [
      [t('نماد', 'Symbol'), `${model.symbol} · ${model.timeframe}`],
      [t('تاریخ', 'Date'), formatDate(bar.time, { calendar: prefs.calendar, digits: prefs.digits, withTime: intraday })],
      [t('باز', 'Open'), num(bar.open)],
      [t('بیشینه', 'High'), num(bar.high)],
      [t('کمینه', 'Low'), num(bar.low)],
      [t('پایانی', 'Close'), num(bar.close)],
      [t('حجم', 'Volume'), num(bar.volume ?? 0, 0)],
      [t('تغییر', 'Change'), formatPercent(change, { digits: prefs.digits })],
    ];
    for (const ind of info.values?.indicators ?? []) rows.push([`${ind.indicatorId}${ind.key && ind.key !== 'value' ? `.${ind.key}` : ''}`, num(ind.value)]);
    for (const [k, v] of rows) {
      dl.appendChild(el('dt', { text: k }));
      dl.appendChild(el('dd', { text: v }));
    }
  }

  async function refreshWatchlist() {
    const symbols = state.symbols;
    await Promise.all(symbols.map(async (s) => {
      if (watchCache.has(s.id)) return;
      try {
        const series = await sharedSeries(pickAdapter({ symbol: s.id }), { symbol: s.id, timeframe: '1D', limit: 1500 });
        const bars = series.bars;
        const last = bars.at(-1);
        const prev = bars.at(-2);
        watchCache.set(s.id, { last: last?.close ?? null, change: last && prev ? ((last.close - prev.close) / prev.close) * 100 : null, trust: series.trust });
      } catch {
        watchCache.set(s.id, { last: null, change: null, trust: null });
      }
    }));
    renderWatchlist();
  }

  function renderWatchlist() {
    const body = byId('watchlist');
    clear(body);
    for (const s of state.symbols) {
      const info = watchCache.get(s.id) ?? {};
      const current = activeModel()?.symbol === s.id;
      const tr = el('tr', { className: current ? 'current' : '', dataset: { symbol: s.id } });
      const nameCell = el('td');
      const button = el('button', { className: 'wl-symbol', attrs: { type: 'button', title: s.name ?? s.id, 'aria-current': String(current) } }, [el('span', { className: 'wl-id', text: s.id }), el('span', { className: 'wl-name', text: s.name ?? '' })]);
      on(button, 'click', () => chooseSymbol(s.id));
      nameCell.appendChild(button);
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { className: 'num', text: info.last === null || info.last === undefined ? '—' : num(info.last) }));
      tr.appendChild(el('td', { className: `num ${info.change >= 0 ? 'up' : 'down'}`, text: formatPercent(info.change, { digits: prefs.digits }) }));
      body.appendChild(tr);
    }
  }

  function renderUndo() {
    byId('undo-button').disabled = !history.canUndo;
    byId('redo-button').disabled = !history.canRedo;
  }

  function renderTopbar() {
    const model = activeModel();
    const typeLabel = CHART_TYPE_LABELS[model?.chartType ?? 'candlestick'];
    byId('chart-type-label').textContent = typeLabel?.[fa() ? 'fa' : 'en'] ?? model?.chartType;
    byId('layout-label').textContent = digitsFor(LAYOUT_LABELS[state.layout] ?? state.layout, prefs.digits);
    const quick = byId('timeframe-quick');
    if (quick.childElementCount === 0) {
      for (const tf of QUICK_TIMEFRAMES) {
        const b = el('button', { className: 'tb-btn tf', text: tf, attrs: { type: 'button', 'aria-pressed': 'false' }, dataset: { tf } });
        on(b, 'click', () => setTimeframe(tf));
        quick.appendChild(b);
      }
    }
    for (const b of quick.children) b.setAttribute('aria-pressed', String(b.dataset.tf === model?.timeframe));
    const ts = byId('timeframe-select');
    if (model && ts.value !== model.timeframe) {
      const known = timeframeOptions().some((g) => g.list.includes(model.timeframe));
      if (!known) ensureCustomOption(model.timeframe);
      ts.value = model.timeframe;
    }
    if (model) byId('chart-type-select').value = model.chartType;
    for (const item of byId('chart-type-menu').children ?? []) {
      if (item.dataset?.type) item.setAttribute('aria-checked', String(item.dataset.type === model?.chartType));
    }
    for (const [id, key] of [['link-symbol', 'linkSymbol'], ['link-timeframe', 'linkTimeframe']]) {
      const select = byId(id);
      if (select.childElementCount === 0) {
        for (const g of ['', ...LINK_GROUPS]) {
          const o = el('option', { text: g || t('بدون پیوند', 'Unlinked') });
          o.value = g;
          select.appendChild(o);
        }
      }
      select.value = model?.[key] ?? '';
    }
    byId('theme-toggle').textContent = prefs.theme === 'dark' ? '☾' : '☀';
    byId('theme-toggle').setAttribute('aria-pressed', String(prefs.theme === 'light'));
    byId('digits-toggle').textContent = prefs.digits === 'fa' ? '۱۲۳' : '123';
    byId('digits-toggle').setAttribute('aria-pressed', String(prefs.digits === 'fa'));
    byId('calendar-toggle').textContent = prefs.calendar === 'jalali' ? t('جلالی', 'Jalali') : t('میلادی', 'Gregorian');
    byId('locale-toggle').textContent = fa() ? 'EN' : 'فا';
    appElement.setAttribute('data-theme', prefs.theme);
    byId('replay-sync').checked = replaySync;
  }

  function renderStatusbar() {
    const model = activeModel();
    if (!model) return;
    const label = CHART_TYPE_LABELS[model.chartType]?.[fa() ? 'fa' : 'en'] ?? model.chartType;
    byId('status-symbol').textContent = `${model.symbol} · ${model.timeframe} · ${label}`;
    const cross = byId('status-crosshair');
    if (lastCrosshair) {
      const entry = views.get(lastCrosshair.chartId);
      const bar = entry?.view.renderedBars[lastCrosshair.index];
      const intraday = tfMs(chartById(state, lastCrosshair.chartId)?.timeframe ?? '1D') < 86400000;
      cross.textContent = bar ? `${formatDate(bar.time, { calendar: prefs.calendar, digits: prefs.digits, withTime: intraday })} · ${t('پ', 'C')} ${num(bar.close)}` : '';
    } else {
      cross.textContent = '';
    }
    byId('status-tz').textContent = digitsFor('Asia/Tehran (UTC+03:30)', prefs.digits);
    renderSession();
  }

  /**
   * Market session of the active symbol from chart-core's declared, versioned
   * calendars (IR_TSE / IR_IFB, PROVISIONAL holiday dataset). The synthetic
   * sample symbol is shown on the Tehran calendar. Display only: nothing here
   * claims the data is live.
   */
  const SESSION_CALENDAR = { TSE: 'IR_TSE', IFB: 'IR_IFB', SYN: 'IR_TSE' };
  const PHASE_FA = { PRE_OPEN: 'پیش‌گشایش', CONTINUOUS: 'معاملات پیوسته', CLOSED: 'بسته' };
  const REASON_FA = { WEEKEND: 'تعطیل آخر هفته', HOLIDAY: 'تعطیل رسمی', OUTSIDE_SESSION: 'خارج از ساعت معاملات', OPEN_UNVERIFIED_HOLIDAYS: 'تعطیلات این سال تأییدنشده' };
  function renderSession(now = Date.now()) {
    const chip = doc.getElementById('status-session');
    if (!chip) return;
    const model = activeModel();
    const symbol = state.symbols.find((s) => s.id === model?.symbol);
    const calendarId = SESSION_CALENDAR[symbol?.market] ?? null;
    if (!calendarId) {
      chip.textContent = '';
      chip.dataset.phase = '';
      return;
    }
    try {
      const cal = getMarketCalendar(calendarId);
      const p = phaseAt(calendarId, now);
      const name = fa() ? cal.nameFa : cal.nameEn;
      const phase = fa() ? (PHASE_FA[p.phase] ?? p.phase) : p.phase;
      const reason = p.phase === 'CLOSED' || p.reason === 'OPEN_UNVERIFIED_HOLIDAYS' ? ` — ${fa() ? (REASON_FA[p.reason] ?? p.reason) : p.reason}` : '';
      chip.textContent = `${name}: ${phase}${reason}`;
      chip.dataset.phase = p.phase;
      chip.setAttribute('title', `${cal.version} · ${cal.status}`);
    } catch {
      chip.textContent = '';
      chip.dataset.phase = '';
    }
  }
  const sessionTimer = typeof setInterval === 'function' && win ? setInterval(() => renderSession(), 60_000) : null;

  function ensureCustomOption(tf) {
    const select = byId('timeframe-select');
    let group = kids(select).find((c) => c.dataset?.custom === '1');
    if (!group) {
      group = el('optgroup', { dataset: { custom: '1' } });
      group.label = t('دلخواه', 'custom');
      select.appendChild(group);
    }
    if (!kids(group).some((o) => o.value === tf)) {
      const o = el('option', { text: tf });
      o.value = tf;
      group.appendChild(o);
    }
  }

  function renderSelects() {
    const symbolSelect = byId('symbol-select');
    clear(symbolSelect);
    for (const symbol of state.symbols) {
      const option = el('option', { text: symbol.name });
      option.value = symbol.id;
      symbolSelect.appendChild(option);
    }
    symbolSelect.value = state.symbol;
    byId('symbol-search').value = '';
    byId('symbol-search').setAttribute('placeholder', `${state.symbol} — ${t('جست‌وجوی نماد…', 'Search symbol…')}`);

    const timeframeSelect = byId('timeframe-select');
    clear(timeframeSelect);
    for (const group of timeframeOptions()) {
      const optgroup = el('optgroup');
      optgroup.label = group.group;
      for (const tf of group.list) {
        const option = el('option', { text: tf });
        option.value = tf;
        optgroup.appendChild(option);
      }
      timeframeSelect.appendChild(optgroup);
    }
    timeframeSelect.value = state.timeframe;

    const typeSelect = byId('chart-type-select');
    if (typeSelect.childElementCount === 0) {
      for (const type of CHART_TYPES) {
        const option = el('option', { text: CHART_TYPE_LABELS[type]?.fa ?? type });
        option.value = type;
        typeSelect.appendChild(option);
      }
    }
    typeSelect.value = activeModel()?.chartType ?? 'candlestick';

    const menu = byId('chart-type-menu');
    if (menu.childElementCount === 0) {
      CHART_TYPES.forEach((type, i) => {
        if (i === 8) menu.appendChild(el('div', { className: 'menu-sep', text: t('ساخت‌های مشتق (فقط نمایش)', 'Derived constructions (display only)'), attrs: { role: 'presentation' } }));
        const labels = CHART_TYPE_LABELS[type] ?? { fa: type, en: type, icon: '' };
        const item = el('button', { className: 'menu-item', attrs: { type: 'button', role: 'menuitemradio', tabindex: '-1', 'aria-checked': 'false' }, dataset: { type } }, [
          el('span', { className: 'icon', text: labels.icon, attrs: { 'aria-hidden': 'true' } }),
          el('span', { text: labels.fa }),
          el('span', { className: 'en', text: labels.en }),
        ]);
        on(item, 'click', () => {
          setChartType(type);
          closeMenus();
        });
        menu.appendChild(item);
      });
    }

    byId('locale-toggle').textContent = fa() ? 'EN' : 'فا';
    byId('sync-crosshair').checked = Boolean(state.sync.crosshair);
    byId('sync-time-range').checked = Boolean(state.sync.timeRange);
    const speed = byId('replay-speed');
    if (speed.childElementCount === 0) {
      for (const s of PANEL_SPEEDS) {
        const o = el('option', { text: s });
        o.value = s;
        speed.appendChild(o);
      }
      speed.value = '1x';
    }
  }

  /* ------------------------------------------------------------- actions */

  function chooseSymbol(symbol) {
    const before = state.charts.map((c) => c.symbol);
    dispatch({ type: 'chart/set-symbol', symbol });
    renderSelects();
    closeSymbolResults();
    state.charts.forEach((c, i) => {
      if (c.symbol !== before[i] || c.bars.length === 0) loadFor(c.id);
    });
    renderWatchlist();
    renderObjectTree();
  }

  /**
   * DEF-W3-003: every timeframe (picker or typed) is bound-checked against
   * chart-core's CUSTOM_INTERVAL_BOUNDS, so "400D" or "99999D" is refused with
   * a Persian validation message instead of fabricating centuries of history.
   */
  function timeframeProblem(tf) {
    try {
      parseCustomTimeframe(tf);
      return null;
    } catch (error) {
      if (error?.code === 'PARAM_OUT_OF_BOUNDS') {
        const unit = parseTimeframe(tf).unit;
        const [lo, hi] = CUSTOM_INTERVAL_BOUNDS[unit];
        return t(`تایم‌فریم «${tf}» خارج از بازه مجاز است: مقدار واحد ${unit} باید بین ${lo} و ${hi} باشد`, `timeframe "${tf}" is out of range: ${unit} must be ${lo}..${hi}`);
      }
      return t(`تایم‌فریم «${tf}» نامعتبر است (نمونه: 7m، 2h، 3D)`, `invalid timeframe "${tf}" (e.g. 7m, 2h, 3D)`);
    }
  }

  function setTimeframe(tf) {
    const problem = timeframeProblem(tf);
    if (problem) {
      toast(problem);
      const input = byId('tf-custom-input');
      input?.setAttribute?.('title', problem);
      return false;
    }
    const before = state.charts.map((c) => c.timeframe);
    dispatch({ type: 'chart/set-timeframe', timeframe: tf });
    state.charts.forEach((c, i) => {
      if (c.timeframe !== before[i] || c.bars.length === 0) loadFor(c.id);
    });
    return true;
  }

  function setChartType(type) {
    dispatch({ type: 'chart/set-type', chartType: type });
    persist();
  }

  function setLayout(layout) {
    dispatch({ type: 'layout/set', layout });
    for (const c of state.charts) if (c.bars.length === 0 && (autoLoad || state.status !== Status.IDLE)) loadFor(c.id);
    persist();
  }

  function buildWorkspace() {
    const ws = createWorkspace({
      layout: state.layout,
      title: 'RADAR CHART',
      sync: state.sync,
      charts: state.charts.map((c) => ({
        id: c.id,
        symbol: c.symbol,
        timeframe: c.timeframe,
        chartType: c.chartType,
        indicators: c.indicators,
        linkSymbol: c.linkSymbol,
        linkTimeframe: c.linkTimeframe,
        drawings: [],
      })),
      drawingsBySymbol: Object.fromEntries([...library.entries()].filter(([, s]) => s.list().length > 0).map(([symbol, s]) => [symbol, s.list()])),
      prefs: { ...prefs, locale: state.locale },
    });
    // D13: the active chart is part of the document (createWorkspace defaults it to the first)
    return state.charts.some((c) => c.id === state.activeChartId) ? { ...ws, activeChartId: state.activeChartId } : ws;
  }

  function persist() {
    try {
      store.save(buildWorkspace());
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  function applyWorkspace(saved) {
    state = reducer(state, {
      type: 'workspace/hydrate',
      layout: saved.layout,
      sync: saved.sync,
      charts: saved.charts,
    });
    if (saved.activeChartId && chartById(state, saved.activeChartId)) state = { ...state, activeChartId: saved.activeChartId };
    library.clear();
    history.clear();
    for (const [symbol, list] of Object.entries(saved.drawingsBySymbol ?? {})) {
      library.set(symbol, DrawingStore.fromJSON({ version: 1, drawings: list }));
    }
    if (saved.prefs) {
      prefs = defaultPrefs(saved.prefs);
      state = reducer(state, { type: 'locale/set', locale: prefs.locale });
    }
  }

  function hydrate() {
    let saved = null;
    try {
      saved = store.load();
    } catch {
      saved = null; // a corrupt document must not brick the app
    }
    if (!saved) return false;
    try {
      applyWorkspace(saved);
    } catch {
      return false;
    }
    return true;
  }

  const downloads = [];
  function download(name, content, type) {
    downloads.push({ name, bytes: typeof content === 'string' ? content.length : content?.size ?? 0, type });
    const URLs = win?.URL ?? globalThis.URL;
    if (!win || typeof win.Blob !== 'function' || typeof URLs?.createObjectURL !== 'function') return false;
    const blob = content instanceof win.Blob ? content : new win.Blob([content], { type });
    const url = URLs.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = name;
    doc.body.appendChild(a);
    a.click();
    doc.body.removeChild(a);
    setTimeout(() => URLs.revokeObjectURL(url), 1000);
    return true;
  }

  function readFileInput(event) {
    const file = event.target.files?.[0];
    if (!file) return Promise.resolve(null);
    return readText(file).then((text) => ({ file, text }));
  }

  /** Compose every chart, its overlay and a trust watermark into one PNG. */
  function screenshot() {
    if (!win || typeof grid.getBoundingClientRect !== 'function') return null;
    const gridRect = grid.getBoundingClientRect();
    const dpr = win.devicePixelRatio || 1;
    const canvas = doc.createElement('canvas');
    canvas.width = Math.round(gridRect.width * dpr);
    canvas.height = Math.round(gridRect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = prefs.theme === 'dark' ? '#131722' : '#ffffff';
    ctx.fillRect(0, 0, gridRect.width, gridRect.height);
    for (const entry of views.values()) {
      const r = entry.slot.getBoundingClientRect();
      const x = r.left - gridRect.left;
      const y = r.top - gridRect.top;
      const shot = entry.view.screenshot();
      if (shot) ctx.drawImage(shot, x, y, r.width, r.height);
      ctx.drawImage(entry.overlay.canvas, x, y, r.width, r.height);
      ctx.fillStyle = prefs.theme === 'dark' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)';
      ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'left';
      const model = chartById(state, entry.slot.dataset.chartId);
      const badge = trustBadge(state, model?.id);
      ctx.fillText(`RADAR CHART · ${model?.symbol ?? ''} ${model?.timeframe ?? ''} · ${badge?.label ?? ''}`, x + 8, y + r.height - 34);
    }
    const dataUrl = canvas.toDataURL('image/png');
    api.lastScreenshot = { width: canvas.width, height: canvas.height, bytes: dataUrl.length };
    canvas.toBlob?.((blob) => {
      if (blob) download(`radar-chart-${state.symbol}-${state.timeframe}.png`, blob, 'image/png');
    });
    return api.lastScreenshot;
  }

  /* ---------------------------------------------------- menus and dialog */

  const menus = [
    { button: 'chart-type-button', menu: 'chart-type-menu' },
    { button: 'layout-button', menu: 'layout-menu' },
  ];

  function closeMenus(except = null) {
    for (const m of menus) {
      if (m.menu === except) continue;
      byId(m.menu).hidden = true;
      byId(m.button).setAttribute('aria-expanded', 'false');
    }
  }

  function toggleMenu(m) {
    const menu = byId(m.menu);
    const open = Boolean(menu.hidden);
    closeMenus(m.menu);
    closeSymbolResults();
    menu.hidden = !open;
    byId(m.button).setAttribute('aria-expanded', String(open));
    if (open) {
      const items = kids(menu).filter((c) => c.tagName === 'BUTTON');
      const checked = items.find((c) => c.getAttribute('aria-checked') === 'true') ?? items[0];
      const firstLayout = byId(`layout-${state.layout}`);
      (m.menu === 'layout-menu' ? firstLayout : checked)?.focus?.();
    }
  }

  for (const m of menus) {
    on(byId(m.button), 'click', (event) => {
      event.stopPropagation?.();
      toggleMenu(m);
    });
    on(byId(m.menu), 'keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation?.();
        closeMenus();
        byId(m.button).focus?.();
        return;
      }
      const container = m.menu === 'layout-menu' ? byId('layout-buttons') : byId(m.menu);
      rovingKeys(event, container, m.menu === 'layout-menu' ? 'horizontal' : 'vertical');
    });
  }

  function openIndicators() {
    const dialog = byId('indicators-dialog');
    dialog.hidden = false;
    renderIndicatorResults();
    byId('indicator-search').focus?.();
  }

  function closeIndicators() {
    const dialog = byId('indicators-dialog');
    if (dialog.hidden) return false;
    dialog.hidden = true;
    byId('indicators-button').focus?.();
    return true;
  }

  /* ------------------------------------------------------- symbol search */

  let symbolMatches = [];
  let symbolActive = -1;

  function renderSymbolResults() {
    const list = byId('symbol-results');
    clear(list);
    symbolMatches = searchSymbols(state.symbols, byId('symbol-search').value ?? '', 12);
    symbolMatches.forEach((s, i) => {
      const li = el('li', { className: `sym-option${i === symbolActive ? ' active' : ''}`, attrs: { role: 'option', id: `sym-opt-${i}`, 'aria-selected': String(i === symbolActive) }, dataset: { symbol: s.id } }, [
        el('span', { className: 'sym-id', text: s.id }),
        el('span', { className: 'sym-name', text: s.name ?? '' }),
        el('span', { className: 'sym-market', text: s.market ?? '' }),
      ]);
      on(li, 'pointerdown', (event) => {
        event.preventDefault?.();
        chooseSymbol(s.id);
      });
      list.appendChild(li);
    });
    if (symbolMatches.length === 0) list.appendChild(el('li', { className: 'empty', text: t('نمادی یافت نشد', 'No symbol found'), attrs: { role: 'option', 'aria-disabled': 'true' } }));
    list.hidden = false;
    const input = byId('symbol-search');
    input.setAttribute('aria-expanded', 'true');
    if (symbolActive >= 0) input.setAttribute('aria-activedescendant', `sym-opt-${symbolActive}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function closeSymbolResults() {
    byId('symbol-results').hidden = true;
    byId('symbol-search').setAttribute('aria-expanded', 'false');
    symbolActive = -1;
  }

  on(byId('symbol-search'), 'input', () => {
    symbolActive = 0;
    renderSymbolResults();
  });
  on(byId('symbol-search'), 'focus', () => {
    closeMenus();
    symbolActive = -1;
    renderSymbolResults();
  });
  on(byId('symbol-search'), 'blur', () => setTimeout(closeSymbolResults, 120));
  on(byId('symbol-search'), 'keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault?.();
      symbolActive = Math.min(symbolMatches.length - 1, symbolActive + 1);
      renderSymbolResults();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault?.();
      symbolActive = Math.max(0, symbolActive - 1);
      renderSymbolResults();
    } else if (event.key === 'Enter') {
      event.preventDefault?.();
      const pick = symbolMatches[Math.max(0, symbolActive)];
      if (pick) {
        chooseSymbol(pick.id);
        event.target.blur?.();
      }
    } else if (event.key === 'Escape') {
      closeSymbolResults();
      event.target.blur?.();
    }
  });

  /* ------------------------------------------------------- event wiring */

  for (const layout of Object.keys(LAYOUTS)) {
    on(byId(`layout-${layout}`), 'click', () => setLayout(layout));
  }

  on(byId('symbol-select'), 'change', (event) => chooseSymbol(event.target.value));
  on(byId('timeframe-select'), 'change', (event) => setTimeframe(event.target.value));
  on(byId('tf-custom-apply'), 'click', () => {
    const input = byId('tf-custom-input');
    const value = toLatinDigits(String(input.value ?? '').trim());
    if (setTimeframe(value)) {
      input.setAttribute('aria-invalid', 'false');
      ensureCustomOption(value);
      byId('timeframe-select').value = value;
    } else {
      input.setAttribute('aria-invalid', 'true');
    }
  });
  on(byId('tf-custom-input'), 'keydown', (event) => {
    if (event.key === 'Enter') byId('tf-custom-apply').click?.();
  });
  on(byId('chart-type-select'), 'change', (event) => setChartType(event.target.value));

  on(byId('indicators-button'), 'click', openIndicators);
  on(byId('indicators-close'), 'click', closeIndicators);
  on(byId('indicator-search'), 'input', renderIndicatorResults);
  on(byId('indicators-dialog'), 'keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation?.();
      closeIndicators();
    }
  });
  on(byId('indicators-dialog'), 'click', (event) => {
    if (event.target === byId('indicators-dialog')) closeIndicators();
  });

  on(byId('indicator-add'), 'click', () => {
    const select = byId('indicator-select');
    if (!select.value) return;
    dispatch({ type: 'indicator/add', indicatorId: select.value });
    persist();
  });

  /**
   * Joining a link group adopts the group's current symbol/timeframe (the
   * first other member's), so the link takes effect immediately, as in
   * TradingView. Leaving a group changes nothing on screen.
   */
  function setLink(channel, group) {
    const chartId = state.activeChartId;
    dispatch({ type: 'chart/set-link', chartId, channel, group });
    if (group) {
      const key = channel === 'symbol' ? 'linkSymbol' : 'linkTimeframe';
      const field = channel === 'symbol' ? 'symbol' : 'timeframe';
      const peer = state.charts.find((c) => c.id !== chartId && c[key] === group);
      const me = chartById(state, chartId);
      if (peer && me && peer[field] !== me[field]) {
        dispatch({ type: channel === 'symbol' ? 'chart/set-symbol' : 'chart/set-timeframe', chartId, [field]: peer[field] });
        loadFor(chartId);
        if (channel === 'symbol') renderSelects();
      }
    }
    persist();
  }
  on(byId('link-symbol'), 'change', (event) => setLink('symbol', event.target.value || null));
  on(byId('link-timeframe'), 'change', (event) => setLink('timeframe', event.target.value || null));

  on(byId('locale-toggle'), 'click', () => {
    dispatch({ type: 'locale/set', locale: fa() ? 'en' : 'fa' });
    prefs = { ...prefs, locale: state.locale };
    doc.documentElement?.setAttribute?.('dir', fa() ? 'rtl' : 'ltr');
    doc.documentElement?.setAttribute?.('lang', fa() ? 'fa' : 'en');
    renderSelects();
    persist();
  });
  on(byId('theme-toggle'), 'click', () => {
    prefs = { ...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark' };
    persist();
    render();
  });
  on(byId('digits-toggle'), 'click', () => {
    prefs = { ...prefs, digits: prefs.digits === 'fa' ? 'latin' : 'fa' };
    persist();
    render();
    renderWatchlist();
  });
  on(byId('calendar-toggle'), 'click', () => {
    prefs = { ...prefs, calendar: prefs.calendar === 'jalali' ? 'gregorian' : 'jalali' };
    persist();
    render();
  });

  on(byId('sync-crosshair'), 'change', (event) => {
    dispatch({ type: 'sync/set', channel: 'crosshair', enabled: event.target.checked });
    persist();
  });
  on(byId('sync-time-range'), 'change', (event) => {
    dispatch({ type: 'sync/set', channel: 'timeRange', enabled: event.target.checked });
    persist();
  });

  on(byId('undo-button'), 'click', undo);
  on(byId('redo-button'), 'click', redo);
  on(byId('screenshot-button'), 'click', () => {
    const shot = screenshot();
    if (shot) toast(t('تصویر نمودار ذخیره شد', 'Chart image saved'));
  });

  on(byId('replay-button'), 'click', () => {
    const open = byId('replay-bar').hidden;
    if (open) {
      showReplayBar(true);
      replayPicking = !replay.getState().active;
      renderReplay(replay.getState());
    } else {
      stopReplay();
      showReplayBar(false);
    }
  });
  on(byId('replay-pick'), 'click', () => {
    replayPicking = !replayPicking;
    renderReplay(replay.getState());
  });
  on(byId('replay-stop'), 'click', () => {
    stopReplay();
    showReplayBar(false);
  });
  on(byId('replay-sync'), 'change', (event) => {
    replaySync = Boolean(event.target.checked);
    replayVersion += 1;
    render();
  });
  on(byId('replay-start'), 'click', () => {
    const model = activeModel();
    if (!model || !Array.isArray(model.bars) || model.bars.length === 0) {
      toast(t('ابتدا داده بارگذاری کنید', 'Load data first'));
      return;
    }
    startReplay(model.id, Math.floor(model.bars.length * 0.5));
  });
  on(byId('replay-toggle'), 'click', () => replay.toggle());
  on(byId('replay-forward'), 'click', () => replay.stepForward());
  on(byId('replay-back'), 'click', () => {
    const snapshot = replay.stepBack();
    if (snapshot.refusal) toast(`${snapshot.refusal.code}: ${snapshot.refusal.message}`);
  });
  on(byId('replay-speed'), 'change', (event) => replay.setSpeed(event.target.value));
  on(byId('replay-seek'), 'change', (event) => {
    const snapshot = replay.seek(Number(event.target.value));
    if (snapshot.refusal) toast(`${snapshot.refusal.code}: ${snapshot.refusal.message}`);
  });

  on(byId('mtf-apply'), 'click', () => {
    const model = activeModel();
    if (!model || !Array.isArray(model.bars) || model.bars.length === 0) {
      toast(t('ابتدا داده بارگذاری کنید', 'Load data first'));
      return;
    }
    mtf.select(model.bars, byId('mtf-select').value);
    render();
  });

  on(byId('package-install'), 'click', () => {
    const model = activeModel();
    const bars = Array.isArray(model?.bars) ? model.bars : [];
    packages.install(byId('package-input').value, { bars });
    render();
  });

  // Skip link: always move focus to the chart area (fragment navigation alone
  // does nothing when the URL already ends in #chart-grid).
  const skipLink = doc.querySelector?.('a.skip-link');
  if (skipLink) on(skipLink, 'click', (event) => {
    const target = doc.getElementById('chart-grid');
    if (!target) return;
    event.preventDefault?.();
    target.focus?.();
  });

  // Mobile: the side panel opens as a bottom sheet from the toolbar button.
  const panelToggle = doc.getElementById('panel-toggle');
  function setPanelOpen(open) {
    if (!panelToggle) return;
    appElement.classList.toggle('panel-open', open);
    panelToggle.setAttribute('aria-expanded', String(open));
  }
  if (panelToggle) on(panelToggle, 'click', () => setPanelOpen(panelToggle.getAttribute('aria-expanded') !== 'true'));

  const tabs = ['watchlist', 'objects', 'data', 'tools'];
  function selectTab(name) {
    for (const tab of tabs) {
      const selected = tab === name;
      byId(`tab-${tab}`).setAttribute('aria-selected', String(selected));
      byId(`tab-${tab}`).setAttribute('tabindex', selected ? '0' : '-1');
      byId(`pane-${tab}`).hidden = !selected;
    }
    if (name === 'data') renderDataWindow(state.activeChartId, lastCrosshair?.index ?? null);
  }
  for (const tab of tabs) on(byId(`tab-${tab}`), 'click', () => selectTab(tab));
  on(byId('right-panel'), 'keydown', (event) => {
    const current = tabs.findIndex((tab) => byId(`tab-${tab}`) === doc.activeElement);
    if (current < 0) return;
    const rtl = (doc.documentElement?.getAttribute?.('dir') ?? 'rtl') === 'rtl';
    let next = null;
    if (event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = (current + 1) % tabs.length;
    if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = (current - 1 + tabs.length) % tabs.length;
    if (next === null) return;
    event.preventDefault?.();
    selectTab(tabs[next]);
    byId(`tab-${tabs[next]}`).focus?.();
  });

  on(byId('drawings-export'), 'click', () => {
    const symbol = symbolOf(state.activeChartId);
    download(`radar-chart-drawings-${symbol}.json`, exportDrawings(symbol, libraryStore(symbol)), 'application/json');
  });
  on(byId('drawings-import-input'), 'change', async (event) => {
    // DEF-W3-008: refuse oversized files before reading them, and cap the count
    const file = event.target.files?.[0];
    if (file && Number(file.size) > DRAWINGS_IMPORT_MAX_BYTES) {
      toast(t(`فایل ترسیم‌ها بیش از حد بزرگ است (${digitsFor(Math.round(file.size / 1048576), prefs.digits)} مگابایت؛ سقف ${digitsFor(DRAWINGS_IMPORT_MAX_BYTES / 1048576, prefs.digits)} مگابایت)`, `drawings file too large (limit ${DRAWINGS_IMPORT_MAX_BYTES / 1048576} MB)`));
      event.target.value = '';
      return;
    }
    const read = await readFileInput(event);
    if (!read) return;
    const symbol = symbolOf(state.activeChartId);
    try {
      const result = importDrawings(read.text, libraryStore(symbol));
      commitDrawings(symbol, result.store, 'import');
      toast(`${digitsFor(result.added, prefs.digits)} ${t('ترسیم وارد شد', 'drawings imported')}`);
    } catch (error) {
      if (error?.code === 'TOO_MANY_DRAWINGS') {
        toast(t(`ورود انجام نشد: تعداد ترسیم‌ها از سقف ${digitsFor(MAX_IMPORT_DRAWINGS, prefs.digits)} ترسیم برای هر نماد بیشتر است`, `import refused: more than ${MAX_IMPORT_DRAWINGS} drawings per symbol`));
      } else {
        toast(error.message);
      }
    }
    event.target.value = '';
  });
  // D13 (Agent 3a): workspace file export/import (picker + drag-drop). Format,
  // checksum, migrations and strict validation are in chart-core workspace-io.js;
  // the apply is atomic: any failure restores the captured state.
  const workspaceIO = mountWorkspaceIO({
    exportButton: byId('workspace-export'),
    importInput: byId('workspace-import-input'),
    dropTarget: appElement,
    chartTypes: CHART_TYPES,
    snapshot: buildWorkspace,
    capture: () => ({ state, prefs, selection, library: new Map(library), undo: [...history.undoStack], redo: [...history.redoStack] }),
    restore: (saved) => {
      ({ state, prefs, selection } = saved);
      library.clear();
      for (const [symbol, s] of saved.library) library.set(symbol, s);
      history.undoStack = saved.undo;
      history.redoStack = saved.redo;
      renderSelects();
      render();
    },
    apply: (ws) => {
      stopReplay();
      applyWorkspace(ws);
      selection = { chartId: null, ids: [] };
      renderSelects();
      render();
      for (const c of state.charts) loadFor(c.id);
    },
    commit: () => {
      const saved = persist();
      if (!saved.ok) throw new Error(saved.error);
    },
    download,
    toast,
    locale: () => state.locale,
    closeMenus,
  });

  on(byId('import-input'), 'change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    dispatch({ type: 'load/start' });
    try {
      const text = await readText(file);
      const { CsvImportAdapter } = await import('../../../packages/chart-core/src/data/adapter.js');
      const adapter = new CsvImportAdapter({ csv: text, symbol: file.name.replace(/\.[^.]+$/, ''), timeframe: state.timeframe });
      const series = await loadSeries(adapter, {});
      adapters.push(adapter);
      state = reducer(state, { type: 'chart/set-symbol', symbol: adapter.symbol });
      state = { ...state, symbols: [...state.symbols, { id: adapter.symbol, name: adapter.symbol, market: 'CSV' }] };
      renderSelects();
      dispatch({ type: 'load/success', chartId: state.activeChartId, series });
      persist();
      toast(t('فایل وارد شد', 'File imported'));
    } catch (error) {
      dispatch({ type: 'load/error', message: error?.message ?? String(error) });
    }
  });

  on(byId('reset-button'), 'click', () => {
    store.clear();
    library.clear();
    history.clear();
    stopReplay();
    const symbols = state.symbols;
    state = { ...initialState({ locale: state.locale }), symbols };
    prefs = defaultPrefs({ locale: state.locale });
    selection = { chartId: null, ids: [] };
    renderSelects();
    render();
    if (autoLoad) loadFor(state.activeChartId);
    toast(t('میزکار بازنشانی شد', 'Workspace reset'));
  });

  /** Keyboard shortcuts for the whole page. */
  function comboOf(event) {
    const code = String(event.code ?? '');
    const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : String(event.key ?? '').toLowerCase();
    return `${event.ctrlKey || event.metaKey ? 'ctrl+' : ''}${event.altKey ? 'alt+' : ''}${event.shiftKey ? 'shift+' : ''}${key}`;
  }

  function onKeydown(event) {
    const target = event.target;
    const tag = String(target?.tagName ?? '').toUpperCase();
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
    const combo = comboOf(event);
    if (event.key === 'Escape') {
      if (closeIndicators()) return;
      if (panelToggle?.getAttribute('aria-expanded') === 'true') {
        setPanelOpen(false);
        panelToggle.focus?.();
        return;
      }
      closeMenus();
      closeSymbolResults();
      if (typing) return;
      let handled = false;
      for (const entry of views.values()) handled = entry.overlay.cancel() || handled;
      if (replayPicking) {
        replayPicking = false;
        renderReplay(replay.getState());
        handled = true;
      }
      if (activeTool !== 'cursor') {
        setTool('cursor');
        handled = true;
      }
      if (!handled && selection.ids.length) {
        for (const entry of views.values()) entry.overlay.clearSelection();
      }
      return;
    }
    if (typing) return;
    if (TOOL_BY_SHORTCUT[combo]) {
      event.preventDefault?.();
      setTool(TOOL_BY_SHORTCUT[combo]);
      return;
    }
    if (combo === 'ctrl+z') {
      event.preventDefault?.();
      undo();
    } else if (combo === 'ctrl+y' || combo === 'ctrl+shift+z') {
      event.preventDefault?.();
      redo();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (deleteSelection()) event.preventDefault?.();
    } else if (combo === 'ctrl+k' || event.key === '/') {
      event.preventDefault?.();
      byId('symbol-search').focus?.();
    } else if (replay.getState().active && (combo === 'shift+arrowright' || combo === 'shift+arrowleft')) {
      event.preventDefault?.();
      if (combo === 'shift+arrowright') replay.stepForward();
      else {
        const snapshot = replay.stepBack();
        if (snapshot.refusal) toast(`${snapshot.refusal.code}: ${snapshot.refusal.message}`);
      }
    } else if (replay.getState().active && event.key === ' ' && tag !== 'BUTTON') {
      event.preventDefault?.();
      replay.toggle();
    }
  }

  const keyTarget = typeof doc.addEventListener === 'function' ? doc : null;
  if (keyTarget) {
    on(keyTarget, 'keydown', onKeydown);
    on(keyTarget, 'pointerdown', (event) => {
      const target = event.target;
      for (const m of menus) {
        const menu = byId(m.menu);
        if (!menu.hidden && typeof menu.contains === 'function' && !menu.contains(target) && !byId(m.button).contains(target)) {
          menu.hidden = true;
          byId(m.button).setAttribute('aria-expanded', 'false');
        }
      }
    });
  }

  function start() {
    const listed = adapters.flatMap((a) => (typeof a.listSymbols === 'function' ? a.listSymbols() : []));
    if (listed.length) {
      // The adapter's records are richer (market, name) than the built-in
      // placeholder; merge them over it instead of keeping the placeholder.
      const known = new Map(state.symbols.map((s) => [s.id, s]));
      for (const s of listed) known.set(s.id, { ...(known.get(s.id) ?? {}), ...s });
      state = { ...state, symbols: [...known.values()] };
    }
    hydrate();
    doc.documentElement?.setAttribute?.('dir', fa() ? 'rtl' : 'ltr');
    renderSelects();
    render();
    if (autoLoad) {
      for (const c of state.charts) loadFor(c.id);
      refreshWatchlist();
    } else {
      renderWatchlist();
    }
    return api;
  }

  const api = {
    getState: () => state,
    getPrefs: () => ({ ...prefs }),
    dispatch,
    render,
    renderSelects,
    loadFor,
    clearSeriesCache,
    persist,
    hydrate,
    getView: (chartId) => views.get(chartId)?.view,
    getOverlay: (chartId) => views.get(chartId)?.overlay,
    drawingStoreFor,
    getSelection: () => ({ ...selection, ids: [...selection.ids] }),
    getTool: () => activeTool,
    setTool,
    undo,
    redo,
    history,
    replay,
    startReplay,
    stopReplay,
    mtf,
    packages,
    screenshot,
    downloads,
    lastScreenshot: null,
    chooseSymbol,
    setTimeframe,
    linkedTargets: (chartId, channel) => linkedTargets(state, chartId, channel),
    workspaceIO,
    destroy() {
      if (sessionTimer) clearInterval(sessionTimer);
      for (const { el: node, type, handler, options } of listeners) node.removeEventListener(type, handler, options);
      replay.dispose();
      for (const entry of views.values()) {
        entry.overlay.destroy();
        entry.view.destroy();
      }
      views.clear();
    },
  };

  // WAVE2-MOUNT-BEGIN (Agent 3b; keep self-contained — panels mount from index.html via this public api)
  // Two hooks the wave-2 panels need: a notification after every chart render
  // (replay steps included) and the bars a chart currently shows.
  const wave2Listeners = new Set();
  const wave2RenderCharts = renderCharts;
  renderCharts = function renderChartsWithWave2Hooks() { // eslint-disable-line no-func-assign
    const out = wave2RenderCharts();
    for (const fn of wave2Listeners) {
      try { fn(state); } catch (error) { api.wave2Errors.push(String(error?.message ?? error)); }
    }
    return out;
  };
  api.wave2Errors = [];
  api.subscribe = (fn) => { wave2Listeners.add(fn); return () => wave2Listeners.delete(fn); };
  api.visibleBars = (chartId) => { const model = chartById(state, chartId); return model ? barsForRender(model) : []; };
  // D16: the screener config (custom columns, filter, sort) rides in the workspace document
  // under `screener`, so localStorage persistence and D13 export/import carry it. The panel
  // registers a {get, set} provider; until it mounts, the hydrated section is held as-is.
  let screenerSection = null;
  let screenerProvider = null;
  const wave2BuildWorkspace = buildWorkspace;
  buildWorkspace = function buildWorkspaceWithScreener() { // eslint-disable-line no-func-assign
    const ws = wave2BuildWorkspace();
    const cfg = screenerProvider ? screenerProvider.get() : screenerSection;
    if (cfg) ws.screener = cfg;
    return ws;
  };
  const wave2ApplyWorkspace = applyWorkspace;
  applyWorkspace = function applyWorkspaceWithScreener(saved) { // eslint-disable-line no-func-assign
    wave2ApplyWorkspace(saved);
    if (saved?.screener) {
      screenerSection = saved.screener;
      if (screenerProvider) api.lastScreenerApply = screenerProvider.set(saved.screener);
    }
  };
  api.getScreenerConfig = () => (screenerProvider ? screenerProvider.get() : screenerSection);
  api.setScreenerConfig = (cfg) => {
    if (screenerProvider) return screenerProvider.set(cfg); // validated; the panel persists (local key + workspace)
    screenerSection = cfg;
    persist();
    return { ok: true, pending: true };
  };
  api.registerScreenerConfig = (provider) => { screenerProvider = provider; return () => { if (screenerProvider === provider) screenerProvider = null; }; };
  // WAVE2-MOUNT-END
  // D10-DETACH-BEGIN (Agent 7; detachable windows — apps/web/src/detach.js drives these hooks)
  const d10DrawingListeners = new Set();
  const d10AfterDrawings = afterDrawingsChanged;
  let d10Applying = false;
  afterDrawingsChanged = function afterDrawingsChangedWithD10(symbol) { // eslint-disable-line no-func-assign
    const out = d10AfterDrawings(symbol);
    if (!d10Applying) {
      const list = libraryStore(symbol).list();
      for (const fn of d10DrawingListeners) {
        try { fn(symbol, list); } catch (error) { api.wave2Errors.push(String(error?.message ?? error)); }
      }
    }
    return out;
  };
  api.d10 = {
    workspaceDocument: () => buildWorkspace(),
    hoverChartId: () => hoverChartId,
    toast,
    refresh: () => render(),
    onDrawingsChanged(fn) { d10DrawingListeners.add(fn); return () => d10DrawingListeners.delete(fn); },
    /** Replace one symbol's drawings with a document from the other window (no undo entry, no echo). */
    setDrawings(symbol, list) {
      const next = DrawingStore.fromJSON({ version: 1, drawings: list });
      d10Applying = true;
      try {
        // Local undo steps for this symbol were taken against a document that no
        // longer exists; replaying them would silently drop the remote edit.
        history.undoStack = history.undoStack.filter((e) => e.key !== symbol);
        history.redoStack = history.redoStack.filter((e) => e.key !== symbol);
        library.set(symbol, next);
        d10AfterDrawings(symbol);
      } finally {
        d10Applying = false;
      }
      return libraryStore(symbol).list();
    },
    /** Apply symbol / timeframe / chart type to one chart (link groups follow, as for a local change). */
    setChart(chartId, { symbol, timeframe, chartType } = {}) {
      const model = chartById(state, chartId);
      if (!model) return false;
      const before = new Map(state.charts.map((c) => [c.id, `${c.symbol}|${c.timeframe}`]));
      if (symbol && symbol !== model.symbol) dispatch({ type: 'chart/set-symbol', chartId, symbol });
      if (timeframe && timeframe !== chartById(state, chartId).timeframe && !timeframeProblem(timeframe)) dispatch({ type: 'chart/set-timeframe', chartId, timeframe });
      if (chartType && chartType !== chartById(state, chartId).chartType && CHART_TYPE_LABELS[chartType]) dispatch({ type: 'chart/set-type', chartId, chartType });
      for (const c of state.charts) if (before.get(c.id) !== `${c.symbol}|${c.timeframe}`) loadFor(c.id);
      renderSelects();
      persist();
      return true;
    },
  };
  // D10-DETACH-END
  return start();
}

/** Element children as an array (HTMLCollection in browsers, array in the stub). */
function kids(node) {
  return Array.from(node?.children ?? []);
}

function readText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new (globalThis.FileReader ?? function () {})();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
