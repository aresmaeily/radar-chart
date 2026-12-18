/**
 * Workspace model: layout, per-chart configuration, synchronisation policy.
 *
 * A workspace is a document, not UI state. It has a schema version, it can be
 * exported, imported and diffed, and the renderer is a projection of it. That
 * is the difference between "the app remembers something" and "the product can
 * promise persistence".
 */

import { DrawingStore } from './drawings.js';
import { parseTimeframe } from './timeframe.js';

export const LAYOUTS = Object.freeze({
  '1': 1,
  '2v': 2,
  '2h': 2,
  '3': 3,
  '4': 4,
  '6': 6,
  '8': 8,
  // 12 and 16 match the top tiers of Faraz Pro (16) and TradingView (16 per
  // tab); kept because the 16-chart E2E measures acceptable load/paint times.
  '12': 12,
  '16': 16,
});

/**
 * Schema history:
 *   1  legacy `version: 1` documents
 *   2  per-chart drawings, sync policy
 *   3  + per-symbol drawing library (`drawingsBySymbol`), per-chart symbol and
 *      timeframe link groups, display preferences (`prefs`)
 * Older documents are migrated explicitly by `migrateWorkspace`.
 */
export const SCHEMA_VERSION = 3;

/** Link groups a chart can join for symbol/timeframe linking; null = unlinked. */
export const LINK_GROUPS = Object.freeze(['A', 'B', 'C', 'D']);

export function defaultPrefs(overrides = {}) {
  return {
    theme: overrides.theme === 'light' ? 'light' : 'dark',
    locale: overrides.locale === 'en' ? 'en' : 'fa',
    digits: overrides.digits === 'latin' ? 'latin' : 'fa',
    calendar: overrides.calendar === 'gregorian' ? 'gregorian' : 'jalali',
    magnet: Boolean(overrides.magnet),
  };
}

export class WorkspaceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

/** Default per-chart configuration; every field is explicit so diffs are readable. */
export function defaultChartConfig(overrides = {}) {
  return {
    id: overrides.id ?? `chart-${Math.random().toString(36).slice(2, 8)}`,
    symbol: overrides.symbol ?? 'TEST',
    timeframe: overrides.timeframe ?? '1D',
    chartType: overrides.chartType ?? 'candlestick',
    construction: overrides.construction ?? null,
    constructionParams: overrides.constructionParams ?? {},
    indicators: overrides.indicators ?? [],
    logScale: overrides.logScale ?? false,
    showVolume: overrides.showVolume ?? true,
    gridVisible: overrides.gridVisible ?? true,
    timezone: overrides.timezone ?? 'Asia/Tehran',
    drawings: overrides.drawings ?? [],
    detached: overrides.detached ?? false,
    monitor: overrides.monitor ?? 0,
    linkSymbol: overrides.linkSymbol === undefined ? 'A' : overrides.linkSymbol,
    linkTimeframe: overrides.linkTimeframe === undefined ? 'A' : overrides.linkTimeframe,
  };
}

export function defaultSyncConfig(overrides = {}) {
  return {
    crosshair: overrides.crosshair ?? true,
    timeRange: overrides.timeRange ?? true,
    symbol: overrides.symbol ?? false,
    timeframe: overrides.timeframe ?? false,
    indicators: overrides.indicators ?? false,
  };
}

export function createWorkspace({ layout = '1', charts = null, sync = {}, title = 'Workspace', drawingsBySymbol = {}, prefs = {} } = {}) {
  if (!(layout in LAYOUTS)) throw new WorkspaceError(`unsupported layout "${layout}"`);
  const count = LAYOUTS[layout];
  const list = charts ?? Array.from({ length: count }, (_, i) => defaultChartConfig({ id: `chart-${i + 1}` }));
  if (list.length !== count) {
    throw new WorkspaceError(`layout "${layout}" needs ${count} chart(s), received ${list.length}`);
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    title,
    layout,
    sync: defaultSyncConfig(sync),
    charts: list.map((c) => defaultChartConfig(c)),
    activeChartId: list[0].id,
    drawingsBySymbol: { ...drawingsBySymbol },
    prefs: defaultPrefs(prefs),
    updatedAt: new Date().toISOString(),
  };
}

export function assertWorkspace(ws) {
  if (!ws || typeof ws !== 'object') throw new WorkspaceError('workspace must be an object');
  if (ws.schemaVersion !== SCHEMA_VERSION) {
    throw new WorkspaceError(`unsupported workspace schemaVersion ${ws.schemaVersion}`);
  }
  if (!(ws.layout in LAYOUTS)) throw new WorkspaceError(`unsupported layout "${ws.layout}"`);
  if (!Array.isArray(ws.charts) || ws.charts.length !== LAYOUTS[ws.layout]) {
    throw new WorkspaceError('chart count does not match layout');
  }
  for (const chart of ws.charts) {
    parseTimeframe(chart.timeframe); // throws on a bad timeframe before it reaches the renderer
    if (!chart.id) throw new WorkspaceError('every chart needs an id');
    if (!Array.isArray(chart.drawings)) throw new WorkspaceError(`chart ${chart.id} has no drawings array`);
    for (const key of ['linkSymbol', 'linkTimeframe']) {
      if (chart[key] !== undefined && chart[key] !== null && !LINK_GROUPS.includes(chart[key])) {
        throw new WorkspaceError(`chart ${chart.id} has an unknown ${key} group "${chart[key]}"`);
      }
    }
  }
  if (ws.drawingsBySymbol !== undefined) {
    if (!ws.drawingsBySymbol || typeof ws.drawingsBySymbol !== 'object' || Array.isArray(ws.drawingsBySymbol)) {
      throw new WorkspaceError('drawingsBySymbol must be an object of symbol -> drawings');
    }
    for (const [symbol, list] of Object.entries(ws.drawingsBySymbol)) {
      if (!Array.isArray(list)) throw new WorkspaceError(`drawings for ${symbol} must be an array`);
      DrawingStore.fromJSON({ version: 1, drawings: list }); // throws a typed DrawingError on a bad drawing
    }
  }
  return ws;
}

