/**
 * One chart, driven by the vendored Lightweight Charts v4.2.0 library.
 *
 * This module is the only place that knows the library's API. Everything above
 * it speaks in bars, series and drawings.
 *
 * DEF-A6-001: the previous version called the v5 `chart.addSeries(kind, opts,
 * paneIndex)` API, which does not exist in the vendored v4.2.0 bundle, so the
 * real page failed with "this.chart.addSeries is not a function" while the unit
 * tests passed against a stub that accepted anything. This version uses the v4
 * per-type factories (`addCandlestickSeries`, `addBarSeries`, `addLineSeries`,
 * `addAreaSeries`, `addBaselineSeries`, `addHistogramSeries`, `addCustomSeries`)
 * and fails loudly, naming the missing factory, if the library ever changes.
 *
 * Sub-panes: v4 has no panes API. Oscillators get their own price scale
 * (`priceScaleId: 'pane-N'`) and a vertical band of the chart through
 * `scaleMargins`; the price pane and the volume band are laid out the same way.
 * One chart instance therefore keeps one shared, synchronised time axis. The
 * band geometry is exposed as `paneLayout` so the overlay can draw separators
 * and pane titles.
 *
 * The factory is injected (`createChart`) rather than imported, so the app does
 * not depend on a global at module load time.
 */

import {
  applyRenderStyle,
  kagi,
  lineBreak,
  pointAndFigure,
  rangeBars,
  renko,
  ConstructionError,
} from '../../../packages/chart-core/src/constructions.js';
import { describe } from '../../../packages/chart-core/src/indicators.js';
import { indicatorPanels } from './ui-state.js';

/** Library factory per series kind (Lightweight Charts v4 API). */
export const SERIES_FACTORIES = Object.freeze({
  Candlestick: 'addCandlestickSeries',
  Bar: 'addBarSeries',
  Line: 'addLineSeries',
  Area: 'addAreaSeries',
  Baseline: 'addBaselineSeries',
  Histogram: 'addHistogramSeries',
  Custom: 'addCustomSeries',
});

/** Methods the app needs on a chart, a series and the time scale. */
export const REQUIRED_CHART_API = Object.freeze({
  chart: ['paneSize', 'addCandlestickSeries', 'addBarSeries', 'addLineSeries', 'addAreaSeries', 'addBaselineSeries', 'addHistogramSeries', 'addCustomSeries', 'removeSeries', 'timeScale', 'priceScale', 'subscribeCrosshairMove', 'unsubscribeCrosshairMove', 'setCrosshairPosition', 'clearCrosshairPosition', 'applyOptions', 'takeScreenshot', 'remove'],
  series: ['setData', 'applyOptions', 'priceToCoordinate', 'coordinateToPrice', 'createPriceLine', 'removePriceLine'],
  timeScale: ['fitContent', 'timeToCoordinate', 'coordinateToTime', 'logicalToCoordinate', 'coordinateToLogical', 'getVisibleLogicalRange', 'setVisibleLogicalRange', 'subscribeVisibleLogicalRangeChange', 'unsubscribeVisibleLogicalRangeChange', 'subscribeVisibleTimeRangeChange', 'subscribeSizeChange', 'setVisibleRange', 'width'],
});

export const DEFAULT_VISIBLE_BARS = 160;

export const COLORS = Object.freeze({
  up: '#22ab94',
  down: '#f23645',
  upAlpha: 'rgba(34,171,148,0.32)',
  downAlpha: 'rgba(242,54,69,0.32)',
  line: '#2962ff',
  palette: ['#2962ff', '#ff9800', '#9c27b0', '#00bcd4', '#e91e63', '#8bc34a', '#ffc107'],
});

/**
 * Constructions that replace the bar sequence instead of restyling it.
 *
 * Renko, range and line-break produce OHLC bars, so they render as candles.
 * Kagi and Point & Figure do not produce bars: they produce turning points and
 * columns, so they are projected to a line over the same time axis and
 * labelled as such. All of them are display-only projections of chart-core
 * constructions.js; nothing here re-implements a construction.
 */
