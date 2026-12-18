'use strict';
/**
 * Content-Security-Policy for the packaged RADAR CHART shells (desktop and
 * Android). One builder, so both platforms enforce the same policy.
 *
 * The web app ships one inline module (the mount script in index.html). It is
 * allowed by its SHA-256 hash, never by 'unsafe-inline', so any other inline
 * or injected script is refused by the renderer.
 */
const { createHash } = require('node:crypto');

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

/** SHA-256 CSP source expressions for every inline <script> in an HTML page. */
function inlineScriptHashes(html) {
  const out = [];
  for (const match of String(html).matchAll(INLINE_SCRIPT)) {
    const body = match[1];
    if (body.trim() === '') continue;
    out.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return out;
}

/**
 * The vendored lightweight-charts v4 injects one <style> element (the styling
 * of its attribution logo, which its licence asks us to keep). Allow exactly
 * that text by hash instead of opening style-src to 'unsafe-inline'. The text
 * is read from the shipped library, so a library upgrade re-derives it.
 */
const LIB_STYLE = /createElement\("style"\),this\.\w+\.innerText=("(?:[^"\\]|\\.)*")/g;
function libraryStyleHashes(librarySource) {
  const out = [];
  for (const match of String(librarySource).matchAll(LIB_STYLE)) {
    const text = JSON.parse(match[1]);
    out.push(`'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`);
  }
  return out;
}

/** Only exact http(s) origins may be added to connect-src; anything else is a programming error. */
function normaliseOrigin(value, { allowHttp = false } = {}) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw new Error(`connect origin must be https${allowHttp ? ' or loopback http' : ''}: ${value}`);
  }
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(`plain http is only allowed for loopback, got ${value}`);
  }
  if (url.username || url.password) throw new Error('credentials in connect origin');
  return url.origin;
}

/**
 * @param {object} o
 * @param {string[]} o.scriptHashes  'sha256-…' expressions for inline scripts
 * @param {string[]} [o.styleHashes]   'sha256-…' expressions for known library <style> text
 * @param {string[]} [o.connectOrigins] extra origins the app may fetch (API host / local sidecar)
 * @param {boolean} [o.allowLoopbackHttp] desktop sidecar runs on http://127.0.0.1
 */
function buildCsp({ scriptHashes = [], styleHashes = [], connectOrigins = [], allowLoopbackHttp = false } = {}) {
  const connect = ["'self'", ...connectOrigins.map((o) => normaliseOrigin(o, { allowHttp: allowLoopbackHttp }))];
  const directives = [
    ["default-src", "'none'"],
    ['script-src', "'self'", ...scriptHashes],
    ['style-src', "'self'", ...styleHashes],
    ['img-src', "'self'", 'data:', 'blob:'],
    ['font-src', "'self'"],
    ['connect-src', ...new Set(connect)],
    ['worker-src', "'self'"],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'none'"],
    ['frame-src', "'none'"],
    ['frame-ancestors', "'none'"],
  ];
  return directives.map((d) => d.join(' ')).join('; ');
}

module.exports = { buildCsp, inlineScriptHashes, libraryStyleHashes, normaliseOrigin };
