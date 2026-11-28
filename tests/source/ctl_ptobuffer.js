// Negative controls for test_ptobuffer.js: undo ONE rule of when the buffer day is suggested
// and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pb');
const FILES = ['PTO.js', 'PTOStrategy.js', 'Settings.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_ptobuffer.js';
const CONTROLS = [
  ["a day off is suggested anyway", "PTO.js", "  if (offLabel(day) || (ctx.packed || {})[day]) return null;", "  if ((ctx.packed || {})[day]) return null;"],
  ["travel days are suggested", "PTO.js", "  var offLabel = function(iso) { return off[iso] || trip(iso); };", "  var offLabel = function(iso) { return off[iso]; };"],
  ["packed days are suggested", "PTO.js", "    if (isPacked && isPacked(d)) { ctx.packed[d] = true; return; }\n", ""],
  ["no bridges", "PTO.js", "  if (before && after) return { date: day, kind: 'bridge'", "  if (false) return { date: day, kind: 'bridge'"],
  ["Monday off doesn't count", "PTO.js", "  if (dow === 5 && after) return { date: day, kind: 'long'", "  if (false) return { date: day, kind: 'long'"],
  ["Thursday off doesn't count", "PTO.js", "  if (dow === 5 && before) return { date: day, kind: 'long'", "  if (false) return { date: day, kind: 'long'"],
  ["no Mondays", "PTO.js", "  if (dow === 1 && before) return { date: day, kind: 'long'", "  if (false) return { date: day, kind: 'long'"],
  ["two busy days is heavy", "PTO.js", "(ctx.busyDays || 0) >= (ctx.heavyMin || 3))", "(ctx.busyDays || 0) >= 2)"],
  ["heavy counts for any day", "PTO.js", "  if (!nearest) return null;\n", ""],
  ["the order is wrong", "PTO.js", "  return got.bridge || got.long || got.heavy || got['break'] || null;", "  return got.heavy || got.long || got.bridge || got['break'] || null;"],
  ["no break rule", "PTO.js", "  if ((ctx.sinceOff || 0) >= PTO_BUFFER_NO_BREAK_DAYS_) return", "  if (false) return"],
  ["back-off ignored", "PTO.js", "  if (ctx.backoff) return null;", ""],
  ["year end never lowers the bar", "PTO.js", "  return (remaining || 0) > n ? 2 : 3;", "  return 3;"],
  ["year end all year", "PTO.js", "  if (+String(todayIso).slice(5, 7) < 10) return 3;\n", ""],
  ["only a PTO's first day counts", "PTO.js", "d <= String(e.endDate || e.startDate).slice(0, 10) && n < 60;", "n < 1;"],
  ["holidays don't count", "PTO.js", "  (stats.holidays || []).forEach(function(h) { if (h && h.date) off[h.date] = off[h.date] || h.label || 'a holiday'; });\n", ""],
  ["the old trigger is back", "PTO.js", "    var pick = ptoBufferChoose_(bDays, bCtx,", "    var daysToNext = 99; var shouldTrigger = daysToNext > 21;\n    var pick = ptoBufferChoose_(bDays, bCtx,"],
  ["the event doesn't say why", "PTO.js", "'VERA Buffer Day — ' + pick.why", "'VERA Buffer Day — consider taking this off'"],
  ["deleting it is ignored", "PTO.js", "    if (pick && bDeclinedUntil && pick.date < bDeclinedUntil) pick = null;", ""],
  ["deletions never hold back", "PTO.js", "      if (bDeclines >= PTO_BUFFER_BACKOFF_AFTER_) bProps.setProperty(", "      if (false) bProps.setProperty("],
  ["a kept one doesn't reset", "PTO.js", "bProps.deleteProperty('PTO_BUFFER_EVENT_DATE'); bProps.deleteProperty('PTO_BUFFER_DECLINES');", "bProps.deleteProperty('PTO_BUFFER_EVENT_DATE');"],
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
