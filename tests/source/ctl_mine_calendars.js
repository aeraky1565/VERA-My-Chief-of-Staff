// Negative controls for test_mine_calendars.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_mine_calendars');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const C = 'Calendar.js', W = 'WebApp.js', G = 'GymTracker.js', L = 'LifeGrowth.js', A = 'docs/app.js';
const CONTROLS = [
  ['events read from every calendar', b => ({ [C]: swap(b[C], "      if (!veraIsMineCal_(calNameRaw, cfg, meCals) && !veraIsWorkCal_(calNameRaw, cfg)) return;\n", '') })],
  ['the life_calendars list ignored', b => ({ [C]: swap(b[C], "  if (want.length) return want.indexOf(n) !== -1;\n  return (me", "  return (me") })],
  ['skipped calendars kept', b => ({ [C]: swap(b[C], "  if (!n || veraCalList_((cfg || {}).skip_calendars).indexOf(n) !== -1) return false;", "  if (!n) return false;") })],
  ['office and pay days listed', b => ({ [C]: swap(b[C], "function veraWorkQuiet_(title, calName, cfg) { return veraIsWorkCal_(calName, cfg) && VERA_WORK_QUIET_RE_.test(String(title || '')); }", "function veraWorkQuiet_(title, calName, cfg) { return false; }") })],
  ['Today reads every calendar for Ahmed', b => ({ [W]: swap(b[W], "      return veraIsMineCal_(n, cfg, me) || veraIsWorkCal_(n, cfg);", "      return true;") })],
  ['Victoria sees Ahmed\'s calendars', b => ({ [W]: swap(b[W], "      if (!owner) return n.toLowerCase().indexOf('joint chaos') !== -1;\n", '') })],
  ['Today shows an invite twice', b => ({ [W]: swap(b[W], "        if (seen[k]) return; seen[k] = true; evs.push(ev);", "        evs.push(ev);") })],
  ['gym reads every calendar', b => ({ [G]: swap(b[G], "  var calendars = veraMineCalendars_();", "  var calendars = CalendarApp.getAllCalendars();") })],
  ['Life reads its own list again', b => ({ [L]: swap(b[L], "  if (want.length) return veraMineCalendars_();\n", '') })],
  ['the Settings column keeps its old name', b => ({ [A]: swap(b[A], "{k:'life_calendars',l:'Mine',s:'things I do'}", "{k:'life_calendars',l:'Life',s:'Coming up'}") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_mine_calendars.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
