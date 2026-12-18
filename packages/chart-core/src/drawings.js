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
  RAY: 'ray',
  EXTENDED_LINE: 'extended-line',
  HORIZONTAL_LINE: 'horizontal-line',
  HORIZONTAL_RAY: 'horizontal-ray',
  VERTICAL_LINE: 'vertical-line',
  PARALLEL_CHANNEL: 'parallel-channel',
  RECTANGLE: 'rectangle',
  ELLIPSE: 'ellipse',
  TRIANGLE: 'triangle',
  FIBONACCI: 'fibonacci',
  FIB_EXTENSION: 'fib-extension',
  TEXT: 'text',
  PRICE_LABEL: 'price-label',
  ARROW: 'arrow',
  BRUSH: 'brush',
  MEASURE: 'measure',
});

/** Anchor count per type: a number, or {min, max} for free-form tools. */
const POINTS_REQUIRED = Object.freeze({
  [DrawingType.TREND_LINE]: 2,
  [DrawingType.RAY]: 2,
  [DrawingType.EXTENDED_LINE]: 2,
  [DrawingType.HORIZONTAL_LINE]: 1,
  [DrawingType.HORIZONTAL_RAY]: 1,
  [DrawingType.VERTICAL_LINE]: 1,
  [DrawingType.PARALLEL_CHANNEL]: 3,
  [DrawingType.RECTANGLE]: 2,
  [DrawingType.ELLIPSE]: 2,
  [DrawingType.TRIANGLE]: 3,
  [DrawingType.FIBONACCI]: 2,
  [DrawingType.FIB_EXTENSION]: 3,
  [DrawingType.TEXT]: 1,
  [DrawingType.PRICE_LABEL]: 1,
  [DrawingType.ARROW]: 2,
  [DrawingType.BRUSH]: Object.freeze({ min: 2, max: 5000 }),
  [DrawingType.MEASURE]: 2,
});

/** How many anchors a tool needs (the minimum, for free-form tools). */
export function pointsRequired(type) {
  const rule = POINTS_REQUIRED[type];
  if (rule === undefined) throw new DrawingError(`unknown drawing type "${type}"`);
  return typeof rule === 'number' ? rule : rule.min;
}

function pointCountOk(type, n) {
  const rule = POINTS_REQUIRED[type];
  return typeof rule === 'number' ? n === rule : n >= rule.min && n <= rule.max;
}

export const DRAWING_TYPES = Object.freeze(Object.values(DrawingType));

export const DEFAULT_STYLE = Object.freeze({
  color: '#2f81f7',
  width: 1.5,
  dash: 'solid',
  fillOpacity: 0.12,
});

export class DrawingError extends Error {
  constructor(message, code = 'DRAWING_INVALID') {
    super(message);
    this.name = 'DrawingError';
    this.code = code;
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

function buildDrawing(type, points, { style = {}, text = '', id, groupId = null, locked = false, hidden = false }) {
  return Object.freeze({
    id,
    type,
    points: points.map((p) => ({ time: p.time, price: p.price })),
    style: { ...DEFAULT_STYLE, ...style },
    text,
    locked,
    hidden,
    groupId,
    createdAt: new Date().toISOString(),
  });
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
  create(type, points, { style = {}, text = '', id = null, groupId = null } = {}) {
    if (!(type in POINTS_REQUIRED)) throw new DrawingError(`unknown drawing type "${type}"`);
    if (!Array.isArray(points) || !pointCountOk(type, points.length)) {
      const rule = POINTS_REQUIRED[type];
      const need = typeof rule === 'number' ? `exactly ${rule}` : `${rule.min}-${rule.max}`;
      throw new DrawingError(`${type} requires ${need} point(s)`);
    }
    points.forEach(assertPoint);
    if (id !== null && this.get(id)) throw new DrawingError(`a drawing with id ${id} already exists`);
    const drawing = buildDrawing(type, points, { style, text, id: id ?? nextId(), groupId });
    return new DrawingStore([...this.drawings, drawing]);
  }

  /** Id of the most recently created drawing (the top of the z-order). */
  lastId() {
    return this.drawings.at(-1)?.id ?? null;
  }

  /** Show or hide a drawing; hidden drawings persist but are not painted or hit. */
  setHidden(id, hidden = true) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return this.replace({ ...target, hidden: Boolean(hidden) });
  }

  /** Put several drawings in one group so they select, move and delete together. */
  group(ids, groupId = `g${nextId()}`) {
    if (!Array.isArray(ids) || ids.length < 2) throw new DrawingError('a group needs at least two drawings');
    for (const id of ids) if (!this.get(id)) throw new DrawingError(`no drawing with id ${id}`);
    const wanted = new Set(ids);
    return new DrawingStore(this.drawings.map((d) => (wanted.has(d.id) ? { ...d, groupId } : d)));
  }

  ungroup(groupId) {
    return new DrawingStore(this.drawings.map((d) => (d.groupId === groupId ? { ...d, groupId: null } : d)));
  }

  /** Ids that act together with `id`: its group, or just itself. */
  members(id) {
    const target = this.get(id);
    if (!target) return [];
    if (!target.groupId) return [id];
    return this.drawings.filter((d) => d.groupId === target.groupId).map((d) => d.id);
  }

  /** Translate several drawings; refuses if any of them is locked. */
  translateMany(ids, deltaTime, deltaPrice) {
    let store = this;
    for (const id of ids) store = store.translate(id, deltaTime, deltaPrice);
    return store;
  }

  removeMany(ids) {
    for (const id of ids) if (!this.get(id)) throw new DrawingError(`no drawing with id ${id}`);
    const gone = new Set(ids);
    return new DrawingStore(this.drawings.filter((d) => !gone.has(d.id)));
  }

  /** Copy a drawing (style, text, geometry offset by a delta); the copy is unlocked and ungrouped. */
  clone(id, { deltaTime = 0, deltaPrice = 0 } = {}) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return this.create(
      target.type,
      target.points.map((p) => ({ time: p.time + deltaTime, price: p.price + deltaPrice })),
      { style: { ...target.style }, text: target.text },
    );
  }

