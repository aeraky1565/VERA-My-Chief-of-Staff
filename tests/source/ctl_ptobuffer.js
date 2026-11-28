// Negative controls for test_ptobuffer.js: undo ONE rule of when the buffer day is suggested
// and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pb');
const FILES = ['PTO.js', 'PTOStrategy.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_ptobuffer.js';
const CONTROLS = [
  ["a day off is suggested anyway", "PTO.js", "  if (off[fri] || away(fri)) return null;", "  if (false) return null;"],
  ["travel days are suggested", "PTO.js", "  if (off[fri] || away(fri)) return null;", "  if (off[fri]) return null;"],
  ["Monday off doesn't count", "PTO.js", "  if (off[mon]) return { date: fri, kind: 'long'", "  if (false) return { date: fri, kind: 'long'"],
  ["Thursday off doesn't count", "PTO.js", "  if (off[thu]) return { date: fri, kind: 'long'", "  if (false) return { date: fri, kind: 'long'"],
  ["two busy days is heavy", "PTO.js", "(ctx.busyDays || 0) >= 3)", "(ctx.busyDays || 0) >= 2)"],
  ["heavy counts for any Friday", "PTO.js", "  if (nearest && (ctx.busyDays || 0) >= 3)", "  if ((ctx.busyDays || 0) >= 3)"],
  ["heavy wins over a long weekend", "PTO.js", "  return long || heavy;", "  return heavy || long;"],
  ["only a PTO's first day counts", "PTO.js", "d <= String(e.endDate || e.startDate).slice(0, 10) && n < 60;", "n < 1;"],
  ["holidays don't count", "PTO.js", "  (stats.holidays || []).forEach(function(h) { if (h && h.date) off[h.date] = off[h.date] || h.label || 'a holiday'; });\n", ""],
  ["the old trigger is back", "PTO.js", "    var pick = ptoBufferChoose_(fridays, bCtx);", "    var daysToNext = 99; var shouldTrigger = daysToNext > 21;\n    var pick = ptoBufferChoose_(fridays, bCtx);"],
  ["the event doesn't say why", "PTO.js", "'VERA Buffer Day — ' + pick.why", "'VERA Buffer Day — consider taking this off'"],
  ["deleting it is ignored", "PTO.js", "    if (pick && bDeclinedUntil && pick.date < bDeclinedUntil) pick = null;", ""],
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
