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

/** Paths that belong to the chart API and are proxied to the loopback sidecar. */
// Namespaces ('/v1/', '/api/') need the trailing '/'; endpoints ('/health',
// '/governance') match exactly or followed by '/'. So '/healthy.js', '/v1beta'
// and bare '/v1' are static-file lookups, never proxied.
const API_PREFIXES = Object.freeze(['/v1/', '/api/', '/health', '/governance']);
const PROXY_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_PROXY_BODY = 8 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 30000;
// Request headers forwarded to the sidecar; everything else (cookies, origin,
// a page-supplied X-API-Key, …) is dropped.
const FORWARD_REQUEST_HEADERS = ['accept', 'content-type', 'accept-language', 'x-request-id'];
const FORWARD_RESPONSE_HEADERS = ['content-type', 'x-request-id', 'retry-after', 'content-disposition'];

function isApiPath(pathname) {
  return API_PREFIXES.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)));
}

function jsonResponse(status, body, csp) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'content-security-policy': csp, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
}

/**
 * Same-origin API proxy. The page calls app://radar/v1/… (no CORS, CSP
 * connect-src 'self'); the main process forwards it to the loopback sidecar
 * and adds the per-launch API key, which therefore never reaches the renderer.
 * `proxy()` returns {origin, apiKey} while the sidecar runs, else null.
 */
async function proxyToSidecar(request, url, { proxy, csp, fetchImpl }) {
  const target = proxy ? proxy() : null;
  if (!target) return jsonResponse(503, { code: 'SIDECAR_UNAVAILABLE', message: 'local chart API is not running' }, csp);
  const method = (request.method || 'GET').toUpperCase();
  if (!PROXY_METHODS.has(method)) return jsonResponse(405, { code: 'METHOD_NOT_ALLOWED' }, csp);
  const headers = {};
  for (const name of FORWARD_REQUEST_HEADERS) {
    const v = request.headers?.get?.(name);
    if (v) headers[name] = v;
  }
  headers['x-api-key'] = target.apiKey;
  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    const buf = Buffer.from(await request.arrayBuffer());
    if (buf.length > MAX_PROXY_BODY) return jsonResponse(413, { code: 'PAYLOAD_TOO_LARGE' }, csp);
    body = buf;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROXY_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${target.origin}${url.pathname}${url.search}`, { method, headers, body, redirect: 'manual', signal: ctrl.signal });
    const out = { 'content-security-policy': csp, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
    for (const name of FORWARD_RESPONSE_HEADERS) {
      const v = res.headers.get(name);
      if (v) out[name] = v;
    }
    const payload = method === 'HEAD' ? null : Buffer.from(await res.arrayBuffer());
    return new Response(payload, { status: res.status >= 300 && res.status < 400 ? 502 : res.status, headers: out });
  } catch (err) {
    return jsonResponse(502, { code: 'SIDECAR_UNREACHABLE', message: err.name === 'AbortError' ? 'timeout' : 'connection failed' }, csp);
  } finally {
    clearTimeout(timer);
  }
}

/** Build the protocol handler (Electron `protocol.handle` signature). */
function createAppProtocolHandler({ webRoot, proxy = null, fetchImpl = globalThis.fetch }) {
  const indexHtml = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  let lib = '';
  try {
    lib = fs.readFileSync(path.join(webRoot, CHART_LIBRARY), 'utf8');
  } catch {
    lib = '';
  }
  // connect-src stays 'self': API calls go to app://radar and are proxied.
  const csp = buildCsp({ scriptHashes: inlineScriptHashes(indexHtml), styleHashes: libraryStyleHashes(lib) });
  const handler = async (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('bad request', { status: 400, headers: { 'content-type': 'text/plain' } });
    }
    if (url.host === APP_HOST && url.protocol === `${APP_SCHEME}:` && isApiPath(url.pathname)) {
      return proxyToSidecar(request, url, { proxy, csp, fetchImpl });
    }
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

module.exports = { PRIVILEGES, API_PREFIXES, isApiPath, resolveAppFile, responseHeaders, createAppProtocolHandler, TYPES, MAX_PROXY_BODY };
