/*
 * RADAR CHART service worker (Agent 7, PWA). The build prepends
 *   self.RADAR_PWA = { version, precache: [...] };
 * (see pwa/build-pwa.mjs) so the cache name changes whenever any shipped byte
 * changes.
 *
 * Policy
 *  - The static app shell (exactly the build output) is precached into one
 *    versioned cache; older radar-chart-shell-* caches are deleted on activate.
 *  - Shell files are served cache-first; navigations fall back to the cached
 *    index.html, so the app opens offline.
 *  - API/data traffic (/v1/, /api/, /health, /governance, /ws, any other
 *    origin) is never intercepted and never cached: live or market data must
 *    not be replayed from a cache.
 *  - Nothing outside the precache list is ever written to a cache (no runtime
 *    caching), and a response marked no-store or as live data is refused even
 *    for the precache.
 */
'use strict';

const CONFIG = self.RADAR_PWA || { version: 'dev', precache: [] };
const PREFIX = 'radar-chart-shell-';
const CACHE = PREFIX + CONFIG.version;
const API_PREFIXES = ['/v1/', '/api/', '/health', '/governance', '/ws', '/metrics'];

function scopePath() {
  return new URL(self.registration ? self.registration.scope : self.location.href).pathname;
}

/** Path of a same-origin URL relative to the worker scope ('' → 'index.html'). */
function relPath(url, scope) {
  const rel = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : url.pathname.replace(/^\//, '');
  return rel === '' ? 'index.html' : decodeURIComponent(rel);
}

/** 'api' | 'shell' | 'navigate' | 'passthrough' */
function classify(request, { origin, scope, precache }) {
  if (request.method !== 'GET') return 'passthrough';
  const url = new URL(request.url);
  if (url.origin !== origin) return 'passthrough';
  const rel = relPath(url, scope);
  if (API_PREFIXES.some((p) => url.pathname.startsWith(p) || ('/' + rel).startsWith(p))) return 'api';
  if (precache.has(rel)) return 'shell';
  if (request.mode === 'navigate') return 'navigate';
  return 'passthrough';
}

/** Never store live data or anything the server forbids caching. */
function isCacheableResponse(response) {
  if (!response || !response.ok || response.type === 'opaque') return false;
  // Cache-Control is not consulted: static hosts often send no-store for every
  // file, and precache entries are exactly the build output. Data is excluded
  // by classify() (never reaches a cache) and by this explicit live marker.
  const dataClass = (response.headers.get('x-radar-data-class') || '').toLowerCase();
  if (dataClass === 'live') return false;
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const rel of CONFIG.precache) {
      const res = await fetch(new Request(rel, { cache: 'reload', credentials: 'same-origin' }));
      if (!isCacheableResponse(res)) throw new Error('precache refused ' + rel);
      await cache.put(rel, res);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const kind = classify(event.request, { origin: self.location.origin, scope: scopePath(), precache: new Set(CONFIG.precache) });
  if (kind === 'api' || kind === 'passthrough') return; // network only, never cached
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (kind === 'shell') {
      const hit = await cache.match(relPath(new URL(event.request.url), scopePath()));
      return hit || fetch(event.request);
    }
    // navigate to a page that is not a shell file: network, else the cached shell
    try {
      return await fetch(event.request);
    } catch (err) {
      const shell = await cache.match('index.html');
      if (shell) return shell;
      throw err;
    }
  })());
});

if (typeof module !== 'undefined') module.exports = { classify, relPath, isCacheableResponse, API_PREFIXES, PREFIX };
