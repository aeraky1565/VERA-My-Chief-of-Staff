// Negative controls for test_employers.js: break ONE rule of a trip's People to tell and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_triptell_out');
const FILES = ['TripTell.js', 'WebApp.js', 'NightlyRunner.js', 'FlagsTasks.js', 'docs/app.js', 'TripShare.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_triptell.js', E = 'TripTell.js';
const CONTROLS = [
  ['a shared first name matched to the first one', E, "else if (same.length > 1) out.push({ text: name, status: 'ambiguous'", "else if (same.length > 1) out.push({ text: name, status: 'matched', person: asPerson(same[0]), options: []"],
  ['the pick ignored', E, "var picked = picks[name] && same.filter(function(p) { return p.id === picks[name]; })[0];", "var picked = null;"],
  ['full names not read first', E, "var n = ttText_(p.name); if (!n || n.indexOf(' ') < 0) return;", "return;"],
  ['no stop words', E, "if (skip[word.toLowerCase().replace(/’/g, \"'\")] || skip[lw]) continue;", ""],
  ['the trip’s own words read as names', E, "(exclude || []).forEach(function(w) {", "([]).forEach(function(w) {"],
  ['a few days = a week', E, "return when === 'week' ? ttAdd_(start, -7) : when === 'few' ? ttAdd_(start, -3) : start;", "return when === 'week' ? ttAdd_(start, -7) : when === 'few' ? ttAdd_(start, -7) : start;"],
  ['a done note still flags', E, "if (n.done || !n.trip) return;", "if (!n.trip) return;"],
  ['flags past the trip', E, "if (today > (due > end ? due : end)) return;", ""],
  ['flags before its day', E, "if (!due || due > today) return;", "if (!due) return;"],
  ['no numbers on the flag', E, "reason: (nums ? nums + '. ' : '') + 'From your '", "reason: 'From your '"],
  ['a flag ticked by hand leaves the note open', E, "if (!n.done && resolved[n.id] && trip && ttDue_(n.when, n.date, trip) <= today) {", "if (false) {"],
  ['unticking doesn’t reopen the flag', E, "if (!done) { try { ttReopenFlag_(id); }", "if (false) { try { ttReopenFlag_(id); }"],
  ['no word about when it flags', E, "'” will be a flag on '", "'” saved, on '"],
  ['a person added with no household', E, "var hh = webSaveHousehold_({ household: name, notes: 'Added from a trip’s People to tell.' });", "var hh = { id: '' };"],
  ['full names split again', E, "if (prev && !prev.closed && /^ +$/.test(text.slice(prev.e, s))) { prev.text += ' ' + word; prev.e = e; }", "if (false) {}"],
  ['a full name falls back to the first name', E, "else if (name.indexOf(' ') > 0) out.push(", "else if (name.indexOf(' ') > 0 && !same.length) out.push("],
  ['no one offered for a full name', E, "status: 'unmatched', maybe: same.map(", "status: 'unmatched', maybe: [].map("],
  ['a comma no longer keeps people apart', E, "/^ +$/.test(text.slice(prev.e, s))", "/^[ ,]+$/.test(text.slice(prev.e, s))"],
  ['anyone can save', 'WebApp.js', "return jsonOut_(peopleOwnerOnly_() || webTripTellSave_(body));", "return jsonOut_(webTripTellSave_(body));"],
  ['no nightly flags', 'NightlyRunner.js', "S('ttNightly_', 3, function() { ttNightly_(); })", "S('ttNightlyX_', 3, function() { })"],
  ['the flag kind unknown', 'FlagsTasks.js', "{ prefix: 'TRIPTELL|',", "{ prefix: 'TRIPTELLX|',"],
  ['the box missing from the Summary', 'docs/app.js', "viewMode==='summary'&&React.createElement(TripTellBox,{trip:trip,apiUrl:apiUrl,apiToken:apiToken}),", ""],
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
