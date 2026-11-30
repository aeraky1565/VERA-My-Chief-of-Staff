// Saving files to Drive (DriveSave.js): VERA makes its own folder and remembers its id, so a folder
// of yours with the same name is never picked (drive.readonly sees it, drive.file can't write to it);
// a refused folder is replaced once; Google's errors come back in plain words with what to do; the
// check saves and removes a test file; note pictures, prescription photos and where-you-parked
// photos report the reason, and a prescription still saves when only its photo fails.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const DS = read('DriveSave.js'), SET = read('Settings.js'), WEB = read('WebApp.js'), NOTES = read('Notes.js'), EYES = read('Eyes.js'), AR = read('AirportRide.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

let PROPS, CALLS, REFUSE, N;
let ASKED = [];
const S = {
  ScriptApp: { AuthMode: { FULL: 'FULL' }, requireScopes: (m, sc) => { ASKED.push(sc); } },
  Logger: { log() {} }, JSON, Object, String, Date,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => PROPS[k] == null ? null : PROPS[k], setProperty: (k, v) => { PROPS[k] = v; }, deleteProperty: k => { delete PROPS[k]; } }) },
  Utilities: { newBlob: (d, m, n) => ({ getName: () => n }) },
  Drive: { Files: {
    list: q => { CALLS.push({ list: q }); return { files: [{ id: 'THEIRS' }] }; },
    create: (meta, blob) => { CALLS.push({ create: meta }); if (meta.parents && REFUSE(meta.parents[0])) throw new Error('The user does not have sufficient permissions for file ' + meta.parents[0] + '.');
      return { id: (meta.mimeType ? 'FOLDER-' : 'FILE-') + (++N) }; },
    remove: id => { CALLS.push({ remove: id }); } } },
};
vm.createContext(S);
vm.runInContext(SET.slice(SET.indexOf('var VERA_STATE_BUNDLES_'), SET.indexOf('\n// ', SET.indexOf('function veraStateSet_'))), S);
vm.runInContext(DS, S);
const reset = refuse => { PROPS = {}; CALLS = []; N = 0; REFUSE = refuse || (() => false); };
const blob = { getName: () => 'pic.jpg' };

console.log('\nthe folder');
reset();
let id = S.veraDriveSave_('VERA Notes pictures', blob);
check('first save: VERA makes its own folder (never the one of yours with that name) and saves into it', id === 'FILE-2' && !CALLS.some(c => c.list) && CALLS[1].create.parents[0] === 'FOLDER-1', JSON.stringify(CALLS));
check('…and remembers it', S.veraDriveFolders_()['VERA Notes pictures'] === 'FOLDER-1');
CALLS = [];
S.veraDriveSave_('VERA Notes pictures', blob);
check('the next save goes straight into the remembered folder', CALLS.length === 1 && CALLS[0].create.parents[0] === 'FOLDER-1');
reset(p => p === 'OLD');
S.veraDriveRemember_('VERA Eyes', 'OLD');
try { id = S.veraDriveSave_('VERA Eyes', blob); } catch (e) { id = 'threw: ' + e.message; }
check('Drive refuses the remembered folder: a fresh one is made and the save tried once more', id === 'FILE-2' && S.veraDriveFolders_()['VERA Eyes'] === 'FOLDER-1', JSON.stringify(CALLS));
reset(() => true);
let err = ''; try { S.veraDriveSave_('VERA Eyes', blob); } catch (e) { err = e.message; }
check('refused again: no third try, the error comes back', /sufficient permissions/.test(err) && CALLS.filter(c => c.create && c.create.parents).length === 2);
reset();
const scopeErr = new Error('Request had insufficient authentication scopes.');
S.Drive.Files.create = () => { CALLS.push('x'); throw scopeErr; };
err = ''; try { S.veraDriveSave_('VERA Eyes', blob); } catch (e) { err = e.message; }
check('a missing permission grant isn\'t retried (a new folder wouldn\'t help)', /authentication scopes/.test(err) && CALLS.length === 1);

