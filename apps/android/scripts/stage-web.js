#!/usr/bin/env node
'use strict';
/**
 * Build apps/web (its own build, unchanged) with the page CSP connect-src
 * limited to the allowlisted API origins (empty → 'self' only), and stage the
 * output into apps/android/www (Capacitor webDir). Each staged file is checked
 * against the web build's SHA-256 manifest.
 */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { HERE, loadRadarConfig, loadCapacitorConfig } = require('./config');

const WEB = path.resolve(HERE, '..', 'web');
const SRC = path.join(WEB, 'dist');
const DEST = path.join(HERE, 'www');

function webBuildEnv(cfg, env = process.env) {
  return { ...env, RADAR_CSP_CONNECT_SRC: cfg.apiOrigins.join(' ') };
}

function stage({ build = true, env = process.env } = {}) {
  loadCapacitorConfig();
  const cfg = loadRadarConfig({ env });
  if (build) execFileSync(process.execPath, [path.join(WEB, 'build.mjs')], { cwd: WEB, stdio: 'inherit', env: webBuildEnv(cfg, env) });
  if (!fs.existsSync(path.join(SRC, 'index.html'))) throw new Error(`no web build at ${SRC}`);
  fs.rmSync(DEST, { recursive: true, force: true });
  fs.cpSync(SRC, DEST, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(DEST, 'build-manifest.json'), 'utf8'));
  for (const f of manifest.files) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(DEST, f.path))).digest('hex');
    if (sha !== f.sha256) throw new Error(`staged file differs from web build: ${f.path}`);
  }
  console.log(`staged ${manifest.files.length} web files into www (connect-src extra: ${cfg.apiOrigins.join(' ') || 'none'})`);
  return manifest;
}

if (require.main === module) {
  try {
    stage({ build: !process.argv.includes('--no-build') });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { stage, webBuildEnv };
