'use strict';
// Entry point (package.json "main").
const electron = require('electron');
const { createDesktopApp } = require('./main');

createDesktopApp(electron);
