// Negative controls for test_upkeeptime.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_upkeeptime');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const U = 'HomeUpkeep.js', T = 'TaskCalendar.js', A = 'docs/app.js', L = 'docs/dashboard-lite.html';
const CONTROLS = [
  ['PM ignored', b => ({ [U]: swap(b[U], "  if (ap === 'p' && h < 12) h += 12;\n", '') })],
  ['impossible times accepted', b => ({ [U]: swap(b[U], "return h > 23 || min > 59 ? '' : ", "return ") })],
  ['any length accepted', b => ({ [U]: swap(b[U], "return HU_LENGTHS_.indexOf(n) !== -1 ? n : HU_LENGTH_DEFAULT_;", "return n || HU_LENGTH_DEFAULT_;") })],
  ['always all day (the old way)', b => ({ [T]: swap(b[T], "    var slot = typeof huSlotOfNotes_ === 'function' ? huSlotOfNotes_(vals[6]) : null;", "    var slot = null;") })],
  ['the length ignored', b => ({ [T]: swap(b[T], "end = slot ? new Date(start.getTime() + slot.minutes * 60000) : null;", "end = slot ? new Date(start.getTime() + 3600000) : null;") })],
  ['a new time never moves it', b => ({ [T]: swap(b[T], "      var when = slot ? !allDay && ev.getStartTime().getTime() === start.getTime() && ev.getEndTime().getTime() === end.getTime()", "      var when = slot ? true") })],
  ['a cleared time leaves it timed', b => ({ [T]: swap(b[T], "                      : allDay && fmt(", "                      : fmt(") })],
  ['the time saved as a bare value', b => ({ [U]: swap(b[U], "set('Time', time ? \"'\" + time : '');", "set('Time', time);") })],
  ['a bad time saved anyway', b => ({ [U]: swap(b[U], "  if (huText_(b.time) && !time) return { ok: false, error: 'That time doesn’t read as a time (e.g. 10:00 AM).' };\n", '') })],
  ['the slot never re-read after a save', b => ({ [U]: swap(b[U], "  _huSlotCache_ = null;\n  var s = huSyncTasks_();", "  var s = huSyncTasks_();") })],
  ['the form never sends the time', b => ({ [A]: swap(b[A], "dueBy:f.dueBy||'',time:f.time||'',length:f.time?String(f.length||120):''}", "dueBy:f.dueBy||''}") })],
  ['the lite form differs', b => ({ [L]: swap(b[L], "{type:'time',className:'hm-up-time'}", "{type:'text',className:'hm-up-time'}") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_upkeeptime.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
