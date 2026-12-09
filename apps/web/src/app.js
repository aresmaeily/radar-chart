/**
 * Application wiring.
 *
 * Nothing here decides anything a test would want to check: the state machine
 * does that. This file turns state into DOM and turns DOM events into actions.
 * It is deliberately thin, and its dependencies (document, chart factory,
 * adapters, storage) are injected so the whole wiring can be exercised in Node.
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
} from './ui-state.js';
import { ChartView } from './chart-view.js';
import { loadSeries } from '../../../packages/chart-core/src/data/adapter.js';
import { DrawingStore, DrawingType, fibonacciLevels } from '../../../packages/chart-core/src/drawings.js';
import { LAYOUTS, createWorkspace, updateChart, WorkspaceStore } from '../../../packages/chart-core/src/workspace.js';
import { createMtfController, createPackageController, createReplayController } from './panels.js';

/** Every id the wiring expects to find in index.html. */
export const REQUIRED_IDS = Object.freeze([
  'app',
  'chart-grid',
  'status-line',
  'trust-badge',
  'symbol-select',
  'timeframe-select',
  'chart-type-select',
  'layout-buttons',
  'layout-1',
  'layout-2v',
  'layout-2h',
  'layout-4',
  'indicator-select',
  'indicator-add',
  'indicator-list',
  'drawing-toolbar',
  'import-input',
  'import-label',
  'reset-button',
  'toast',
  'state-overlay',
  'state-message',
  'locale-toggle',
  'sync-crosshair',
  'sync-time-range',
  'replay-start',
  'replay-toggle',
  'replay-forward',
  'replay-back',
  'replay-speed',
  'replay-seek',
  'replay-status',
  'mtf-select',
  'mtf-apply',
  'mtf-status',
  'package-input',
  'package-install',
  'package-list',
  'package-status',
  'program-list',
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

const DRAWING_TOOLS = Object.freeze(['cursor', DrawingType.TREND_LINE, DrawingType.HORIZONTAL_LINE, DrawingType.RECTANGLE, DrawingType.FIBONACCI, DrawingType.TEXT]);

const TOOL_LABELS = Object.freeze({
  cursor: { fa: 'انتخاب', en: 'Select' },
  [DrawingType.TREND_LINE]: { fa: 'خط روند', en: 'Trend line' },
  [DrawingType.HORIZONTAL_LINE]: { fa: 'خط افقی', en: 'Horizontal' },
  [DrawingType.RECTANGLE]: { fa: 'مستطیل', en: 'Rectangle' },
  [DrawingType.FIBONACCI]: { fa: 'فیبوناچی', en: 'Fibonacci' },
  [DrawingType.TEXT]: { fa: 'متن', en: 'Text' },
});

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

  let state = initialState({ locale });
  const views = new Map();
  const drawingStores = new Map();
  const store = new WorkspaceStore(storage);
  let activeTool = 'cursor';
  let pendingPoint = null;
  let replayActiveFor = null;

  const grid = byId('chart-grid');
  const overlayElement = byId('state-overlay');
  const listeners = [];

  const on = (el, type, handler) => {
    el.addEventListener(type, handler);
    listeners.push({ el, type, handler });
  };

  function toast(message) {
    const el = byId('toast');
    el.textContent = message;
    el.className = 'toast visible';
    setTimeout(() => {
      el.className = 'toast';
    }, 3000);
  }

  function drawingStoreFor(chartId) {
    if (!drawingStores.has(chartId)) drawingStores.set(chartId, new DrawingStore());
    return drawingStores.get(chartId);
  }

  function dispatch(action) {
    state = reducer(state, action);
    render();
    return state;
  }

  async function loadFor(chartId) {
    const model = chartById(state, chartId);
    if (!model) return;
    dispatch({ type: 'load/start' });
    try {
      const series = await loadSeries(pickAdapter(model), {
        symbol: model.symbol,
        timeframe: model.timeframe,
        limit: 1500,
      });
      dispatch({ type: 'load/success', chartId, series });
      persist();
    } catch (error) {
      dispatch({ type: 'load/error', message: error?.message ?? String(error) });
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

  function barsForRender(model) {
    const snapshot = replay.getState();
    if (snapshot.active && replayActiveFor === model.id && snapshot.visibleBars.length) {
      return snapshot.visibleBars;
    }
    return model.bars;
  }

  function renderReplay(snapshot) {
    const fa = state.locale === 'fa';
    const el = byId('replay-status');
    if (!snapshot.active) {
      el.textContent = fa ? 'بازپخش فعال نیست' : 'Replay is off';
    } else {
      const refusal = snapshot.refusal ? ` — ${snapshot.refusal.message}` : '';
      el.textContent = `${snapshot.phase} · ${snapshot.cursor + 1}/${snapshot.total} · ${snapshot.speed}${refusal}`;
    }
    el.className = `panel-status${snapshot.refusal ? ' warn' : ''}`;
    byId('replay-toggle').textContent = snapshot.phase === 'playing' ? (fa ? 'توقف' : 'Pause') : fa ? 'پخش' : 'Play';
    byId('replay-back').disabled = !snapshot.active;
    byId('replay-forward').disabled = !snapshot.active;
    byId('replay-seek').max = String(Math.max(0, snapshot.total - 1));
    byId('replay-seek').value = String(Math.max(0, snapshot.cursor));
    byId('replay-speed').value = snapshot.speed;
    if (snapshot.active) renderCharts();
  }

  function renderMtf() {
    const snapshot = mtf.getState();
    const el = byId('mtf-status');
    if (!snapshot.higherTimeframe) {
      el.textContent = state.locale === 'fa' ? 'تایم‌فریم بالاتر را انتخاب کنید' : 'Pick a higher timeframe';
    } else if (snapshot.refusal) {
      el.textContent = snapshot.refusal.message;
    } else {
      el.textContent = `${snapshot.higherTimeframe}: ${snapshot.higherCount} ${state.locale === 'fa' ? 'کندل بسته' : 'closed bars'} · ${snapshot.closedRows}/${snapshot.baseCount} ${state.locale === 'fa' ? 'ردیف هم‌تراز' : 'rows aligned'}`;
    }
    el.className = `panel-status${snapshot.refusal ? ' warn' : ''}`;
  }

  function renderPackages() {
    const snapshot = packages.getState();
    const list = byId('package-list');
    while (list.firstChild) list.removeChild(list.firstChild);
    for (const pkg of snapshot.packages) {
      const chip = doc.createElement('span');
      chip.className = 'chip';
      chip.dataset.track = 'package';
      chip.textContent = `${pkg.id}@${pkg.version}`;
      const remove = doc.createElement('button');
      remove.className = 'chip-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${state.locale === 'fa' ? 'حذف بسته' : 'Remove package'} ${pkg.id}`);
      on(remove, 'click', () => {
        packages.remove(pkg.id);
        render();
      });
      chip.appendChild(remove);
      list.appendChild(chip);
    }

    const programList = byId('program-list');
    while (programList.firstChild) programList.removeChild(programList.firstChild);
    for (const program of snapshot.programs) {
      const chip = doc.createElement('span');
      chip.className = 'chip readonly';
      chip.dataset.track = 'rsl-program';
      chip.textContent = `${program.id}${program.version ? `@${program.version}` : ''}`;
      chip.setAttribute('title', state.locale === 'fa' ? 'برنامه RSL — فقط نمایش' : 'RSL program — display only');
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

  function render() {
    byId('status-line').textContent = statusMessage(state);

    const badge = trustBadge(state);
    const badgeEl = byId('trust-badge');
    badgeEl.textContent = badge ? badge.label : '';
    badgeEl.className = `trust-badge ${badge?.tone ?? 'synthetic'}`;
    badgeEl.setAttribute('title', badge?.note || (state.locale === 'fa' ? 'برچسب اعتماد داده' : 'Data trust label'));

    for (const layout of Object.keys(LAYOUTS)) {
      byId(`layout-${layout}`).setAttribute('aria-pressed', String(state.layout === layout));
    }
    grid.className = `chart-grid layout-${state.layout}`;
    renderCharts();
    renderIndicators();
    renderToolbar();
    renderOverlay();
    renderPanels();
  }

  function renderOverlay() {
    if (state.status === Status.ERROR) setOverlay('error', stateMessageForError());
    else if (state.status === Status.EMPTY) setOverlay('empty', statusMessage(state));
    else if (state.status === Status.LOADING) setOverlay('loading', statusMessage(state));
    else if (state.status === Status.IDLE) setOverlay('empty', statusMessage(state));
    else setOverlay(null);
  }

  function stateMessageForError() {
    const fa = state.locale === 'fa';
    const hint = fa ? 'می‌توانید یک فایل CSV وارد کنید.' : 'You can import a CSV file instead.';
    return `${statusMessage(state)} — ${hint}`;
  }

  function renderCharts() {
    const wanted = new Set(state.charts.map((c) => c.id));
    for (const [id, view] of views) {
      if (!wanted.has(id)) {
        view.destroy();
        views.delete(id);
      }
    }

    for (const model of state.charts) {
      let view = views.get(model.id);
      let container = doc.getElementById(`chart-slot-${model.id}`);
      if (!container) {
        container = doc.createElement('div');
        container.id = `chart-slot-${model.id}`;
        container.className = 'chart-slot';
        container.dataset.chartId = model.id;
        grid.appendChild(container);
        on(container, 'click', (event) => handleChartClick(model.id, event));
      }
      container.classList.toggle('active', model.id === state.activeChartId);
      container.setAttribute('aria-label', `${model.symbol} ${model.timeframe}`);

      if (!view) {
        view = new ChartView({ container, createChart, model, onCrosshair: handleCrosshair(model.id) });
        views.set(model.id, view);
        if (state.sync.crosshair) view.subscribeCrosshair(handleCrosshair(model.id));
        if (state.sync.timeRange) view.subscribeVisibleRange(handleRange(model.id));
      }
      view.model = model;
      if (state.status === Status.READY) {
        view.render({ ...model, bars: barsForRender(model) });
        view.renderDrawings(drawingStoreFor(model.id).list());
      }
    }
  }

  function handleCrosshair(originId) {
    return (point) => {
      if (!point) return;
      for (const [id, view] of views) {
        if (id === originId) continue;
        if (state.sync.crosshair) view.chart.setCrosshairPosition?.(point.x, point.y, view.priceSeries);
      }
    };
  }

  function handleRange(originId) {
    return (range) => {
      for (const [id, view] of views) {
        if (id === originId) continue;
        if (state.sync.timeRange) view.setVisibleRange(range);
      }
    };
  }

  function handleChartClick(chartId, event) {
    dispatch({ type: 'chart/set-active', chartId });
    if (activeTool === 'cursor') return;
    const view = views.get(chartId);
    if (!view) return;
    const p = view.toDataPoint({ x: event.offsetX ?? 0, y: event.offsetY ?? 0 });
    if (p.time === null || p.price === null) {
      toast(state.locale === 'fa' ? 'روی کندل کلیک کنید' : 'Click on a candle');
      return;
    }
    if (activeTool === DrawingType.TEXT) {
      const text = typeof prompt === 'function' ? prompt(state.locale === 'fa' ? 'متن یادداشت' : 'Annotation text') : '';
      if (text) saveDrawing(chartId, DrawingType.TEXT, [p], text);
      return;
    }
    const needed = activeTool === DrawingType.HORIZONTAL_LINE ? 1 : 2;
    if (needed === 1) {
      saveDrawing(chartId, activeTool, [p]);
      return;
    }
    if (!pendingPoint) {
      pendingPoint = p;
      toast(state.locale === 'fa' ? 'نقطه دوم را انتخاب کنید' : 'Pick the second point');
      return;
    }
    saveDrawing(chartId, activeTool, [pendingPoint, p]);
    pendingPoint = null;
  }

  function saveDrawing(chartId, type, points, text = '') {
    const storeForChart = drawingStoreFor(chartId);
    const next = storeForChart.create(type, points, { text });
    drawingStores.set(chartId, next);
    if (type === DrawingType.FIBONACCI && points.length === 2) {
      const levels = fibonacciLevels(points[0], points[1]);
      toast(`${levels.length} ${state.locale === 'fa' ? 'سطح فیبوناچی' : 'Fibonacci levels'}`);
    }
    views.get(chartId)?.renderDrawings(next.list());
    persist();
    render();
  }

  function renderIndicators() {
    const select = byId('indicator-select');
    if (select.childElementCount === 0) {
      for (const item of indicatorCatalog()) {
        const option = doc.createElement('option');
        option.value = item.id;
        option.textContent = state.locale === 'fa' ? item.nameFa : item.name;
        select.appendChild(option);
      }
    }

    const list = byId('indicator-list');
    while (list.firstChild) list.removeChild(list.firstChild);
    const active = chartById(state, state.activeChartId);
    for (const entry of active?.indicators ?? []) {
      const chip = doc.createElement('span');
      chip.className = 'chip';
      chip.textContent = entry.id;
      const remove = doc.createElement('button');
      remove.className = 'chip-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${state.locale === 'fa' ? 'حذف' : 'Remove'} ${entry.id}`);
      on(remove, 'click', () => dispatch({ type: 'indicator/remove', indicatorId: entry.id }));
      chip.appendChild(remove);
      list.appendChild(chip);
    }
  }

  function renderToolbar() {
    const toolbar = byId('drawing-toolbar');
    if (toolbar.childElementCount === 0) {
      for (const tool of DRAWING_TOOLS) {
        const button = doc.createElement('button');
        button.dataset.tool = tool;
        button.textContent = TOOL_LABELS[tool][state.locale === 'fa' ? 'fa' : 'en'];
        on(button, 'click', () => {
          activeTool = tool;
          pendingPoint = null;
          render();
        });
        toolbar.appendChild(button);
      }
    }
    for (const button of toolbar.children ?? []) {
      const isActive = button.dataset?.tool === activeTool;
      button.setAttribute?.('aria-pressed', String(isActive));
      button.classList?.toggle('active', isActive);
    }
  }

  function renderSelects() {
    const symbolSelect = byId('symbol-select');
    while (symbolSelect.firstChild) symbolSelect.removeChild(symbolSelect.firstChild);
    for (const symbol of state.symbols) {
      const option = doc.createElement('option');
      option.value = symbol.id;
      option.textContent = symbol.name;
      symbolSelect.appendChild(option);
    }
    symbolSelect.value = state.symbol;

    const timeframeSelect = byId('timeframe-select');
    while (timeframeSelect.firstChild) timeframeSelect.removeChild(timeframeSelect.firstChild);
    for (const group of timeframeOptions()) {
      const optgroup = doc.createElement('optgroup');
      optgroup.label = group.group;
      for (const tf of group.list) {
        const option = doc.createElement('option');
        option.value = tf;
        option.textContent = tf;
        optgroup.appendChild(option);
      }
      timeframeSelect.appendChild(optgroup);
    }
    timeframeSelect.value = state.timeframe;

    const typeSelect = byId('chart-type-select');
    if (typeSelect.childElementCount === 0) {
      for (const type of CHART_TYPES) {
        const option = doc.createElement('option');
        option.value = type;
        option.textContent = type;
        typeSelect.appendChild(option);
      }
    }
    typeSelect.value = chartById(state, state.activeChartId)?.chartType ?? 'candlestick';

    byId('locale-toggle').textContent = state.locale === 'fa' ? 'EN' : 'فا';
    byId('sync-crosshair').checked = Boolean(state.sync.crosshair);
    byId('sync-time-range').checked = Boolean(state.sync.timeRange);
  }

  function persist() {
    try {
      const workspace = createWorkspace({
        layout: state.layout,
        title: 'RADAR CHART',
        sync: state.sync,
        charts: state.charts.map((c) => ({
          id: c.id,
          symbol: c.symbol,
          timeframe: c.timeframe,
          chartType: c.chartType,
          indicators: c.indicators,
          drawings: drawingStoreFor(c.id).list(),
        })),
      });
      store.save(workspace);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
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
    state = reducer(state, {
      type: 'workspace/hydrate',
      layout: saved.layout,
      sync: saved.sync,
      charts: saved.charts,
    });
    for (const chart of saved.charts) {
      drawingStores.set(chart.id, DrawingStore.fromJSON({ version: 1, drawings: chart.drawings ?? [] }));
    }
    return true;
  }

  // --- event wiring -------------------------------------------------------
  on(byId('layout-1'), 'click', () => dispatch({ type: 'layout/set', layout: '1' }));
  on(byId('layout-2v'), 'click', () => dispatch({ type: 'layout/set', layout: '2v' }));
  on(byId('layout-2h'), 'click', () => dispatch({ type: 'layout/set', layout: '2h' }));
  on(byId('layout-4'), 'click', () => dispatch({ type: 'layout/set', layout: '4' }));

  on(byId('symbol-select'), 'change', (event) => {
    dispatch({ type: 'chart/set-symbol', symbol: event.target.value });
    renderSelects();
    for (const model of state.charts) loadFor(model.id);
  });

  on(byId('timeframe-select'), 'change', (event) => {
    dispatch({ type: 'chart/set-timeframe', timeframe: event.target.value });
    for (const model of state.charts) loadFor(model.id);
  });

  on(byId('chart-type-select'), 'change', (event) => {
    dispatch({ type: 'chart/set-type', chartType: event.target.value });
  });

  on(byId('indicator-add'), 'click', () => {
    const select = byId('indicator-select');
    if (!select.value) return;
    dispatch({ type: 'indicator/add', indicatorId: select.value });
    persist();
  });

  on(byId('locale-toggle'), 'click', () => {
    dispatch({ type: 'locale/set', locale: state.locale === 'fa' ? 'en' : 'fa' });
    renderSelects();
  });

  on(byId('sync-crosshair'), 'change', (event) => dispatch({ type: 'sync/set', channel: 'crosshair', enabled: event.target.checked }));
  on(byId('sync-time-range'), 'change', (event) => dispatch({ type: 'sync/set', channel: 'timeRange', enabled: event.target.checked }));

  on(byId('replay-start'), 'click', () => {
    const model = activeModel();
    if (!model || !Array.isArray(model.bars) || model.bars.length === 0) {
      toast(state.locale === 'fa' ? 'ابتدا داده بارگذاری کنید' : 'Load data first');
      return;
    }
    replayActiveFor = model.id;
    const seriesKind = SERIES_KIND[model.chartType] ?? 'time-bars';
    const start = Math.max(0, Math.floor(model.bars.length * 0.5));
    const snapshot = replay.start({ bars: model.bars, seriesKind, startIndex: start });
    if (snapshot.refusal) toast(snapshot.refusal.message);
    render();
  });

  on(byId('replay-toggle'), 'click', () => replay.toggle());
  on(byId('replay-forward'), 'click', () => replay.stepForward());
  on(byId('replay-back'), 'click', () => {
    const snapshot = replay.stepBack();
    if (snapshot.refusal) toast(snapshot.refusal.message);
  });
  on(byId('replay-speed'), 'change', (event) => replay.setSpeed(event.target.value));
  on(byId('replay-seek'), 'change', (event) => replay.seek(Number(event.target.value)));

  on(byId('mtf-apply'), 'click', () => {
    const model = activeModel();
    if (!model || !Array.isArray(model.bars) || model.bars.length === 0) {
      toast(state.locale === 'fa' ? 'ابتدا داده بارگذاری کنید' : 'Load data first');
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
      state = { ...state, symbols: [...state.symbols, { id: adapter.symbol, name: adapter.symbol }] };
      renderSelects();
      dispatch({ type: 'load/success', chartId: state.activeChartId, series });
      persist();
      toast(state.locale === 'fa' ? 'فایل وارد شد' : 'File imported');
    } catch (error) {
      dispatch({ type: 'load/error', message: error?.message ?? String(error) });
    }
  });

  on(byId('reset-button'), 'click', () => {
    store.clear();
    drawingStores.clear();
    state = initialState({ locale: state.locale });
    renderSelects();
    render();
    toast(state.locale === 'fa' ? 'میزکار بازنشانی شد' : 'Workspace reset');
  });

  function start() {
    hydrate();
    renderSelects();
    render();
    if (autoLoad) loadFor(state.activeChartId);
    return api;
  }

  const api = {
    getState: () => state,
    dispatch,
    render,
    renderSelects,
    loadFor,
    persist,
    hydrate,
    getView: (chartId) => views.get(chartId),
    drawingStoreFor,
    replay,
    mtf,
    packages,
    destroy() {
      for (const { el, type, handler } of listeners) el.removeEventListener(type, handler);
      replay.dispose();
      for (const view of views.values()) view.destroy();
      views.clear();
    },
  };

  return start();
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
