/*
 * RADAR CHART service-worker registration (Agent 7, PWA).
 * Registers ./sw.js only in a secure web context. The desktop shell
 * (app://radar, window.radarDesktop) and the Android shell (window.Capacitor)
 * ship their own offline bundle and never register a worker.
 */
(function () {
  'use strict';
  var state = { supported: 'serviceWorker' in navigator, registered: false, reason: '' };
  window.__radarPwa = state;
  if (!state.supported) { state.reason = 'unsupported'; return; }
  if (location.protocol !== 'https:' && location.protocol !== 'http:') { state.reason = 'non-web-scheme'; return; }
  if (!window.isSecureContext) { state.reason = 'insecure-context'; return; }
  if (window.radarDesktop || window.Capacitor) { state.reason = 'native-shell'; return; }
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function (reg) {
      state.registered = true;
      state.scope = reg.scope;
    }).catch(function (err) {
      state.reason = 'register-failed: ' + String(err && err.message || err);
    });
  });
})();