const DERIVED = Object.freeze({
  renko: { style: 'candlestick', build: (bars) => renko(bars, { brickSize: defaultBrick(bars) }).bars },
  range: { style: 'candlestick', build: (bars) => rangeBars(bars, { rangeSize: defaultRange(bars) }) },
  'line-break': { style: 'candlestick', build: (bars) => lineBreak(bars, { lineCount: 3 }) },
  kagi: { style: 'line', build: (bars) => kagiToBars(bars) },
  'point-and-figure': { style: 'line', build: (bars) => pnfToBars(bars) },
});

export const DERIVED_TYPES = Object.freeze(Object.keys(DERIVED));

function averageClose(bars) {
  const closes = bars.map((b) => b.close);
  return closes.reduce((a, b) => a + b, 0) / Math.max(1, closes.length);
}

function defaultBrick(bars) {
  // One percent of the average close: a stable, explainable default.
  return Math.max(0.01, averageClose(bars) * 0.01);
}

function defaultRange(bars) {
  return Math.max(0.01, averageClose(bars) * 0.01);
}

function kagiToBars(bars) {
  const points = kagi(bars, { reversal: Math.max(0.01, averageClose(bars) * 0.02) });
  return points.map((p) => ({ time: p.time, open: p.value, high: p.value, low: p.value, close: p.value }));
}

function pnfToBars(bars) {
  const box = Math.max(0.01, averageClose(bars) * 0.01);
  const columns = pointAndFigure(bars, { boxSize: box, reversal: 3 });
  return columns.map((c) => {
    const value = c.to * box;
    return { time: c.time, open: value, high: value, low: value, close: value };
  });
}

/**
 * The library requires strictly ascending times at one-second resolution (it
 * takes UTCTimestamp seconds). A derived construction can emit several bricks
 * from one source bar, sometimes nudged by a millisecond; those are spread one
 * second apart for display only (the construction itself is untouched, the
 * source time is kept as `sourceTime`) and the number of shifted points is
 * reported so the UI can say so. Without this, two bricks landing in the same
 * second crash the library with "Value is null".
 */
export function ascendingForDisplay(bars) {
  const out = [];
  let shifted = 0;
  let lastSec = -Infinity;
  for (const bar of bars) {
    let sec = Math.floor(bar.time / 1000);
    let time = bar.time;
    if (sec <= lastSec) {
      sec = lastSec + 1;
      time = sec * 1000;
      shifted += 1;
    }
    out.push(time === bar.time ? bar : { ...bar, time, sourceTime: bar.sourceTime ?? bar.time });
    lastSec = sec;
  }
  return { bars: out, shifted };
}

/** Apply a chart type, derived or not, and report what was actually rendered. */
export function resolveChartType(chartType, bars) {
  const derived = DERIVED[chartType];
  if (!derived) return { bars, style: chartType, derived: false, shifted: 0 };
  try {
    const built = ascendingForDisplay(derived.build(bars));
    return { bars: built.bars, style: derived.style, derived: true, shifted: built.shifted };
  } catch (error) {
    if (error instanceof ConstructionError) throw error;
    throw new ConstructionError(`cannot render ${chartType}: ${error.message}`);
  }
}

const LIBRARY_STYLES = Object.freeze({
  candlestick: 'Candlestick',
  'hollow-candles': 'Candlestick',
  'volume-candles': 'Custom',
  'ohlc-bars': 'Bar',
  line: 'Line',
  area: 'Area',
  baseline: 'Baseline',
  'heikin-ashi': 'Candlestick',
});

