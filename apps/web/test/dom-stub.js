/**
 * A deliberately small DOM stand-in.
 *
 * It implements exactly the surface app.js uses and nothing else. If the app
 * starts relying on a new DOM feature, the stub throws instead of silently
 * pretending, so the integration test cannot drift away from the real page.
 *
 * The charting library is stubbed separately (see `recordingChartFactory`), so
 * these tests verify wiring, state transitions and DOM output — not pixels.
 */

class ClassList {
  constructor() {
    this.tokens = new Set();
  }

  add(...names) {
    names.filter(Boolean).forEach((n) => this.tokens.add(n));
  }

  remove(...names) {
    names.forEach((n) => this.tokens.delete(n));
  }

  contains(name) {
    return this.tokens.has(name);
  }

  toggle(name, force) {
    const shouldAdd = force === undefined ? !this.tokens.has(name) : Boolean(force);
    if (shouldAdd) this.tokens.add(name);
    else this.tokens.delete(name);
    return shouldAdd;
  }

  get value() {
    return [...this.tokens].join(' ');
  }

  toString() {
    return this.value;
  }
}

export class StubElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.classList = new ClassList();
    this.dataset = {};
    this.listeners = new Map();
    this.style = {};
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.offsetX = 0;
    this.offsetY = 0;
    this.files = [];
    this.id = '';
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstChild() {
    return this.children[0] ?? null;
  }

  get lastChild() {
    return this.children.at(-1) ?? null;
  }

  set className(value) {
    this.classList = new ClassList();
    String(value).split(/\s+/).filter(Boolean).forEach((t) => this.classList.add(t));
  }

  get className() {
    return this.classList.value;
  }

  setAttribute(name, value) {
    if (name === 'id') this.id = String(value);
    if (name === 'class') this.className = value;
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    if (name === 'id') return this.id;
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index === -1) throw new Error('removeChild: not a child');
    this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  replaceChildren(...nodes) {
    this.children = [];
    nodes.forEach((n) => this.appendChild(n));
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
  }

  removeEventListener(type, handler) {
    this.listeners.get(type)?.delete(handler);
  }

  /** Test-only helper: fire an event the way a browser would. */
  fire(type, detail = {}) {
    const event = { type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...detail };
    for (const handler of this.listeners.get(type) ?? []) handler(event);
    return event;
  }

  /** Depth-first search by predicate, used by assertions. */
  findAll(predicate) {
    const out = [];
    const visit = (node) => {
      if (predicate(node)) out.push(node);
      for (const child of node.children) visit(child);
    };
    visit(this);
    return out;
  }
}

export class StubDocument {
  constructor() {
    this.elements = new Map();
    this.body = new StubElement('body', this);
  }

  createElement(tagName) {
    return new StubElement(tagName, this);
  }

  getElementById(id) {
    if (this.elements.has(id)) return this.elements.get(id);
    // Elements created at runtime are not pre-registered, exactly like a real
    // document; search the tree so repeated renders find the same node.
    const found = this.body.findAll((el) => el.id === id)[0] ?? null;
    if (found) this.elements.set(id, found);
    return found;
  }

  register(id, element) {
    element.setAttribute('id', id);
    this.elements.set(id, element);
    return element;
  }

  /** Build a page containing every id the app requires. */
  static withIds(ids) {
    const doc = new StubDocument();
    for (const id of ids) {
      const tag = id.startsWith('layout-') || id === 'indicator-add' || id === 'reset-button' || id === 'locale-toggle' ? 'button' : 'div';
      const element = doc.createElement(tag);
      doc.register(id, element);
      doc.body.appendChild(element);
    }
    const grid = doc.getElementById('chart-grid');
    grid.className = 'chart-grid layout-1';
    return doc;
  }
}

/**
 * A chart factory that records every call and mirrors the Lightweight Charts
 * v4.2.0 API that is vendored in apps/web/vendor — and only that API.
 *
 * DEF-A6-001: an earlier stub accepted the v5 `addSeries(kind, options, pane)`
 * call, so the unit tests passed while the real page crashed. This stub has no
 * `addSeries`; it exposes the v4 per-type factories. `STUB_API` lists every
 * method it implements, and the Playwright suite (e2e/library-api.spec.mjs)
 * checks each one exists on a real chart built from the vendored bundle, so the
 * stub cannot drift from the library again.
 */
