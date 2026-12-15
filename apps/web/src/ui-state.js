/**
 * UI state machine for RADAR CHART.
 *
 * The renderer is a projection of this object. Everything that can be decided
 * without a DOM — which state the page is in, what the trust badge says, which
 * indicators are legal for a chart, what the timeframe picker offers — is
 * decided here, so it can be tested in Node without a browser.
 *
 * States are explicit and mutually exclusive:
 *   idle     nothing requested yet
 *   loading  a request is in flight; the UI shows a skeleton, never stale data
 *   ready    bars are present
 *   empty    the request succeeded and returned zero bars
 *   error    the request failed; the message is shown verbatim
 */

import { compute, describe, INDICATOR_CATALOG } from '../../../packages/chart-core/src/indicators.js';
import { parseTimeframe, timeframeCatalog } from '../../../packages/chart-core/src/timeframe.js';
import { LAYOUTS } from '../../../packages/chart-core/src/workspace.js';
import { Trust, TRUST_LABELS_FA, TRUST_LABELS_EN } from '../../../packages/chart-core/src/trust.js';

export const Status = Object.freeze({
  IDLE: 'idle',
  LOADING: 'loading',
  READY: 'ready',
  EMPTY: 'empty',
  ERROR: 'error',
});

export const CHART_TYPES = Object.freeze([
  'candlestick',
  'hollow-candles',
  'volume-candles',
  'ohlc-bars',
  'line',
  'area',
  'baseline',
  'heikin-ashi',
  // Sequence constructions: these replace the bar series, not just its style.
  'renko',
  'range',
  'line-break',
  'kagi',
  'point-and-figure',
]);

export const LOCALES = Object.freeze({ fa: 'fa', en: 'en' });

function chart(id, overrides = {}) {
  return {
    id,
    symbol: overrides.symbol ?? 'TEST',
    timeframe: overrides.timeframe ?? '1D',
    chartType: overrides.chartType ?? 'candlestick',
    indicators: overrides.indicators ?? [],
    bars: overrides.bars ?? [],
    trust: overrides.trust ?? Trust.SYNTHETIC_OR_PAPER,
    trustLabelFa: overrides.trustLabelFa ?? TRUST_LABELS_FA[Trust.SYNTHETIC_OR_PAPER],
    trustLabelEn: overrides.trustLabelEn ?? TRUST_LABELS_EN[Trust.SYNTHETIC_OR_PAPER],
    note: overrides.note ?? '',
    provenance: overrides.provenance ?? null,
    verified: overrides.verified ?? false,
    // Link groups (D3): charts sharing a group follow each other's symbol or
    // timeframe; null means the chart is unlinked on that channel. Charts start
    // unlinked (as in TradingView): QA found that a default shared group made
    // every chart of a multi-chart layout show the same series.
    linkSymbol: overrides.linkSymbol === undefined ? null : overrides.linkSymbol,
    linkTimeframe: overrides.linkTimeframe === undefined ? null : overrides.linkTimeframe,
  };
}

/** Charts that follow a change made on `originId` through a link channel. */
export function linkedTargets(state, originId, channel) {
  const origin = chartById(state, originId);
  if (!origin) return [];
  const group = channel === 'symbol' ? origin.linkSymbol : origin.linkTimeframe;
  if (!group) return [origin.id];
  return state.charts.filter((c) => (channel === 'symbol' ? c.linkSymbol : c.linkTimeframe) === group).map((c) => c.id);
}

export function initialState({
  layout = '1',
  symbols = [{ id: 'TEST', name: 'نمونه / Sample' }],
  locale = 'fa',
  sync = { crosshair: true, timeRange: true, symbol: false, timeframe: false },
} = {}) {
  if (!(layout in LAYOUTS)) throw new Error(`unsupported layout "${layout}"`);
  const charts = Array.from({ length: LAYOUTS[layout] }, (_, i) => chart(`chart-${i + 1}`));
  return {
    status: Status.IDLE,
    layout,
    locale,
    symbols,
    symbol: charts[0].symbol,
    timeframe: charts[0].timeframe,
    sync,
    charts,
    activeChartId: charts[0].id,
    error: null,
    lastLoadedAt: null,
  };
}

export function chartById(state, id) {
  return state.charts.find((c) => c.id === id) ?? null;
}

