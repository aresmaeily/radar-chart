/**
 * Drawing and annotation model.
 *
 * Coordinates are stored in data space — `{time, price}` — never in pixels.
 * That single decision is what makes a drawing survive zoom, pan, window
 * resize and timeframe changes: the anchor is a fact about the market, not
 * about the viewport. Pixel projection is a pure function applied at render
 * time, so a drawing can be re-projected onto any viewport without drift.
 *
 * A drawing whose anchor time no longer exists in the series (after a
 * timeframe change or a different symbol is loaded) keeps its recorded time and
 * is marked `dangling` instead of being silently snapped or deleted.
 */

export const DrawingType = Object.freeze({
  TREND_LINE: 'trend-line',
  HORIZONTAL_LINE: 'horizontal-line',
  VERTICAL_LINE: 'vertical-line',
  RECTANGLE: 'rectangle',
  FIBONACCI: 'fibonacci',
  TEXT: 'text',
  ARROW: 'arrow',
});

const POINTS_REQUIRED = Object.freeze({
  [DrawingType.TREND_LINE]: 2,
  [DrawingType.HORIZONTAL_LINE]: 1,
  [DrawingType.VERTICAL_LINE]: 1,
  [DrawingType.RECTANGLE]: 2,
  [DrawingType.FIBONACCI]: 2,
  [DrawingType.TEXT]: 1,
  [DrawingType.ARROW]: 2,
});

export const DEFAULT_STYLE = Object.freeze({
  color: '#2f81f7',
  width: 1.5,
  dash: 'solid',
  fillOpacity: 0.12,
});

export class DrawingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DrawingError';
  }
}

let counter = 0;
function nextId() {
  counter += 1;
  return `d${Date.now().toString(36)}${counter.toString(36)}`;
}

function assertPoint(point) {
  if (!point || !Number.isFinite(point.time) || !Number.isFinite(point.price)) {
    throw new DrawingError('point must carry a finite time and price');
  }
}

/**
 * Immutable drawing store. Every mutation returns a new store so the UI can
 * implement undo by holding the previous instance.
 */
export class DrawingStore {
  constructor(drawings = []) {
    this.drawings = drawings.map((d) => Object.freeze({ ...d }));
  }

  list() {
    return this.drawings.slice();
  }

  get(id) {
    return this.drawings.find((d) => d.id === id) ?? null;
  }

  /** Create a drawing of `type` through the given points. */
  create(type, points, { style = {}, text = '' } = {}) {
    if (!(type in POINTS_REQUIRED)) throw new DrawingError(`unknown drawing type "${type}"`);
    if (!Array.isArray(points) || points.length !== POINTS_REQUIRED[type]) {
      throw new DrawingError(`${type} requires exactly ${POINTS_REQUIRED[type]} point(s)`);
    }
    points.forEach(assertPoint);
    const drawing = Object.freeze({
      id: nextId(),
      type,
      points: points.map((p) => ({ time: p.time, price: p.price })),
      style: { ...DEFAULT_STYLE, ...style },
      text,
      locked: false,
      createdAt: new Date().toISOString(),
    });
    return new DrawingStore([...this.drawings, drawing]);
  }

  /** Move one anchor. Only the geometry changes; identity and style persist. */
  movePoint(id, index, point) {
    assertPoint(point);
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    if (target.locked) throw new DrawingError(`drawing ${id} is locked`);
    if (index < 0 || index >= target.points.length) throw new DrawingError(`point index ${index} out of range`);
    const points = target.points.map((p, i) => (i === index ? { time: point.time, price: point.price } : p));
    return this.replace({ ...target, points });
  }

