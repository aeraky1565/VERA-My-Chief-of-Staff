// ============================================================
// VERA — DriveSave.js
// Saving a file VERA keeps (a note's picture, a Vault note's picture, a prescription photo, where you
// parked) into its folder in VERA › Docs › Files:
//
//   notes → Notes · vault → Vault · prescriptions → Prescriptions · parking → Parking Spots · check → _VERA check
//
// VERA has full Drive access (the "drive" permission) so it writes straight into folders you made.
// Change a folder by setting Config drive_folder_<kind> to its link; a folder that's gone is made again
// inside Docs › Files.
//
// WHEN SAVING FAILS WITH "Required permissions" / "insufficient authentication scopes": the deployment
// was approved before full Drive access was asked for. On a computer, open the Apps Script project, run
// veraDriveCheck, and choose Allow (it asks for exactly that permission).
// ============================================================

var VERA_DRIVE_FOLDER_MIME_ = 'application/vnd.google-apps.folder';
var VERA_DRIVE_FILE_SCOPE_ = 'https://www.googleapis.com/auth/drive';
// Google's wordings for "the owner hasn't approved drive.file yet" (a new folder can't help).
var VERA_DRIVE_NEEDS_OK_ = /authentication scopes|authorization is required|authorization-is-required|do not have permission to call|Required permissions|has not granted/i;

// Where each kind of upload goes: folders in VERA › Docs › Files. Each one's id is the Config row
// drive_folder_<kind> if you set one (a pasted folder link works), else the folder made for it on
// Nov 30, 2026. VERA has full Drive access (drive), so it writes straight into folders you made.
// A folder that's gone (deleted, trashed) is made again inside Docs › Files and remembered.
var VERA_DRIVE_FOLDERS_ = { notes: 'Notes', vault: 'Vault', prescriptions: 'Prescriptions', parking: 'Parking Spots', check: '_VERA check' };
var VERA_DRIVE_IDS_ = { notes: '1lgn20kmd6fgEewH4pOd-5eT0WSeRNoPw', vault: '1ZK9eCmyNUVH4pGe5wUiIUJ8dz76rj3MF', prescriptions: '1GYDk32oABRM2Ujsk1lpD8CFFOJ6HCV8J',
  parking: '1AZU93moKOzri0imWughgmrzwru-jFo5K', check: '1JhSGFYqkrswHPrqQli4f5jdopC49KAny' };
var VERA_DRIVE_FILES_ID_ = '1UJPRuop0ntOakTj72-7WJR7auOoUOadS';   // VERA › Docs › Files (Config drive_folder_files)
var VERA_DRIVE_HOME_ = ['Files', 'Docs'];

function veraDriveFolders_() {
  try { return JSON.parse(veraStateGet_('DRIVE').DRIVE_FOLDERS || '{}') || {}; } catch (e) { return {}; }
}
function veraDriveRemember_(key, id) {
  var m = veraDriveFolders_();
  if (id) m[key] = id; else delete m[key];
  veraStateSet_('DRIVE', { DRIVE_FOLDERS: JSON.stringify(m) });
}
function veraDriveConfigId_(kind) { try { return typeof veraSettingId_ === 'function' ? veraSettingId_('drive_folder_' + kind) : ''; } catch (e) { return ''; } }

/** The folder for one kind of upload: Config, then one VERA had to make again, then the built-in one. */
function veraDriveFolderId_(kind) {
  var name = VERA_DRIVE_FOLDERS_[kind];
  if (!name) throw new Error('No Drive folder for "' + kind + '"');
  return veraDriveConfigId_(kind) || veraDriveFolders_()[kind] || VERA_DRIVE_IDS_[kind];
}

/** Makes a kind's folder again inside Docs › Files (when its folder is gone) and remembers it. */
function veraDriveRemake_(kind) {
  var parent = veraDriveConfigId_('files') || VERA_DRIVE_FILES_ID_;
  var id = Drive.Files.create({ name: VERA_DRIVE_FOLDERS_[kind], mimeType: VERA_DRIVE_FOLDER_MIME_, parents: [parent] }, null, { fields: 'id' }).id;
  veraDriveRemember_(kind, id);
  return id;
}

function veraDriveUrl_(id) { return 'https://drive.google.com/drive/folders/' + id; }

/** Run from the editor, or Set up folders in System › Checks: makes again any upload folder that's gone → [{kind, name, id, url}]. */
function veraDriveSetup() {
  return Object.keys(VERA_DRIVE_FOLDERS_).map(function(k) {
    var id = veraDriveFolderId_(k), ok = false;
    try { var f = Drive.Files.get(id, { fields: 'id,trashed' }); ok = !!f && !f.trashed; } catch (e) { ok = false; }
    if (!ok) id = veraDriveRemake_(k);
    return { kind: k, name: VERA_DRIVE_FOLDERS_[k], id: id, url: veraDriveUrl_(id) };
  });
}

/** Where each upload folder is now (VERA can read all of Drive) → [{kind, name, url, made, parentName, inPlace}]. */
function veraDriveWhere_() {
  var nameOf = function(id) { try { var f = Drive.Files.get(id, { fields: 'name,parents,trashed' }); return f; } catch (e) { return null; } };
  return Object.keys(VERA_DRIVE_FOLDERS_).map(function(k) {
    var id = veraDriveFolderId_(k), row = { kind: k, name: VERA_DRIVE_FOLDERS_[k], url: id ? veraDriveUrl_(id) : '', made: !!id, parentName: '', inPlace: false };
    if (!id) return row;
    var f = nameOf(id);
    if (!f || f.trashed) { row.made = false; row.url = ''; return row; }
    var p = f.parents && f.parents[0] ? nameOf(f.parents[0]) : null, gp = p && p.parents && p.parents[0] ? nameOf(p.parents[0]) : null;
    row.parentName = (gp ? gp.name + ' › ' : '') + (p ? p.name : 'My Drive');
    row.inPlace = !!(p && gp && p.name === VERA_DRIVE_HOME_[0] && gp.name === VERA_DRIVE_HOME_[1]);
    return row;
  });
}

