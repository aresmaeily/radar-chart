/**
 * One chart pane, driven by the lightweight-charts library.
 *
 * This module is the only place that knows about the library's API. Everything
 * above it speaks in bars, series and drawings, which is why the same code runs
 * against a recording stub in tests and against the real library in a browser.
 *
 * The factory is injected (`createChart`) rather than imported, so the app does
 * not depend on a global at module load time.
 */

import {
  applyRenderStyle,
  heikinAshi,
  kagi,
  lineBreak,
  pointAndFigure,
  rangeBars,
  renko,
  ConstructionError,
} from '../../../packages/chart-core/src/constructions.js';
import { projectDrawing } from '../../../packages/chart-core/src/drawings.js';
import { indicatorPanels } from './ui-state.js';

/**
 * Constructions that replace the bar sequence instead of restyling it.
 *
 * Renko, range and line-break produce OHLC bars, so they render as candles.
 * Kagi and Point & Figure do not produce bars at all: they produce turning
 * points and columns. Rendering them as candles would be a lie, so they are
 * projected to a line over the same time axis and labelled as such.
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
  // One percent of the average close: a stable, explainable default rather than
  // a magic constant that would behave differently on every symbol.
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

/** Apply a chart type, derived or not, and report what was actually rendered. */
export function resolveChartType(chartType, bars) {
  const derived = DERIVED[chartType];
  if (!derived) return { bars, style: chartType, derived: false };
  try {
    return { bars: derived.build(bars), style: derived.style, derived: true };
  } catch (error) {
    if (error instanceof ConstructionError) throw error;
    throw new ConstructionError(`cannot render ${chartType}: ${error.message}`);
  }
}

const LIBRARY_STYLES = {
  candlestick: 'Candlestick',
  'hollow-candles': 'Candlestick',
  'ohlc-bars': 'Bar',
  line: 'Line',
  area: 'Area',
  'heikin-ashi': 'Candlestick',
};

export function chartOptions(theme = 'dark') {
  const dark = theme === 'dark';
  return {
    layout: {
      background: { color: dark ? '#0e1117' : '#ffffff' },
      textColor: dark ? '#c9d1d9' : '#1f2328',
    },
    grid: {
      vertLines: { color: dark ? '#1b2230' : '#eaeef2' },
      horzLines: { color: dark ? '#1b2230' : '#eaeef2' },
    },
    rightPriceScale: { borderColor: dark ? '#30363d' : '#d0d7de' },
    timeScale: { borderColor: dark ? '#30363d' : '#d0d7de', timeVisible: true, secondsVisible: false },
    crosshair: { mode: 1 },
    autoSize: true,
  };
}

export class ChartView {
  /**
   * @param {object} options
   * @param {HTMLElement} options.container
   * @param {(container: HTMLElement, options: object) => object} options.createChart library factory
   * @param {object} options.model chart model from ui-state
   * @param {string} [options.theme]
   */
  constructor({ container, createChart, model, theme = 'dark', onCrosshair = null }) {
    if (!container) throw new Error('ChartView needs a container element');
    if (typeof createChart !== 'function') throw new Error('ChartView needs a createChart factory');
    this.container = container;
    this.model = model;
    this.chart = createChart(container, chartOptions(theme));
    this.series = [];
    this.drawings = [];
    this.onCrosshair = onCrosshair;
    this.volumeSeries = null;
    this.priceSeries = null;
  }

  /** Replace the data and indicator overlays for the current model. */
  render(model) {
    if (model) this.model = model;
    this.#clearSeries();

    const resolved = resolveChartType(this.model.chartType, this.model.bars);
    const styled = applyRenderStyle(resolved.bars, resolved.style);
    const bars = styled.bars;
    const { overlays, panes } = indicatorPanels({ ...this.model, bars });

    this.priceSeries = this.#createPriceSeries(styled.style, bars);
    if (this.model.showVolume !== false) this.#createVolumeSeries(bars);
    for (const overlay of overlays) this.#addLine(overlay, 0);
    panes.forEach((panel, index) => this.#addLine(panel, index + 1));

    this.chart.timeScale().fitContent?.();
    return { style: styled.style, bars: bars.length, overlays: overlays.length, panes: panes.length };
  }

  #createPriceSeries(style, bars) {
    const kind = LIBRARY_STYLES[style] ?? 'Candlestick';
    const series = this.chart.addSeries(this.#seriesConstructor(kind), this.#priceOptions(style), 0);
    series.setData(bars.map(toLibraryBar(kind)));
    this.series.push({ series, paneIndex: 0, kind, role: 'price' });
    return series;
  }

  #seriesConstructor(kind) {
    const factory = this.chart.__seriesTypes ?? null;
    if (factory && factory[kind]) return factory[kind];
    // The real library exposes constructors on window.LightweightCharts and
    // accepts `addSeries(Constructor, options, paneIndex)`. Tests inject a
    // recorder that accepts a string kind instead, which is why the kind is
    // also passed through in the descriptor.
    return kind;
  }