/** Change layout, preserving existing charts and padding with fresh ones. */
export function setLayout(ws, layout) {
  if (!(layout in LAYOUTS)) throw new WorkspaceError(`unsupported layout "${layout}"`);
  const target = LAYOUTS[layout];
  const charts = ws.charts.slice(0, target);
  const used = new Set(charts.map((c) => c.id));
  let n = 1;
  while (charts.length < target) {
    while (used.has(`chart-${n}`)) n += 1;
    used.add(`chart-${n}`);
    charts.push(defaultChartConfig({ id: `chart-${n}`, symbol: ws.charts[0]?.symbol, timeframe: ws.charts[0]?.timeframe }));
  }
  return touch({ ...ws, layout, charts, activeChartId: charts.some((c) => c.id === ws.activeChartId) ? ws.activeChartId : charts[0].id });
}

export function updateChart(ws, chartId, patch) {
  if (!ws.charts.some((c) => c.id === chartId)) throw new WorkspaceError(`no chart ${chartId}`);
  return touch({
    ...ws,
    charts: ws.charts.map((c) => (c.id === chartId ? defaultChartConfig({ ...c, ...patch, id: c.id }) : c)),
  });
}

export function updateSync(ws, patch) {
  return touch({ ...ws, sync: { ...ws.sync, ...patch } });
}

function touch(ws) {
  return { ...ws, updatedAt: new Date().toISOString() };
}

/**
 * Synchronisation decision for one interaction channel.
 * A channel is synchronised only when the policy allows it and the origin chart
 * is not the target — a chart never echoes its own events.
 */
export function shouldSync(ws, channel, originChartId, targetChartId) {
  if (originChartId === targetChartId) return false;
  return Boolean(ws.sync[channel]);
}

/** Serialise, embedding each chart's drawings as their own versioned document. */
export function serializeWorkspace(ws) {
  assertWorkspace(ws);
  return JSON.stringify(
    {
      ...ws,
      charts: ws.charts.map((c) => ({
        ...c,
        drawings: (() => {
          try {
            return DrawingStore.fromJSON({ version: 1, drawings: c.drawings }).toJSON().drawings;
          } catch {
            return [];
          }
        })(),
      })),
      drawingsBySymbol: Object.fromEntries(
        Object.entries(ws.drawingsBySymbol ?? {}).map(([symbol, list]) => [symbol, DrawingStore.fromJSON({ version: 1, drawings: list }).toJSON().drawings]),
      ),
      prefs: defaultPrefs(ws.prefs ?? {}),
    },
    null,
    2,
  );
}

/**
 * Bring an older document to the current schema, explicitly. v2 per-chart
 * drawings are copied into the per-symbol library (deduplicated by id) and
 * every chart joins link group A, which is how v2 behaved.
 */
export function migrateWorkspace(doc) {
  if (!doc || typeof doc !== 'object') throw new WorkspaceError('workspace must be an object');
  let out = doc;
  if (out.version === 1) {
    out = { ...out, schemaVersion: 2, sync: defaultSyncConfig(out.sync), charts: (out.charts ?? []).map((c) => defaultChartConfig(c)) };
    delete out.version;
  }
  if (out.schemaVersion === 2) {
    const library = {};
    for (const chart of Array.isArray(out.charts) ? out.charts : []) {
      for (const d of chart.drawings ?? []) {
        const list = (library[chart.symbol] ??= []);
        if (!list.some((x) => x.id === d.id)) list.push(d);
      }
    }
    out = {
      ...out,
      schemaVersion: 3,
      charts: Array.isArray(out.charts) ? out.charts.map((c) => defaultChartConfig(c)) : out.charts,
      drawingsBySymbol: library,
      prefs: defaultPrefs(),
    };
  }
  return out;
}

export function parseWorkspace(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new WorkspaceError(`workspace is not valid JSON: ${err.message}`);
  }
  // Legacy documents are migrated explicitly rather than silently accepted.
  return assertWorkspace(migrateWorkspace(doc));
}

/**
 * Memory-backed persistence with an optional injected storage.
 * The app passes `window.localStorage`; tests pass a Map shim, so the same code
 * path is exercised in both.
 */
export class WorkspaceStore {
  constructor(storage, key = 'radar-chart:workspace') {
    this.storage = storage;
    this.key = key;
  }

  save(ws) {
    const text = serializeWorkspace(ws);
    this.storage.setItem(this.key, text);
    return text.length;
  }

  load() {
    const text = this.storage.getItem(this.key);
    if (!text) return null;
    return parseWorkspace(text);
  }

  clear() {
    this.storage.removeItem(this.key);
  }
}
