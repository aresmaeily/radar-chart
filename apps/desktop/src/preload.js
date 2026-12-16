'use strict';
/**
 * Preload (runs sandboxed, contextIsolation on). Exposes a frozen, minimal
 * `window.radarDesktop` API; never ipcRenderer itself, never Node.
 *
 * Sandboxed preloads cannot require local files, so the channel names are
 * repeated here; test/ipc.test.js asserts this list equals src/ipc.js CHANNELS.
 */
const { contextBridge, ipcRenderer } = require('electron');

const PRELOAD_CHANNELS = Object.freeze(['app:get-info', 'sidecar:get-status', 'sidecar:get-connection', 'sidecar:restart', 'shell:open-external']);

const api = Object.freeze({
  platform: 'desktop',
  getInfo: () => ipcRenderer.invoke('app:get-info'),
  getSidecarStatus: () => ipcRenderer.invoke('sidecar:get-status'),
  getSidecarConnection: () => ipcRenderer.invoke('sidecar:get-connection'),
  restartSidecar: () => ipcRenderer.invoke('sidecar:restart'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', { url: String(url) }),
});

contextBridge.exposeInMainWorld('radarDesktop', api);

if (typeof module !== 'undefined') module.exports = { PRELOAD_CHANNELS };
