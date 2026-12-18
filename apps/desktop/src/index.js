'use strict';
// Entry point (package.json "main").
const electron = require('electron');
const { createDesktopApp } = require('./main');
const d10Probe = require('./d10-probe');

// D10 integration-test hook: only in an unpackaged run with the env var set.
let screenProvider = null;
if (d10Probe.enabled(electron.app, process.env)) {
  screenProvider = d10Probe.probeScreen(process.env);
  if (process.env.RADAR_DESKTOP_USER_DATA) electron.app.setPath('userData', process.env.RADAR_DESKTOP_USER_DATA);
}

createDesktopApp(electron, { screenProvider });
