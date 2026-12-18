'use strict';
/**
 * Auto-update hook — DISABLED by default and Owner-gated.
 *
 * No updater library is a dependency and this module performs no network
 * request. It only decides whether an update check would be allowed. Turning
 * updates on needs all of:
 *   1. the owner's explicit decision (RADAR_DESKTOP_AUTO_UPDATE=1 at run time),
 *   2. a code-signed build (build-info.json "signed": true, written by the
 *      signing pipeline, which is itself Owner-gated),
 *   3. an https feed URL baked into build-info.json.
 * Even then it returns `wouldCheck: true` and stops: wiring a real updater
 * (e.g. electron-updater) is a separate, reviewed change.
 */
function updatePolicy({ requested = false, buildInfo = {} } = {}) {
  const reasons = [];
  if (!requested) reasons.push('not-requested (RADAR_DESKTOP_AUTO_UPDATE is not 1)');
  if (buildInfo.signed !== true) reasons.push('unsigned-build');
  let feedOk = false;
  try {
    feedOk = new URL(buildInfo.updateFeed ?? '').protocol === 'https:';
  } catch {
    feedOk = false;
  }
  if (!feedOk) reasons.push('no-https-feed');
  return Object.freeze({ enabled: false, wouldCheck: reasons.length === 0, reasons, status: 'owner-gated' });
}

module.exports = { updatePolicy };