console.log('\nin plain words');
check('missing grant → run veraDriveCheck and approve', /pick veraDriveCheck, press Run, tick the Drive box \(or Select all\) and choose Allow/.test(S.veraDriveErrorText_('Request had insufficient authentication scopes.')));
check('…also "authorization is required"', /choose Allow/.test(S.veraDriveErrorText_('Authorization is required to perform that action.')));
const LIVE = 'You do not have permission to call drive.files.create. Required permissions: https://www.googleapis.com/auth/drive.file. For more information, see https://developers.google.com/apps-script/guides/support/troubleshooting#authorization-is-required';
check('Google\'s actual wording from the live check → the approve-once steps', /pick veraDriveCheck, press Run, tick the Drive box \(or Select all\) and choose Allow/.test(S.veraDriveErrorText_(LIVE)), S.veraDriveErrorText_(LIVE));
check('…the same wording without the help link', /choose Allow/.test(S.veraDriveErrorText_('You do not have permission to call drive.files.create. Required permissions: https://www.googleapis.com/auth/drive.file.')));
check('…and it isn\'t retried in a fresh folder', S.veraDriveFolderRefused_(LIVE) === false);
check('a permission refusal says so', /refused the save \(permission\)/.test(S.veraDriveErrorText_('The user does not have sufficient permissions for file X.')));
check('anything else is passed on, short', /^Couldn’t save to Drive: Rate limit/.test(S.veraDriveErrorText_('Rate limit exceeded')) && S.veraDriveErrorText_('x'.repeat(500)).length < 200);

console.log('\nthe check');
reset();
S.Drive.Files.create = (meta) => { CALLS.push({ create: meta }); return { id: (meta.mimeType ? 'FOLDER-' : 'FILE-') + (++N) }; };
S.console = { log() {} };
let r = S.veraDriveCheckResult_();
check('saves a test file and removes it → ok', r.ok === true && CALLS.some(c => c.remove === 'FILE-2'), JSON.stringify(r));
S.Drive.Files.create = () => { throw scopeErr; };
r = S.veraDriveCheckResult_();
check('when it can\'t: ok false, Google\'s error and the fix', r.ok === false && /authentication scopes/.test(r.error) && /veraDriveCheck/.test(r.fix));
let thrown = ''; try { S.veraDriveCheck(); } catch (e) { thrown = e.message; }
check('run from the editor, it first asks Google for exactly the Drive permission (opens the approval screen when it was skipped)', ASKED.length === 1 && ASKED[0].join() === 'https://www.googleapis.com/auth/drive.file', JSON.stringify(ASKED));
check('run from the editor, a failed check stops with the error (shows Failed, not a quiet success)', /choose Allow/.test(thrown) && /authentication scopes/.test(thrown), thrown);
check('it can be run from the editor (no trailing underscore)', /\nfunction veraDriveCheck\(\)/.test(DS));

console.log('\nthe saves that use it');
check('note picture: the reason, not a crash', /catch \(e\) \{ Logger\.log\('note_picture: ' \+ e\.message\); return \{ ok: false, error: veraDriveErrorText_\(e\.message\) \}; \}/.test(NOTES));
check('where you parked: the reason', /catch \(e\) \{ Logger\.log\('ar_spot: ' \+ e\.message\); return \{ ok: false, error: veraDriveErrorText_\(e\.message\) \}; \}/.test(AR));
check('prescription: saved even when only the photo fails, with photoError', /catch \(e\) \{ Logger\.log\('eye_save photo: ' \+ e\.message\); photoError = veraDriveErrorText_\(e\.message\); \}/.test(EYES) && /photoError: photoError/.test(EYES));
check('…and the Eyes screen says the photo didn\'t go', /but the photo didn’t go to Drive: '\+r\.photoError/.test(APP));

console.log('\nwiring');
check('DRIVE bundle declared', /DRIVE:\s*\['DRIVE_FOLDERS'\]/.test(SET));
check('drive_check route, owner only', /case 'drive_check':\s+return jsonOut_\(webDriveCheck_\(\)\)/.test(WEB) && /function webDriveCheck_\(\) \{\n  if \(typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_\(\)\)/.test(DS));
check('System › Checks › API health has the Drive saving row', /cur==='api_health'&&h\(SysDriveCheck,/.test(APP));
check('no name lookup is left in the folder code', !/Drive\.Files\.list/.test(DS));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
