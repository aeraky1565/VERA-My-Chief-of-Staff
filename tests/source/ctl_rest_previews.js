// Negative controls for test_rest_previews.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_rest_previews');
const BASE = {};
['MealBoard.js', 'Pantry.js', 'OnHand.js', 'Eyes.js', 'ImportantDates.js', 'WebApp.js', 'docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const MB = ['MealBoard.js'], E = ['Eyes.js'], I = ['ImportantDates.js'], W = ['WebApp.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['the same food is added twice', swapIn(MB, "    have.push({ food: food, tabId: tabId });\n", '')],
  ['the shopping preview adds to the lists', swapIn(MB, "  if ((body || {}).preview) { var ps = getShoppingList_();", "  if (false) { var ps = getShoppingList_();")],
  ['a gone store is silent', swapIn(MB, "  if (plan.unknown.length) out.push(", "  if (false) out.push(")],
  ['the run-out forgets what it was', swapIn(E, "out.push('They run out around ' + nice(after.lastsTo) + (b ? was(after.lastsTo, b.lastsTo) : ''));", "out.push('They run out around ' + nice(after.lastsTo));")],
  ['the prescription-first warning isn’t amber', swapIn(E, "before they run out: book the exam first', warn: true });", "before they run out: book the exam first', warn: false });")],
  ['the received preview writes the order', swapIn(E, "  if (b.preview) return { ok: true, preview: true, lines: lines };\n  var r = tiLocked_(", "  var r = tiLocked_(")],
  ['the prescription preview saves the photo', swapIn(E, "  if (b.preview) return { ok: true, preview: true, lines: rxLines };\n", '')],
  ['the page counts differently from the previews', swapIn(E, "  people.forEach(function(p) { supply[p] = eySupplyOf_(p, cur.current, orders, usual, exams, ticks, today); });", "  people.forEach(function(p) { supply[p] = eySupply_(p, orders, usual, today, ticks, '', null); });")],
  ['no Gift Ideas card still gets every flag', swapIn(I, "  if (o.wants === false) out.push(", "  if (false) out.push(")],
  ['the calendar line shows when it isn’t added', swapIn(I, "  if (cal && cal.toLowerCase() !== 'no') {", "  if (true) {")],
  ['the date preview adds the row', swapIn(W, "  if (p.preview) return { ok: true, preview: true, lines: roSayLines_(lines, p.reachOut, person) };\n  var id = 'id_' + Date.now()", "  var id = 'id_' + Date.now()")],
  ['“They arrived today” marks at once', swapIn(A, "onClick:function(){setRecAsk(o.id);}", "onClick:function(){post({action:'eye_order_received',id:o.id},function(){flash('Marked received: the count starts today.');});}")],
  ['simple features switch off without asking', swapIn(A, "    if(f.state==='on')return setSheet({f:f,mode:'off'});", "    if(f.state==='on'&&f.risky)return setSheet({f:f,mode:'off'});")],
  ['lite’s meal board drifts', swapIn(L, "h(SavePreview,{ask:props.post,body:{action:'meal_ingredients_add',items:picked.items}})", "null")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_rest_previews.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