function withChart(state, id, patch) {
  return { ...state, charts: state.charts.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/**
 * Grow or shrink the chart list for a layout. A new chart gets the next
 * watchlist symbol not already on screen (so a multi-chart layout shows
 * different instruments straight away), the active timeframe and chart type.
 * Ids stay unique and stable.
 */
function padCharts(state, count) {
  const charts = state.charts.slice(0, count);
  const used = new Set(charts.map((c) => c.symbol));
  const ids = new Set(charts.map((c) => c.id));
  const pool = (state.symbols ?? []).map((s) => s.id);
  let cursor = 0;
  const nextSymbol = () => {
    for (let k = 0; k < pool.length; k += 1) {
      const candidate = pool[(cursor + k) % pool.length];
      if (!used.has(candidate)) {
        cursor = (cursor + k + 1) % pool.length;
        return candidate;
      }
    }
    return state.symbol; // more charts than symbols: repeat the active one
  };
  let n = 1;
  while (charts.length < count) {
    while (ids.has(`chart-${n}`)) n += 1;
    const symbol = nextSymbol();
    used.add(symbol);
    ids.add(`chart-${n}`);
    charts.push(chart(`chart-${n}`, { symbol, timeframe: state.timeframe, chartType: charts[0]?.chartType }));
  }
  return charts;
}

export function reducer(state, action) {
  switch (action.type) {
    case 'load/start':
      return { ...state, status: Status.LOADING, error: null };

    case 'load/success': {
      const { chartId, series } = action;
      const empty = !Array.isArray(series.bars) || series.bars.length === 0;
      const next = withChart(state, chartId, {
        bars: series.bars,
        trust: series.trust,
        trustLabelFa: series.labelFa,
        trustLabelEn: series.labelEn,
        note: series.note ?? '',
        provenance: series.provenance,
        verified: series.verified,
      });
      return {
        ...next,
        status: empty ? Status.EMPTY : Status.READY,
        error: null,
        lastLoadedAt: action.at ?? null,
      };
    }

    case 'load/error':
      return { ...state, status: Status.ERROR, error: String(action.message ?? 'unknown error') };

    case 'layout/set': {
      if (!(action.layout in LAYOUTS)) throw new Error(`unsupported layout "${action.layout}"`);
      const charts = padCharts(state, LAYOUTS[action.layout]);
      return {
        ...state,
        layout: action.layout,
        charts,
        activeChartId: charts.some((c) => c.id === state.activeChartId) ? state.activeChartId : charts[0].id,
      };
    }

    case 'chart/set-active': {
      const target = chartById(state, action.chartId);
      if (!target) throw new Error(`no chart ${action.chartId}`);
      return { ...state, activeChartId: action.chartId, symbol: target.symbol, timeframe: target.timeframe };
    }

    case 'chart/set-timeframe': {
      parseTimeframe(action.timeframe); // throws before a bad value reaches the renderer
      const targets = new Set(linkedTargets(state, action.chartId ?? state.activeChartId, 'timeframe'));
      const charts = state.charts.map((c) => (targets.has(c.id) ? { ...c, timeframe: action.timeframe } : c));
      const active = charts.find((c) => c.id === state.activeChartId);
      return { ...state, charts, timeframe: active?.timeframe ?? action.timeframe };
    }

    case 'chart/set-symbol': {
      const targets = new Set(linkedTargets(state, action.chartId ?? state.activeChartId, 'symbol'));
      const charts = state.charts.map((c) => (targets.has(c.id) ? { ...c, symbol: action.symbol } : c));
      const active = charts.find((c) => c.id === state.activeChartId);
      return { ...state, charts, symbol: active?.symbol ?? action.symbol };
    }

    case 'chart/set-link': {
      if (!['symbol', 'timeframe'].includes(action.channel)) throw new Error(`unknown link channel "${action.channel}"`);
      if (action.group !== null && !['A', 'B', 'C', 'D'].includes(action.group)) throw new Error(`unknown link group "${action.group}"`);
      const key = action.channel === 'symbol' ? 'linkSymbol' : 'linkTimeframe';
      return withChart(state, action.chartId ?? state.activeChartId, { [key]: action.group });
    }

    case 'chart/set-type': {
      const targets = action.chartId ? [action.chartId] : [state.activeChartId];
      const charts = state.charts.map((c) => (targets.includes(c.id) ? { ...c, chartType: action.chartType } : c));
      return { ...state, charts };
    }

    case 'indicator/add': {
      const target = chartById(state, action.chartId ?? state.activeChartId);
      if (!target) throw new Error('no chart to add an indicator to');
      if (!INDICATOR_CATALOG.some((i) => i.id === action.indicatorId)) {
        throw new Error(`unknown indicator "${action.indicatorId}"`);
      }
      if (target.indicators.some((i) => i.id === action.indicatorId)) {
        return state; // idempotent: adding twice is a no-op, not an error
      }
      const meta = describe(action.indicatorId);
      const entry = { id: action.indicatorId, params: { ...meta.params, ...(action.params ?? {}) } };
      return withChart(state, target.id, { indicators: [...target.indicators, entry] });
    }

    case 'indicator/remove': {
      const target = chartById(state, action.chartId ?? state.activeChartId);
      if (!target) throw new Error('no chart');
      return withChart(state, target.id, { indicators: target.indicators.filter((i) => i.id !== action.indicatorId) });
    }

    case 'indicator/set-param': {
      const target = chartById(state, action.chartId ?? state.activeChartId);
      if (!target) throw new Error('no chart');
      const indicators = target.indicators.map((i) =>
        i.id === action.indicatorId ? { ...i, params: { ...i.params, [action.key]: action.value } } : i,
      );
      return withChart(state, target.id, { indicators });
    }

    case 'workspace/hydrate': {
      // Rehydrating is explicit: the document is parsed and validated by the
      // core before it gets here, and only known channels are copied across.
      const layout = action.layout in LAYOUTS ? action.layout : state.layout;
      const charts = (action.charts ?? []).map((c) =>
        chart(c.id, {
          symbol: c.symbol,
          timeframe: c.timeframe,
          chartType: CHART_TYPES.includes(c.chartType) ? c.chartType : 'candlestick',
          indicators: c.indicators ?? [],
          linkSymbol: c.linkSymbol,
          linkTimeframe: c.linkTimeframe,
        }),
      );
      const padded = charts.length === LAYOUTS[layout] ? charts : padCharts({ ...state, charts }, LAYOUTS[layout]);
      return {
        ...state,
        layout,
        charts: padded,
        activeChartId: padded[0].id,
        symbol: padded[0].symbol,
        timeframe: padded[0].timeframe,
        sync: { ...state.sync, ...(action.sync ?? {}) },
      };
    }

    case 'sync/set':
      return { ...state, sync: { ...state.sync, [action.channel]: Boolean(action.enabled) } };

    case 'locale/set':
      return { ...state, locale: action.locale === 'en' ? 'en' : 'fa' };

    default:
      throw new Error(`unknown action "${action.type}"`);
  }
}

/** Status line text, in both languages, from the state alone. */
export function statusMessage(state) {
  const fa = state.locale === 'fa';
  switch (state.status) {
    case Status.IDLE:
      return fa ? 'برای شروع نماد را انتخاب کنید' : 'Pick a symbol to begin';
    case Status.LOADING:
      return fa ? 'در حال بارگذاری داده…' : 'Loading data…';
    case Status.READY:
      return fa ? `${chartById(state, state.activeChartId)?.bars.length ?? 0} کندل` : `${chartById(state, state.activeChartId)?.bars.length ?? 0} bars`;
    case Status.EMPTY:
      return fa ? 'برای این نماد و تایم‌فریم داده‌ای وجود ندارد' : 'No data for this symbol and timeframe';
    case Status.ERROR:
      return fa ? `خطا: ${state.error}` : `Error: ${state.error}`;
    default:
      return '';
  }
}

export function trustBadge(state, chartId = state.activeChartId) {
  const target = chartById(state, chartId);
  if (!target) return null;
  return {
    trust: target.trust,
    label: state.locale === 'fa' ? target.trustLabelFa : target.trustLabelEn,
    note: target.note,
    verified: target.verified,
    tone: target.trust === Trust.HISTORICAL ? 'verified' : target.trust === Trust.USER_IMPORTED ? 'imported' : 'synthetic',
  };
}

/** Timeframes the picker offers, flattened and grouped. */
export function timeframeOptions() {
  const catalog = timeframeCatalog();
  return Object.entries(catalog).map(([group, list]) => ({ group, list }));
}

export function indicatorCatalog() {
  return INDICATOR_CATALOG.map((i) => ({ id: i.id, name: i.name, nameFa: i.nameFa, pane: i.pane, params: { ...i.params } }));
}

/**
 * Compute every indicator a chart has enabled. Returns overlay series and
 * separate-pane series apart, because the renderer puts them in different panes.
 */
export function indicatorPanels(chartModel) {
  const overlays = [];
  const panes = [];
  for (const entry of chartModel.indicators) {
    const meta = describe(entry.id);
    const result = compute(entry.id, chartModel.bars, entry.params);
    for (const [key, series] of Object.entries(result)) {
      const panel = { indicatorId: entry.id, key, params: { ...entry.params }, series };
      if (meta.pane === 'overlay') overlays.push(panel);
      else panes.push(panel);
    }
  }
  return { overlays, panes };
}

/** Human-readable summary used by the header and by tests. */
export function describeWorkspace(state) {
  return {
    layout: state.layout,
    charts: state.charts.length,
    status: state.status,
    active: state.activeChartId,
    symbols: [...new Set(state.charts.map((c) => c.symbol))],
    timeframes: state.charts.map((c) => c.timeframe),
    trust: state.charts.map((c) => c.trust),
  };
}
