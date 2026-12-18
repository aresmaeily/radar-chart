'use strict';
/**
 * Deterministic RADAR CHART icon renderer (no image dependencies): a radar
 * dial with a sweep and three candles, drawn per pixel with 4×4 supersampling
 * and encoded as PNG with node:zlib. Same input → byte-identical output, so
 * icons are reproducible from source.
 */
const zlib = require('node:zlib');

const BG = [11, 14, 18];
const RING = [41, 98, 255];
const SWEEP = [41, 98, 255];
const UP = [38, 166, 154];
const DOWN = [239, 83, 80];

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Colour of one sample at unit coordinates (u,v in [-1,1]); null = transparent. */
function sample(u, v, { maskable, foregroundOnly }) {
  const r = Math.hypot(u, v);
  const scale = maskable ? 0.72 : 0.92; // maskable keeps art inside the 80% safe zone
  const R = r / scale;
  // background: full square for maskable/foreground-free, circle otherwise
  let col = null;
  if (!foregroundOnly) col = maskable ? BG : (r <= 0.98 ? BG : null);
  const uu = u / scale;
  const vv = v / scale;
  // rings
  for (const ring of [0.35, 0.65, 0.95]) if (Math.abs(R - ring) < 0.025) col = RING;
  // sweep wedge (upper-right quadrant)
  const ang = Math.atan2(-vv, uu);
  if (R < 0.95 && ang > 0.35 && ang < 1.05) col = mix(col ?? BG, SWEEP, 0.35 * (1 - (ang - 0.35) / 0.7));
  // candles
  const candles = [
    { x: -0.42, lo: -0.30, hi: 0.32, o: -0.18, c: 0.18, up: true },
    { x: 0.0, lo: -0.52, hi: 0.18, o: 0.06, c: -0.38, up: false },
    { x: 0.42, lo: -0.10, hi: 0.58, o: 0.02, c: 0.46, up: true },
  ];
  for (const k of candles) {
    const y = -vv;
    const top = Math.max(k.o, k.c);
    const bot = Math.min(k.o, k.c);
    if (Math.abs(uu - k.x) < 0.11 && y >= bot && y <= top) col = k.up ? UP : DOWN;
    else if (Math.abs(uu - k.x) < 0.025 && y >= k.lo && y <= k.hi) col = k.up ? UP : DOWN;
  }
  return col;
}
function mix(a, b, t) {
  return [0, 1, 2].map((i) => Math.round(a[i] * (1 - t) + b[i] * t));
}

function renderIcon(size, { maskable = false, foregroundOnly = false } = {}) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const v = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const c = sample(u, v, { maskable, foregroundOnly });
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
        }
      }
      const n = ss * ss;
      const i = (y * size + x) * 4;
      out[i] = a ? Math.round(r / a) : 0;
      out[i + 1] = a ? Math.round(g / a) : 0;
      out[i + 2] = a ? Math.round(b / a) : 0;
      out[i + 3] = Math.round((a / n) * 255);
    }
  }
  return encodePng(size, size, out);
}

module.exports = { renderIcon, encodePng, crc32 };
