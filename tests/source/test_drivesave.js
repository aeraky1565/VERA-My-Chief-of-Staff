// Saving files to Drive (DriveSave.js): each kind of upload goes to its folder in VERA › Docs › Files
// (notes, vault, prescriptions, parking, check), a Config row can point a kind elsewhere, a folder
// that's gone is made again inside Docs › Files and remembered, Google's errors come back in plain
// words with what to do, the check asks for the Drive permission and fails loudly from the editor,
// a note's picture follows it into and out of the Vault, and the saves report the reason.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const DS = read('DriveSave.js'), SET = read('Settings.js'), WEB = read('WebApp.js'), NOTES = read('Notes.js'), EYES = read('Eyes.js'), AR = read('AirportRide.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

let HEALTH = [];
let PROPS, CALLS, N, GONE, CONFIG, FILESMETA, ASKED;
const S = {
  Logger: { log() {} }, console: { log() {} }, JSON, Object, String, Date,
  ScriptApp: { AuthMode: { FULL: 'FULL' }, requireScopes: (m, sc) => { ASKED.push(sc); } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] == null ? null : PROPS[k], setProperty: (k, v) => { PROPS[k] = v; }, deleteProperty: k => { delete PROPS[k]; } }) },
  Utilities: { newBlob: (d, m, n) => ({ getName: () => n }) },
  veraSettingId_: k => CONFIG[k] || '',
  recordApiHealth_: (src, ok, d) => { HEALTH.push({ src, ok, d }); },
  Drive: { Files: {
    create: (meta, blob) => { CALLS.push({ create: meta }); if (meta.parents && GONE.indexOf(meta.parents[0]) !== -1) throw new Error('File not found: ' + meta.parents[0] + '.');
      const id = (meta.mimeType ? 'FOLDER-' : 'FILE-') + (++N); FILESMETA[id] = { name: meta.name, parents: meta.parents || [] }; return { id }; },
    get: (id) => { CALLS.push({ get: id }); if (GONE.indexOf(id) !== -1) throw new Error('File not found: ' + id); return Object.assign({ id, trashed: false }, FILESMETA[id] || {}); },
    update: (meta, id, blob, opt) => { CALLS.push({ update: id, opt }); const f = FILESMETA[id]; f.parents = f.parents.filter(p => opt.removeParents.split(',').indexOf(p) === -1).concat([opt.addParents]); return { id }; },
    remove: id => { CALLS.push({ remove: id }); } } },
};
vm.createContext(S);
vm.runInContext(SET.slice(SET.indexOf('var VERA_STATE_BUNDLES_'), SET.indexOf('\n// ', SET.indexOf('function veraStateSet_'))), S);
vm.runInContext(DS, S);
const IDS = S.VERA_DRIVE_IDS_, FILES_ID = S.VERA_DRIVE_FILES_ID_;
const reset = () => { PROPS = {}; CALLS = []; N = 0; GONE = []; CONFIG = {}; ASKED = [];
  FILESMETA = { [FILES_ID]: { name: 'Files', parents: ['DOCS'] }, DOCS: { name: 'Docs', parents: ['VERA'] }, VERA: { name: 'VERA', parents: [] } };
  Object.keys(IDS).forEach(k => { FILESMETA[IDS[k]] = { name: S.VERA_DRIVE_FOLDERS_[k], parents: [FILES_ID] }; }); };
const blob = { getName: () => 'pic.jpg' };
const parentOf = id => FILESMETA[id] && FILESMETA[id].parents[0];

console.log('\nthe folders');
reset();
check('five kinds, each with its folder in Docs › Files', JSON.stringify(Object.keys(S.VERA_DRIVE_FOLDERS_)) === '["notes","vault","prescriptions","parking","check"]' &&
  S.VERA_DRIVE_FOLDERS_.vault === 'Vault' && S.VERA_DRIVE_FOLDERS_.parking === 'Parking Spots' && Object.keys(IDS).every(k => /^[\w-]{25,}$/.test(IDS[k])));
let id = S.veraDriveSave_('notes', blob);
check('a note picture goes into Notes, no folder made', parentOf(id) === IDS.notes && CALLS.filter(c => c.create).length === 1);
check('each kind into its own folder', ['vault', 'prescriptions', 'parking'].every(k => parentOf(S.veraDriveSave_(k, blob)) === IDS[k]));
let err = ''; try { S.veraDriveSave_('receipts', blob); } catch (e) { err = e.message; }
check('a kind with no folder is refused', /No Drive folder for "receipts"/.test(err));
CONFIG.drive_folder_parking = 'MY-OTHER-FOLDER';
check('a Config row points a kind elsewhere', parentOf(S.veraDriveSave_('parking', blob)) === 'MY-OTHER-FOLDER');

