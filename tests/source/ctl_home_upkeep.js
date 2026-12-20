// Negative controls for a home's upkeep (#274: HomeUpkeep.js, its hooks in HomeFront.js, the calendar
// reset, the routes, the nightly step, and the 🔧 Upkeep tab / Chores in the dashboard): revert ONE rule
// at a time and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_home_upkeep_out');
const CODE = 'Co' + 'de.js';
const FILES = ['HomeUpkeep.js', 'Homes.js', 'HomeFront.js', 'Chores.js', 'TripIdeas.js', 'WebApp.js', 'NightlyRunner.js', 'Projects.js', CODE,
  'docs/dashboard-lite.html', 'docs/app.js', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const HU = 'HomeUpkeep.js', HF = 'HomeFront.js', W = 'WebApp.js', A = 'docs/app.js', IX = 'docs/index.html';
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [IX]: swap(b[IX], from, to) });
const UI = 'test_homes_ui.js';

const CONTROLS = [
  ['a ticked Task doesn’t log the job', srv(HU, "if (when > (hfYmd_(c['Last Done']) || '')) {", "if (false) {")],
  ['the other pace is ignored', srv(HU, "var pace = busy && busyIn && busyIn[+from.slice(5, 7) - 1] ? busy : base;", "var pace = base;")],
  ['only-in-some-months is ignored', srv(HU, "  next = huInSeason_(next, huMonths_(row.Months));\n", "")],
  ['a month adds 30 days', srv(HU, "return p[0] ? hmAddDays_(ymd, p[0]) : hfAddMonths_(ymd, p[1]);", "return hmAddDays_(ymd, p[0] || p[1] * 30);")],
  ['a stray open Task stays', srv(HU, "if (!c2 || have[mm[1]]) { if (typeof tkCalSet_ === 'function' && tkEventOfRow_(tasks, i + 2)) tkCalSet_(tasks, i + 2, false); tasks.deleteRow(i + 2); ended++; continue; }", "if (!c2 || have[mm[1]]) { continue; }")],
  ['an open Task isn’t re-dated', srv(HU, "if (hmYmd_(rows[i][3]) !== when.due) tasks.getRange(i + 2, 4).setValue(when.due);", "")],
  ['a past home keeps its Tasks', srv(HU, "hmHomes_().forEach(function(h) { if (h.kind !== 'past') live[h.id] = h; });", "hmHomes_().forEach(function(h) { live[h.id] = h; });")],
  ['no “Ask the landlord:”', srv(HU, "return (hmYes_(c.Landlord) ? 'Ask the landlord: ' : '') + huText_(c.Chore);", "return huText_(c.Chore);")],
  ['✓ Done doesn’t tick the Task', srv(HU, "  huTickTask_(huText_(c.Home), id, today);\n", "")],
  ['the tidy keeps the Recurring column', srv(HU, "          tasks.getRange(i + 2, 6).setValue('');\n", "")],
  ['the tidy forgets when it was last done', srv(HU, "if (huText_(x[4]) === 'Done' && huText_(x[1]).toLowerCase() === text.toLowerCase())", "if (false)")],
  ['renting removes nothing', srv(HU, "  if (renting) chores.forEach(function(c) {", "  if (false) chores.forEach(function(c) {")],
  ['the tidy adopts any Task', srv(HU, "|| !HU_ADOPT_RE_.test(text)) return;", ") return;")],
  ['fertilizing counts as watering', srv(HU, "if (/water/.test(s) && /plant/.test(s)) return 'water-plants';", "if (/plant/.test(s)) return 'water-plants';")],
  ['a starter list adds twice', srv(HU, "      if (have[huKey_(s[0])]) return;\n", "")],
  ['a rented home gets the owning list', srv(HU, "var list = huRenting_(home) ? HU_STARTER_RENT_ : HU_STARTER_OWN_", "var list = HU_STARTER_OWN_")],
  ['a formula-like job is saved', srv(HU, "  if (/^[=+@]/.test(chore)) return { ok: false, error: 'A job can’t start with =, + or @.' };\n", "")],
  ['a home job raises a flag too', srv(HF, "    if (String(c.Home || '').trim()) return;   // a home's job has its own Task instead (HomeUpkeep.js)\n", "")],
  ['Chores Done on a home job skips its Task', srv(HF, "    if (String(c.Home || '').trim() && typeof webHomeUpkeepDone_ === 'function') return { home: true };", "    if (false) return { home: true };")],
  ['"Annually " isn’t yearly', srv(HF, "return Object.prototype.hasOwnProperty.call(HF_UPKEEP_MONTHS_, String(cadence || '').trim()); }", "return Object.prototype.hasOwnProperty.call(HF_UPKEEP_MONTHS_, String(cadence || '')); }")],
  ['the calendar reset clears a home job', srv(CODE, "    if (homeIdx !== -1 && String(rows[i][homeIdx] || '').trim()) continue;\n", "")],
  ['ticking a linked Task does nothing', srv(W, "notes.indexOf('VERA home upkeep:') !== -1) { try { huSyncTasks_();", "notes.indexOf('VERA home upkeep:') !== -1) { try { ;")],
  ['Victoria can tidy', srv(W, "case 'home_upkeep_tidy':           return jsonOut_(peopleOwnerOnly_() || webHomeUpkeepTidy_(body));", "case 'home_upkeep_tidy':           return jsonOut_(webHomeUpkeepTidy_(body));")],
  ['a booked date never clears', srv(HU, "      else if (dueBy && dueBy <= when) { c['Due By'] = ''; ch.sheet.getRange(c._row, dueCol).setValue(''); }\n", "")],
  ['a booked date rolls on like a seasonal one', srv(HU, "if (dueBy && (huCadence_(c.Cadence) || 'Annually') === 'Seasonal') {", "if (dueBy) {")],
  ['a next date in the past is saved', srv(HU, "  if (next && next < today) return { ok: false, error: 'The next date can’t be in the past.' };\n", "")],
  ['the save doesn’t say the next date', srv(HU, "(next ? ', next on ' + huNice_(next) + ', then ' + cad.toLowerCase() + ' from that visit' : '')", "''")],
  ['Save drops the next date', srv(A, "lastDone:f.lastDone||'',dueBy:f.dueBy||''},function(r){setUf(null)", "lastDone:f.lastDone||''},function(r){setUf(null)")],
  ['lite has no Next date', srv('docs/dashboard-lite.html', "input('Next date (optional)'", "input('Next (optional)'")],
  ['no nightly step',srv('NightlyRunner.js', "    S('huNightly_', 3, function() { huNightly_(); }),\n", "")],
  // the dashboard
  ['no 🔧 Upkeep tab', ui(".concat(hm.kind!=='past'?[['upkeep','🔧 Upkeep']]:[])", ".concat([])"), UI],
  ['Victoria sees the tidy', ui("owner&&tidy.length&&!tidyOff?card(", "tidy.length&&!tidyOff?card("), UI],
  ['✓ Done goes nowhere', ui("post({action:'home_upkeep_done',id:u.id}", "post({action:'home_upkeep_none',id:u.id}"), UI],
  ['Save drops the other pace', ui("busyCadence:f.busyCadence||'',busyMonths:f.busyCadence?f.busyMonths||'':''", "busyCadence:'',busyMonths:''"), UI],
  ['the landlord isn’t named', ui("'The landlord’s job: VERA reminds you to ask'+(ll?' '+ll.name+(ll.phone?' · '+ll.phone:''):'')+'.'", "'The landlord’s job.'"), UI],
  ['a home job is a weekly checkbox in Chores', ui("return !hfIsUpkeepCadence_(c.Cadence)&&!String(c.Home||'').trim();});}", "return !hfIsUpkeepCadence_(c.Cadence);});}"), UI],
];

const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  if (c[2] && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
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
  const test = c[2] || 'test_home_upkeep.js';
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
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
