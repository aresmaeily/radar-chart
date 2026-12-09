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
  '4': 4,
});

export const SCHEMA_VERSION = 2;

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

export function createWorkspace({ layout = '1', charts = null, sync = {}, title = 'Workspace' } = {}) {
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
  }
  return ws;
}

/** Change layout, preserving existing charts and padding with fresh ones. */
export function setLayout(ws, layout) {
  if (!(layout in LAYOUTS)) throw new WorkspaceError(`unsupported layout "${layout}"`);
  const target = LAYOUTS[layout];
  const charts = ws.charts.slice(0, target);
  while (charts.length < target) {
    charts.push(defaultChartConfig({ id: `chart-${charts.length + 1}`, symbol: ws.charts[0]?.symbol }));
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
    },
    null,
    2,
  );
}

export function parseWorkspace(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    throw new WorkspaceError(`workspace is not valid JSON: ${err.message}`);
  }
  if (doc.version === 1) {
    // Legacy documents are migrated explicitly rather than silently accepted.
    doc = { ...doc, schemaVersion: SCHEMA_VERSION, sync: defaultSyncConfig(doc.sync), charts: doc.charts.map((c) => defaultChartConfig(c)) };
    delete doc.version;
  }
  return assertWorkspace(doc);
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
