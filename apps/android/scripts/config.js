'use strict';
/**
 * Loads and validates the Android release config (radar.android.json, with the
 * RADAR_ANDROID_API_ORIGINS override) and capacitor.config.json against the
 * pinned JSON schemas. Every build step goes through here, so an invalid or
 * loosened config stops the build instead of shipping.
 */
const fs = require('node:fs');
const path = require('node:path');
const Ajv = require('ajv');

const HERE = path.resolve(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function validator(schemaFile) {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: false });
  return ajv.compile(readJson(path.join(HERE, 'schemas', schemaFile)));
}
const validateCap = validator('capacitor-config.schema.json');
const validateRadar = validator('radar-android.schema.json');

function errorsOf(fn) {
  return (fn.errors || []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('; ');
}

function checkCapacitorConfig(cfg) {
  if (!validateCap(cfg)) throw new Error(`capacitor.config.json violates the release policy: ${errorsOf(validateCap)}`);
  return cfg;
}

function checkRadarConfig(cfg) {
  if (!validateRadar(cfg)) throw new Error(`radar.android.json invalid: ${errorsOf(validateRadar)}`);
  return cfg;
}

/** Release config with the env override applied, then validated. */
function loadRadarConfig({ env = process.env, file = path.join(HERE, 'radar.android.json') } = {}) {
  const cfg = readJson(file);
  if (env.RADAR_ANDROID_API_ORIGINS !== undefined) {
    cfg.apiOrigins = env.RADAR_ANDROID_API_ORIGINS.split(/\s+/).filter(Boolean);
  }
  return checkRadarConfig(cfg);
}

function loadCapacitorConfig(file = path.join(HERE, 'capacitor.config.json')) {
  return checkCapacitorConfig(readJson(file));
}

/** Host names (no port) for the network security config. */
function apiHosts(cfg) {
  return [...new Set(cfg.apiOrigins.map((o) => new URL(o).hostname))];
}

module.exports = { HERE, checkCapacitorConfig, checkRadarConfig, loadRadarConfig, loadCapacitorConfig, apiHosts };
