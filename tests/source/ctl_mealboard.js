// Negative controls for test_mealboard.js and test_mealboard_ui.js (the Meal Plan redesign):
// break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_mealboard');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/guest.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const M = ['MealBoard.js'], W = ['WebApp.js'], UI = ['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'], T = 'test_mealboard.js', TU = 'test_mealboard_ui.js';
const CONTROLS = [
  ['an http photo is shown', T, swapIn(M, "photo: /^https:\\/\\//.test(String(r.photo || '')) ? String(r.photo) : ''", "photo: String(r.photo || '')")],
  ['staples counted as ingredients', T, swapIn(M, "if (!t || !food || MP_STAPLES_.test(food) || seen[food]) return;", "if (!t || !food || seen[food]) return;")],
  ['a ticked-off list item counts as on the list', T, swapIn(M, "      if (it.done) return;\n", "")],
  ['on-hand foods still listed to buy', T, swapIn(M, "      if (have.some(function(x) { return mpCovers_(normalizeItemName_(x.item), l.food); })) return;\n", "")],
  ['cooked and skipped dinners still need ingredients', T, swapIn(M, " || MB_DONE_STATUSES_.indexOf(String(d.status || '').toLowerCase()) !== -1) return;", ") return;")],
  ['the usual store ignored', T, swapIn(M, "put(rlListFor_(lists, storeOf ? storeOf(food) : '') || lists[0],", "put(lists[0],")],
  ['an item already on that list added again', T, swapIn(M, "    if (have.some(function(o) { return o.tabId === tabId && mpCovers_(o.food, food); })) { skip.push(name); return; }\n", "")],
  ['meal_plan not enriched', T, swapIn(W, "  if (typeof mbEnrichWeeks_ === 'function') mbEnrichWeeks_(weeks);", "")],
  ['meal_ingredients_add loses its route', T, swapIn(W, "      case 'meal_ingredients_add':       return jsonOut_(webMealIngredientsAdd_(body));", "")],
  ['Lite’s copy drifts', T, swapIn(['docs/dashboard-lite.html'], "'🗓️ Plan'", "'🗓 Plan'")],
  ['the summary counts cooked dinners', T, swapIn(UI, "if(d.ingredients&&!mbDone_(d))out.toList+=", "if(d.ingredients)out.toList+=")],
  ['a swap loses the other dinner', T, swapIn(UI, "if(b)rest.push(Object.assign({},b,{day:from}));", "")],
  ['the store chosen for an item ignored', T, swapIn(UI, "var tab=c.tabId||s.tabId;", "var tab=s.tabId;")],
  ['the day under a drag never lights up', TU, swapIn(UI, "if(slot)slot.classList.add('mp-target');", "")],
  ['a drop offers no Undo', TU, swapIn(UI, "label,function(){write('move_meal',", "label,null&&function(){write('move_meal',")],
  ['Suggest always fills this week', TU, swapIn(UI, "onClick:function(){suggestWeek(wk.weekStart);}},'✨ Suggest", "onClick:function(){suggestWeek(first.weekStart);}},'✨ Suggest")],
  ['a failed photo leaves a broken image', TU, swapIn(UI, "onError:function(){setBad(src);}", "onError:function(){}")],
  ['Remove has no Undo', TU, swapIn(UI, "'Removed '+m.mealName+'.',function(){", "'Removed '+m.mealName+'.',null&&function(){")],
];
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, T, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = /_ui\.js$/.test(T);   // this test reads docs/ as text: no browser needed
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
