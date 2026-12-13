// Negative controls for Household › Homes (Homes.js, its routes, the trash hook in webCompleteTask_, the
// nightly step, and HomesView in the full dashboard): revert ONE rule at a time and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_homes_out');

const FILES = ['Homes.js', 'Code.js', 'TripIdeas.js', 'WebApp.js', 'NightlyRunner.js', 'Projects.js', 'docs/dashboard-lite.html', 'docs/app.js', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const HM = 'Homes.js', W = 'WebApp.js', A = 'docs/app.js', IX = 'docs/index.html';
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [IX]: swap(b[IX], from, to) });
const UI = 'test_homes_ui.js';

const CONTROLS = [
  ['Labor Day is the wrong Monday', srv(HM, "if (/labor/.test(n)) return hmNthWeekday_(year, 9, 1, 1);", "if (/labor/.test(n)) return hmNthWeekday_(year, 9, 1, 2);")],
  ['the Task is the pickup day, not the night before', srv(HM, "var night = (d + 6) % 7;", "var night = d;")],
  ['same-night pickups don’t share the Task’s words', srv(HM, "var what = x.streams.map(function(s) { return s.toLowerCase(); }).join(' + ');", "var what = x.streams[0].toLowerCase();")],
  ['done Tasks are found to link', srv(HM, "if (hmText_(r[4]) !== 'Open' || notes.indexOf(HM_TRASH_TAG_) !== -1", "if (notes.indexOf(HM_TRASH_TAG_) !== -1")],
  ['any Task is found to link', srv(HM, "if (!/trash|recycl|garbage|bins?\\b|rubbish|yard waste|compost/i.test(hmText_(r[1]))) return;", "")],
  ['a holiday pickup isn’t skipped', srv(HM, "if (hol && rule === 'skip') { d = hmAddDays_(d, 7); continue; }", "")],
  ['a day later doesn’t move it', srv(HM, "if (hol && rule === 'shift') return hmAddDays_(d, 1);", "")],
  ['Skip while away is ignored', srv(HM, "if (skipAway && away && away.on && (!away.until || d <= away.until))", "if (false)")],
  ['the next trash Task ignores the home’s rules', srv(W, "if (homeTrash) { try { nextDateStr = hmTrashAdjust_(notes, nextDateStr);", "if (false) { try { nextDateStr = hmTrashAdjust_(notes, nextDateStr);")],
  ['linking makes new Tasks too', srv(HM, "if (have || found.indexOf(x.night) !== -1) return;", "if (have) return;")],
  ['a dropped stream’s Task stays', srv(HM, "if (!nights.some(function(x) { return x.tag === tag; })) { sheet.deleteRow(i + 2); ended++; }", "")],
  ['a trash save wipes the columns you added', srv(HM, "extra[hmText_(old[1])] = old.slice(n);", "")],
  ['a second home gets Tasks', srv(HM, "var sync = h.kind === 'main' ? hmTrashSync_(home) : { made: 0, ended: 0 };", "var sync = hmTrashSync_(home);")],
  ['two main residences', srv(HM, "if (kind === 'main' && others.some(function(h) { return h.kind === 'main'; })) return", "if (false) return")],
  ['the old main isn’t kept as a past home', srv(HM, "if (x.kind === 'main') sh.getRange(at, 4, 1, 1).setValues([['past']])", "if (false) sh.getRange(at, 4, 1, 1).setValues([['past']])")],
  ['settings don’t follow the main residence', srv(HM, "if (city) { setConfigRow_('weather_location', city); setConfigRow_('weekend_planner_home_city', city); }", "")],
  ['an unknown person links', srv(HM, "if (!b.remove && !hmPeopleBook_()[pid]) return { ok: false, error: 'That person isn’t in People.' };", "")],
  ['a home with links can be removed', srv(HM, "if (hmPeopleLinks_().some(function(l) { return l.home === id; }) || hmContracts_().some(function(c) { return c.home === id; }))", "if (false)")],
  ['the lease question is asked every night', srv(HM, "if (hmTaskRows_().some(function(r) { return hmText_(r[6]).indexOf(tag) !== -1; })) return { ok: true, asked: false };", "")],
  ['Victoria sees every home', srv(HM, "homes: d.homes.filter(function(h) { return h.kind === 'main' || h.victoria; })", "homes: d.homes")],
  ['Victoria can change homes', srv(W, "case 'home_save':                  return jsonOut_(peopleOwnerOnly_() || webHomeSave_(body));", "case 'home_save':                  return jsonOut_(webHomeSave_(body));")],
  ['the nightly step is gone', srv('NightlyRunner.js', "    S('hmCheckHomes_', 1, function() { hmCheckHomes_(); }),\n", "")],
  // part 3: a cheat sheet per home, the swap, the moving project
  ['every home gets the second-home template', srv(HM, "(HM_TEMPLATES_[kind] || HM_TEMPLATES_.second).forEach(", "(HM_TEMPLATES_.second).forEach(")],
  ['moving doesn’t take the old home’s lines out', srv(HM, "if (oldId && leaving.length) {", "if (false) {")],
  ['moving takes the family lines too', srv(HM, "var HM_HOME_SECTION_RE_ = /home base", "var HM_HOME_SECTION_RE_ = /.|home base")],
  ['empty lines come into the Household cheat sheet', srv(HM, "var incoming = newId ? hmDetails_(newId).filter(function(r) { return String(r.value).trim(); }) : [];", "var incoming = newId ? hmDetails_(newId) : [];")],
  ['the move’s steps aren’t dated', srv(HM, "  projRedate_(sheet, made.projectId);\n", "")],
  ['buying keeps the lease-hunting steps', srv(HM, "(s[3] === 'renting' && !buying)", "(s[3] === 'renting')")],
  ['the lite viewer reads a home not shared', srv(HM, "if (!owner && h.kind !== 'main' && !h.victoria) return", "if (false) return")],
  ['the sheet save goes nowhere', ui("post({action:'home_sheet_save',home:hm.id,rows:S.rows}", "post({action:'home_sheet_none',home:hm.id,rows:S.rows}"), UI],
  ['the guide ignores which home', ui("else apiGet(props.apiUrl,props.apiToken,{action:'home_sheet',home:src})", "else apiGet(props.apiUrl,props.apiToken,{action:'get_household_info'})"), UI],
  // the dashboard
  ['Homes isn’t beside the cheat sheet', ui("React.createElement(HouseholdHomes,{apiUrl:apiUrl,apiToken:apiToken,onPick:setSub,onOpenTab:onOpenTab})", "React.createElement(HouseholdView,{apiUrl:apiUrl,apiToken:apiToken,onPick:setSub,onOpenTab:onOpenTab})"), UI],
  ['setup doesn’t link your Tasks', ui("rule:s.rule,holidays:s.holidays||[],link:true}", "rule:s.rule,holidays:s.holidays||[],link:false}"), UI],
  ['the main residence isn’t first', ui("sort(function(a,b){return (a.kind==='main'?0:1)-(b.kind==='main'?0:1);})", "sort(function(a,b){return 0;})"), UI],
  ['a day chip doesn’t change the schedule', ui("owner?function(){togDay(si,di);}:null", "null"), UI],
  ['Link them goes nowhere', ui("post({action:'home_trash_link',home:hm.id}", "post({action:'home_trash_none',home:hm.id}"), UI],
  ['Victoria gets Settings', ui("concat(owner?[['set','Settings']]:[])", "concat([['set','Settings']])"), UI],
];

const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  if (c[2] && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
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
  const test = c[2] || 'test_homes.js';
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
