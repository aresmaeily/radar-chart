#!/usr/bin/env node
'use strict';
/** Regenerate every committed platform icon from scripts/icon.js. */
const fs = require('node:fs');
const path = require('node:path');
const { renderIcon } = require('./icon');

const ROOT = path.resolve(__dirname, '..', '..');
const targets = [
  ['desktop/build/icon.png', 512, {}],
  ['web/pwa/icons/icon-192.png', 192, {}],
  ['web/pwa/icons/icon-512.png', 512, {}],
  ['web/pwa/icons/maskable-512.png', 512, { maskable: true }],
];
// Android launcher icons (only when the native project exists)
const res = path.join(ROOT, 'android/android/app/src/main/res');
if (fs.existsSync(res)) {
  for (const [dpi, px] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    targets.push([`android/android/app/src/main/res/mipmap-${dpi}/ic_launcher.png`, px, {}]);
    targets.push([`android/android/app/src/main/res/mipmap-${dpi}/ic_launcher_round.png`, px, {}]);
    targets.push([`android/android/app/src/main/res/mipmap-${dpi}/ic_launcher_foreground.png`, Math.round(px * 2.25), { maskable: true, foregroundOnly: true }]);
  }
}
for (const [rel, size, opts] of targets) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderIcon(size, opts));
  console.log(`${rel} ${size}px`);
}
