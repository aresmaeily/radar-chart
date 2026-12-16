/**
 * D13 — workspace file export/import UI (file picker + drag-and-drop).
 *
 * The file format, validation and migrations live in chart-core
 * (packages/chart-core/src/workspace-io.js). This module wires them to the app
 * with one guarantee: an import either replaces the whole workspace or changes
 * nothing.
 *
 *   1. size check on the File before reading it (oversized files are never read);
 *   2. parse + checksum + migrate + strict validation — pure, no app state touched;
 *   3. capture() the live state, apply() the new workspace, commit() (persist);
 *      if apply or commit throws, restore() the captured state and report.
 *
 * The app passes its own hooks; this module never reaches into app internals.
 */

import {
  WORKSPACE_FILE_MAX_BYTES,
  WorkspaceFileError,
  exportWorkspaceFile,
  importWorkspaceFile,
} from '../../../packages/chart-core/src/workspace-io.js';

/**
 * Product version stamped into exported files as `app_version`. It must equal
 * the repo-root VERSION file; test/workspace-io.test.js fails on drift.
 */
export const APP_VERSION = '0.2.0';
export const WORKSPACE_FILE_NAME = 'radar-chart-workspace.json';

const isJsonFile = (file) => /\.json$/i.test(file?.name ?? '') || /json/i.test(file?.type ?? '');

/** Persian (or English) text for any import failure. */
export function describeImportError(error, locale = 'fa') {
  if (error instanceof WorkspaceFileError) return locale === 'en' ? error.messageEn : error.messageFa;
  const msg = String(error?.message ?? error);
  return locale === 'en' ? `could not apply the workspace (${msg}); nothing was changed` : `اعمال میزکار ممکن نشد (${msg})؛ هیچ تغییری اعمال نشد`;
}

/**
 * The atomic core, free of DOM so it is unit-testable.
 * hooks: snapshot() -> current workspace document; capture() -> opaque live state;
 * restore(captured); apply(workspace); commit() (throws on failure).
 */
export function createWorkspaceIO({ snapshot, capture, restore, apply, commit = () => {}, appVersion = APP_VERSION, chartTypes = null, now = () => new Date(), maxBytes = WORKSPACE_FILE_MAX_BYTES }) {
  let busy = false;
  const io = {
    lastResult: null,
    exportText() {
      return exportWorkspaceFile(snapshot(), { appVersion, chartTypes, now: now() });
    },
    /** input: string | Uint8Array | ArrayBuffer. Returns {ok, result?, error?, rolledBack?}. */
    importInput(input, { size = null } = {}) {
      if (busy) return (io.lastResult = { ok: false, error: new Error('import already in progress'), busy: true });
      busy = true;
      try {
        if (size !== null && Number(size) > maxBytes) {
          return (io.lastResult = { ok: false, error: new WorkspaceFileError('TOO_LARGE', { bytes: Number(size), max: maxBytes }) });
        }
        let result;
        try {
          result = importWorkspaceFile(input, { maxBytes, chartTypes });
        } catch (error) {
          return (io.lastResult = { ok: false, error }); // nothing was touched
        }
        const saved = capture();
        try {
          apply(result.workspace);
          commit();
        } catch (error) {
          let restoreError = null;
          try {
            restore(saved);
          } catch (err) {
            restoreError = err;
          }
          return (io.lastResult = { ok: false, error, rolledBack: true, restoreError });
        }
        return (io.lastResult = { ok: true, result });
      } finally {
        busy = false;
      }
    },
  };
  return io;
}

async function readFileBytes(file) {
  if (typeof file.arrayBuffer === 'function') return new Uint8Array(await file.arrayBuffer());
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new globalThis.FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Mount the UI: export button, file input, and a drop target.
 * Returns the io object plus `importFile(file)` and `destroy()`.
 */
export function mountWorkspaceIO({
  exportButton,
  importInput,
  dropTarget = null,
  download,
  toast,
  locale = () => 'fa',
  closeMenus = () => {},
  ...core
}) {
  const io = createWorkspaceIO(core);
  const listeners = [];
  const on = (el, type, fn) => {
    if (!el?.addEventListener) return;
    el.addEventListener(type, fn);
    listeners.push([el, type, fn]);
  };
  const fa = () => locale() !== 'en';

  function report(outcome) {
    if (outcome.ok) {
      const { fromVersion, steps } = outcome.result;
      const migrated = steps.length ? (fa() ? ` (ارتقا از نسخهٔ ${fromVersion})` : ` (migrated from v${fromVersion})`) : '';
      toast(`${fa() ? 'میزکار وارد شد' : 'Workspace imported'}${migrated}`);
    } else if (!outcome.busy) {
      toast(`${fa() ? 'میزکار نامعتبر' : 'Invalid workspace'}: ${describeImportError(outcome.error, fa() ? 'fa' : 'en')}`);
    }
    if (dropTarget?.setAttribute) dropTarget.setAttribute('data-workspace-import', outcome.ok ? 'ok' : outcome.error?.code ?? 'error');
    return outcome;
  }

  async function importFile(file) {
    if (!file) return null;
    if (Number(file.size) > (core.maxBytes ?? WORKSPACE_FILE_MAX_BYTES)) return report(io.importInput('', { size: file.size }));
    let bytes;
    try {
      bytes = await readFileBytes(file);
    } catch {
      return report({ ok: false, error: new WorkspaceFileError('NOT_TEXT') });
    }
    return report(io.importInput(bytes));
  }

  on(exportButton, 'click', () => {
    try {
      download(WORKSPACE_FILE_NAME, io.exportText(), 'application/json');
    } catch (error) {
      toast(`${fa() ? 'خروجی میزکار ممکن نشد' : 'Workspace export failed'}: ${describeImportError(error, fa() ? 'fa' : 'en')}`);
    }
    closeMenus();
  });

  on(importInput, 'change', async (event) => {
    const file = event.target?.files?.[0];
    await importFile(file);
    if (event.target) event.target.value = '';
    closeMenus();
  });

  const hasFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const setActive = (active) => {
    if (!dropTarget?.classList) return;
    dropTarget.classList.toggle('workspace-drop-active', active);
    if (dropTarget.style) dropTarget.style.outline = active ? '2px dashed #2962ff' : '';
  };
  on(dropTarget, 'dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    setActive(true);
  });
  on(dropTarget, 'dragleave', (event) => {
    if (event.target === dropTarget) setActive(false);
  });
  on(dropTarget, 'drop', async (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setActive(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (!isJsonFile(file)) {
      report({ ok: false, error: new WorkspaceFileError('WRONG_TYPE', { detail: fa() ? 'فقط فایل JSON میزکار را می‌توان رها کرد' : 'only a workspace JSON file can be dropped here' }) });
      return;
    }
    await importFile(file);
  });

  return Object.assign(io, {
    importFile,
    destroy() {
      for (const [el, type, fn] of listeners) el.removeEventListener(type, fn);
      listeners.length = 0;
    },
  });
}
