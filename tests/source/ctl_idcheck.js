// Negative controls for test_idcheck.js: undo ONE rule of the duplicate-ID prevention and check
// and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_idc');
const FILES = ['IdCheck.js', 'Code.js', 'Watchdog.js', 'PackPlus.js', 'MealPlan.js', 'FinancialGoals.js', 'ImportantDates.js', 'Career.js', 'Luggage.js', 'LeavingHome.js', 'WebApp.js', 'NightlyRunner.js', 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_idcheck.js';
const CONTROLS = [
  ["a short random ID again", "IdCheck.js", "hex.replace(/-/g, '').slice(0, 8).toUpperCase();\n}", "String(Math.floor(Math.random() * 90) + 10);\n}"],
  ["one row is a duplicate", "IdCheck.js", "return at[id].length > 1; })", "return at[id].length > 0; })"],
  ["blanks count", "IdCheck.js", "if (id) (at[id] = at[id] || []).push(i + 2);", "(at[id] = at[id] || []).push(i + 2);"],
  ["logs checked", "IdCheck.js", "'SignalLearning', 'System Log', ", "'SignalLearning', "],
  ["only 'ID' columns", "IdCheck.js", "var IDC_PRIMARY_ = ['id', 'trip id', 'idea id', 'option id', 'request id'];", "var IDC_PRIMARY_ = ['id'];"],
  ["no flag raised", "IdCheck.js", "  if (flagSheet) upsertKeyedFlags_(", "  if (false) upsertKeyedFlags_("],
  ["Fix renames every row", "IdCheck.js", "dup.rows.slice(1).forEach(function(r) {", "dup.rows.forEach(function(r) {"],
  ["Fix ignores links", "IdCheck.js", "    if (links.length) return { ok: false, error:", "    if (false) return { ok: false, error:"],
  ["own rows count as links", "IdCheck.js", "      if (t === tab && col === 1 && dup.rows.indexOf(row) !== -1) return;\n", ""],
  ["Code.js flags keep 2 digits", "Code.js", "    const id = (typeof veraNewId_ === 'function' ? veraNewId_('FLAG') : 'FLAG-' + Date.now());", "    const id = 'FLAG-' + timestamp + '-' + String(Math.floor(Math.random() * 90) + 10);"],
  ["watchdog keeps 2 digits", "Watchdog.js", "    var row = [(typeof veraNewId_ === 'function' ? veraNewId_('FLAG') : 'FLAG-' + Date.now()), dateStr,", "    var row = ['FLAG-' + String(Math.floor(Math.random() * 90) + 10), dateStr,"],
  ["packing counts again", "PackPlus.js", "  return (typeof veraNewId_ === 'function' ? veraNewId_('PACK') : 'PACK-' + Date.now());\n", "  var seq = 1; seq++; return 'PACK-' + seq;\n"],
  ["bags short random", "Luggage.js", "row[0] || (typeof veraNewId_ === 'function' ? veraNewId_('BAG') : 'BAG-' + Date.now());", "row[0] || 'BAG-' + Math.floor(Math.random() * 1296);"],
  ["countries: time only again", "WebApp.js", "var id = 'c_' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('_') : '');", "var id = 'c_' + Date.now();"],
  ["loyalty programs: time only again", "WebApp.js", "var id    = 'LP-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');", "var id    = 'LP-' + Date.now();"],
  ["the tail is the same every time", "IdCheck.js", "  return (sep || '-') + hex.slice(0, 6);", "  return (sep || '-') + '000000';"],
  ["no nightly check", "NightlyRunner.js", "    S('checkDuplicateIds_', 3, function() { checkDuplicateIds_(); }),", ""],
  ["Fix not owner-only", "WebApp.js", "case 'id_fix':          return jsonOut_(peopleOwnerOnly_() || webIdFix_(e));", "case 'id_fix':          return jsonOut_(webIdFix_(e));"],
  ["no menu entry", "docs/app.js", "{id:'id_check',label:'🪪 ID check'},", ""],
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