  /** Translate the whole drawing by a data-space delta. */
  translate(id, deltaTime, deltaPrice) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    if (target.locked) throw new DrawingError(`drawing ${id} is locked`);
    const points = target.points.map((p) => ({ time: p.time + deltaTime, price: p.price + deltaPrice }));
    return this.replace({ ...target, points });
  }

  updateStyle(id, style) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return this.replace({ ...target, style: { ...target.style, ...style } });
  }

  setText(id, text) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return this.replace({ ...target, text: String(text) });
  }

  lock(id, locked = true) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return this.replace({ ...target, locked: Boolean(locked) });
  }

  replace(drawing) {
    return new DrawingStore(this.drawings.map((d) => (d.id === drawing.id ? drawing : d)));
  }

  remove(id) {
    if (!this.get(id)) throw new DrawingError(`no drawing with id ${id}`);
    return new DrawingStore(this.drawings.filter((d) => d.id !== id));
  }

  clear() {
    return new DrawingStore([]);
  }

  /** Select the topmost drawing under a data-space point within `tolerance`. */
  hitTest(point, tolerance = { time: 0, price: 0 }) {
    for (let i = this.drawings.length - 1; i >= 0; i -= 1) {
      const d = this.drawings[i];
      if (this.#hit(d, point, tolerance)) return d;
    }
    return null;
  }

  #hit(drawing, point, tolerance) {
    const near = (a, b, tol) => Math.abs(a - b) <= tol;
    switch (drawing.type) {
      case DrawingType.HORIZONTAL_LINE:
        return near(drawing.points[0].price, point.price, tolerance.price);
      case DrawingType.VERTICAL_LINE:
        return near(drawing.points[0].time, point.time, tolerance.time);
      case DrawingType.TREND_LINE:
      case DrawingType.ARROW: {
        const [a, b] = drawing.points;
        const span = b.time - a.time;
        if (span === 0) return near(a.price, point.price, tolerance.price);
        const slope = (b.price - a.price) / span;
        const expected = a.price + slope * (point.time - a.time);
        return near(expected, point.price, tolerance.price);
      }
      case DrawingType.RECTANGLE:
      case DrawingType.FIBONACCI: {
        const [a, b] = drawing.points;
        const insideTime = point.time >= Math.min(a.time, b.time) && point.time <= Math.max(a.time, b.time);
        const insidePrice = point.price >= Math.min(a.price, b.price) && point.price <= Math.max(a.price, b.price);
        return insideTime && insidePrice;
      }
      case DrawingType.TEXT:
        return near(drawing.points[0].time, point.time, tolerance.time) && near(drawing.points[0].price, point.price, tolerance.price);
      default:
        return false;
    }
  }

  /** Serialise to a versioned document; safe to store and re-load. */
  toJSON() {
    return { version: 1, drawings: this.drawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) })) };
  }

  static fromJSON(doc) {
    if (!doc || typeof doc !== 'object') throw new DrawingError('drawing document must be an object');
    if (doc.version !== 1) throw new DrawingError(`unsupported drawing document version ${doc.version}`);
    if (!Array.isArray(doc.drawings)) throw new DrawingError('drawing document has no drawings array');
    const drawings = doc.drawings.map((d) => {
      if (!(d.type in POINTS_REQUIRED)) throw new DrawingError(`unknown drawing type "${d.type}" in document`);
      if (!Array.isArray(d.points) || d.points.length !== POINTS_REQUIRED[d.type]) {
        throw new DrawingError(`drawing ${d.id} has the wrong number of points`);
      }
      d.points.forEach(assertPoint);
      return Object.freeze({ ...d, style: { ...DEFAULT_STYLE, ...d.style } });
    });
    return new DrawingStore(drawings);
  }
}

/**
 * Project one anchor into viewport coordinates.
 * `timeToX` and `priceToY` are supplied by the renderer, so the core stays free
 * of any charting-library type.
 */
export function projectPoint(point, { timeToX, priceToY }) {
  return { x: timeToX(point.time), y: priceToY(point.price) };
}

/**
 * Project a whole drawing. Anchors whose time is absent from the current
 * series are reported as `dangling` rather than moved.
 */
export function projectDrawing(drawing, { timeToX, priceToY, seriesTimes }) {
  const known = new Set(seriesTimes ?? []);
  const dangling = seriesTimes ? drawing.points.some((p) => !known.has(p.time)) : false;
  return {
    id: drawing.id,
    type: drawing.type,
    style: drawing.style,
    text: drawing.text,
    locked: drawing.locked,
    dangling,
    points: drawing.points.map((p) => projectPoint(p, { timeToX, priceToY })),
  };
}

/** Fibonacci retracement levels between two anchors. */
export function fibonacciLevels(a, b) {
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  return ratios.map((ratio) => ({ ratio, price: b.price + (a.price - b.price) * ratio }));
}
