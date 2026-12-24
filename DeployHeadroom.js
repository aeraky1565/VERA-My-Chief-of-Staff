// ============================================================
// VERA — DeployHeadroom.js (#315)
// Apps Script keeps at most 200 versions per project, and its API has no way to delete one: they're
// cleared by hand in the editor's Project History. At the ceiling a release fails (Dec 24, 2026).
// The deploy workflow reads the count on every run and writes it into DeployInfo.js, a file it makes
// just before `clasp push` (never committed): var VERA_DEPLOY_INFO_ = {versions, at, sha}.
// Nightly, VERA raises one System flag from 180 versions on, and resolves it once a later run reports
// fewer (after clearing, the next release or the Sunday reconcile brings the new count).
// ============================================================

var DH_PREFIX_ = 'APPSVER|';
var DH_KEY_ = 'APPSVER|ceiling';
var DH_WARN_AT_ = 180;
var DH_CEILING_ = 200;

/** What the last deploy run reported, or null when this code wasn't pushed by the workflow. */
function dhInfo_() {
  try { return typeof VERA_DEPLOY_INFO_ !== 'undefined' && VERA_DEPLOY_INFO_ ? VERA_DEPLOY_INFO_ : null; } catch (e) { return null; }
}

/** Pure: the System flag for a version count, keyed for upsertKeyedFlags_; {} below DH_WARN_AT_. */
function dhFlags_(info, today) {
  var n = info ? Number(info.versions) : NaN;
  if (!(n >= DH_WARN_AT_)) return {};
  var left = Math.max(0, DH_CEILING_ - n), out = {};
  out[DH_KEY_] = {
    flag: '🧱 Apps Script: ' + n + ' of ' + DH_CEILING_ + ' versions used',
    reason: (left ? left + ' release' + (left === 1 ? '' : 's') + ' left before releases stop. ' : 'Releases are blocked until versions are cleared. ') +
      'Open the VERA project in the Apps Script editor › Project History and delete old versions (there’s no way to do it automatically). ' +
      'The flag clears after the next release or the Sunday check' + (info.at ? '. Counted ' + info.at : '') + '.',
    urgency: n >= 195 ? 'High' : 'Medium',
    due: today
  };
  return out;
}

/** Nightly: raise or resolve the flag. → the count it saw, or null. Never throws. */
function checkDeployHeadroom_() {
  try {
    var info = dhInfo_(), sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (!info || !sheet) return info ? Number(info.versions) : null;   // no count → leave any flag as it is
    var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    upsertKeyedFlags_(sheet, DH_PREFIX_, 'System', dhFlags_(info, today), today);
    return Number(info.versions);
  } catch (e) { Logger.log('checkDeployHeadroom_: ' + e.message); return null; }
}
