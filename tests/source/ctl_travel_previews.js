// Negative controls for test_travel_previews.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_travel_previews');
const BASE = {};
['WebApp.js', 'TripDetails.js', 'MyTrips.js', 'TripIdeas.js', 'GenerationInputs.js', 'Movement.js', 'TripReadiness.js', 'docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const W = ['WebApp.js'], T = ['TripDetails.js'], M = ['MyTrips.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['the packing preview asks the AI first', swapIn(W, "  if (p.preview) {   // #316: what remaking would change, worked out without the AI and written nowhere", "  if (false) {")],
  ['ticked suggestions are counted as replaced', swapIn(['GenerationInputs.js'], "if (r.source === 'ai' && !r.checked) { deleteRows.push(r.rowNum); return; }", "if (r.source === 'ai') { deleteRows.push(r.rowNum); return; }")],
  ['the packing toast forgets the staples', swapIn(W, "    if (staples) out.push(n(staples, 'staple', 'staples') + ' added from your profile');\n", '')],
  ['blank traveller counts as Victoria', swapIn(T, "function tdAhmedIn_(tv) { var t = String(tv || '').trim(); return !(t && !/ahmed/i.test(t) && /victoria/i.test(t)); }", "function tdAhmedIn_(tv) { var t = String(tv || '').trim(); return !!t && /ahmed|both/i.test(t); }")],
  ['the memo line ignores the Wednesday', swapIn(T, "if (add(d, -3) >= start && add(d, 1) <= end)", "if (add(d, 1) <= end)")],
  ['clashes are shown when he leaves the trip', swapIn(T, "if (aNew && !aOld) (ctx.clashes || [])", "(ctx.clashes || [])")],
  ['a plan’s before is read with the new traveller', swapIn(T, "var was = skips(oldTv), now = skips(newTv);", "var was = skips(newTv), now = skips(newTv);")],
  ['the trip-meta preview writes the sheet', swapIn(W, "  if (p.preview) return { ok: true, preview: true, lines: p.traveler !== undefined && typeof tdTravelerPreview_", "  if (false) return { ok: true, preview: true, lines: p.traveler !== undefined && typeof tdTravelerPreview_")],
  ['the save compares against the new traveller', swapIn(W, "tvLines = tdTravelerPreview_(tripKey, tvNew, tvOld);", "tvLines = tdTravelerPreview_(tripKey, tvNew, tvNew);")],
  ['a preview of another My Trips change saves', swapIn(M, "  if (body.preview && op !== 'choose') return { ok: true, preview: true, lines: [] };", "")],
  ['PTO ignores who’s going', swapIn(M, "    if (who && who !== 'Both' && who !== p.name) return;\n", '')],
  ['an overlap isn’t amber', swapIn(M, "out.push({ t: 'Overlaps “' + b.label", "out.push({ warn: false, t: 'Overlaps “' + b.label")],
  ['the option preview records the decision', swapIn(W, "  if (p.preview) return { ok: true, preview: true, lines: lines };\n  var res = tdWriteDecision_", "  var res = tdWriteDecision_")],
  ['the forecast line claims weather it doesn’t have', swapIn(W, "  if (said) out.push('Today’s forecast'", "  out.push('Today’s forecast'")],
  ['a who’s-going tap saves again', swapIn(A, "onClick:function(){setTravelerFilter(t);setTvAsk(onSetTraveler&&t!==(tvSaved||'Both')?t:'');}", "onClick:function(){setTravelerFilter(t);if(onSetTraveler)onSetTraveler(t);}")],
  ['lite’s Confirm picks at once', swapIn(L, "onClick={() => pickBody ? setPickAsk(o) : onDecide(o)}", "onClick={() => onDecide(o)}")],
  ['lite’s packing block drifts', swapIn(L, "props.hasList?h(SavePreview,", "props.hasList&&false?h(SavePreview,")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_travel_previews.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
