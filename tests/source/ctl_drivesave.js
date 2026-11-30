// Negative controls for test_drivesave.js: break ONE rule of saving files to Drive and confirm the
// test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_drivesave');
const FILES = ['DriveSave.js', 'Settings.js', 'WebApp.js', 'Notes.js', 'Eyes.js', 'AirportRide.js', 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_drivesave.js';
const CONTROLS = [
  ["back to the name lookup", "DriveSave.js", "  var known = veraDriveFolders_()[name];\n  if (known) return known;\n", "  var known = veraDriveFolders_()[name];\n  if (known) return known;\n  var found = Drive.Files.list({ q: \"name = '\" + name + \"'\" });\n  if (found && found.files && found.files.length) return found.files[0].id;\n"],
  ["no retry in a fresh folder", "DriveSave.js", "    veraDriveRemember_(folderName, '');\n    return put();", "    throw e;"],
  ["Google's 'Required permissions' wording not recognised", "DriveSave.js", "|do not have permission to call|Required permissions", ""],
  ["a failed editor check looks fine", "DriveSave.js", "  if (!r.ok) throw new Error(r.fix + ' — Google said: ' + r.error);\n", ""],
  ["the editor check doesn't ask for the skipped permission", "DriveSave.js", "  try { if (ScriptApp.requireScopes) ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [VERA_DRIVE_FILE_SCOPE_]); }\n  catch (e) { console.log('requireScopes: ' + e.message); throw e; }\n", ""],
  ["a photo failure blocks the prescription", "Eyes.js", "photoError = veraDriveErrorText_(e.message); }", "return { ok: false, error: veraDriveErrorText_(e.message) }; }"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
