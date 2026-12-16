'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { apply, networkSecurityConfig, patchManifest } = require('../scripts/apply-overrides');

const FIX = path.join(__dirname, 'fixtures', 'capacitor-8.7.1');

/** A throwaway native tree built from the real files `npx cap add android` (8.7.1) produced. */
function nativeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-native-'));
  const main = path.join(root, 'app', 'src', 'main');
  fs.mkdirSync(path.join(main, 'res', 'values'), { recursive: true });
  fs.copyFileSync(path.join(FIX, 'AndroidManifest.xml'), path.join(main, 'AndroidManifest.xml'));
  fs.copyFileSync(path.join(FIX, 'strings.xml'), path.join(main, 'res', 'values', 'strings.xml'));
  fs.copyFileSync(path.join(FIX, 'build.gradle'), path.join(root, 'app', 'build.gradle'));
  fs.copyFileSync(path.join(FIX, 'variables.gradle'), path.join(root, 'variables.gradle'));
  return { root, main };
}

function wellFormed(xml) {
  const r = spawnSync('python3', ['-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.buffer.read())'], { input: xml });
  return r.status === 0 ? true : r.stderr.toString();
}

function applicationAttrs(xml) {
  const tag = xml.match(/<application\b[^>]*>/)[0];
  return Object.fromEntries([...tag.matchAll(/([\w:.-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
}

test('manifest hardening on the real Capacitor 8.7.1 manifest: cleartext off, NSC wired, RTL, no backup; other attrs kept', () => {
  const src = fs.readFileSync(path.join(FIX, 'AndroidManifest.xml'), 'utf8');
  assert.equal(applicationAttrs(src)['android:allowBackup'], 'true', 'fixture is the unpatched template');
  const out = patchManifest(src);
  assert.equal(wellFormed(out), true);
  const a = applicationAttrs(out);
  assert.equal(a['android:usesCleartextTraffic'], 'false');
  assert.equal(a['android:networkSecurityConfig'], '@xml/network_security_config');
  assert.equal(a['android:supportsRtl'], 'true');
  assert.equal(a['android:allowBackup'], 'false');
  assert.equal(a['android:label'], '@string/app_name');
  assert.equal(patchManifest(out), out, 'idempotent');
  assert.equal(out.match(/<activity\b[\s\S]*<\/manifest>/)[0], src.match(/<activity\b[\s\S]*<\/manifest>/)[0], 'everything after <application> untouched');
});

test('network security config: no allowlisted host → base config only, cleartext off, system CAs', () => {
  const xml = networkSecurityConfig([]);
  assert.equal(wellFormed(xml), true);
  assert.match(xml, /<base-config cleartextTrafficPermitted="false">/);
  assert.match(xml, /<certificates src="system" \/>/);
  assert.doesNotMatch(xml, /src="user"/);
  assert.doesNotMatch(xml, /<domain-config/);
  assert.doesNotMatch(xml, /cleartextTrafficPermitted="true"/);
});

test('network security config: allowlisted hosts get an exact (no-subdomain) HTTPS-only domain-config', () => {
  const xml = networkSecurityConfig(['api.radar.example', 'b.radar.example']);
  assert.equal(wellFormed(xml), true);
  assert.match(xml, /<domain-config cleartextTrafficPermitted="false">/);
  assert.match(xml, /<domain includeSubdomains="false">api\.radar\.example<\/domain>/);
  assert.match(xml, /<domain includeSubdomains="false">b\.radar\.example<\/domain>/);
  assert.doesNotMatch(xml, /cleartextTrafficPermitted="true"/);
});

test('apply(): full native tree patched from config; idempotent; env allowlist flows into NSC', () => {
  const { root, main } = nativeTree();
  const first = apply({ root, env: { RADAR_ANDROID_API_ORIGINS: 'https://api.radar.example:8443' } });
  assert.deepEqual(first, { manifest: true, strings: false, appGradle: true, variables: false });
  const nsc = fs.readFileSync(path.join(main, 'res', 'xml', 'network_security_config.xml'), 'utf8');
  assert.match(nsc, />api\.radar\.example</);
  const strings = fs.readFileSync(path.join(main, 'res', 'values', 'strings.xml'), 'utf8');
  assert.match(strings, /<string name="app_name">رادار چارت<\/string>/);
  const radar = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'radar.android.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(root, 'app', 'build.gradle'), 'utf8');
  assert.match(gradle, new RegExp(`versionCode ${radar.versionCode}\\b`));
  assert.match(gradle, new RegExp(`versionName "${radar.versionName.replace(/\./g, '\\.')}"`));
  assert.match(gradle, /applicationId "com\.radar\.chart"/);
  assert.match(fs.readFileSync(path.join(root, 'variables.gradle'), 'utf8'), new RegExp(`minSdkVersion = ${radar.minSdk}\\b`));
  assert.deepEqual(apply({ root, env: { RADAR_ANDROID_API_ORIGINS: 'https://api.radar.example:8443' } }), { manifest: false, strings: false, appGradle: false, variables: false });
  assert.throws(() => apply({ root, env: { RADAR_ANDROID_API_ORIGINS: 'http://api.radar.example' } }), /invalid/, 'a bad allowlist stops the build');
  assert.throws(() => apply({ root: path.join(root, 'missing'), env: {} }), /cap add android/);
});

test('committed native project carries the overrides (no drift from the script)', () => {
  const main = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
  if (!fs.existsSync(main)) return; // native tree not generated in this checkout
  const a = applicationAttrs(fs.readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf8'));
  assert.equal(a['android:usesCleartextTraffic'], 'false');
  assert.equal(a['android:networkSecurityConfig'], '@xml/network_security_config');
  assert.equal(fs.readFileSync(path.join(main, 'res', 'xml', 'network_security_config.xml'), 'utf8'), networkSecurityConfig([]));
  assert.match(fs.readFileSync(path.join(main, 'java', 'com', 'radar', 'chart', 'MainActivity.java'), 'utf8'), /^package com\.radar\.chart;/m);
});
