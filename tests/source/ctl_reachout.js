// Negative controls for test_reachout.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_reachout');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const R = 'ReachOut.js', W = 'WebApp.js', NR = 'NightlyRunner.js', CO = 'Code.js';
BASE['docs/app.js'] = fs.readFileSync(path.join(SRC_DIR, 'docs/app.js'), 'utf8'); BASE['docs/dashboard-lite.html'] = fs.readFileSync(path.join(SRC_DIR, 'docs/dashboard-lite.html'), 'utf8');
const CONTROLS = [
  ['a failed reminder raises no flag', b => ({ [R]: swap(b[R], "  roFlagFailed_(failed, today);\n", "") })],
  ['tomorrow’s failure flagged too', b => ({ [R]: swap(b[R], "if (day === today) failed.push(", "failed.push(") })],
  ['Eid al-Adha off the table', b => ({ [R]: swap(b[R], "if (r === 'eid-adha') return RO_ADHA_[year] || '';", "if (r === 'eid-adha') return '';") })],
  ['Eid al-Fitr ignores the shift', b => ({ [R]: swap(b[R], "rmPeriods_(eidStarts || [], cfg || {})", "rmPeriods_(eidStarts || [], {})") })],
  ['the next date skips today', b => ({ [R]: swap(b[R], "if (d && d >= today) return d;", "if (d && d > today) return d;") })],
  ['Easter left out', b => ({ [R]: swap(b[R], "  { key: 'easter', name: 'Easter', icon: '🐣', rule: 'easter +0d' },\n", '') })],
  ['custom occasions dropped', b => ({ [R]: swap(b[R], "if (!o && /^custom:/.test(key)) {", "if (false) {") })],
  ['texts listed as calls', b => ({ [R]: swap(b[R], "var calls = people.filter(function(p) { return p.how === 'Call'; })", "var calls = people.filter(function(p) { return true; })") })],
  ['no number note', b => ({ [R]: swap(b[R], "(p.phone || '(no number saved in People)')", "(p.phone || '')") })],
  ['first-name match across last names', b => ({ [R]: swap(b[R], " && (w.length === 1 || n.split(' ').length === 1); });", "; });") })],
  ['first-name match not unique', b => ({ [R]: swap(b[R], "return first.length === 1 ? roText_(first[0].phone) : '';", "return first.length ? roText_(first[0].phone) : '';") })],
  ['an occasion with no one still makes a task', b => ({ [R]: swap(b[R], "if (!o.people.length || roDateIn_(o.rule, y, eidStarts, cfg) !== day) return;", "if (roDateIn_(o.rule, y, eidStarts, cfg) !== day) return;") })],
  ['a date with no pick makes a task', b => ({ [R]: swap(b[R], "if (!how || !who || !d.ID) return;", "if (!who || !d.ID) return;") })],
  ['made twice', b => ({ [R]: swap(b[R], "      if (store[it.key]) return;\n", '') })],
  ['tomorrow not made', b => ({ [R]: swap(b[R], "[today, ptsAdd_(today, 1)].forEach", "[today].forEach") })],
  ['the default list ignored', b => ({ [R]: swap(b[R], "list = gtDefaultList_(gtLists_()) || '@default';", "list = '@default';") })],
  ['companies offered', b => ({ [R]: swap(b[R], ".filter(function(p) { return !/^company$/i.test(roText_(p.memberType)); })", "") })],
  ['saving keeps old people', b => ({ [R]: swap(b[R], "for (var i = rows.length - 1; i >= 0; i--) if (roText_(rows[i][1]) === key) sh.deleteRow(i + 2);", "") })],
  ['duplicates kept', b => ({ [R]: swap(b[R], "if (seen[k]) return false; seen[k] = true; return true;", "return true;") })],
  ['an unreadable custom date accepted', b => ({ [R]: swap(b[R], "if (!rule || !roDateIn_(rule, +roToday_().slice(0, 4), [], {}) && !roDateIn_(rule, +roToday_().slice(0, 4) + 1, [], {})) return", "if (!rule) return") })],
  ['the save is silent', b => ({ [R]: swap(b[R], ": 'Saved ' + nm + ': ' + clean.length", ": '' + nm + ': ' + clean.length") })],
  ['the column not written on add', b => ({ [W]: swap(b[W], "'', typeof roHow_ === 'function' ? roHow_(p.reachOut) : ''])", "''])") })],
  ['the column not written on edit', b => ({ [W]: swap(b[W], "    if (p.reachOut !== undefined && typeof roHow_ === 'function') fields['Reach Out'] = roHow_(p.reachOut);\n", '') })],
  ['the save words silent', b => ({ [W]: swap(b[W], "return how ? (lines || []).concat(", "return false ? (lines || []).concat(") })],
  ['the route not owner only', b => ({ [W]: swap(b[W], "return jsonOut_(peopleOwnerOnly_() || webReachOutSave_(body));", "return jsonOut_(webReachOutSave_(body));") })],
  ['not run nightly', b => ({ [NR]: swap(b[NR], "    S('roNightly_', 1, function() { return roNightly_(); }),", "") })],
  ['Pascha left out', b => ({ [R]: swap(b[R], "  if (r === 'orthodox-easter') return roPascha_(year);\n", '') })],
  ['Pascha without the 13 days', b => ({ [R]: swap(b[R], "String(day).padStart(2, '0'), 13);", "String(day).padStart(2, '0'), 0);") })],
  ['Pascha not in the list', b => ({ [R]: swap(b[R], "  { key: 'orthodox_easter', name: 'Orthodox Easter (Pascha)', icon: '☦️', rule: 'orthodox-easter' },\n", '') })],
  ['import: one-offs suggested', b => ({ [W]: swap(b[W], "if (!title || !e.recurring || seen[k] !== 1) return;", "if (!title || seen[k] !== 1) return;") })],
  ['import: weekly ones suggested', b => ({ [W]: swap(b[W], "if (!title || !e.recurring || seen[k] !== 1) return;", "if (!title || !e.recurring) return;") })],
  ['import: VERA’s own suggested', b => ({ [W]: swap(b[W], " || /VERA-DATE:/.test(e.desc || '')) return;", ") return;") })],
  ['import: birthdays suggested', b => ({ [W]: swap(b[W], "if (/birthday/i.test(title) || ", "if (") })],
  ['import: already-there suggested', b => ({ [W]: swap(b[W], "    if (have && have[bdImportKey_(person, title)]) return;\n", '') })],
  ['import: not added to the preview', b => ({ [W]: swap(b[W], "found = found.concat(bdOccasionPicks_(evs, have));", "bdOccasionPicks_(evs, have);") })],
  ['import window keyed by person only', b => ({ 'docs/app.js': swap(b['docs/app.js'], "var ik=p.person+'|'+p.label,", "var ik=p.person,") })],
  ['the card left out', b => ({ 'docs/app.js': swap(b['docs/app.js'], "    view==='reach'&&h(ReachOutCard,{apiUrl:props.apiUrl,apiToken:props.apiToken}),\n", "") })],
  ['no Reach out button', b => ({ 'docs/app.js': swap(b['docs/app.js'], ",['reach','📞 Reach out']]", "]") })],
  ['the card still inside By person', b => ({ 'docs/app.js': swap(b['docs/app.js'], "return/*#__PURE__*/React.createElement(\"div\",{style:{maxWidth:600}},", "return/*#__PURE__*/React.createElement(\"div\",{style:{maxWidth:600}},React.createElement(ReachOutCard,{apiUrl:apiUrl,apiToken:apiToken}),") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_reachout.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