export function chartOptions(theme = 'dark', { timeFormatter = null, tickMarkFormatter = null, priceFormatter = null } = {}) {
  const dark = theme === 'dark';
  const options = {
    layout: {
      background: { type: 'solid', color: dark ? '#131722' : '#ffffff' },
      textColor: dark ? '#b2b5be' : '#131722',
      fontFamily: 'Vazirmatn, Tahoma, "Segoe UI", system-ui, sans-serif',
      fontSize: 11,
    },
    grid: {
      vertLines: { color: dark ? '#1e222d' : '#f0f3fa' },
      horzLines: { color: dark ? '#1e222d' : '#f0f3fa' },
    },
    rightPriceScale: { borderColor: dark ? '#2a2e39' : '#d1d4dc' },
    timeScale: { borderColor: dark ? '#2a2e39' : '#d1d4dc', timeVisible: true, secondsVisible: false, rightOffset: 6 },
    crosshair: { mode: 0 },
    autoSize: true,
    localization: {},
  };
  if (timeFormatter) options.localization.timeFormatter = timeFormatter;
  if (priceFormatter) options.localization.priceFormatter = priceFormatter;
  if (tickMarkFormatter) options.timeScale.tickMarkFormatter = tickMarkFormatter;
  return options;
}

/* ----------------------------------------------------- volume candles view */

/**
 * Volume candles: a candle whose body width is proportional to its volume
 * relative to the largest volume on screen. The v4 custom-series plugin API
 * draws it; prices still come from the series' own price scale.
 */
export class VolumeCandlesView {
  constructor() {
    this._data = null;
    this._options = null;
  }

  renderer() {
    const view = this;
    return {
      draw(target, priceToCoordinate) {
        const data = view._data;
        if (!data || !data.visibleRange) return;
        target.useBitmapCoordinateSpace(({ context, horizontalPixelRatio: h, verticalPixelRatio: v }) => {
          const { from, to } = data.visibleRange;
          let maxVolume = 1;
          for (let i = from; i < to; i += 1) maxVolume = Math.max(maxVolume, data.bars[i]?.originalData?.volume ?? 0);
          const spacing = data.barSpacing * h;
          for (let i = from; i < to; i += 1) {
            const bar = data.bars[i];
            const d = bar?.originalData;
            if (!d || d.close === undefined) continue;
            const up = d.close >= d.open;
            const color = up ? view._options.upColor : view._options.downColor;
            const width = Math.max(1, spacing * (0.12 + 0.82 * ((d.volume ?? 0) / maxVolume)));
            const x = bar.x * h;
            const yo = priceToCoordinate(d.open) * v;
            const yc = priceToCoordinate(d.close) * v;
            const yh = priceToCoordinate(d.high) * v;
            const yl = priceToCoordinate(d.low) * v;
            context.fillStyle = color;
            context.fillRect(Math.round(x - Math.max(1, h) / 2), Math.round(yh), Math.max(1, Math.round(h)), Math.max(1, Math.round(yl - yh)));
            const top = Math.min(yo, yc);
            context.fillRect(Math.round(x - width / 2), Math.round(top), Math.round(width), Math.max(1, Math.round(Math.abs(yc - yo))));
          }
        });
      },
    };
  }

  update(data, options) {
    this._data = data;
    this._options = options;
  }

  priceValueBuilder(row) {
    return [row.high, row.low, row.close];
  }

  isWhitespace(row) {
    return row.close === undefined;
  }

  defaultOptions() {
    return { upColor: COLORS.up, downColor: COLORS.down };
  }

  destroy() {}
}

/* ------------------------------------------------------------- pane layout */

/**
 * Vertical bands for the price pane, the volume band and N oscillator panes.
 * Fractions are of the chart's plot height, top to bottom.
 */
export function computePaneLayout(paneCount, { showVolume = true } = {}) {
  const paneShare = paneCount === 0 ? 0 : Math.min(0.6, 0.2 * paneCount);
  const priceBottom = 1 - paneShare;
  const layout = [{ id: 'price', top: 0, bottom: priceBottom }];
  if (showVolume) layout.push({ id: 'volume', top: priceBottom - (priceBottom * 0.16), bottom: priceBottom });
  const each = paneCount === 0 ? 0 : paneShare / paneCount;
  for (let i = 0; i < paneCount; i += 1) {
    layout.push({ id: `pane-${i + 1}`, top: priceBottom + each * i, bottom: priceBottom + each * (i + 1) });
  }
  return layout;
}