console.log('\na folder that\'s gone');
reset(); GONE = [IDS.vault];
try { id = S.veraDriveSave_('vault', blob); } catch (e) { id = ''; }
const remade = S.veraDriveFolders_().vault;
check('Vault was deleted: it\'s made again inside Docs › Files, remembered, and the picture saved there', remade && FILESMETA[remade].name === 'Vault' && parentOf(remade) === FILES_ID && parentOf(id) === remade, JSON.stringify(CALLS));
CALLS = [];
S.veraDriveSave_('vault', blob);
check('…the next save goes straight to the new one', CALLS.length === 1 && CALLS[0].create.parents[0] === remade);
reset(); GONE = [IDS.notes];
let fixed = S.veraDriveSetup();
check('Fix folders: makes again only the missing one', fixed.length === 5 && CALLS.filter(c => c.create).length === 1 && fixed.find(f => f.kind === 'notes').id !== IDS.notes && fixed.find(f => f.kind === 'vault').id === IDS.vault);
CALLS = [];
S.veraDriveSetup();
check('…and running it again makes nothing', CALLS.filter(c => c.create).length === 0);

console.log('\nwhere they are');
reset();
let where = S.veraDriveWhere_();
check('all five are in Docs › Files', where.length === 5 && where.every(w => w.made && w.inPlace && /drive\.google\.com\/drive\/folders\//.test(w.url)), JSON.stringify(where));
FILESMETA[IDS.parking].parents = ['VERA'];
where = S.veraDriveWhere_();
check('one moved out shows where it is', where.find(w => w.kind === 'parking').inPlace === false && /VERA/.test(where.find(w => w.kind === 'parking').parentName));

console.log('\nthe Vault');
reset();
const pic = S.veraDriveSave_('notes', blob);
S.veraDriveMove_(pic, 'vault');
check('a note moved into the Vault takes its picture to Vault', parentOf(pic) === IDS.vault && FILESMETA[pic].parents.length === 1);
S.veraDriveMove_(pic, 'notes');
check('…and back out to Notes', parentOf(pic) === IDS.notes);
check('Vault notes can have pictures, saved into Vault', !/The Vault is text only/.test(NOTES) && /veraDriveSave_\(f\.note\.vault \? 'vault' : NT_PICTURES_FOLDER_,/.test(NOTES));
check('update_note moves the picture when a note goes in or out of the Vault, and a failed move doesn\'t stop the save', /veraDriveMove_\(note\.picture, vault \? 'vault' : 'notes'\)/.test(WEB) && /picture not moved \(non-fatal\)/.test(WEB));
check('the note screen offers a picture on a Vault note once it\'s shown', /\(!n\.vault\|\|shown\)&&!n\.picture&&h\('label',\{className:'btn nq-attach'\}/.test(APP) && /pic&&\(!n\.vault\|\|shown\)&&h\('img'/.test(APP));

console.log('\nin plain words');
const LIVE = 'You do not have permission to call drive.files.create. Required permissions: https://www.googleapis.com/auth/drive.file. For more information, see https://developers.google.com/apps-script/guides/support/troubleshooting#authorization-is-required';
check('Google\'s wording → run veraDriveCheck and Allow', /pick veraDriveCheck, press Run/.test(S.veraDriveErrorText_(LIVE)) && /choose Allow/.test(S.veraDriveErrorText_('Request had insufficient authentication scopes.')));
check('…also without the help link', /choose Allow/.test(S.veraDriveErrorText_('You do not have permission to call drive.files.create. Required permissions: https://www.googleapis.com/auth/drive.')));
check('a missing permission isn\'t "fixed" by making a folder again', S.veraDriveFolderRefused_(LIVE) === false && S.veraDriveFolderRefused_('File not found: X') === true);
check('anything else is passed on, short', /^Couldn’t save to Drive: Rate limit/.test(S.veraDriveErrorText_('Rate limit exceeded')) && S.veraDriveErrorText_('x'.repeat(500)).length < 200);

console.log('\nthe check');
reset();
let r = S.veraDriveCheckResult_();
check('saves a test file into _VERA check and removes it → ok', r.ok === true && CALLS.some(c => c.create && c.create.parents && c.create.parents[0] === IDS.check) && CALLS.some(c => c.remove), JSON.stringify(r));
const scopeErr = new Error(LIVE);
const realCreate = S.Drive.Files.create;
S.Drive.Files.create = () => { throw scopeErr; };
r = S.veraDriveCheckResult_();
check('when it can\'t: ok false, Google\'s error and the fix', r.ok === false && /Required permissions/.test(r.error) && /veraDriveCheck/.test(r.fix));
let thrown = ''; try { S.veraDriveCheck(); } catch (e) { thrown = e.message; }
check('run from the editor it asks Google for full Drive first, then fails loudly', ASKED.length === 1 && ASKED[0].join() === 'https://www.googleapis.com/auth/drive' && /choose Allow/.test(thrown) && /Required permissions/.test(thrown), JSON.stringify(ASKED));
S.Drive.Files.create = realCreate;
check('it can be run from the editor (no trailing underscore)', /\nfunction veraDriveCheck\(\)/.test(DS) && /\nfunction veraDriveSetup\(\)/.test(DS));

console.log('\nthe saves that use it');
check('note picture: the reason, not a crash', /catch \(e\) \{ Logger\.log\('note_picture: ' \+ e\.message\); return \{ ok: false, error: veraDriveErrorText_\(e\.message\) \}; \}/.test(NOTES));
check('where you parked: into parking, with the reason on failure', /var AR_SPOT_FOLDER_ = 'parking'/.test(AR) && /catch \(e\) \{ Logger\.log\('ar_spot: ' \+ e\.message\); return \{ ok: false, error: veraDriveErrorText_\(e\.message\) \}; \}/.test(AR));
check('prescription: into prescriptions, saved even when only the photo fails', /var EY_FOLDER_ = 'prescriptions'/.test(EYES) && /photoError = veraDriveErrorText_\(e\.message\); \}/.test(EYES) && /photoError: photoError/.test(EYES));

check('each check lands in API health as drive:save, ok or failing with the fix', HEALTH.some(h => h.src === 'drive:save' && h.ok === true) && HEALTH.some(h => h.src === 'drive:save' && h.ok === false && /choose Allow/.test(h.d)), JSON.stringify(HEALTH));
check('…listed as a daily source with what it is', /'drive:save':\s+\{ cad: 'daily',\s+what: 'Saving uploads to Drive/.test(read('System.js')));

console.log('\nnightly');
let fl = S.veraDriveFlags_({ ok: true }, [{ kind: 'notes', name: 'Notes', made: true, inPlace: true }, { kind: 'parking', name: 'Parking Spots', made: true, inPlace: false }]);
check('all good (a folder moved elsewhere still works): no flags', Object.keys(fl).length === 0, JSON.stringify(fl));
fl = S.veraDriveFlags_({ ok: false, error: LIVE, fix: S.veraDriveErrorText_(LIVE) }, []);
check('a test save fails: one High flag with the fix and where to look', fl['DRIVE|SAVE'] && fl['DRIVE|SAVE'].urgency === 'High' && /choose Allow/.test(fl['DRIVE|SAVE'].reason) && /System › Checks › Checks › Drive saving/.test(fl['DRIVE|SAVE'].reason));
fl = S.veraDriveFlags_({ ok: true }, [{ kind: 'vault', name: 'Vault', made: false }]);
check('a folder that\'s gone: its own flag, pointing at Fix folders', fl['DRIVE|FOLDER|vault'] && /Fix folders/.test(fl['DRIVE|FOLDER|vault'].reason) && Object.keys(fl).every(k => k.indexOf('DRIVE|') === 0));
check('the nightly step raises them through the keyed flags (so they clear once fixed)', /upsertKeyedFlags_\(sh, 'DRIVE\|', 'Drive saving', wanted,/.test(DS) && /S\('checkDriveSaving_', 3/.test(read('NightlyRunner.js')) && /prefix: 'DRIVE\|'/.test(read('FlagsTasks.js')));

console.log('\nwiring');
check('DRIVE bundle declared', /DRIVE:\s*\['DRIVE_FOLDERS'\]/.test(SET));
check('drive_check and drive_setup routes, owner only', /case 'drive_check':\s+return jsonOut_\(webDriveCheck_\(\)\)/.test(WEB) && /case 'drive_setup':\s+return jsonOut_\(webDriveSetup_\(\)\)/.test(WEB) &&
  (DS.match(/if \(typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_\(\)\) return peopleOwnerOnly_\(\);/g) || []).length === 2);
check('System › Checks › Checks lists the folders with Check and Fix folders (not on API health)', /cur==='id_check'&&h\(SysDriveCheck,/.test(APP) && !/cur==='api_health'&&h\(SysDriveCheck/.test(APP) && /sys-drive-setup/.test(APP) && /sys-drive-folders/.test(APP));
check('no name lookup is left in the folder code', !/Drive\.Files\.list/.test(DS));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
