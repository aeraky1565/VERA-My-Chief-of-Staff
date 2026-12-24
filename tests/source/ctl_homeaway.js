// Negative controls for test_homeaway.js: undo ONE rule of home chores while away and confirm
// the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_homeaway');
const FILES = ['HomeAway.js', 'HomeUpkeep.js', 'Homes.js', 'HomeFront.js', 'Chores.js', 'TripIdeas.js', 'WebApp.js', 'docs/app.js', 'Co' + 'de.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_homeaway.js', A = 'HomeAway.js', U = 'HomeUpkeep.js', H = 'Homes.js';
const CONTROLS = [
  ["a trip not started counts", A, "x.start <= todayIso && x.end >= todayIso", "x.end >= todayIso"],
  ["Away mode is ignored", A, "if (away && away.on) return {", "if (false) return {"],
  ["Away mode wins over the trip", A, "if (t) return { start: t.start", "if (t && !(away && away.on)) return { start: t.start"],
  ["chores due before you left move too", A, "next >= win.start && next <= win.end) return", "next <= win.end) return"],
  ["moved to the return day itself", A, "return { due: haAddDays_(win.end, 1), from: next };", "return { due: win.end, from: next };"],
  ["sent back to the past once home", A, "if (next && movedFrom && movedFrom === next && storedDue && !(win && win.end)) return", "if (false) return"],
  ["a moved date never follows a new end", A, "if (next && movedFrom && movedFrom === next && storedDue && !(win && win.end)) return", "if (next && movedFrom && movedFrom === next && storedDue) return"],
  ["no note on a moved Task", A, "return from ? base + ' · Moved from ' + from + ': away' : base;", "return base;"],
  ["the sync ignores the trip", U, "var when = typeof haUpkeepDue_ === 'function' ? haUpkeepDue_(st.next, win, haMovedFrom_(notes), hmYmd_(rows[i][3])) : { due: st.next, from: '' };", "var when = { due: st.next, from: '' };"],
  ["new upkeep Tasks ignore the trip", U, "var when = typeof haUpkeepDue_ === 'function' ? haUpkeepDue_(st.next, win, '', '') : { due: st.next, from: '' };", "var when = { due: st.next, from: '' };"],
  ["an old No still means don't skip", H, "function hmSkipAway_(v) { return !/^off$/i.test(hmText_(v)); }", "function hmSkipAway_(v) { return /^yes$/i.test(hmText_(v)); }"],
  ["saving writes No again", H, "? 'Off' : 'Yes'], '*')];", "? 'No' : 'Yes'], '*')];"],
  ["open trash nights aren't moved", A, "if (next !== due) { sheet.getRange(i + 2, 4).setValue(next); n++; }", "if (false) { sheet.getRange(i + 2, 4).setValue(next); n++; }"],
  ["trash before you left is moved", A, "if (!due || due < win.start || due > win.end) return;", "if (!due || due > win.end) return;"],
  ["Off is ignored", A, "if (!t || !t.skipAway) return 0;", "if (!t) return 0;"],
  ["no nightly trash shift", U, "s.trashMoved = typeof haTrashShift_ === 'function' ? haTrashShift_() : 0;", "s.trashMoved = 0;"],
  ["new trash Tasks ignore the trip", H, "try { return typeof haWindowNow_ === 'function' ? haTrashAway_(haWindowNow_()) : awayStatus_(); } catch (e) { return { on: false }; }", "try { return awayStatus_(); } catch (e) { return { on: false }; }"],
  ["chores stay in the list", A, "if (haIsChore_(t)) items.push(", "if (false) items.push("],
  ["no back date", A, "back: win.end ? haNice_(win.end) : ''", "back: ''"],
  ["the route doesn't fold them", "WebApp.js", "split = haSplitTasks_(tasks, haWindowNow_());", "split = { tasks: tasks, paused: null };"],
  ["the Tasks tab drops the line", "docs/app.js", "React.createElement(AwayPausedChores,{paused:pausedChores}),", ""],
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
