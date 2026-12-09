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
 * A chart factory that records every call and exposes the same method names the
 * app uses. It intentionally does not draw anything.
 */
export function recordingChartFactory() {
  const calls = [];
  const charts = [];

  function createChart(container) {
    const record = { container, series: [], crosshairHandlers: [], rangeHandlers: [], options: null, removed: false };
    const chart = {
      __record: record,
      addSeries(kind, options, paneIndex) {
        const series = {
          kind,
          options,
          paneIndex,
          data: [],
          priceLines: [],
          setData(points) { this.data = points; calls.push({ op: 'setData', kind, points }); },
          createPriceLine(line) { this.priceLines.push(line); calls.push({ op: 'priceLine', line }); },
          priceToCoordinate: (price) => price * 2,
          coordinateToPrice: (y) => y / 2,
        };
        record.series.push(series);
        calls.push({ op: 'addSeries', kind, paneIndex });
        return series;
      },
      removeSeries(series) {
        record.series = record.series.filter((s) => s !== series);
        calls.push({ op: 'removeSeries', kind: series.kind });
      },
      timeScale() {
        return {
          fitContent() { calls.push({ op: 'fitContent' }); },
          timeToCoordinate: (time) => time / 60,
          coordinateToTime: (x) => Math.round(x * 60),
          subscribeVisibleTimeRangeChange(handler) { record.rangeHandlers.push(handler); },
          setVisibleRange(range) { calls.push({ op: 'setVisibleRange', range }); },
        };
      },
      subscribeCrosshairMove(handler) { record.crosshairHandlers.push(handler); },
      setCrosshairPosition(x, y) { calls.push({ op: 'setCrosshairPosition', x, y }); },
      applyOptions(options) { record.options = options; },
      remove() { record.removed = true; },
    };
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
