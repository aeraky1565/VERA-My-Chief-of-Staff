// Negative controls for Away mode on a trip: automatic Away mode reads the trip's real dates
// (Pacing.js checkVacationMode_) and heading out turns it on (LeavingHome.js). Revert ONE rule at a
// time and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_vacationmode_out');
const CODE = 'Co' + 'de.js';
const FILES = ['Pacing.js', 'LeavingHome.js', 'Co' + 'de.js', 'WebApp.js', 'FlightStatus.js', 'PreTripBriefing.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const P = 'Pacing.js', L = 'LeavingHome.js';
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const LT = 'test_leavinghome.js';

const CONTROLS = [
  ['only the Itinerary decides the trip again', srv(P, "    if (k) rangeMap[k] = { min: isoDay(t.startDate), max: isoDay(t.endDate || t.startDate) };", "")],
  ['a stale-key row stays its own trip', srv(P, "        if (regKey(rid)) tk = regKey(rid);", "")],
  ['a cancelled trip counts', srv(P, "if (!t.startDate || /^(cancelled|merged)/i.test(t.status || '')) return;", "if (!t.startDate) return;")],
  ['the first trip found wins, not the one ending last', srv(P, "    if (activeTrip && range.max <= activeTrip.max) continue;", "    if (activeTrip) continue;")],
  ['heading out doesn’t turn Away mode on', srv(L, "    lhAwayOn_(run);   // heading out: Away mode starts now, until you're back", ""), LT],
  ['someone else leaving makes you away', srv(L, "if (!run || !run.leaveAt || !(run.leaving || []).some(function(n) { return lhSame_(n, owner); })) return null;", "if (!run || !run.leaveAt) return null;"), LT],
  ['away only for the leave day', srv(L, "(Number(run.nights) || 0) * 1440", "0"), LT],
  ['a shorter away replaces a longer one', srv(L, "    if (now.on && (!now.until || now.until >= a.until)) return false;", ""), LT],
  ['Feature Flags off is ignored', srv(L, "    if (!a || now.off) return false;", "    if (!a) return false;"), LT],
  ['a past leave time waits for the timed check', srv(L, "    if (saved.leaveAt && saved.leaveAt <= lhNow_()) lhAwayOn_(saved);   // you've already left", ""), LT],
  ['a trip under way isn’t seen', srv(L, "(t.startDate === tomorrow || (t.startDate <= today && (t.endDate || t.startDate) >= today))", "(t.startDate === today || t.startDate === tomorrow)"), LT],
  ['a late leave time is never caught', srv(L, "  lhLate_(cands, due, now).forEach(function(run) {", "  [].forEach(function(run) {"), LT],
  ['the catch-up repeats (undoes ending it early)', srv(L, "    if (!r.leaveAt || r.sent || r.leaveAt > now", "    if (!r.leaveAt || r.leaveAt > now"), LT],
  ['a late leave time sends a stale message', srv(L, "function lhDue_(runs, now) {\n  return (runs || []).filter(function(r) { return r.leaveAt && !r.sent && r.leaveAt <= now && now < lhAddMin_(r.leaveAt, LH_WINDOW_MIN_); });", "function lhDue_(runs, now) {\n  return (runs || []).filter(function(r) { return r.leaveAt && !r.sent && r.leaveAt <= now; });"), LT],
  ['a finished time away is caught', srv(L, "    return back >= today;", "    return true;"), LT],
];

const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  if (false && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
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
  const test = c[2] || 'test_vacationmode.js';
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