function margins(band, padTop = 0.02, padBottom = 0.02) {
  return { top: Math.min(0.98, band.top + padTop), bottom: Math.max(0, 1 - band.bottom + padBottom) };
}

export class ChartView {
  /**
   * @param {object} options
   * @param {HTMLElement} options.container
   * @param {(container: HTMLElement, options: object) => object} options.createChart library factory
   * @param {object} options.model chart model from ui-state
   * @param {string} [options.theme]
   * @param {object} [options.formatters] {timeFormatter, tickMarkFormatter, priceFormatter}
   */
  constructor({ container, createChart, model, theme = 'dark', formatters = {}, onCrosshair = null }) {
    if (!container) throw new Error('ChartView needs a container element');
    if (typeof createChart !== 'function') throw new Error('ChartView needs a createChart factory');
    this.container = container;
    this.model = model;
    this.theme = theme;
    this.formatters = formatters;
    this.priceBandBottom = 1; // fraction of pane height where the price series' area ends
    this.chart = createChart(container, chartOptions(theme, this.#bandFormatters(formatters)));
    this.series = [];
    this.drawings = [];
    this.priceLines = [];
    this.onCrosshair = onCrosshair;
    this.volumeSeries = null;
    this.priceSeries = null;
    this.renderedBars = [];
    this.paneLayout = computePaneLayout(0);
    this.panes = [];
    this.lastRender = null;
  }

  /** Change theme or formatters without rebuilding the chart. */
  setAppearance({ theme = this.theme, formatters = this.formatters } = {}) {
    this.theme = theme;
    this.formatters = formatters;
    this.chart.applyOptions?.(chartOptions(theme, this.#bandFormatters(formatters)));
  }

  /** The price formatter every series uses unless it has its own. */
  #basePriceFormatter() {
    return this.formatters?.priceFormatter ?? ((p) => {
      const abs = Math.abs(p);
      return abs >= 1000 ? p.toFixed(0) : abs >= 1 ? p.toFixed(2) : p.toFixed(4);
    });
  }

  /**
   * One chart instance holds the price, volume and oscillator bands (LWC v4
   * has no panes), so the right price axis would print price ticks beside the
   * volume bars and the RSI/MACD bands too. Series on the right scale format
   * with `#bandedPrice`, which blanks any price whose coordinate falls below
   * the price band; oscillator series format plainly, so their last-value
   * labels still read. (localization.priceFormatter would override every
   * series' own format, so it is not set.)
   */
  #bandFormatters(formatters = {}) {
    const { priceFormatter, ...rest } = formatters ?? {};
    return rest;
  }

  #bandedPrice(price) {
    const base = this.#basePriceFormatter();
    const series = this.priceSeries;
    const pane = this.priceBandBottom < 1 ? this.chart?.paneSize?.() : null;
    if (series && pane && typeof series.priceToCoordinate === 'function') {
      const y = series.priceToCoordinate(price);
      if (Number.isFinite(y) && y > pane.height * this.priceBandBottom + 2) return '';
    }
    return base(price);
  }

  #priceFormat(banded) {
    return { type: 'custom', minMove: 0.01, formatter: banded ? (p) => this.#bandedPrice(p) : (p) => this.#basePriceFormatter()(p) };
  }

  /** Replace the data and indicator overlays for the current model. */
  render(model) {
    if (model) this.model = model;
    this.#clearSeries();

    const resolved = resolveChartType(this.model.chartType, this.model.bars);
    const style = resolved.style === 'baseline' ? 'line' : resolved.style;
    const styled = applyRenderStyle(resolved.bars, style);
    const bars = styled.bars;
    const renderStyle = resolved.style === 'baseline' ? 'baseline' : styled.style;
    this.renderedBars = bars;
    const { overlays, panes } = indicatorPanels({ ...this.model, bars });

    // Group separate-pane outputs by indicator: MACD's three lines share a pane.
    const paneGroups = [];
    for (const panel of panes) {
      let group = paneGroups.find((g) => g.indicatorId === panel.indicatorId);
      if (!group) {
        group = { indicatorId: panel.indicatorId, params: panel.params, panels: [] };
        paneGroups.push(group);
      }
      group.panels.push(panel);
    }
    const showVolume = this.model.showVolume !== false && renderStyle !== 'volume-candles';
    this.paneLayout = computePaneLayout(paneGroups.length, { showVolume });
    const priceBand = this.paneLayout[0];

    this.priceSeries = this.#createPriceSeries(renderStyle, bars);
    const priceMargins = margins(priceBand, 0.06, showVolume ? 0.08 : 0.04);
    this.chart.priceScale('right').applyOptions({ scaleMargins: priceMargins });
    // below this the right axis belongs to the volume / oscillator bands
    this.priceBandBottom = 1 - priceMargins.bottom;
    if (showVolume) this.#createVolumeSeries(bars);

    overlays.forEach((overlay, i) => this.#addLine(overlay, 'right', COLORS.palette[(i + 1) % COLORS.palette.length], bars));

    this.panes = [];
    paneGroups.forEach((group, index) => {
      const scaleId = `pane-${index + 1}`;
      const band = this.paneLayout.find((b) => b.id === scaleId);
      group.panels.forEach((panel, k) => {
        if (panel.key === 'histogram') this.#addHistogram(panel, scaleId, bars);
        else this.#addLine(panel, scaleId, COLORS.palette[k % COLORS.palette.length], bars);
      });
      this.chart.priceScale(scaleId).applyOptions({ scaleMargins: margins(band, 0.03, 0.02), borderVisible: true });
      const meta = describe(group.indicatorId);
      this.panes.push({ id: scaleId, indicatorId: group.indicatorId, title: `${group.indicatorId} ${Object.values(group.params).join(' ')}`.trim(), titleFa: meta.nameFa, band });
    });

    if (this.model.fit !== false) this.showRecent(bars.length);
    this.lastRender = { style: renderStyle, bars: bars.length, overlays: overlays.length, panes: paneGroups.length, derived: resolved.derived, shifted: resolved.shifted };
    return this.lastRender;
  }

  #factory(kind) {
    const method = SERIES_FACTORIES[kind];
    if (typeof this.chart[method] !== 'function') {
      throw new Error(`charting library has no ${method}(); RADAR CHART expects the Lightweight Charts v4 API`);
    }
    return method;
  }

  #add(kind, options, data, meta) {
    const method = this.#factory(kind);
    if (meta.role !== 'volume') {
      const target = kind === 'Custom' ? (options.options ??= {}) : options;
      target.priceFormat ??= this.#priceFormat(meta.scaleId === 'right');
    }
    const series = kind === 'Custom' ? this.chart[method](options.view, options.options) : this.chart[method](options);
    series.setData(data);
    this.series.push({ series, kind, ...meta });
    return series;
  }

