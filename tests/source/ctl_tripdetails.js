// Negative controls for test_tripdetails.js (#280): undo ONE rule of the trip details flag and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_td');
const FILES = ['TripDetails.js', 'WebApp.js', 'NightlyRunner.js', 'FlagsTasks.js', 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_tripdetails.js';
const CONTROLS = [
  ["a filled-in Context still asks the kind", "TripDetails.js", "if (!String((meta && meta.context) || '').trim() && !done.kind)", "if (!done.kind)"],
  ["an answered question is asked again", "TripDetails.js", "(st.answered || []).concat(st.skip || []).forEach(", "(st.skip || []).forEach("],
  ["trips further than 30 days out are checked", "TripDetails.js", "(t.startDate > todayIso && t.startDate <= in30)", "(t.startDate > todayIso)"],
  ["family-calendar trips count", "TripDetails.js", "if (!t || t.isExtendedFamily || !t.startDate", "if (!t || !t.startDate"],
  ["answers replace the notes", "TripDetails.js", "return base ? base + ' · ' + tail : tail;", "return tail;"],
  ["answers aren't dated", "TripDetails.js", "return (dateLabel ? dateLabel + ': ' : '') + a;", "return a;"],
  ["a formula start goes into the sheet", "TripDetails.js", ".replace(/^[=+\\-@]+\\s*/, '')", ""],
  ["any kind of trip is accepted", "TripDetails.js", "if (kind && TD_KINDS_.indexOf(kind) === -1) return", "if (false) return"],
  ["the flag stays open when nothing is left", "TripDetails.js", "      if (fs) resolveFlagsWithPrefix_(fs, key, '', true);", ""],
  ["Not needed doesn't stop the question", "TripDetails.js", "asked.forEach(function(x) { if (st.skip.indexOf(x.id) === -1) st.skip.push(x.id); });", ";"],
  ["a flag resolved by hand comes back", "TripDetails.js", "if (handled[id] && (st.ask || []).length) st.skip", "if (false) st.skip"],
  ["Victoria's own trip is asked about", "TripDetails.js", "    if (/^victoria$/i.test(meta.traveler)) return;", ""],
  ["the same question can be added twice", "TripDetails.js", "if (!qid || !q || have[qid]) return;", "if (!qid || !q) return;"],
  ["the check isn't nightly", "NightlyRunner.js", "    S('checkTripDetails_', 1, function() { checkTripDetails_(); }),", ""],
  ["the route is missing", "WebApp.js", "      case 'trip_details_save': return jsonOut_(webTripDetailsSave_(e.parameter));", ""],
  ["the card loses its questions", "WebApp.js", "if (ti) f.tripInfo = ti;", ";"],
  ["Save doesn't wait for an answer", "docs/app.js", "disabled:busy||!tFilled,onClick:tSave", "disabled:busy,onClick:tSave"],
  ["the action drops its extra fields", "docs/app.js", "const params=Object.assign({id},extra||{});", "const params={id};"],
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