/** Moves a file VERA made into its folder for another kind (a note picture into or out of the Vault). */
function veraDriveMove_(fileId, kind) {
  var target = veraDriveFolderId_(kind), f = Drive.Files.get(fileId, { fields: 'parents' }), from = (f.parents || []).filter(function(p) { return p !== target; });
  if (!from.length && (f.parents || []).indexOf(target) !== -1) return fileId;
  Drive.Files.update({}, fileId, null, { addParents: target, removeParents: from.join(','), fields: 'id' });
  return fileId;
}

/** Pure: does Drive's error mean the folder (not the permission grant) is the problem? */
function veraDriveFolderRefused_(msg) {
  var m = String(msg || '');
  return !VERA_DRIVE_NEEDS_OK_.test(m) && /(insufficient ?permissions?|not have sufficient permissions|file not found|notFound|403|404)/i.test(m);
}

/** Saves a blob into VERA's folder for that kind (notes, vault, prescriptions, parking, check) → the new file's id. Retries once in a fresh folder if Drive refuses the old one. */
function veraDriveSave_(kind, blob) {
  if (!VERA_DRIVE_FOLDERS_[kind]) throw new Error('No Drive folder for "' + kind + '"');
  var folderName = kind;
  var put = function() { return Drive.Files.create({ name: blob.getName(), parents: [veraDriveFolderId_(kind)] }, blob, { fields: 'id' }).id; };
  try { return put(); }
  catch (e) {
    if (!veraDriveFolderRefused_(e && e.message)) throw e;
    Logger.log('veraDriveSave_: Drive refused folder "' + folderName + '" (' + e.message + '); making it again in Docs › Files');
    veraDriveRemake_(kind);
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
/** API health: one line per save or check (System › Checks › API health › drive:save). Never throws. */
function veraDriveHealth_(ok, detail) { try { if (typeof recordApiHealth_ === 'function') recordApiHealth_('drive:save', ok, String(detail || '').slice(0, 200)); } catch (e) {} }

function veraDriveCheckResult_() {
  var folder = 'check';
  try {
    var id = veraDriveSave_(folder, Utilities.newBlob('VERA can save here. ' + new Date().toISOString(), 'text/plain', 'vera-drive-check.txt'));
    try { Drive.Files.remove(id); } catch (e) { try { Drive.Files.update({ trashed: true }, id); } catch (e2) {} }
    veraDriveHealth_(true, 'test save in _VERA check');
    return { ok: true, folder: folder, note: 'VERA can save to its folders in Docs › Files.' };
  } catch (e) {
    veraDriveHealth_(false, veraDriveErrorText_(e && e.message));
    return { ok: false, folder: folder, error: String(e && e.message || e).slice(0, 300), fix: veraDriveErrorText_(e && e.message) };
  }
}

/** GET drive_check (owner only). */
function webDriveCheck_() {
  if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return peopleOwnerOnly_();
  var r = veraDriveCheckResult_(); r.ok = r.ok === true;
  try { r.folders = veraDriveWhere_(); } catch (e) { r.folders = []; }
  return Object.assign({ checked: true }, r);
}

/** POST drive_setup (owner only): make the upload folders → { ok, folders }. */
function webDriveSetup_() {
  if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return peopleOwnerOnly_();
  try { veraDriveSetup(); return { ok: true, folders: veraDriveWhere_() }; }
  catch (e) { return { ok: false, error: veraDriveErrorText_(e && e.message), raw: String(e && e.message || e).slice(0, 300) }; }
}

// ---- nightly -------------------------------------------------------------------------------------

/**
 * Pure: the flags for a check result and the folder list. DRIVE|SAVE when a test save fails (with
 * the fix), DRIVE|FOLDER|<kind> for a folder that's gone. A folder outside Docs › Files still works,
 * so it raises nothing.
 */
function veraDriveFlags_(res, folders) {
  var out = {};
  if (res && res.ok === false) out['DRIVE|SAVE'] = { flag: 'VERA can’t save files to Drive', reason: (res.fix || 'Saving to Drive failed.') + (res.error ? ' Google said: ' + String(res.error).slice(0, 160) : '') +
    ' Note pictures, prescription photos and parking photos won’t save until this is fixed (System › Checks › Checks › Drive saving).', urgency: 'High' };
  (folders || []).forEach(function(f) {
    if (!f.made) out['DRIVE|FOLDER|' + f.kind] = { flag: 'The ' + f.name + ' folder is gone from Drive', reason: 'Uploads for ' + f.name + ' have nowhere to go. Tap Fix folders in System › Checks › Checks › Drive saving to make it again in Docs › Files.', urgency: 'Medium' };
  });
  return out;
}

/** Nightly: a test save and the folder list; flags when saving breaks, cleared once it works again. */
function checkDriveSaving_() {
  var res = veraDriveCheckResult_(), folders = [];
  try { folders = veraDriveWhere_(); } catch (e) { folders = []; }
  var wanted = veraDriveFlags_(res, folders), sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (sh) upsertKeyedFlags_(sh, 'DRIVE|', 'Drive saving', wanted, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  return { ok: res.ok, flags: Object.keys(wanted).length };
}
