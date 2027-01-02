// Negative controls for test_review_lows.js: undo ONE Low fix at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_review_lows_out');
const FILES = ['docs/app.js', 'docs/dashboard-lite.html', 'HomeUtilities.js', 'ReachOut.js', 'WorkDays.js', 'CardWorth.js', 'Tax.js', 'WeekendPlanner.js', 'BriefNoAi.js', 'Finance.js', 'AiGateway.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (f, from, to) => b => { if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].replace(from, () => to) }; };
const add = (f, text) => b => ({ [f]: b[f] + '\n' + text + '\n' });
const CONTROLS = [
  ['Reach out failures in green', swap('docs/app.js', "color:msgBad?'#f6d27a':'#5fd3a0'", "color:'#5fd3a0'")],
  ['Card worth failures in green', swap('docs/app.js', "setMsgBad(!!(r&&r.ok===false));", "")],
  ['lite Tax returns failures in green', swap('docs/dashboard-lite.html', "color:msgBad?(C.warn||'#f6d27a'):C.ok", "color:C.ok")],
  ['a partial All as planned in green', swap('docs/app.js', ",bad:!!(r.missed&&r.missed.length)", "")],
  ['a date helper copied back', add('Tax.js', "function trDays_(a, b) { return 0; }")],
  ['a copy still called', swap('WorkDays.js', "ptsAdd_(", "wdAdd_(")],
  ['an old memo builder back', add('WeekendPlanner.js', "function wkSubject_() { return ''; }")],
  ['last week’s note fetched again', add('WeekendPlanner.js', "var _x = getCarryForwardNote_();")],
  ['the old reader back', add('Finance.js', "function readTransactionTab_(sheet, person) { return []; }")],
  ['the comments run together again', swap('AiGateway.js', "  trip_receipt:    { tier: 'fast',  f: 'photos' },   // TripMoney.js", "  trip_receipt:    { tier: 'fast',  f: 'photos' }, // x   // TripMoney.js")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_review_lows.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || ''), fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
