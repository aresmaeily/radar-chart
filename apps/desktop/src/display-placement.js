'use strict';
/**
 * D10 multi-monitor placement for detached chart windows. Pure functions over
 * Electron-shaped display records ({ id, workArea:{x,y,width,height} }), so the
 * rules are unit-tested with fake displays; the window manager feeds them the
 * real `screen` (or an injected provider in integration tests).
 *
 * Rules:
 *  - a requested display that exists → the window goes there; saved bounds are
 *    kept when they already sit on that display, otherwise the same size is
 *    centred on it; the result is always clamped inside its work area;
 *  - a requested display that does not exist (monitor unplugged since it was
 *    saved, or removed at runtime) → primary display, size kept, centred,
 *    clamped, and the result says `fallback: 'display-missing'`;
 *  - no display requested → the display the bounds overlap most, else primary.
 */

const DETACHED_DEFAULT = Object.freeze({ width: 960, height: 640 });
const DETACHED_MIN = Object.freeze({ width: 480, height: 320 });

function isRect(r) {
  return Boolean(r) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k]));
}

function overlapArea(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function findDisplay(displays, id) {
  if (id === undefined || id === null) return null;
  return displays.find((d) => String(d.id) === String(id)) ?? null;
}

/** The display a rectangle overlaps most (null when it overlaps none). */
function displayForBounds(bounds, displays) {
  if (!isRect(bounds)) return null;
  let best = null;
  let bestArea = 0;
  for (const d of displays) {
    const a = overlapArea(bounds, d.workArea);
    if (a > bestArea) {
      best = d;
      bestArea = a;
    }
  }
  return best;
}

/**
 * Fit a rectangle inside a work area: size first (never below `min` unless
 * the work area itself is smaller, never above the work area), then position.
 */
function clampToWorkArea(bounds, workArea, min = DETACHED_MIN) {
  const width = Math.round(Math.min(workArea.width, Math.max(Math.min(min.width, workArea.width), bounds.width)));
  const height = Math.round(Math.min(workArea.height, Math.max(Math.min(min.height, workArea.height), bounds.height)));
  const x = Math.round(Math.min(Math.max(bounds.x, workArea.x), workArea.x + workArea.width - width));
  const y = Math.round(Math.min(Math.max(bounds.y, workArea.y), workArea.y + workArea.height - height));
  return { x, y, width, height };
}

function centredOn(size, workArea, min = DETACHED_MIN) {
  const w = Math.min(workArea.width, size.width);
  const h = Math.min(workArea.height, size.height);
  return clampToWorkArea({ x: workArea.x + (workArea.width - w) / 2, y: workArea.y + (workArea.height - h) / 2, width: w, height: h }, workArea, min);
}

/** Is the rectangle's centre inside the work area? */
function centreInside(bounds, workArea) {
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  return cx >= workArea.x && cx < workArea.x + workArea.width && cy >= workArea.y && cy < workArea.y + workArea.height;
}

/**
 * Where a detached window goes.
 * @param {{bounds?:object, displayId?:number|string}} requested
 * @param {{id:number, workArea:object}[]} displays displays present now
 * @param {{id:number, workArea:object}} primary
 * @returns {{bounds:object, displayId:number|string, fallback:null|'display-missing'|'no-display-requested'}}
 */
function placeDetached(requested = {}, displays, primary, { size = DETACHED_DEFAULT, min = DETACHED_MIN } = {}) {
  if (!primary || !isRect(primary.workArea)) throw new Error('placeDetached needs a primary display');
  const list = Array.isArray(displays) && displays.length ? displays : [primary];
  const bounds = isRect(requested.bounds) ? requested.bounds : null;
  const wantedSize = bounds ? { width: bounds.width, height: bounds.height } : size;
  const hasRequest = requested.displayId !== undefined && requested.displayId !== null;

  if (hasRequest) {
    const target = findDisplay(list, requested.displayId);
    if (!target) {
      return { bounds: centredOn(wantedSize, primary.workArea, min), displayId: primary.id, fallback: 'display-missing' };
    }
    if (bounds && centreInside(bounds, target.workArea)) {
      return { bounds: clampToWorkArea(bounds, target.workArea, min), displayId: target.id, fallback: null };
    }
    return { bounds: centredOn(wantedSize, target.workArea, min), displayId: target.id, fallback: null };
  }
  const onto = (bounds && displayForBounds(bounds, list)) || null;
  if (onto) return { bounds: clampToWorkArea(bounds, onto.workArea, min), displayId: onto.id, fallback: null };
  return { bounds: centredOn(wantedSize, primary.workArea, min), displayId: primary.id, fallback: bounds ? 'display-missing' : 'no-display-requested' };
}

/**
 * After `display-removed`: windows whose display is gone move to primary with
 * their size kept and clamped. Returns one move per affected window.
 * @param {{key:string, bounds:object, displayId:number|string}[]} windows
 */
function relocateAfterDisplayChange(windows, displays, primary, opts) {
  const moves = [];
  for (const w of windows) {
    if (findDisplay(displays, w.displayId)) continue;
    const placed = placeDetached({ bounds: w.bounds, displayId: w.displayId }, displays, primary, opts);
    moves.push({ key: w.key, from: { bounds: w.bounds, displayId: w.displayId }, to: placed });
  }
  return moves;
}

module.exports = {
  DETACHED_DEFAULT,
  DETACHED_MIN,
  overlapArea,
  findDisplay,
  displayForBounds,
  clampToWorkArea,
  centredOn,
  placeDetached,
  relocateAfterDisplayChange,
};
