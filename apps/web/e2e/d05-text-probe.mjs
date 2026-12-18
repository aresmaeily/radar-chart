/**
 * D05 canvas text probe (installed with page.addInitScript before the app
 * loads). It wraps CanvasRenderingContext2D.fillText so the test can read the
 * text the chart library actually painted on each canvas, with the painted
 * position in canvas pixels (transform applied, centre of the text box). A
 * clearRect/fillRect covering the whole canvas starts a new frame for that
 * canvas, so the record always holds the labels currently on screen.
 * Rendering is untouched: every call is forwarded to the original method.
 */
export function installTextProbe() {
  const store = new WeakMap();
  const P = CanvasRenderingContext2D.prototype;
  const fillText = P.fillText;
  const clearRect = P.clearRect;
  const fillRect = P.fillRect;
  const covers = (ctx, w, h) => {
    const m = ctx.getTransform();
    return Math.abs(w * m.a) >= ctx.canvas.width * 0.95 && Math.abs(h * m.d) >= ctx.canvas.height * 0.95;
  };
  P.clearRect = function (x, y, w, h) { if (covers(this, w, h)) store.set(this.canvas, []); return clearRect.call(this, x, y, w, h); };
  P.fillRect = function (x, y, w, h) { if (covers(this, w, h)) store.set(this.canvas, []); return fillRect.call(this, x, y, w, h); };
  P.fillText = function (text, x, y, ...rest) {
    try {
      const m = this.getTransform();
      const width = this.measureText(String(text)).width * m.a;
      let cx = m.a * x + m.c * y + m.e;
      const cy = m.b * x + m.d * y + m.f;
      const rtl = this.direction === 'rtl' || (this.direction === 'inherit' && getComputedStyle(this.canvas).direction === 'rtl');
      const align = this.textAlign;
      const leftAnchored = align === 'left' || (align === 'start' && !rtl) || (align === 'end' && rtl);
      const rightAnchored = align === 'right' || (align === 'end' && !rtl) || (align === 'start' && rtl);
      if (leftAnchored) cx += width / 2;
      else if (rightAnchored) cx -= width / 2;
      if (!store.has(this.canvas)) store.set(this.canvas, []);
      store.get(this.canvas).push({ text: String(text), x: cx, y: cy, width, baseline: this.textBaseline });
    } catch { /* never interfere with painting */ }
    return fillText.call(this, text, x, y, ...rest);
  };
  window.__d05Texts = (canvas) => store.get(canvas) ?? [];
}
