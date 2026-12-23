// Negative controls for test_recipe_rolodex.js: break ONE rule at a time and confirm the test catches it.
// The screen controls are skipped where there is no browser (the pure ones still run).
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_recipe_rolodex');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/react.min.js', 'docs/react-dom.min.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const BOTH = ['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'], LITE = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['cuisines not A–Z', swapIn(BOTH, ".sort(function(a,b){return a.localeCompare(b);});if(n.Other)names.push('Other');", ";if(n.Other)names.push('Other');")],
  ['no Other tab', swapIn(BOTH, "function rbRoloCuisine_(r){return String((r&&r.cuisine)||'').trim()||'Other';}", "function rbRoloCuisine_(r){return String((r&&r.cuisine)||'').trim();}")],
  ['cards not A–Z', swapIn(BOTH, "return tab==='All'||rbRoloCuisine_(r)===tab;}).slice().sort(function(a,b){return String(a.name).localeCompare(String(b.name));});}", "return tab==='All'||rbRoloCuisine_(r)===tab;});}")],
  ['the full dashboard opens on Cards', swapIn(BOTH, "var _v=React.useState('rolo'),view=_v[0]", "var _v=React.useState('cards'),view=_v[0]")],
  ['lite gets the switch', swapIn(BOTH, "list.length>0&&!props.rolodexOnly&&h('div',{className:'rb-views'", "list.length>0&&h('div',{className:'rb-views'")],
  ['lite isn\'t Rolodex only', swapIn(LITE, "<RecipeBook apiUrl={apiUrl} apiToken={apiToken} rolodexOnly={true} />", "<RecipeBook apiUrl={apiUrl} apiToken={apiToken} />")],
  ['a tap doesn\'t flip', swapIn(BOTH, "className:'rbr-front',onClick:function(){setFlip(true);}", "className:'rbr-front',onClick:function(){}")],
  ['the back doesn\'t scale', swapIn(BOTH, "return h('li',{key:k},rbScaleLine_(l,f));", "return h('li',{key:k},l);")],
  ['Add to the list sends the base amounts', swapIn(BOTH, "onClick:function(){props.onShop(r,s);}", "onClick:function(){props.onShop(r,rbBase_(r.servings));}")],
  ['Full recipe shows every card', swapIn(BOTH, "(full?list.filter(function(x){return x.row===full;}):shown)", "shown")],
  ['no way back to the rolodex', swapIn(BOTH, "className:'rb-back-rolo',onClick:function(){setFull(null);setOpen(null);}", "className:'rb-back-rolo',onClick:function(){}")],
  ['Next doesn\'t wrap', swapIn(BOTH, "var i=((idx%n)+n)%n,r=cards[i]", "var i=Math.max(0,Math.min(n-1,idx)),r=cards[i]")],
  ['the arrow keys do nothing', swapIn(BOTH, "if(e.key==='ArrowLeft'){e.preventDefault();go(-1);}else if(e.key==='ArrowRight'){e.preventDefault();go(1);}else ", "")],
  ['a swipe does nothing', swapIn(BOTH, "if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)go(dx<0?1:-1);", "")],
  ['the search doesn\'t narrow the box', swapIn(BOTH, "h(RbRolodex,{list:rcFilter_(list,q,'all',now),", "h(RbRolodex,{list:list,")],
  ['a tab doesn\'t start at its first card', swapIn(BOTH, "React.useEffect(function(){setIdx(0);setFlip(false);},[props.q,tab]);", "")],
  ['no Edit on the back', swapIn(BOTH, "h('button',{type:'button',className:'rbr-edit',onClick:function(){props.onEdit(r);},style:bBtn},'Edit')", "null")],
  ['Plan it shown on lite', swapIn(BOTH, "onPlan:props.PlanSheet?function(r){setPlan(r);}:null,", "onPlan:function(r){setPlan(r);},")],
  ['the blocks drift apart', swapIn(['docs/app.js'], "var RB_ROLO_COLS=['#d9a441'", "var RB_ROLO_COLS=['#d9a442'")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const PURE = ['cuisines not A–Z', 'no Other tab', 'cards not A–Z', 'lite isn\'t Rolodex only', 'the blocks drift apart'];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  if (!HAS_BROWSER && PURE.indexOf(name) === -1) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_recipe_rolodex.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }), timeout: 300000 });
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
