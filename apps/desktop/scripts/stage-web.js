#!/usr/bin/env node
'use strict';
/**
 * Build apps/web (its own build script, unchanged) and stage the static output
 * into apps/desktop/web-dist, which electron-builder packs into app.asar.
 * The web build's own manifest (build-manifest.json, with SHA-256 per file) is
 * re-verified after the copy so the packaged app is byte-identical to the web
 * release.
 */
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const HERE = path.resolve(__dirname, '..');
const WEB = path.resolve(HERE, '..', 'web');
const SRC = path.join(WEB, 'dist');
const DEST = path.join(HERE, 'web-dist');

/**
 * The web build may write a CSP meta tag whose connect-src extra origins come
 * from RADAR_CSP_CONNECT_SRC (Agent 8). The desktop page reaches its API
 * same-origin (app://radar/v1/… proxied by the main process), so the packaged
 * page needs no extra origin: it is set to empty → connect-src 'self' only,
 * unless the caller set it explicitly.
 */
function webBuildEnv(env = process.env) {
  const out = { ...env };
  if (out.RADAR_CSP_CONNECT_SRC === undefined) out.RADAR_CSP_CONNECT_SRC = '';
  return out;
}

function stage({ build = true, env = process.env } = {}) {
  if (build) execFileSync(process.execPath, [path.join(WEB, 'build.mjs')], { cwd: WEB, stdio: 'inherit', env: webBuildEnv(env) });
  if (!fs.existsSync(path.join(SRC, 'index.html'))) throw new Error(`no web build at ${SRC}`);
  fs.rmSync(DEST, { recursive: true, force: true });
  fs.cpSync(SRC, DEST, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(DEST, 'build-manifest.json'), 'utf8'));
  for (const f of manifest.files) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(DEST, f.path))).digest('hex');
    if (sha !== f.sha256) throw new Error(`staged file differs from web build: ${f.path}`);
  }
  console.log(`staged ${manifest.files.length} web files into ${path.relative(process.cwd(), DEST) || DEST}`);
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
