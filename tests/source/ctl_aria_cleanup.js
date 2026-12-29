// Negative controls for test_aria_cleanup.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aria_cleanup');
const BASE = { 'Aria.js': fs.readFileSync(path.join(SRC_DIR, 'Aria.js'), 'utf8'), 'Settings.js': fs.readFileSync(path.join(SRC_DIR, 'Settings.js'), 'utf8') };
const swap = (from, to, f) => b => { f = f || 'Aria.js'; if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].split(from).join(to) }; };
const CONTROLS = [
  ['started trips stay in Needs a look', swap("  watch = (watch || []).filter(function(w) { return !ariaUnderway_(w, byId, today); });", "  watch = watch || [];")],
  ['booked rows get hidden too', swap("  if (!w || w.status === 'booked' || w.status === 'dropped') return false;", "  if (!w || w.status === 'dropped') return false;")],
  ['matching dates still show as changed', swap("  if (trip && trip.startDate && trip.startDate === w.earliest", "  if (false && trip && trip.startDate && trip.startDate === w.earliest")],
  ['no time limit', swap("return ariaDays_(seenOn || today, today) < ARIA_DATECHANGE_DAYS_;", "return true;")],
  ['first-seen day resets every read', swap("out[k] = (prev || {})[k] || today;", "out[k] = today;")],
  ['the page keeps under-way drafts', swap("  watch = watch.filter(function(w) { return !ariaUnderway_(w, tripsById, today); });", "")],
  ['the state bundle is missing', swap("  ARIA:              ['ARIA_DATECHANGE_SEEN'],", "", 'Settings.js')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_aria_cleanup.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
