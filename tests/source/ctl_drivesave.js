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
  ["a Vault picture lands in Notes", "Notes.js", "veraDriveSave_(f.note.vault ? 'vault' : NT_PICTURES_FOLDER_,", "veraDriveSave_(NT_PICTURES_FOLDER_,"],
  ["a gone folder isn't made again", "DriveSave.js", "    veraDriveRemake_(kind);\n    return put();", "    throw e;"],
  ["Fix folders makes every folder again", "DriveSave.js", "    if (!ok) id = veraDriveRemake_(k);", "    id = veraDriveRemake_(k);"],
  ["moving into the Vault doesn't move the picture", "WebApp.js", "      try { veraDriveMove_(note.picture, vault ? 'vault' : 'notes'); }", "      try { }"],
  ["a Config row is ignored", "DriveSave.js", "  return veraDriveConfigId_(kind) || veraDriveFolders_()[kind] || VERA_DRIVE_IDS_[kind];", "  return veraDriveFolders_()[kind] || VERA_DRIVE_IDS_[kind];"],
  ["the editor check doesn't ask for the permission", "DriveSave.js", "  try { if (ScriptApp.requireScopes) ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [VERA_DRIVE_FILE_SCOPE_]); }\n  catch (e) { console.log('requireScopes: ' + e.message); throw e; }\n", ""],
  ["a failed editor check looks fine", "DriveSave.js", "  if (!r.ok) throw new Error(r.fix + ' — Google said: ' + r.error);\n", ""],
  ["a failed nightly save raises no flag", "DriveSave.js", "  if (res && res.ok === false) out['DRIVE|SAVE']", "  if (false) out['DRIVE|SAVE']"],
  ["a gone folder raises no flag", "DriveSave.js", "    if (!f.made) out['DRIVE|FOLDER|' + f.kind]", "    if (false) out['DRIVE|FOLDER|' + f.kind]"],
  ["a failed check isn't reported to API health", "DriveSave.js", "    veraDriveHealth_(false, veraDriveErrorText_(e && e.message));\n", ""],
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
