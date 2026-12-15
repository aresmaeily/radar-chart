/**
 * Drawing overlay: a canvas laid over one chart that paints, hit-tests and
 * edits drawings stored in data space ({time, price}).
 *
 * Geometry is never stored in pixels. Every paint projects anchors through the
 * chart's current time/price scales (ChartView.timeToX / priceToY), so a
 * drawing stays on the same market coordinates through zoom, pan, resize and a
 * timeframe change. The overlay owns no drawings: it reads the store for its
 * chart's symbol through `getStore()` and hands every change back through
 * `commit()` (which records undo history and persists). During a drag it keeps
 * a preview store and commits once, on release, so one gesture is one undo step.
 *
 * Interaction model (TradingView-like):
 *   - a tool needing N anchors takes N clicks; a preview follows the pointer;
 *   - brush is press-drag-release;
 *   - text opens an in-page editor (no window.prompt);
 *   - with the cursor tool, press on a drawing selects it; dragging its body
 *     moves it (and its group), dragging a handle moves that anchor;
 *     Shift+click adds to the selection; locked drawings select but never move.
 */

import {
  DrawingType,
  pointsRequired,
  fibonacciLevels,
  fibonacciExtensionLevels,
  parallelLine,
  measure,
  DrawingError,
} from '../../../packages/chart-core/src/drawings.js';
import { formatNumber, formatPercent, digitsFor } from './persian.js';

export const TOOLS = Object.freeze([
  { id: 'cursor', fa: 'نشانگر', en: 'Cursor', icon: '➚', group: 'cursor' },
  { id: DrawingType.TREND_LINE, fa: 'خط روند', en: 'Trend line', icon: '╱', group: 'lines', shortcut: 'Alt+T' },
  { id: DrawingType.RAY, fa: 'پرتو', en: 'Ray', icon: '↗', group: 'lines' },
  { id: DrawingType.EXTENDED_LINE, fa: 'خط ممتد', en: 'Extended line', icon: '⤢', group: 'lines' },
  { id: DrawingType.HORIZONTAL_LINE, fa: 'خط افقی', en: 'Horizontal line', icon: '─', group: 'lines', shortcut: 'Alt+H' },
  { id: DrawingType.HORIZONTAL_RAY, fa: 'پرتو افقی', en: 'Horizontal ray', icon: '⟶', group: 'lines', shortcut: 'Alt+J' },
  { id: DrawingType.VERTICAL_LINE, fa: 'خط عمودی', en: 'Vertical line', icon: '│', group: 'lines', shortcut: 'Alt+V' },
  { id: DrawingType.PARALLEL_CHANNEL, fa: 'کانال موازی', en: 'Parallel channel', icon: '▱', group: 'channels' },
  { id: DrawingType.FIBONACCI, fa: 'اصلاحی فیبوناچی', en: 'Fib retracement', icon: 'ℱ', group: 'fib', shortcut: 'Alt+F' },
  { id: DrawingType.FIB_EXTENSION, fa: 'گسترش فیبوناچی', en: 'Fib extension', icon: '𝔉', group: 'fib' },
  { id: DrawingType.RECTANGLE, fa: 'مستطیل', en: 'Rectangle', icon: '▭', group: 'shapes', shortcut: 'Alt+Shift+R' },
  { id: DrawingType.ELLIPSE, fa: 'بیضی', en: 'Ellipse', icon: '◯', group: 'shapes' },
  { id: DrawingType.TRIANGLE, fa: 'مثلث', en: 'Triangle', icon: '△', group: 'shapes' },
  { id: DrawingType.ARROW, fa: 'پیکان', en: 'Arrow', icon: '➜', group: 'shapes' },
  { id: DrawingType.BRUSH, fa: 'قلم آزاد', en: 'Brush', icon: '✎', group: 'shapes' },
  { id: DrawingType.TEXT, fa: 'متن', en: 'Text', icon: 'T', group: 'annotations' },
  { id: DrawingType.PRICE_LABEL, fa: 'برچسب قیمت', en: 'Price label', icon: '⌖', group: 'annotations' },
  { id: DrawingType.MEASURE, fa: 'اندازه‌گیری', en: 'Measure', icon: '⇲', group: 'measure' },
]);

