'use strict';
/**
 * IPC allowlist. The renderer can reach exactly these channels, each through
 * ipcRenderer.invoke, each with a schema for its single argument. Unknown
 * channels are never registered, so they cannot be answered; a message from a
 * frame outside app://radar, or an argument that fails its schema, is refused
 * before any handler runs.
 */
const { isAppUrl } = require('./security');

/**
 * Minimal schema language (no dependency): {type:'null'} | {type:'object',
 * properties, required, additionalProperties:false} | {type:'string', maxLength,
 * pattern, enum} | {type:'integer', minimum, maximum} | {type:'boolean'}.
 */
function validate(schema, value, at = 'arg') {
  const errors = [];
  const t = schema.type;
  if (t === 'null') {
    if (value !== null && value !== undefined) errors.push(`${at}: expected no argument`);
    return errors;
  }
  if (t === 'string') {
    if (typeof value !== 'string') return [`${at}: expected string`];
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${at}: longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: does not match pattern`);
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: not one of ${schema.enum.join(',')}`);
    return errors;
  }
  if (t === 'integer') {
    if (!Number.isInteger(value)) return [`${at}: expected integer`];
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${at}: above ${schema.maximum}`);
    return errors;
  }
  if (t === 'boolean') return typeof value === 'boolean' ? [] : [`${at}: expected boolean`];
  if (t === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return [`${at}: expected object`];
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return [`${at}: expected plain object`];
    const props = schema.properties ?? {};
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) errors.push(`${at}.${key}: required`);
    }
    for (const [key, v] of Object.entries(value)) {
      if (!props[key]) {
        if (schema.additionalProperties !== true) errors.push(`${at}.${key}: not allowed`);
        continue;
      }
      errors.push(...validate(props[key], v, `${at}.${key}`));
    }
    return errors;
  }
  return [`${at}: unsupported schema type ${t}`];
}

/** The whole renderer → main surface. Keep this list short. */
const CHANNELS = Object.freeze({
  'app:get-info': { arg: { type: 'null' } },
  'sidecar:get-status': { arg: { type: 'null' } },
  'sidecar:get-connection': { arg: { type: 'null' } },
  'sidecar:restart': { arg: { type: 'null' } },
  // D10 detached chart windows
  'detach:open': {
    arg: {
      type: 'object',
      additionalProperties: false,
      required: ['chartId'],
      properties: { chartId: { type: 'string', maxLength: 64, pattern: '^[A-Za-z0-9_-]{1,64}$' }, displayId: { type: 'integer', minimum: 0, maximum: 4294967295 } },
    },
  },
  'detach:close': {
    arg: { type: 'object', additionalProperties: false, required: ['chartId'], properties: { chartId: { type: 'string', maxLength: 64, pattern: '^[A-Za-z0-9_-]{1,64}$' } } },
  },
  'detach:list': { arg: { type: 'null' } },
  'detach:displays': { arg: { type: 'null' } },
  'shell:open-external': {
    arg: {
      type: 'object',
      additionalProperties: false,
      required: ['url'],
      properties: { url: { type: 'string', maxLength: 2048, pattern: '^https://[^\\s@]+$' } },
    },
  },
});

class IpcRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Is the IPC event from our own top-level app frame? */
function isTrustedSender(event) {
  const frame = event?.senderFrame;
  if (!frame) return false;
  if (frame.parent) return false; // sub-frames never talk to main
  return isAppUrl(frame.url);
}

/**
 * Register every channel on ipcMain.handle. `handlers` must provide one
 * function per channel; a missing or extra handler is a start-up error.
 */
function registerIpc(ipcMain, handlers, { log = () => {} } = {}) {
  const names = Object.keys(CHANNELS);
  const extra = Object.keys(handlers).filter((k) => !names.includes(k));
  const missing = names.filter((k) => typeof handlers[k] !== 'function');
  if (extra.length || missing.length) {
    throw new Error(`IPC handler set mismatch: extra=[${extra}] missing=[${missing}]`);
  }
  for (const name of names) {
    ipcMain.handle(name, async (event, ...args) => {
      if (!isTrustedSender(event)) {
        log('ipc refused: untrusted sender', name, event?.senderFrame?.url);
        throw new IpcRefusal('untrusted-sender', `refused ${name}`);
      }
      if (args.length > 1) throw new IpcRefusal('invalid-argument', `${name}: one argument at most`);
      const errors = validate(CHANNELS[name].arg, args[0]);
      if (errors.length) {
        log('ipc refused: invalid argument', name, errors);
        throw new IpcRefusal('invalid-argument', `${name}: ${errors.join('; ')}`);
      }
      return handlers[name](args[0] ?? null);
    });
  }
  return names;
}

module.exports = { CHANNELS, validate, registerIpc, isTrustedSender, IpcRefusal };
