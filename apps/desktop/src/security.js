'use strict';
/**
 * Renderer hardening for the desktop shell. Pure functions plus one installer
 * that wires them onto Electron objects, so every rule is unit-testable with a
 * fake Electron.
 */
const { APP_HOST, APP_SCHEME } = require('./config');

/** BrowserWindow webPreferences. Frozen: nothing downstream may loosen it. */
function secureWebPreferences(preloadPath) {
  return Object.freeze({
    preload: preloadPath,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    enableBlinkFeatures: '',
    webviewTag: false,
    navigateOnDragDrop: false,
    spellcheck: false,
    safeDialogs: true,
    // `enableRemoteModule` no longer exists (removed in Electron 14); the remote
    // module is not a dependency and is never required.
  });
}

/** Is the URL inside the packaged app origin? */
function isAppUrl(url) {
  // Node reports origin "null" for non-special schemes, so compare the parts.
  try {
    const u = new URL(url);
    return u.protocol === `${APP_SCHEME}:` && u.host === APP_HOST && !u.username && !u.password && !u.port;
  } catch {
    return false;
  }
}

/** External links are opened in the OS browser only when they are https. */
function isSafeExternal(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Permission requests from page content: all refused. */
function permissionRequestHandler(_webContents, _permission, callback) {
  callback(false);
}
function permissionCheckHandler() {
  return false;
}

/**
 * Harden one webContents: in-app navigation only, no new windows, no webviews,
 * https externals handed to the OS browser.
 */
function hardenWebContents(contents, { openExternal, log = () => {} }) {
  const guardNavigation = (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    log('blocked navigation', url);
    if (isSafeExternal(url)) openExternal(url);
  };
  contents.on('will-navigate', guardNavigation);
  contents.on('will-frame-navigate', (event) => {
    if (!isAppUrl(event.url)) {
      event.preventDefault();
      log('blocked frame navigation', event.url);
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      log('blocked redirect', url);
    }
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    log('blocked webview');
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternal(url)) openExternal(url);
    log('blocked window.open', url);
    return { action: 'deny' };
  });
}

/** Install the webContents hardening on the app (call before `ready`). */
function installSecurity({ app, shell, log = () => {} }) {
  const openExternal = (url) => { Promise.resolve(shell.openExternal(url)).catch(() => {}); };
  app.on('web-contents-created', (_event, contents) => hardenWebContents(contents, { openExternal, log }));
}

/** Deny every permission on the default session (call after `ready`). */
function installSessionSecurity(session) {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler(permissionRequestHandler);
  ses.setPermissionCheckHandler(permissionCheckHandler);
  if (typeof ses.setDevicePermissionHandler === 'function') ses.setDevicePermissionHandler(() => false);
  if (typeof ses.setDisplayMediaRequestHandler === 'function') {
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  }
}

module.exports = {
  secureWebPreferences,
  isAppUrl,
  isSafeExternal,
  hardenWebContents,
  installSecurity,
  installSessionSecurity,
  permissionRequestHandler,
  permissionCheckHandler,
};
