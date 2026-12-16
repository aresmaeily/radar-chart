'use strict';
/**
 * Desktop shell configuration. Every optional capability defaults to OFF and is
 * switched on only by an explicit environment variable read once at start-up.
 */
const path = require('node:path');

const APP_SCHEME = 'app';
const APP_HOST = 'radar';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const START_URL = `${APP_ORIGIN}/index.html`;

/** Is the value an explicit opt-in ("1")? Anything else is off. */
function optIn(value) {
  return String(value ?? '').trim() === '1';
}

function readConfig(env = process.env, { appRoot = path.resolve(__dirname, '..') } = {}) {
  const port = Number(env.RADAR_CHART_API_PORT || 8000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`RADAR_CHART_API_PORT must be an integer 1024–65535, got ${env.RADAR_CHART_API_PORT}`);
  }
  return Object.freeze({
    webRoot: env.RADAR_DESKTOP_WEB_ROOT || path.join(appRoot, 'web-dist'),
    sidecar: Object.freeze({
      enabled: optIn(env.RADAR_DESKTOP_SIDECAR),
      port,
      python: env.RADAR_PYTHON || null,
      repoRoot: env.RADAR_CHART_REPO_ROOT || path.resolve(appRoot, '..', '..'),
    }),
    devtools: optIn(env.RADAR_DESKTOP_DEVTOOLS),
    autoUpdateRequested: optIn(env.RADAR_DESKTOP_AUTO_UPDATE),
  });
}

module.exports = { APP_SCHEME, APP_HOST, APP_ORIGIN, START_URL, readConfig, optIn };