  #createPriceSeries(style, bars) {
    let kind = LIBRARY_STYLES[style] ?? 'Candlestick';
    if (kind === 'Custom' && typeof this.chart.addCustomSeries !== 'function') kind = 'Candlestick';
    const data = bars.map(toLibraryBar(kind, style, bars));
    if (kind === 'Custom') {
      return this.#add('Custom', { view: new VolumeCandlesView(), options: { upColor: COLORS.up, downColor: COLORS.down, priceLineVisible: true } }, data, { role: 'price', scaleId: 'right' });
    }
    return this.#add(kind, this.#priceOptions(style, bars), data, { role: 'price', scaleId: 'right' });
  }

  #priceOptions(style, bars) {
    const candle = { upColor: COLORS.up, downColor: COLORS.down, borderUpColor: COLORS.up, borderDownColor: COLORS.down, wickUpColor: COLORS.up, wickDownColor: COLORS.down, borderVisible: true };
    switch (style) {
      case 'hollow-candles':
        return { ...candle, upColor: 'rgba(0,0,0,0)' };
      case 'ohlc-bars':
        return { upColor: COLORS.up, downColor: COLORS.down, thinBars: false };
      case 'line':
        return { color: COLORS.line, lineWidth: 2 };
      case 'area':
        return { lineColor: COLORS.line, topColor: 'rgba(41,98,255,0.35)', bottomColor: 'rgba(41,98,255,0.02)', lineWidth: 2 };
      case 'baseline': {
        const base = bars.length ? bars[0].close : 0;
        return {
          baseValue: { type: 'price', price: base },
          topLineColor: COLORS.up, topFillColor1: 'rgba(34,171,148,0.28)', topFillColor2: 'rgba(34,171,148,0.05)',
          bottomLineColor: COLORS.down, bottomFillColor1: 'rgba(242,54,69,0.05)', bottomFillColor2: 'rgba(242,54,69,0.28)',
          lineWidth: 2,
        };
      }
      default:
        return candle;
    }
  }

  #createVolumeSeries(bars) {
    const data = bars.map((b) => ({
      time: Math.floor(b.time / 1000),
      value: b.volume ?? 0,
      color: b.close >= b.open ? COLORS.upAlpha : COLORS.downAlpha,
    }));
    const series = this.#add('Histogram', { priceFormat: { type: 'volume' }, priceScaleId: 'volume', priceLineVisible: false, lastValueVisible: false }, data, { role: 'volume', scaleId: 'volume' });
    const band = this.paneLayout.find((b) => b.id === 'volume');
    this.chart.priceScale('volume').applyOptions({ scaleMargins: margins(band, 0, 0), visible: false });
    this.volumeSeries = series;
    return series;
  }

  #points(panel, bars) {
    const points = [];
    panel.series.forEach((value, i) => {
      if (value === null || value === undefined || Number.isNaN(value)) return;
      const bar = bars[i];
      if (!bar) return;
      points.push({ time: Math.floor(bar.time / 1000), value });
    });
    return points;
  }

  #addLine(panel, scaleId, color, bars) {
    return this.#add('Line', { color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true, priceScaleId: scaleId, crosshairMarkerVisible: false }, this.#points(panel, bars), {
      role: 'indicator', scaleId, indicatorId: panel.indicatorId, key: panel.key, values: panel.series,
    });
  }

  #addHistogram(panel, scaleId, bars) {
    const data = this.#points(panel, bars).map((p) => ({ ...p, color: p.value >= 0 ? COLORS.upAlpha : COLORS.downAlpha }));
    return this.#add('Histogram', { priceScaleId: scaleId, priceLineVisible: false, lastValueVisible: false }, data, {
      role: 'indicator', scaleId, indicatorId: panel.indicatorId, key: panel.key, values: panel.series,
    });
  }

  /**
   * Initial viewport: the most recent DEFAULT_VISIBLE_BARS bars (readable
   * candles), or the whole series when it is shorter.
   */
  showRecent(count) {
    const ts = this.chart.timeScale();
    // Readable candles at any width: about 6.5 px per bar, never more than
    // DEFAULT_VISIBLE_BARS (a 390 px phone shows ~50 bars, a desktop 160).
    const width = typeof ts.width === 'function' ? ts.width() : 0;
    const visible = width > 0 ? Math.max(30, Math.min(DEFAULT_VISIBLE_BARS, Math.floor(width / 6.5))) : DEFAULT_VISIBLE_BARS;
    if (count > visible && typeof ts.setVisibleLogicalRange === 'function') {
      ts.setVisibleLogicalRange({ from: count - visible, to: count + 4 });
    } else {
      ts.fitContent?.();
    }
  }

  /* ------------------------------------------------------ coordinate maps */

  /** Median spacing between rendered bars, in ms. */
  barStep() {
    const b = this.renderedBars;
    if (b.length < 2) return 86400000;
    const diffs = [];
    for (let i = Math.max(1, b.length - 50); i < b.length; i += 1) diffs.push(b[i].time - b[i - 1].time);
    diffs.sort((x, y) => x - y);
    return diffs[Math.floor(diffs.length / 2)] || 86400000;
  }

  /**
   * Map a data time (ms) to a fractional logical index. Times between bars are
   * interpolated, times beyond either end are extrapolated with the bar step,
   * so a drawing anchored anywhere projects deterministically.
   */
  timeToLogical(time) {
    const b = this.renderedBars;
    if (b.length === 0) return null;
    if (time <= b[0].time) return (time - b[0].time) / this.barStep();
    const last = b.length - 1;
    if (time >= b[last].time) return last + (time - b[last].time) / this.barStep();
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (b[mid].time <= time) lo = mid;
      else hi = mid;
    }
    const span = b[hi].time - b[lo].time;
    return lo + (span === 0 ? 0 : (time - b[lo].time) / span);
  }

  logicalToTime(logical) {
    const b = this.renderedBars;
    if (b.length === 0 || logical === null || logical === undefined) return null;
    const last = b.length - 1;
    if (logical <= 0) return Math.round(b[0].time + logical * this.barStep());
    if (logical >= last) return Math.round(b[last].time + (logical - last) * this.barStep());
    const lo = Math.floor(logical);
    const frac = logical - lo;
    return Math.round(b[lo].time + frac * (b[lo + 1].time - b[lo].time));
  }

  timeToX(time) {
    const logical = this.timeToLogical(time);
    if (logical === null) return null;
    return this.logicalToX(logical);
  }

  /**
   * Logical index → x. The v4 library maps integer logicals reliably but can
   * return 0 for some fractional ones (seen on weekly data), so fractional
   * positions are interpolated between the two neighbouring integer indices.
   */
  logicalToX(logical) {
    const ts = this.chart.timeScale();
    const lo = Math.floor(logical);
    const frac = logical - lo;
    const x0 = ts.logicalToCoordinate(lo);
    if (x0 === null || x0 === undefined) return null;
    if (frac === 0) return x0;
    const x1 = ts.logicalToCoordinate(lo + 1);
    if (x1 === null || x1 === undefined) return x0;
    return x0 + (x1 - x0) * frac;
  }

  xToTime(x) {
    const logical = this.xToLogical(x);
    return logical === null ? null : this.logicalToTime(logical);
  }

  /**
   * x → fractional logical index. The v4 library's coordinateToLogical rounds
   * to the nearest bar, which would quantise every drawing anchor to bar
   * centres (up to half a bar of error); refine it with the bar spacing.
   */
  xToLogical(x) {
    const ts = this.chart.timeScale();
    const base = ts.coordinateToLogical(x);
    if (base === null || base === undefined) return null;
    const lo = Math.round(base);
    const x0 = ts.logicalToCoordinate(lo);
    const x1 = ts.logicalToCoordinate(lo + 1);
    if (x0 === null || x1 === null || x0 === undefined || x1 === undefined || x1 === x0) return base;
    return lo + (x - x0) / (x1 - x0);
  }

  priceToY(price) {
    return this.priceSeries ? this.priceSeries.priceToCoordinate(price) : null;
  }

  yToPrice(y) {
    return this.priceSeries ? this.priceSeries.coordinateToPrice(y) : null;
  }

  /** Index of the bar nearest a data time. */
  nearestBarIndex(time) {
    const logical = this.timeToLogical(time);
    if (logical === null) return -1;
    return Math.max(0, Math.min(this.renderedBars.length - 1, Math.round(logical)));
  }

  /** Convert a pointer position into data space. */
  toDataPoint(point) {
    const time = this.xToTime(point.x);
    const price = this.yToPrice(point.y);
    return { time: time ?? null, price: price ?? null };
  }

  /**
   * Horizontal lines also get a price-axis label (a library price line at the
   * drawing's real price). Everything else is painted by the overlay.
   */
  renderDrawings(drawings) {
    for (const line of this.priceLines) this.priceSeries?.removePriceLine?.(line);
    this.priceLines = [];
    this.drawings = drawings.slice();
    for (const d of drawings) {
      if (d.hidden || !this.priceSeries) continue;
      if (d.type === 'horizontal-line' || d.type === 'price-label') {
        this.priceLines.push(this.priceSeries.createPriceLine({
          price: d.points[0].price,
          color: d.style?.color ?? COLORS.line,
          lineWidth: 1,
          lineVisible: false,
          axisLabelVisible: true,
          title: '',
        }));
      }
    }
    return this.drawings;
  }

  /** Values of every series at a bar index, for the data window. */
  valuesAt(index) {
    const bar = this.renderedBars[index];
    if (!bar) return null;
    const indicators = this.series
      .filter((s) => s.role === 'indicator')
      .map((s) => ({ indicatorId: s.indicatorId, key: s.key, value: s.values?.[index] ?? null }));
    return { bar, indicators };
  }

  subscribeCrosshair(handler) {
    this.chart.subscribeCrosshairMove?.((param) => {
      if (!param || param.time === undefined || !param.point) return handler(null);
      handler({ time: param.time * 1000, x: param.point.x, y: param.point.y, logical: param.logical ?? null });
    });
  }

  subscribeVisibleRange(handler) {
    this.chart.timeScale().subscribeVisibleTimeRangeChange?.((range) => handler(range));
  }

  subscribeViewport(handler) {
    this.chart.timeScale().subscribeVisibleLogicalRangeChange?.(handler);
    this.chart.timeScale().subscribeSizeChange?.(handler);
  }

  setVisibleRange(range) {
    if (!range) return;
    try {
      this.chart.timeScale().setVisibleRange?.(range);
    } catch {
      // A range outside this chart's data is not an error worth surfacing.
    }
  }

  /** Put the crosshair on a data time (used by cross-chart sync). */
  showCrosshairAt(time, price = null) {
    if (!this.priceSeries || this.renderedBars.length === 0) return;
    const idx = this.nearestBarIndex(time);
    const bar = this.renderedBars[idx];
    if (!bar) return;
    this.chart.setCrosshairPosition?.(price ?? bar.close, Math.floor(bar.time / 1000), this.priceSeries);
  }

  hideCrosshair() {
    this.chart.clearCrosshairPosition?.();
  }

  /** Library screenshot of the chart canvas (no overlay). */
  screenshot() {
    return this.chart.takeScreenshot?.() ?? null;
  }

  resize() {
    this.chart.applyOptions?.({ width: this.container.clientWidth, height: this.container.clientHeight });
  }

  #clearSeries() {
    for (const entry of this.series) {
      try {
        this.chart.removeSeries(entry.series);
      } catch {
        // Removing a series twice is harmless.
      }
    }
    this.series = [];
    this.priceSeries = null;
    this.volumeSeries = null;
  }

  destroy() {
    this.#clearSeries();
    this.chart.remove?.();
  }
}

function toLibraryBar(kind, style, bars) {
  return (bar, i) => {
    const time = Math.floor(bar.time / 1000);
    if (kind === 'Line' || kind === 'Area' || kind === 'Baseline') return { time, value: bar.close };
    const out = { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
    if (kind === 'Custom') out.volume = bar.volume ?? 0;
    if (style === 'hollow-candles') {
      // Colour follows close vs previous close; the body is hollow when close > open.
      const prev = i > 0 ? bars[i - 1].close : bar.open;
      const color = bar.close >= prev ? COLORS.up : COLORS.down;
      out.color = bar.close > bar.open ? 'rgba(0,0,0,0)' : color;
      out.borderColor = color;
      out.wickColor = color;
    }
    return out;
  };
}
