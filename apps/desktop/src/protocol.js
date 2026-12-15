'use strict';
/**
 * The `app://radar/` protocol serves the built web app (apps/web/dist) from
 * inside the package. A standard + secure scheme gives the page a real origin,
 * so ES modules, localStorage and the CSP behave exactly as on the web, with no
 * HTTP server and no open port.
 */
const fs = require('node:fs');
const path = require('node:path');
const { APP_HOST, APP_SCHEME } = require('./config');
const { buildCsp, inlineScriptHashes, libraryStyleHashes } = require('./csp');

const CHART_LIBRARY = 'vendor/lightweight-charts.standalone.production.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const PRIVILEGES = Object.freeze({ standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: false });

/**
 * Map a request URL to a file under root, or null. Refuses other hosts,
 * traversal, absolute paths, NUL bytes and anything outside root after
 * symlink resolution.
 */
function resolveAppFile(root, requestUrl) {
  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.hostname !== APP_HOST) return null;
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  const rootReal = fs.realpathSync(root);
  const candidate = path.resolve(rootReal, `.${path.posix.normalize(rel)}`);
  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) return null;
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    return null;
  }
  if (!real.startsWith(rootReal + path.sep)) return null;
  if (!fs.statSync(real).isFile()) return null;
  return real;
}

/** Security headers every response carries. */
function responseHeaders(file, csp) {
  return {
    'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=()',
    'cache-control': 'no-cache',
  };
}

/** Build the protocol handler (Electron `protocol.handle` signature). */
function createAppProtocolHandler({ webRoot, connectOrigins = [] }) {
  const indexHtml = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  let lib = '';
  try {
    lib = fs.readFileSync(path.join(webRoot, CHART_LIBRARY), 'utf8');
  } catch {
    lib = '';
  }
  const csp = buildCsp({ scriptHashes: inlineScriptHashes(indexHtml), styleHashes: libraryStyleHashes(lib), connectOrigins, allowLoopbackHttp: true });
  const handler = async (request) => {
    if (request.method && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('method not allowed', { status: 405, headers: { 'content-type': 'text/plain' } });
    }
    const file = resolveAppFile(webRoot, request.url);
    if (!file) return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain', 'content-security-policy': csp } });
    const body = await fs.promises.readFile(file);
    return new Response(body, { status: 200, headers: responseHeaders(file, csp) });
  };
  handler.csp = csp;
  return handler;
}

module.exports = { PRIVILEGES, resolveAppFile, responseHeaders, createAppProtocolHandler, TYPES };
