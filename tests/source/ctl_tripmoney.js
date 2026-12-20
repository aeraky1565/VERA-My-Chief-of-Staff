// Negative controls for test_tripmoney.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_tripmoney_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['TripMoney.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const CONTROLS = [
  ["a line’s earlier amount doesn’t count", swapIn(M, "var base = Number(o.Actual) || 0,", "var base = 0,")],
  ["itinerary and typed look the same", swapIn(M, "baseKind: base ? (fromItin ? 'itinerary' : 'typed') : ''", "baseKind: base ? 'typed' : ''")],
  ["another trip’s lines show", swapIn(M, ": tmText_(o['Trip Key']) === tripKey); })", ": true); })")],
  ["no conversion", swapIn(M, "amount: tmRound_(local * rate)", "amount: tmRound_(local)")],
  ["the rate is fetched every time", swapIn(M, "if (kept > 0) return kept;", "")],
  ["Victoria can leave Us", swapIn(M, "    if (n === 'Ahmed' || n === 'Victoria') hh = TM_US_;\n", "")],
  ["Just us is split anyway", swapIn(M, "if (split === 'us' || hh.length === 1) {", "if (hh.length === 1) {")],
  ["per person splits by household", swapIn(M, "} else if (split === 'person') {", "} else if (split === 'nope') {")],
  ["a payback doesn’t settle", swapIn(M, "(payments || []).forEach(function(x) {", "([]).forEach(function(x) {")],
  ["who paid a booking is ignored", swapIn(M, "var lp = (linePayers || {})[l.id] || {};", "var lp = {};")],
  ["Victoria removes Ahmed’s spend", swapIn(M, "  if (!tmIsOwner_() && tmText_(row['Added By']) !== who) return { ok: false, error: 'Only Ahmed removes a spend someone else added.' };\n", "")],
  ["Victoria sets the people", swapIn(M, "  if (!tmIsOwner_()) return { ok: false, error: 'The trip’s people and currency are Ahmed’s to set.' };\n", "")],
  ["Victoria marks a payback", swapIn(M, "  if (!tmIsOwner_()) return { ok: false, error: 'Only Ahmed marks a payback paid.' };\n", "")],
  ["the reply doesn’t say what’s left", swapIn(M, "  if (line && line.budgeted) said +=", "  if (false) said +=")],
  ["a spend takes another’s id", swapIn(M, "s.id = base; while (taken[s.id]) s.id = base + '-' + (++n);", "s.id = base;")],
  ["the receipt reads the subtotal", swapIn(M, " || /sub\\s*-?total/i.test(lines[i])", "")],
  ["the trip summary ignores spends", swapIn(W, "  if (typeof tmSpendsTotal_ === 'function') totalActual += tmSpendsTotal_(tripKey, p.tripId);", "")],
  ["Victoria sees Mark paid", swapIn(BOTH, "owner?h('button',{type:'button',className:'btn tm-mark'", "true?h('button',{type:'button',className:'btn tm-mark'")],
  ["the receipt doesn’t fill the amount", swapIn(BOTH, "amount:String(x.amount||'')", "amount:''")],
  ["no Everyone view", swapIn(BOTH, "settleView==='household'?h('div',{className:'tm-settle-hh'}", "true?h('div',{className:'tm-settle-hh'}")],
  ["full: still Budget", swapIn(FULL, "budget:'💰 Money'", "budget:'💰 Budget'")],
  ["lite’s block drifts", swapIn(LT, "'+ Add spend'", "'+ Add a spend'")],
  ["no Share on lite’s trip card", swapIn(LT, "<TsCardShare trip={{...t,tripKey}} who={traveler}", "<span data-trip={{...t,tripKey}} data-who={traveler}")],
];
const T = 'test_tripmoney.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
