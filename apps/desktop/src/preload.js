'use strict';
/**
 * Preload (runs sandboxed, contextIsolation on). Exposes a frozen, minimal
 * `window.radarDesktop` API; never ipcRenderer itself, never Node.
 *
 * Sandboxed preloads cannot require local files, so the channel names are
 * repeated here; test/ipc.test.js asserts this list equals src/ipc.js CHANNELS.
 */
const { contextBridge, ipcRenderer } = require('electron');

const PRELOAD_CHANNELS = Object.freeze(['app:get-info', 'sidecar:get-status', 'sidecar:get-connection', 'sidecar:restart', 'detach:open', 'detach:close', 'detach:list', 'detach:displays', 'shell:open-external']);
// The one main → renderer push channel (D10 detached-window lifecycle events).
const EVENT_CHANNEL = 'detach:event';

const api = Object.freeze({
  platform: 'desktop',
  getInfo: () => ipcRenderer.invoke('app:get-info'),
  getSidecarStatus: () => ipcRenderer.invoke('sidecar:get-status'),
  getSidecarConnection: () => ipcRenderer.invoke('sidecar:get-connection'),
  restartSidecar: () => ipcRenderer.invoke('sidecar:restart'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', { url: String(url) }),
  detachChart: ({ chartId, displayId } = {}) => ipcRenderer.invoke('detach:open', displayId === undefined ? { chartId: String(chartId) } : { chartId: String(chartId), displayId }),
  closeDetached: ({ chartId } = {}) => ipcRenderer.invoke('detach:close', { chartId: String(chartId) }),
  listDetached: () => ipcRenderer.invoke('detach:list'),
  listDisplays: () => ipcRenderer.invoke('detach:displays'),
  // Only the payload reaches the page (never the IPC event / sender object).
  onDetachEvent: (fn) => {
    const handler = (_event, payload) => { try { fn(payload); } catch { /* page handler errors stay in the page */ } };
    ipcRenderer.on(EVENT_CHANNEL, handler);
    return () => ipcRenderer.removeListener(EVENT_CHANNEL, handler);
  },
});

contextBridge.exposeInMainWorld('radarDesktop', api);

if (typeof module !== 'undefined') module.exports = { PRELOAD_CHANNELS, EVENT_CHANNEL };