export const TOOL_BY_SHORTCUT = Object.freeze({
  'alt+t': DrawingType.TREND_LINE,
  'alt+h': DrawingType.HORIZONTAL_LINE,
  'alt+j': DrawingType.HORIZONTAL_RAY,
  'alt+v': DrawingType.VERTICAL_LINE,
  'alt+f': DrawingType.FIBONACCI,
  'alt+shift+r': DrawingType.RECTANGLE,
});

const HIT_TOLERANCE = 6;
const HANDLE_RADIUS = 5;
const MAGNET_PX = 24;

/* ----------------------------------------------------------- pure geometry */

export function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Extend segment a→b to the box; mode 'ray' extends past b, 'line' both ways. */
export function extendSegment(a, b, width, height, mode) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return [a, b];
  const big = Math.max(width, height) * 4 / Math.hypot(dx, dy);
  const far = { x: b.x + dx * big, y: b.y + dy * big };
  if (mode === 'ray') return [a, far];
  return [{ x: a.x - dx * big, y: a.y - dy * big }, far];
}

function pointInTriangle(p, a, b, c) {
  const s = (p1, p2, p3) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = s(p, a, b);
  const d2 = s(p, b, c);
  const d3 = s(p, c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/**
 * Pixel-space hit test of one projected drawing.
 * @param {object} g projected geometry {type, px:[{x,y}], width, height, textBox}
 */
export function hitGeometry(g, p, tol = HIT_TOLERANCE) {
  const pts = g.px;
  if (pts.some((q) => q.x === null || q.y === null || !Number.isFinite(q.x) || !Number.isFinite(q.y))) {
    // A horizontal line only needs y; a vertical line only needs x.
    if (g.type === DrawingType.HORIZONTAL_LINE && Number.isFinite(pts[0].y)) return Math.abs(p.y - pts[0].y) <= tol;
    if (g.type === DrawingType.VERTICAL_LINE && Number.isFinite(pts[0].x)) return Math.abs(p.x - pts[0].x) <= tol;
    return false;
  }
  const [a, b, c] = pts;
  switch (g.type) {
    case DrawingType.HORIZONTAL_LINE:
      return Math.abs(p.y - a.y) <= tol;
    case DrawingType.HORIZONTAL_RAY:
      return p.x >= a.x - tol && Math.abs(p.y - a.y) <= tol;
    case DrawingType.VERTICAL_LINE:
      return Math.abs(p.x - a.x) <= tol;
    case DrawingType.TREND_LINE:
    case DrawingType.ARROW:
      return distToSegment(p, a, b) <= tol;
    case DrawingType.RAY: {
      const [s, e] = extendSegment(a, b, g.width, g.height, 'ray');
      return distToSegment(p, s, e) <= tol;
    }
    case DrawingType.EXTENDED_LINE: {
      const [s, e] = extendSegment(a, b, g.width, g.height, 'line');
      return distToSegment(p, s, e) <= tol;
    }
    case DrawingType.PARALLEL_CHANNEL: {
      const [p0, p1] = g.parallel;
      if (distToSegment(p, a, b) <= tol || distToSegment(p, p0, p1) <= tol) return true;
      return pointInTriangle(p, a, b, p1) || pointInTriangle(p, a, p1, p0);
    }
    case DrawingType.RECTANGLE:
    case DrawingType.MEASURE:
    case DrawingType.FIBONACCI: {
      const x0 = Math.min(a.x, b.x) - tol;
      const x1 = Math.max(a.x, b.x) + tol;
      const y0 = Math.min(a.y, b.y) - tol;
      const y1 = Math.max(a.y, b.y) + tol;
      return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    }
    case DrawingType.FIB_EXTENSION: {
      if (distToSegment(p, a, b) <= tol || distToSegment(p, b, c) <= tol) return true;
      const x0 = Math.min(c.x, b.x);
      const x1 = Math.max(c.x, b.x) + 120;
      return p.x >= x0 && p.x <= x1 && (g.levels ?? []).some((y) => Math.abs(p.y - y) <= tol);
    }
    case DrawingType.ELLIPSE: {
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const rx = Math.max(1, Math.abs(b.x - a.x) / 2) + tol;
      const ry = Math.max(1, Math.abs(b.y - a.y) / 2) + tol;
      return ((p.x - cx) ** 2) / rx ** 2 + ((p.y - cy) ** 2) / ry ** 2 <= 1;
    }
    case DrawingType.TRIANGLE:
      return pointInTriangle(p, a, b, c) || distToSegment(p, a, b) <= tol || distToSegment(p, b, c) <= tol || distToSegment(p, c, a) <= tol;
    case DrawingType.BRUSH:
      for (let i = 1; i < pts.length; i += 1) if (distToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
      return false;
    case DrawingType.TEXT:
    case DrawingType.PRICE_LABEL: {
      const box = g.textBox ?? { x: a.x, y: a.y - 16, w: 60, h: 20 };
      return p.x >= box.x - tol && p.x <= box.x + box.w + tol && p.y >= box.y - tol && p.y <= box.y + box.h + tol;
    }
    default:
      return false;
  }
}

/* ----------------------------------------------------------------- overlay */

export class DrawingOverlay {
  /**
   * @param {object} o
   * @param {Document} o.doc
   * @param {HTMLElement} o.slot chart slot element (positioned)
   * @param {() => import('./chart-view.js').ChartView} o.getView
   * @param {() => object} o.getStore DrawingStore for this chart's symbol
   * @param {(store, label) => void} o.commit hand a new store back (records undo)
   * @param {() => string} o.getTool active tool id
   * @param {(tool) => void} o.setTool
   * @param {() => object} o.getPrefs {magnet, digits, locale}
   * @param {(ids) => void} o.onSelectionChange
   * @param {(msg) => void} o.toast
   */
  constructor({ doc, slot, getView, getStore, commit, getTool, setTool, getPrefs, onSelectionChange = () => {}, toast = () => {}, isReadOnly = () => false }) {
    this.doc = doc;
    this.slot = slot;
    this.getView = getView;
    this.getStore = getStore;
    this.commit = commit;
    this.getTool = getTool;
    this.setTool = setTool;
    this.getPrefs = getPrefs;
    this.onSelectionChange = onSelectionChange;
    this.toast = toast;
    this.isReadOnly = isReadOnly;
    this.pending = [];
    this.hover = null;
    this.selection = [];
    this.drag = null;
    this.preview = null;
    this.editor = null;
    this.frame = null;
    this.replayPickX = null;
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'drawing-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    slot.appendChild(this.canvas);
    this.ctx = typeof this.canvas.getContext === 'function' ? this.canvas.getContext('2d') : null;
  }

  /* --------------------------------------------------------- projections */

  size() {
    const view = this.getView();
    const pane = view?.chart?.paneSize?.();
    const width = pane?.width ?? view?.chart?.timeScale?.().width?.() ?? this.slot.clientWidth ?? 0;
    const height = pane?.height ?? Math.max(0, (this.slot.clientHeight ?? 0) - 28);
    return { width, height };
  }

  project(point) {
    const view = this.getView();
    if (!view) return { x: null, y: null };
    return { x: view.timeToX(point.time), y: view.priceToY(point.price) };
  }

  toData(p) {
    const view = this.getView();
    return { time: view.xToTime(p.x), price: view.yToPrice(p.y) };
  }

  /** Snap a pixel point to the nearest bar's O/H/L/C when the magnet is on. */
  snap(p) {
    const view = this.getView();
    const data = this.toData(p);
    if (data.time === null || data.price === null) return null;
    if (!this.getPrefs().magnet || view.renderedBars.length === 0) return data;
    const idx = view.nearestBarIndex(data.time);
    const bar = view.renderedBars[idx];
    if (!bar) return data;
    let best = data.price;
    let bestDist = Infinity;
    for (const price of [bar.open, bar.high, bar.low, bar.close]) {
      const d = Math.abs(view.priceToY(price) - p.y);
      if (d < bestDist) {
        bestDist = d;
        best = price;
      }
    }
    return bestDist <= MAGNET_PX ? { time: bar.time, price: best } : { time: bar.time, price: data.price };
  }

  geometry(d) {
    const { width, height } = this.size();
    const px = d.points.map((pt) => this.project(pt));
    const g = { id: d.id, type: d.type, px, width, height };
    if (d.type === DrawingType.PARALLEL_CHANNEL && d.points.length === 3) g.parallel = parallelLine(d.points[0], d.points[1], d.points[2]).map((pt) => this.project(pt));
    if (d.type === DrawingType.FIB_EXTENSION && d.points.length === 3) {
      g.levels = fibonacciExtensionLevels(d.points[0], d.points[1], d.points[2]).map((l) => this.getView().priceToY(l.price));
    }
    if ((d.type === DrawingType.TEXT || d.type === DrawingType.PRICE_LABEL) && px[0].x !== null) {
      const label = d.type === DrawingType.TEXT ? (d.text || '…') : this.priceText(d.points[0].price);
      const w = Math.max(24, this.measureText(label, d.style?.fontSize ?? 13) + 12);
      g.textBox = d.type === DrawingType.TEXT ? { x: px[0].x, y: px[0].y - 20, w, h: 22 } : { x: px[0].x + 8, y: px[0].y - 22, w, h: 20 };
    }
    return g;
  }

  measureText(text, size) {
    if (!this.ctx) return String(text).length * size * 0.6;
    this.ctx.font = `${size}px Vazirmatn, Tahoma, sans-serif`;
    return this.ctx.measureText(String(text)).width;
  }

  priceText(price) {
    return formatNumber(price, { digits: this.getPrefs().digits });
  }

  visibleDrawings(store = this.currentStore()) {
    return store.list().filter((d) => !d.hidden);
  }

  currentStore() {
    return this.preview ?? this.getStore();
  }

  /** Topmost visible drawing under a pixel point. */
  hitTest(p) {
    const list = this.visibleDrawings();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (hitGeometry(this.geometry(list[i]), p)) return list[i];
    }
    return null;
  }

  handleAt(p) {
    for (const id of this.selection) {
      const d = this.currentStore().get(id);
      if (!d || d.hidden || d.locked) continue;
      const g = this.geometry(d);
      for (let i = 0; i < g.px.length; i += 1) {
        if (d.type === DrawingType.BRUSH) break;
        const q = g.px[i];
        if (q.x !== null && q.y !== null && Math.hypot(q.x - p.x, q.y - p.y) <= HANDLE_RADIUS + 3) return { id, index: i };
      }
    }
    return null;
  }

  /* ---------------------------------------------------------- interaction */

  select(ids, { additive = false } = {}) {
    const store = this.getStore();
    const expanded = new Set(additive ? this.selection : []);
    for (const id of ids) for (const m of store.members(id)) expanded.add(m);
    this.selection = [...expanded];
    this.onSelectionChange(this.selection);
    this.schedulePaint();
  }

  clearSelection() {
    if (this.selection.length === 0) return;
    this.selection = [];
    this.onSelectionChange(this.selection);
    this.schedulePaint();
  }

  cancel() {
    const had = this.pending.length > 0 || this.drag || this.editor;
    this.pending = [];
    this.drag = null;
    this.preview = null;
    this.closeEditor(false);
    this.hover = null;
    this.schedulePaint();
    return had;
  }

  /** Pointer pressed. Returns true when the overlay owns the gesture. */
  pointerDown(p, { shift = false } = {}) {
    if (this.isReadOnly()) return false;
    const tool = this.getTool();
    if (tool === DrawingType.BRUSH) {
      const start = this.toData(p);
      if (start.time === null || start.price === null) return true;
      this.drag = { kind: 'brush', points: [start], last: p };
      return true;
    }
    if (tool !== 'cursor') {
      // Clicks build the drawing; a press-drag-release builds the first two
      // anchors in one gesture (TradingView behaviour). Never let the chart pan.
      if (tool !== DrawingType.TEXT) this.drag = { kind: 'create', down: p, moved: false };
      return true;
    }
    const handle = this.handleAt(p);
    if (handle) {
      this.drag = { kind: 'handle', ...handle, start: this.getStore(), moved: false };
      return true;
    }
    const hit = this.hitTest(p);
    if (!hit) {
      if (!shift) this.clearSelection();
      return false; // let the chart pan
    }
    this.select([hit.id], { additive: shift });
    if (hit.locked) {
      this.toast(this.getPrefs().locale === 'fa' ? 'این ترسیم قفل است' : 'This drawing is locked');
      return true;
    }
    const origin = this.toData(p);
    this.drag = { kind: 'move', ids: this.getStore().members(hit.id), origin, start: this.getStore(), moved: false };
    return true;
  }

  pointerMove(p) {
    this.hover = p;
    if (this.drag?.kind === 'create') {
      if (Math.hypot(p.x - this.drag.down.x, p.y - this.drag.down.y) > 4) this.drag.moved = true;
      this.schedulePaint();
      return true;
    }
    if (this.drag?.kind === 'brush') {
      if (Math.hypot(p.x - this.drag.last.x, p.y - this.drag.last.y) >= 3) {
        const d = this.toData(p);
        if (d.time !== null && d.price !== null && this.drag.points.length < 5000) {
          this.drag.points.push(d);
          this.drag.last = p;
        }
      }
      this.schedulePaint();
      return true;
    }
    if (this.drag?.kind === 'handle') {
      const target = this.snap(p);
      if (!target) return true;
      try {
        this.preview = this.drag.start.movePoint(this.drag.id, this.drag.index, target);
        this.drag.moved = true;
      } catch (error) {
        if (!(error instanceof DrawingError)) throw error;
      }
      this.schedulePaint();
      return true;
    }
    if (this.drag?.kind === 'move') {
      const now = this.toData(p);
      if (now.time === null || now.price === null) return true;
      const dt = now.time - this.drag.origin.time;
      const dp = now.price - this.drag.origin.price;
      try {
        this.preview = this.drag.start.translateMany(this.drag.ids, dt, dp);
        this.drag.moved = true;
      } catch (error) {
        if (!(error instanceof DrawingError)) throw error;
      }
      this.schedulePaint();
      return true;
    }
    this.schedulePaint();
    return false;
  }

  pointerUp(p = this.hover) {
    const drag = this.drag;
    this.drag = null;
    if (!drag) return false;
    if (drag.kind === 'create') {
      if (!drag.moved) return true; // a plain click: the click handler adds the anchor
      this.swallowClick();
      const tool = this.getTool();
      if (this.pending.length === 0) {
        const first = this.snap(drag.down);
        if (!first) return true;
        this.pending.push(first);
      }
      const end = p ? this.snap(p) : null;
      if (end) this.addAnchor(tool, end);
      this.schedulePaint();
      return true;
    }
    if (drag.kind === 'brush') {
      if (drag.points.length >= 2) {
        const next = this.getStore().create(DrawingType.BRUSH, drag.points);
        this.commit(next, 'brush');
        this.select([next.lastId()]);
      }
      this.schedulePaint();
      return true;
    }
    if (drag.moved && this.preview) {
      const next = this.preview;
      this.preview = null;
      this.commit(next, drag.kind === 'handle' ? 'edit-point' : 'move');
      this.swallowClick();
    }
    this.preview = null;
    this.schedulePaint();
    return true;
  }

  /** A click (no drag) on the chart: adds an anchor when a tool is active. */
  click(p) {
    if (this.justDragged) {
      this.justDragged = false;
      return { consumed: true };
    }
    const tool = this.getTool();
    if (tool === 'cursor' || tool === DrawingType.BRUSH) return { consumed: false };
    const point = this.snap(p);
    if (!point) return { consumed: true, refused: 'outside' };
    if (tool === DrawingType.TEXT) {
      this.openEditor(point, p);
      return { consumed: true, editing: true };
    }
    return this.addAnchor(tool, point);
  }

  /**
   * The browser fires `click` right after the `pointerup` of a drag, in the
   * same task. Swallow exactly that click, and forget the flag afterwards so a
   * drag that produced no click (pointer released elsewhere) cannot eat the
   * user's next real click.
   */
  swallowClick() {
    this.justDragged = true;
    setTimeout(() => {
      this.justDragged = false;
    }, 0);
  }

  /** Add one anchor for `tool`; creates the drawing once enough anchors exist. */
  addAnchor(tool, point) {
    this.pending.push(point);
    const need = pointsRequired(tool);
    if (this.pending.length < need) {
      this.schedulePaint();
      return { consumed: true, waiting: need - this.pending.length };
    }
    const points = this.pending.slice(0, need);
    this.pending = [];
    const next = this.getStore().create(tool, points);
    this.commit(next, tool);
    this.setTool('cursor');
    this.select([next.lastId()]);
    return { consumed: true, created: next.lastId() };
  }

  /* ------------------------------------------------------- text editing */

  openEditor(point, pixel, existing = null) {
    this.closeEditor(false);
    const input = this.doc.createElement('input');
    input.type = 'text';
    input.className = 'text-editor';
    input.setAttribute('aria-label', this.getPrefs().locale === 'fa' ? 'متن یادداشت' : 'Annotation text');
    input.value = existing?.text ?? '';
    if (input.style) {
      input.style.left = `${Math.round(pixel.x)}px`;
      input.style.top = `${Math.round(pixel.y - 14)}px`;
    }
    this.slot.appendChild(input);
    this.editor = { input, point, existing };
    const onKey = (event) => {
      event.stopPropagation?.();
      if (event.key === 'Enter') {
        event.preventDefault?.();
        this.closeEditor(true);
      } else if (event.key === 'Escape') {
        event.preventDefault?.();
        this.closeEditor(false);
      }
    };
    input.addEventListener('keydown', onKey);
    input.addEventListener('blur', () => this.closeEditor(true));
    input.focus?.();
    return input;
  }

  /** Commit or discard the open editor. */
  closeEditor(commit) {
    const editor = this.editor;
    if (!editor) return null;
    this.editor = null;
    const text = String(editor.input.value ?? '').trim();
    editor.input.parentNode?.removeChild(editor.input);
    if (!commit || !text) {
      if (commit && !text) this.setTool('cursor');
      return null;
    }
    let next;
    if (editor.existing) {
      next = this.getStore().setText(editor.existing.id, text);
      this.commit(next, 'edit-text');
      this.select([editor.existing.id]);
      return editor.existing.id;
    }
    next = this.getStore().create(DrawingType.TEXT, [editor.point], { text });
    this.commit(next, 'text');
    this.setTool('cursor');
    this.select([next.lastId()]);
    return next.lastId();
  }

  /** Edit the text of a selected text drawing in place (double click or context bar). */
  editText(id) {
    const d = this.getStore().get(id);
    if (!d || d.type !== DrawingType.TEXT || d.locked) return null;
    const p = this.project(d.points[0]);
    return this.openEditor(d.points[0], p, d);
  }

  /* ------------------------------------------------------------- painting */

  schedulePaint() {
    if (!this.ctx || this.destroyed) return;
    if (this.frame !== null) return;
    const raf = globalThis.requestAnimationFrame ?? ((fn) => setTimeout(fn, 16));
    this.frame = raf(() => {
      this.frame = null;
      this.paint();
    });
  }

  paint() {
    const ctx = this.ctx;
    // A frame scheduled just before the chart was removed (layout shrink) must
    // not touch the destroyed chart: its paneSize() throws "Value is undefined".
    if (!ctx || this.destroyed) return;
    const view = this.getView();
    const w = this.slot.clientWidth;
    const h = this.slot.clientHeight;
    const dpr = globalThis.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!view || view.renderedBars.length === 0) return;
    const { width, height } = this.size();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    this.paintPaneSeparators(ctx, view, width, height);
    const store = this.currentStore();
    for (const d of this.visibleDrawings(store)) this.paintDrawing(ctx, d, this.selection.includes(d.id));
    this.paintPending(ctx);
    if (Number.isFinite(this.replayPickX)) {
      ctx.save();
      ctx.strokeStyle = '#2962ff';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      this.line(ctx, { x: this.replayPickX, y: 0 }, { x: this.replayPickX, y: height });
      ctx.restore();
    }
    if (this.drag?.kind === 'brush') this.paintPolyline(ctx, this.drag.points.map((pt) => this.project(pt)), { color: '#2962ff', width: 2, dash: 'solid' });
    ctx.restore();
  }

  paintPaneSeparators(ctx, view, width, height) {
    const dark = view.theme !== 'light';
    ctx.strokeStyle = dark ? '#2a2e39' : '#d1d4dc';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    for (const pane of view.panes ?? []) {
      const y = Math.round(pane.band.top * height) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.fillStyle = dark ? '#787b86' : '#6a6d78';
      ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(pane.title, 6, y + 13);
    }
  }

  applyStroke(ctx, style, selected) {
    ctx.strokeStyle = style.color;
    ctx.fillStyle = style.color;
    ctx.lineWidth = (style.width ?? 1.5) + (selected ? 0.5 : 0);
    ctx.setLineDash(style.dash === 'dashed' ? [6, 4] : style.dash === 'dotted' ? [2, 3] : []);
  }

  line(ctx, a, b) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  fillAlpha(ctx, style, fn) {
    ctx.save();
    ctx.globalAlpha = style.fillOpacity ?? 0.12;
    fn();
    ctx.restore();
  }

  paintPolyline(ctx, pts, style) {
    if (pts.length < 2) return;
    this.applyStroke(ctx, style, false);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }

  paintDrawing(ctx, d, selected) {
    const g = this.geometry(d);
    const style = d.style;
    const px = g.px;
    const { width, height } = this.size();
    this.applyStroke(ctx, style, selected);
    const [a, b, c] = px;
    const ok = (q) => q && Number.isFinite(q.x) && Number.isFinite(q.y);
    switch (d.type) {
      case DrawingType.HORIZONTAL_LINE:
        if (Number.isFinite(a.y)) this.line(ctx, { x: 0, y: a.y }, { x: width, y: a.y });
        break;
      case DrawingType.HORIZONTAL_RAY:
        if (ok(a)) this.line(ctx, a, { x: width, y: a.y });
        break;
      case DrawingType.VERTICAL_LINE:
        if (Number.isFinite(a.x)) this.line(ctx, { x: a.x, y: 0 }, { x: a.x, y: height });
        break;
      case DrawingType.TREND_LINE:
        if (ok(a) && ok(b)) this.line(ctx, a, b);
        break;
      case DrawingType.RAY:
      case DrawingType.EXTENDED_LINE:
        if (ok(a) && ok(b)) {
          const [s, e] = extendSegment(a, b, width, height, d.type === DrawingType.RAY ? 'ray' : 'line');
          this.line(ctx, s, e);
        }
        break;
      case DrawingType.ARROW:
        if (ok(a) && ok(b)) {
          this.line(ctx, a, b);
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.x - 12 * Math.cos(ang - 0.45), b.y - 12 * Math.sin(ang - 0.45));
          ctx.lineTo(b.x - 12 * Math.cos(ang + 0.45), b.y - 12 * Math.sin(ang + 0.45));
          ctx.closePath();
          ctx.fill();
        }
        break;
      case DrawingType.PARALLEL_CHANNEL:
        if (ok(a) && ok(b) && g.parallel && ok(g.parallel[0])) {
          const [p0, p1] = g.parallel;
          this.line(ctx, a, b);
          this.line(ctx, p0, p1);
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.globalAlpha = 0.6;
          this.line(ctx, { x: (a.x + p0.x) / 2, y: (a.y + p0.y) / 2 }, { x: (b.x + p1.x) / 2, y: (b.y + p1.y) / 2 });
          ctx.restore();
          this.fillAlpha(ctx, style, () => {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.lineTo(p0.x, p0.y);
            ctx.closePath();
            ctx.fill();
          });
        }
        break;
      case DrawingType.RECTANGLE:
        if (ok(a) && ok(b)) {
          this.fillAlpha(ctx, style, () => ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)));
          ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        }
        break;
      case DrawingType.ELLIPSE:
        if (ok(a) && ok(b)) {
          ctx.beginPath();
          ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(1, Math.abs(b.x - a.x) / 2), Math.max(1, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2);
          this.fillAlpha(ctx, style, () => ctx.fill());
          ctx.stroke();
        }
        break;
      case DrawingType.TRIANGLE:
        if (ok(a) && ok(b) && ok(c)) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.closePath();
          this.fillAlpha(ctx, style, () => ctx.fill());
          ctx.stroke();
        }
        break;
      case DrawingType.FIBONACCI:
        if (ok(a) && ok(b)) this.paintFib(ctx, d, fibonacciLevels(d.points[0], d.points[1]), Math.min(a.x, b.x), Math.max(a.x, b.x), style);
        break;
      case DrawingType.FIB_EXTENSION:
        if (ok(a) && ok(b) && ok(c)) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          this.line(ctx, a, b);
          this.line(ctx, b, c);
          ctx.restore();
          this.paintFib(ctx, d, fibonacciExtensionLevels(d.points[0], d.points[1], d.points[2]), Math.min(b.x, c.x), Math.max(b.x, c.x) + 120, style);
        }
        break;
      case DrawingType.BRUSH:
        this.paintPolyline(ctx, px.filter(ok), { ...style, width: Math.max(2, style.width) });
        break;
      case DrawingType.TEXT:
        if (ok(a)) {
          ctx.font = `${style.fontSize ?? 13}px Vazirmatn, Tahoma, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.direction = 'rtl';
          if (selected && g.textBox) {
            ctx.save();
            ctx.globalAlpha = 0.18;
            ctx.fillRect(g.textBox.x, g.textBox.y, g.textBox.w, g.textBox.h);
            ctx.restore();
          }
          ctx.direction = 'inherit';
          ctx.fillText(d.text || '…', a.x + 6, a.y - 4);
        }
        break;
      case DrawingType.PRICE_LABEL:
        if (ok(a) && g.textBox) {
          const box = g.textBox;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(box.x, box.y + box.h);
          ctx.stroke();
          ctx.fillRect(box.x, box.y, box.w, box.h);
          ctx.fillStyle = '#ffffff';
          ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(this.priceText(d.points[0].price), box.x + 6, box.y + 14);
        }
        break;
      case DrawingType.MEASURE:
        if (ok(a) && ok(b)) this.paintMeasure(ctx, d, a, b);
        break;
      default:
        break;
    }
    if (selected) this.paintHandles(ctx, d, px);
  }

  paintFib(ctx, d, levels, x0, x1, style) {
    const view = this.getView();
    const digits = this.getPrefs().digits;
    ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
    ctx.textAlign = 'left';
    for (const level of levels) {
      const y = view.priceToY(level.price);
      if (!Number.isFinite(y)) continue;
      this.applyStroke(ctx, style, false);
      this.line(ctx, { x: x0, y }, { x: x1, y });
      ctx.fillText(`${digitsFor(level.ratio, digits)} (${this.priceText(level.price)})`, x0 + 4, y - 3);
    }
    const ys = levels.map((l) => view.priceToY(l.price)).filter(Number.isFinite);
    if (ys.length > 1) this.fillAlpha(ctx, { fillOpacity: (style.fillOpacity ?? 0.12) * 0.6 }, () => ctx.fillRect(x0, Math.min(...ys), x1 - x0, Math.max(...ys) - Math.min(...ys)));
  }

  paintMeasure(ctx, d, a, b) {
    const view = this.getView();
    const m = measure(d.points[0], d.points[1], { barMs: view.barStep() });
    const up = m.change >= 0;
    const color = up ? '#2962ff' : '#f23645';
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = color;
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.setLineDash([]);
    this.line(ctx, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y });
    this.line(ctx, { x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 });
    const digits = this.getPrefs().digits;
    const label = `${formatNumber(m.change, { digits })} (${formatPercent(m.percent, { digits })}) · ${digitsFor(m.bars ?? 0, digits)} ${this.getPrefs().locale === 'fa' ? 'کندل' : 'bars'}`;
    ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
    const w = this.measureText(label, 12) + 12;
    const x = (a.x + b.x) / 2 - w / 2;
    const y = Math.min(a.y, b.y) - 26;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, 20);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 6, y + 14);
  }

  paintHandles(ctx, d, px) {
    if (d.type === DrawingType.BRUSH) return;
    ctx.setLineDash([]);
    for (const q of px) {
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      ctx.beginPath();
      ctx.arc(q.x, q.y, HANDLE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = d.locked ? '#787b86' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = d.style.color;
      ctx.stroke();
    }
  }

  paintPending(ctx) {
    const tool = this.getTool();
    if (tool === 'cursor' || !this.hover) return;
    const cursor = this.snap(this.hover);
    if (!cursor) return;
    const points = [...this.pending, cursor];
    const need = tool === DrawingType.TEXT || tool === DrawingType.BRUSH ? 1 : pointsRequired(tool);
    const shown = points.slice(0, need);
    while (shown.length < need) shown.push(cursor);
    const fake = { id: '__preview', type: tool, points: shown, style: { color: '#2962ff', width: 1.5, dash: 'solid', fillOpacity: 0.1 }, text: '' };
    if (tool === DrawingType.TEXT || tool === DrawingType.BRUSH) {
      const q = this.project(cursor);
      ctx.fillStyle = '#2962ff';
      ctx.beginPath();
      ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.save();
    ctx.globalAlpha = 0.85;
    this.paintDrawing(ctx, fake, true);
    ctx.restore();
  }

  destroy() {
    this.destroyed = true;
    if (this.frame !== null) {
      (globalThis.cancelAnimationFrame ?? clearTimeout)(this.frame);
      this.frame = null;
    }
    this.closeEditor(false);
    this.canvas.parentNode?.removeChild(this.canvas);
  }
}