  /** Move a drawing to the top of the z-order. */
  bringToFront(id) {
    const target = this.get(id);
    if (!target) throw new DrawingError(`no drawing with id ${id}`);
    return new DrawingStore([...this.drawings.filter((d) => d.id !== id), target]);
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
      case DrawingType.HORIZONTAL_RAY:
        return point.time >= drawing.points[0].time && near(drawing.points[0].price, point.price, tolerance.price);
      case DrawingType.PRICE_LABEL:
        return near(drawing.points[0].time, point.time, tolerance.time) && near(drawing.points[0].price, point.price, tolerance.price);
      case DrawingType.RAY:
      case DrawingType.EXTENDED_LINE:
      case DrawingType.TREND_LINE:
      case DrawingType.MEASURE:
      case DrawingType.ARROW: {
        const [a0, b0] = drawing.points;
        if (drawing.type === DrawingType.TREND_LINE || drawing.type === DrawingType.ARROW || drawing.type === DrawingType.MEASURE) {
          if (point.time < Math.min(a0.time, b0.time) - tolerance.time || point.time > Math.max(a0.time, b0.time) + tolerance.time) return false;
        }
        if (drawing.type === DrawingType.RAY) {
          const forward = b0.time >= a0.time;
          if (forward ? point.time < a0.time - tolerance.time : point.time > a0.time + tolerance.time) return false;
        }
        const [a, b] = drawing.points;
        const span = b.time - a.time;
        if (span === 0) return near(a.price, point.price, tolerance.price);
        const slope = (b.price - a.price) / span;
        const expected = a.price + slope * (point.time - a.time);
        return near(expected, point.price, tolerance.price);
      }
      case DrawingType.PARALLEL_CHANNEL: {
        const [a, b, c] = drawing.points;
        const span = b.time - a.time;
        const slope = span === 0 ? 0 : (b.price - a.price) / span;
        const base = a.price + slope * (point.time - a.time);
        const offset = c.price - (a.price + slope * (c.time - a.time));
        const lo = Math.min(base, base + offset) - tolerance.price;
        const hi = Math.max(base, base + offset) + tolerance.price;
        const inTime = point.time >= Math.min(a.time, b.time) && point.time <= Math.max(a.time, b.time);
        return inTime && point.price >= lo && point.price <= hi;
      }
      case DrawingType.TRIANGLE:
      case DrawingType.FIB_EXTENSION:
      case DrawingType.BRUSH:
      case DrawingType.ELLIPSE:
      case DrawingType.RECTANGLE:
      case DrawingType.FIBONACCI: {
        if (drawing.type !== DrawingType.RECTANGLE && drawing.type !== DrawingType.FIBONACCI) {
          const times = drawing.points.map((p) => p.time);
          const prices = drawing.points.map((p) => p.price);
          return point.time >= Math.min(...times) - tolerance.time && point.time <= Math.max(...times) + tolerance.time
            && point.price >= Math.min(...prices) - tolerance.price && point.price <= Math.max(...prices) + tolerance.price;
        }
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
    const seen = new Set();
    const drawings = doc.drawings.map((d) => {
      if (!d || typeof d !== 'object') throw new DrawingError('drawing must be an object');
      if (!(d.type in POINTS_REQUIRED)) throw new DrawingError(`unknown drawing type "${d.type}" in document`);
      if (!Array.isArray(d.points) || !pointCountOk(d.type, d.points.length)) {
        throw new DrawingError(`drawing ${d.id} has the wrong number of points`);
      }
      if (typeof d.id !== 'string' || d.id.length === 0) throw new DrawingError('every drawing needs a string id');
      if (seen.has(d.id)) throw new DrawingError(`duplicate drawing id ${d.id}`);
      seen.add(d.id);
      d.points.forEach(assertPoint);
      return Object.freeze({
        ...d,
        text: typeof d.text === 'string' ? d.text : '',
        locked: Boolean(d.locked),
        hidden: Boolean(d.hidden),
        groupId: d.groupId ?? null,
        style: { ...DEFAULT_STYLE, ...d.style },
      });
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

/**
 * Trend-based Fibonacci extension: the a→b leg projected from c.
 * Level price = c + (b − a) × ratio.
 */
export const FIB_EXTENSION_RATIOS = Object.freeze([0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618]);

export function fibonacciExtensionLevels(a, b, c) {
  return FIB_EXTENSION_RATIOS.map((ratio) => ({ ratio, price: c.price + (b.price - a.price) * ratio }));
}

/** The line parallel to a→b through c, as a pair of anchors at a's and b's times. */
export function parallelLine(a, b, c) {
  const span = b.time - a.time;
  const slope = span === 0 ? 0 : (b.price - a.price) / span;
  const offset = c.price - (a.price + slope * (c.time - a.time));
  return [{ time: a.time, price: a.price + offset }, { time: b.time, price: b.price + offset }];
}

/** Measure tool readout between two anchors. */
export function measure(a, b, { barMs = null } = {}) {
  const change = b.price - a.price;
  return {
    change,
    percent: a.price === 0 ? null : (change / a.price) * 100,
    durationMs: b.time - a.time,
    bars: barMs ? Math.round((b.time - a.time) / barMs) : null,
  };
}

/** Versioned JSON document for one symbol's drawings (export/import). */
export const DRAWINGS_EXPORT_KIND = 'radar-chart/drawings';

export function exportDrawings(symbol, store) {
  return JSON.stringify({ kind: DRAWINGS_EXPORT_KIND, version: 1, symbol, ...store.toJSON() }, null, 2);
}

/** DEF-W3-008: hard cap per symbol so an import cannot freeze the UI or the overlay. */
export const MAX_IMPORT_DRAWINGS = 5000;

/**
 * Parse an exported drawings document. Imported drawings get fresh ids when
 * they collide with existing ones, so an import never overwrites a drawing.
 */
export function importDrawings(text, existing = new DrawingStore(), { maxDrawings = MAX_IMPORT_DRAWINGS } = {}) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    throw new DrawingError(`drawings file is not valid JSON: ${error.message}`);
  }
  if (!doc || doc.kind !== DRAWINGS_EXPORT_KIND) throw new DrawingError('not a RADAR CHART drawings document');
  if (!Array.isArray(doc.drawings)) throw new DrawingError('drawing document has no drawings array');
  const before = existing.drawings.length;
  if (doc.drawings.length > maxDrawings || before + doc.drawings.length > maxDrawings) {
    throw new DrawingError(`too many drawings: ${doc.drawings.length} in the file + ${before} already on this symbol exceeds the limit of ${maxDrawings}`, 'TOO_MANY_DRAWINGS');
  }
  const incoming = DrawingStore.fromJSON({ version: doc.version, drawings: doc.drawings });
  // DEF-W3-008: one pass, one new store. The old loop re-created the immutable
  // store twice per drawing (O(n^2)); ids already taken get a fresh id, exactly
  // as create() would, and locked/hidden/group survive.
  const taken = new Set(existing.drawings.map((d) => d.id));
  const built = [];
  for (const d of incoming.drawings) {
    const id = taken.has(d.id) ? nextId() : d.id;
    taken.add(id);
    built.push(buildDrawing(d.type, d.points, { style: d.style, text: d.text, id, groupId: d.groupId ?? null, locked: d.locked, hidden: d.hidden }));
  }
  const store = new DrawingStore([...existing.drawings, ...built]);
  return { store, added: built.length, symbol: doc.symbol ?? null };
}

/**
 * Undo/redo history over immutable stores, keyed (e.g. by symbol). Because a
 * store is immutable, an entry is just the before/after pair.
 */
export class DrawingHistory {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  record(key, before, after, label = '') {
    if (before === after) return;
    this.undoStack.push({ key, before, after, label });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  /** @returns {{key, store, label}|null} the store to restore */
  undo() {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return { key: entry.key, store: entry.before, label: entry.label };
  }

  redo() {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return { key: entry.key, store: entry.after, label: entry.label };
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }
}
