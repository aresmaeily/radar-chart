'use strict';
/**
 * Window bounds persistence with multi-monitor safety. The saved rectangle is
 * restored only when enough of it is visible on a display that exists now;
 * otherwise the window is centred on the primary display (a monitor that was
 * unplugged never strands the window off-screen).
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT = Object.freeze({ width: 1440, height: 900 });
const MIN = Object.freeze({ width: 1024, height: 680 });
const MIN_VISIBLE = Object.freeze({ width: 160, height: 120 });

function intersect(a, b) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.width, b.x + b.width) - x;
  const h = Math.min(a.y + a.height, b.y + b.height) - y;
  return w > 0 && h > 0 ? { width: w, height: h } : { width: 0, height: 0 };
}

function isFiniteRect(r) {
  return r && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(r[k]));
}

/** Parse and sanity-check a stored state; null when unusable. */
function parseState(raw) {
  let s;
  try {
    s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!s || s.version !== 1 || !isFiniteRect(s.bounds)) return null;
  const b = s.bounds;
  if (b.width < MIN.width / 2 || b.height < MIN.height / 2 || b.width > 20000 || b.height > 20000) return null;
  return { version: 1, bounds: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }, maximized: s.maximized === true, fullscreen: s.fullscreen === true };
}

/**
 * Bounds for a new window given saved state and the displays present now.
 * @param {object|null} saved parsed state
 * @param {{workArea:{x,y,width,height}}[]} displays
 * @param {{workArea:{x,y,width,height}}} primary
 */
function restoreBounds(saved, displays, primary) {
  const wa = primary.workArea;
  const centred = () => {
    const width = Math.min(DEFAULT.width, wa.width);
    const height = Math.min(DEFAULT.height, wa.height);
    return { x: Math.round(wa.x + (wa.width - width) / 2), y: Math.round(wa.y + (wa.height - height) / 2), width, height };
  };
  if (!saved) return { bounds: centred(), maximized: false, fullscreen: false, restored: false };
  const visible = displays.some((d) => {
    const i = intersect(saved.bounds, d.workArea);
    return i.width >= MIN_VISIBLE.width && i.height >= MIN_VISIBLE.height;
  });
  if (!visible) return { bounds: centred(), maximized: saved.maximized, fullscreen: false, restored: false };
  return { bounds: { ...saved.bounds }, maximized: saved.maximized, fullscreen: saved.fullscreen, restored: true };
}

function loadState(file) {
  try {
    return parseState(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Atomic write (tmp + rename) so a crash mid-save never corrupts the file. */
function saveState(file, { bounds, maximized, fullscreen }) {
  const state = { version: 1, bounds, maximized: !!maximized, fullscreen: !!fullscreen };
  if (!parseState(state)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
  return true;
}

module.exports = { DEFAULT, MIN, MIN_VISIBLE, parseState, restoreBounds, loadState, saveState, intersect };
