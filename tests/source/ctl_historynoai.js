// Negative controls for test_historynoai.js: break ONE rule of packing, meals, trip ideas and gifts without AI (#260 phase 5b, HistoryNoAi.js) and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_historynoai');
const N = 'HistoryNoAi.js', OH = 'OnHand.js', MP = 'MealPlan.js', WA = 'WebApp.js', PK = 'PackPlus.js', TG = 'TripGifts.js', ID = 'ImportantDates.js', GW = 'AiGateway.js';
const FILES = [N, OH, MP, WA, PK, TG, ID, GW, 'docs/app.js', 'docs/dashboard-lite.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const T = 'test_historynoai.js';
const CONTROLS = [
  ['Skip dinners suggested', N, "if (!n || seen[k] || skip[k] ||", "if (!n || seen[k] ||"],
  ['recent dinners repeated', N, "var pool = cands.filter(function(c) { return !c.recent; });", "var pool = cands.slice();"],
  ['liked dinners not first', N, "add(n, 'You’d have it again', 3);", "add(n, 'You’d have it again', 0);"],
  ['busy evenings get a long recipe', N, "c = pick(function(x) { return x.quick; });", "c = pick();"],
  ['away days get a dinner', N, "if (s.away) days.push(", "if (false) days.push("],
  ['staples on the shopping list', N, "(typeof MP_STAPLES_ !== 'undefined' && MP_STAPLES_.test(name)) || ", ""],
  ['meal picks fail without AI', OH, "if (typeof hnMeals_ === 'function') {\n      var past", "if (false) {\n      var past"],
  ['the old week suggester writes without AI', MP, "return nh.days.map(function(d) { return { day: d.day, meal: d.meal, type: d.type, why: d.why, noAi: true }; });", "return nh.days.map(function(d) { upsertMealPlanEntry_(weekStart, d.day, '', d.meal, d.type, 'Planned', ''); return { day: d.day, meal: d.meal, type: d.type, why: d.why, noAi: true }; });"],
  ['packing names no past trip', N, "(t ? 'Copy one from a past trip", "(false ? 'Copy one from a past trip"],
  ['packing fails with a bare HTTP error', WA, "  if (response.getResponseCode() !== 200 && typeof hnPackingWords_ === 'function') {", "  if (false) {"],
  ['no travel outfit on travel days', N, "    if (d.travel) looks.push(", "    if (false) looks.push("],
  ['dress codes ignored', N, "    if (d.dress) looks.push(", "    if (false) looks.push("],
  ['flights not travel days', PK, "if (/flight/i.test(String(it.type))) flight = true;", ""],
  ['outfits fail without AI', PK, "  if (noAi) plan.noAi = true;", ""],
  ['dismissed recs come back', N, "r.status !== 'added' || r.tripKey === tripKey", "r.tripKey === tripKey"],
  ['visited bucket places suggested', N, "/^(yes|true)$/i.test(String(b.Visited || '')) || ", ""],
  ['history recs marked as AI', WA, "noAiRecs ? 'history' : 'ai',", "'ai',"],
  ['your added recs cleared on a new run', WA, "(recSrc === 'history' && String(allRows[i][9]).trim() === 'pending')", "recSrc === 'history'"],
  ['gift ideas from any trip', N, "if (hnShares_(words, g.tripLabel)) push(", "push("],
  ['bought wish-list items suggested', N, "return x.item && x.status !== 'Purchased';", "return x.item;"],
  ['date gifts blank without AI', ID, "reason += hnDateGifts_(wishItems, interests);", ""],
  ['trip gifts fail without AI', TG, "if (past.length) return { ok: true, place: place, ideas: past", "if (false) return { ok: true, place: place, ideas: past"],
  ['5b not live', GW, "var AI_PARTS_SHIPPED_ = ['5a', '5b', '5c'];", "var AI_PARTS_SHIPPED_ = ['5a', '5c'];"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) })]);
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch), changed = [];
  fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, fs.readFileSync(path.join(SRC_DIR, f))); });
  Object.keys(files).forEach(f => { if (files[f] !== BASE[f]) changed.push(f); const dest = path.join(OUT, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, files[f]); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + T + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed) { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length) { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:'); fails.slice(0, 3).forEach(f => console.log('    - ' + f));
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