export const STUB_API = Object.freeze({
  chart: ['paneSize', 'addCandlestickSeries', 'addBarSeries', 'addLineSeries', 'addAreaSeries', 'addBaselineSeries', 'addHistogramSeries', 'addCustomSeries', 'removeSeries', 'timeScale', 'priceScale', 'subscribeCrosshairMove', 'unsubscribeCrosshairMove', 'setCrosshairPosition', 'clearCrosshairPosition', 'applyOptions', 'takeScreenshot', 'remove'],
  series: ['setData', 'applyOptions', 'priceToCoordinate', 'coordinateToPrice', 'createPriceLine', 'removePriceLine'],
  timeScale: ['fitContent', 'timeToCoordinate', 'coordinateToTime', 'logicalToCoordinate', 'coordinateToLogical', 'getVisibleLogicalRange', 'setVisibleLogicalRange', 'subscribeVisibleLogicalRangeChange', 'unsubscribeVisibleLogicalRangeChange', 'subscribeVisibleTimeRangeChange', 'subscribeSizeChange', 'setVisibleRange', 'width'],
});

const FACTORY_KIND = Object.freeze({
  addCandlestickSeries: 'Candlestick',
  addBarSeries: 'Bar',
  addLineSeries: 'Line',
  addAreaSeries: 'Area',
  addBaselineSeries: 'Baseline',
  addHistogramSeries: 'Histogram',
});

export function recordingChartFactory() {
  const calls = [];
  const charts = [];

  function createChart(container, initialOptions) {
    const record = { container, series: [], crosshairHandlers: [], rangeHandlers: [], logicalHandlers: [], options: initialOptions ?? null, priceScales: {}, removed: false };
    let logicalRange = { from: 0, to: 100 };
    const makeSeries = (kind, options, method) => {
      const series = {
        kind,
        method,
        options,
        data: [],
        priceLines: [],
        setData(points) { this.data = points; calls.push({ op: 'setData', kind, points }); },
        applyOptions(next) { this.options = { ...this.options, ...next }; },
        createPriceLine(line) { this.priceLines.push(line); calls.push({ op: 'priceLine', line }); return line; },
        removePriceLine(line) { this.priceLines = this.priceLines.filter((l) => l !== line); },
        priceToCoordinate: (price) => price * 2,
        coordinateToPrice: (y) => y / 2,
      };
      record.series.push(series);
      calls.push({ op: 'addSeries', kind, method });
      return series;
    };
    const chart = { __record: record };
    for (const [method, kind] of Object.entries(FACTORY_KIND)) {
      chart[method] = (options) => makeSeries(kind, options ?? {}, method);
    }
    chart.addCustomSeries = (view, options) => makeSeries('Custom', { ...(options ?? {}), view }, 'addCustomSeries');
    chart.removeSeries = (series) => {
      record.series = record.series.filter((s) => s !== series);
      calls.push({ op: 'removeSeries', kind: series.kind });
    };
    chart.timeScale = () => ({
      fitContent() { calls.push({ op: 'fitContent' }); },
      timeToCoordinate: (time) => time / 60,
      coordinateToTime: (x) => Math.round(x * 60),
      logicalToCoordinate: (logical) => logical * 6,
      coordinateToLogical: (x) => x / 6,
      getVisibleLogicalRange: () => ({ ...logicalRange }),
      setVisibleLogicalRange(range) { logicalRange = { ...range }; calls.push({ op: 'setVisibleLogicalRange', range }); },
      subscribeVisibleLogicalRangeChange(handler) { record.logicalHandlers.push(handler); },
      unsubscribeVisibleLogicalRangeChange(handler) { record.logicalHandlers = record.logicalHandlers.filter((h) => h !== handler); },
      subscribeVisibleTimeRangeChange(handler) { record.rangeHandlers.push(handler); },
      subscribeSizeChange() {},
      setVisibleRange(range) { calls.push({ op: 'setVisibleRange', range }); },
      width: () => 600,
    });
    chart.priceScale = (id) => ({
      applyOptions(options) { record.priceScales[id] = { ...(record.priceScales[id] ?? {}), ...options }; },
    });
    chart.subscribeCrosshairMove = (handler) => { record.crosshairHandlers.push(handler); };
    chart.unsubscribeCrosshairMove = (handler) => { record.crosshairHandlers = record.crosshairHandlers.filter((h) => h !== handler); };
    chart.setCrosshairPosition = (price, time) => { calls.push({ op: 'setCrosshairPosition', price, time }); };
    chart.clearCrosshairPosition = () => { calls.push({ op: 'clearCrosshairPosition' }); };
    chart.applyOptions = (options) => { record.options = options; };
    chart.takeScreenshot = () => null;
    chart.paneSize = () => ({ width: 600, height: 400 });
    chart.remove = () => { record.removed = true; };
    charts.push(chart);
    calls.push({ op: 'createChart', container });
    return chart;
  }

  return { createChart, calls, charts };
}

export class MemoryStorage {
  constructor() {
    this.map = new Map();
  }

  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }

  setItem(key, value) {
    this.map.set(key, String(value));
  }

  removeItem(key) {
    this.map.delete(key);
  }
}
