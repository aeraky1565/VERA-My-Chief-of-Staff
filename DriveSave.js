// ============================================================
// VERA — DriveSave.js
// Saving a file VERA makes (a prescription photo, a note's picture, where you parked) into a folder
// of its own in Drive. VERA can otherwise only read Drive (drive.readonly), so this uses the Drive
// service with the narrow "files this app creates" permission (drive.file): VERA writes only into
// files and folders it made itself, never the rest of your Drive.
//
// WHY THE FOLDER ID IS REMEMBERED. drive.readonly lets VERA *see* every folder, so looking a folder
// up by name can find one VERA didn't make (yours, a copy, one from an older deployment) and Drive
// then refuses the upload. So VERA makes its own folder once and remembers its id (state bundle
// DRIVE). If Drive ever refuses a remembered folder, VERA makes a fresh one and tries once more.
//
// WHEN SAVING FAILS WITH "insufficient authentication scopes": the deployment was approved before
// drive.file was added. Open the Apps Script project, run veraDriveCheck, and approve once.
// ============================================================

var VERA_DRIVE_FOLDER_MIME_ = 'application/vnd.google-apps.folder';
var VERA_DRIVE_FILE_SCOPE_ = 'https://www.googleapis.com/auth/drive.file';
// Google's wordings for "the owner hasn't approved drive.file yet" (a new folder can't help).
var VERA_DRIVE_NEEDS_OK_ = /authentication scopes|authorization is required|authorization-is-required|do not have permission to call|Required permissions|has not granted/i;

function veraDriveFolders_() {
  try { return JSON.parse(veraStateGet_('DRIVE').DRIVE_FOLDERS || '{}') || {}; } catch (e) { return {}; }
}
function veraDriveRemember_(name, id) {
  var m = veraDriveFolders_();
  if (id) m[name] = id; else delete m[name];
  veraStateSet_('DRIVE', { DRIVE_FOLDERS: JSON.stringify(m) });
}

/** The id of VERA's own folder by that name: the one it remembers, else a new one it makes and remembers. */
function veraDriveFolderId_(name) {
  var known = veraDriveFolders_()[name];
  if (known) return known;
  var id = Drive.Files.create({ name: name, mimeType: VERA_DRIVE_FOLDER_MIME_ }, null, { fields: 'id' }).id;
  veraDriveRemember_(name, id);
  return id;
}

/** Pure: does Drive's error mean the folder (not the permission grant) is the problem? */
function veraDriveFolderRefused_(msg) {
  var m = String(msg || '');
  return !VERA_DRIVE_NEEDS_OK_.test(m) && /(insufficient ?permissions?|not have sufficient permissions|file not found|notFound|403|404)/i.test(m);
}

/** Saves a blob into VERA's folder by that name → the new file's id. Retries once in a fresh folder if Drive refuses the old one. */
function veraDriveSave_(folderName, blob) {
  var put = function() { return Drive.Files.create({ name: blob.getName(), parents: [veraDriveFolderId_(folderName)] }, blob, { fields: 'id' }).id; };
  try { return put(); }
  catch (e) {
    if (!veraDriveFolderRefused_(e && e.message)) throw e;
    Logger.log('veraDriveSave_: Drive refused folder "' + folderName + '" (' + e.message + '); making a new one');
    veraDriveRemember_(folderName, '');
    return put();
  }
}

/** Pure: Google's error in plain words, with what to do. */
function veraDriveErrorText_(msg) {
  var m = String(msg || '');
  if (VERA_DRIVE_NEEDS_OK_.test(m))
    return 'VERA hasn’t been given permission to save files in Drive yet. In the Apps Script project on a computer, pick veraDriveCheck, press Run, tick the Drive box (or Select all) and choose Allow. Then press Check again.';
  if (/permission|forbidden|403/i.test(m)) return 'Drive refused the save (permission). Run veraDriveCheck in the Apps Script project to see why.';
  return 'Couldn’t save to Drive: ' + m.slice(0, 160);
}

/**
 * Run from the Apps Script editor on a computer: it shows Google's approval screen if a permission is
 * missing (the phone editor often doesn't). The result is logged, and a failed check stops with the
 * error, so the run shows Failed in Executions instead of looking fine.
 */
function veraDriveCheck() {
  // Google lets you untick single permissions when approving; a skipped one is never asked again on
  // its own. requireScopes asks for exactly the missing one (in the editor it opens the approval
  // screen), so running this is enough to fix it.
  try { if (ScriptApp.requireScopes) ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [VERA_DRIVE_FILE_SCOPE_]); }
  catch (e) { console.log('requireScopes: ' + e.message); throw e; }
  var r = veraDriveCheckResult_();
  console.log(JSON.stringify(r));
  if (!r.ok) throw new Error(r.fix + ' — Google said: ' + r.error);
  return r;
}

/** Saves and deletes a tiny test file in VERA's folder → { ok, folder, error, fix }. Never throws. */
function veraDriveCheckResult_() {
  var folder = 'VERA checks';
  try {
    var id = veraDriveSave_(folder, Utilities.newBlob('VERA can save here. ' + new Date().toISOString(), 'text/plain', 'vera-drive-check.txt'));
    try { Drive.Files.remove(id); } catch (e) { try { Drive.Files.update({ trashed: true }, id); } catch (e2) {} }
    return { ok: true, folder: folder, note: 'VERA can save files to its own Drive folders.' };
  } catch (e) {
    return { ok: false, folder: folder, error: String(e && e.message || e).slice(0, 300), fix: veraDriveErrorText_(e && e.message) };
  }
}

/** GET drive_check (owner only). */
function webDriveCheck_() {
  if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return peopleOwnerOnly_();
  var r = veraDriveCheckResult_(); r.ok = r.ok === true; return Object.assign({ checked: true }, r);
}