  #priceOptions(style) {
    if (style === 'hollow-candles') {
      return { upColor: 'rgba(0,0,0,0)', downColor: '#ef5350', borderUpColor: '#26a69a', borderDownColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350' };
    }
    if (style === 'heikin-ashi') {
      return { upColor: '#26a69a', downColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350' };
    }
    return { upColor: '#26a69a', downColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350', borderVisible: true };
  }

  #createVolumeSeries(bars) {
    const series = this.chart.addSeries('Histogram', {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      color: '#3b4754',
    }, 0);
    series.setData(
      bars.map((b) => ({
        time: Math.floor(b.time / 1000),
        value: b.volume ?? 0,
        color: b.close >= b.open ? 'rgba(38,166,154,0.5)' : 'rgba(239,83,80,0.5)',
      })),
    );
    this.volumeSeries = series;
    this.series.push({ series, paneIndex: 0, kind: 'Histogram', role: 'volume' });
    return series;
  }

  #addLine(panel, paneIndex) {
    const series = this.chart.addSeries('Line', { lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, paneIndex);
    const points = [];
    panel.series.forEach((value, i) => {
      if (value === null || value === undefined) return;
      const bar = this.model.bars[i];
      if (!bar) return;
      points.push({ time: Math.floor(bar.time / 1000), value });
    });
    series.setData(points);
    this.series.push({ series, paneIndex, kind: 'Line', role: 'indicator', indicatorId: panel.indicatorId, key: panel.key });
    return series;
  }

  /** Draw the persisted drawings for this chart, projecting data space to pixels. */
  renderDrawings(drawings) {
    this.drawings = [];
    const times = this.model.bars.map((b) => b.time);
    const timeToX = (t) => this.chart.timeScale().timeToCoordinate?.(Math.floor(t / 1000)) ?? 0;
    const priceToY = (p) => this.priceSeries?.priceToCoordinate?.(p) ?? 0;
    const projected = drawings.map((d) => projectDrawing(d, { timeToX, priceToY, seriesTimes: times }));
    for (const drawing of projected) {
      this.drawings.push(drawing);
      if (drawing.type === 'horizontal-line') {
        this.priceSeries?.createPriceLine?.({
          price: drawing.points[0].y === 0 ? null : undefined,
          color: drawing.style.color,
          lineWidth: drawing.style.width,
          lineStyle: drawing.style.dash === 'dashed' ? 2 : 0,
          axisLabelVisible: true,
          title: drawing.text ?? '',
        });
      }
    }
    return projected;
  }

  /** Convert a pointer position into data space. */
  toDataPoint(point) {
    const time = this.chart.timeScale().coordinateToTime?.(point.x);
    const price = this.priceSeries?.coordinateToPrice?.(point.y);
    return { time: time === null || time === undefined ? null : time * 1000, price: price ?? null };
  }

  subscribeCrosshair(handler) {
    this.chart.subscribeCrosshairMove?.((param) => {
      if (!param?.time || !param?.seriesData) return handler(null);
      const point = param.point ?? { x: 0, y: 0 };
      handler({ time: param.time * 1000, x: point.x, y: point.y });
    });
  }

  subscribeVisibleRange(handler) {
    this.chart.timeScale().subscribeVisibleTimeRangeChange?.((range) => handler(range));
  }

  setVisibleRange(range) {
    if (!range) return;
    this.chart.timeScale().setVisibleRange?.(range);
  }

  resize() {
    this.chart.applyOptions?.({ width: this.container.clientWidth, height: this.container.clientHeight });
  }

  #clearSeries() {
    for (const entry of this.series) {
      try {
        this.chart.removeSeries(entry.series);
      } catch {
        // A recorder stub may not implement removal; a real chart never throws here.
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

function toLibraryBar(kind) {
  return (bar) => {
    const time = Math.floor(bar.time / 1000);
    if (kind === 'Line' || kind === 'Area') return { time, value: bar.close };
    return { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
  };
}
