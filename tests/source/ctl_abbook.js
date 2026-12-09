// Negative controls for the People redesign (AbBook): put back ONE wrong behaviour at a time and
// confirm test_abbook_ui.js catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_abbook');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const TEST = 'test_abbook_ui.js';
const CONTROLS = [
  ['search ignores phone numbers', ui("return [p.name,p.email,p.phone,p.notes].join(' ');", "return [p.name,p.email,p.notes].join(' ');")],
  ['A–Z files "The …" under T again', ui(".replace(/^(the|dr\\.?|mr\\.?|mrs\\.?|ms\\.?|uncle|aunt|auntie|grandma|grandpa|cousin)\\s+/i,'')", "")],
  ['an address is never out of date', ui("return c<y+today.slice(4,10);}", "return false;}")],
  ['★ writes the wrong way round', ui("props.write({action:'address_fav',id:x.id,on:!fav});", "props.write({action:'address_fav',id:x.id,on:fav});")],
  ['the mailing label leaves out the household name', ui("copy([x.household].concat(ln).join('\\n'),'Mailing label');", "copy(ln.join('\\n'),'Mailing label');")],
  ['the view is not remembered', ui("setView(v);abkLs_('vera_ab_view',v);", "setView(v);")],
  ['the Rolodex buttons lose their own size to the page rule', ui(".abk .abk-ra{border:1px solid #45597d", ".abk-ra{border:1px solid #45597d")],
  ['a tap on a side card flips it instead of centring it', ui("if(i!==ctr){goTo(i);return;}setFlip(", "setFlip(")],
  ['Call and Text show on a laptop too', ui("var acts=phone?[", "var acts=true?[")],
  ['a back with this year\'s open row reads as past', ui("else if(open)runs.push(", "else if(false)runs.push(")],
  ['the address is in the page font', ui('.abk-rc .ad{font-family:"Courier Prime",ui-monospace,Menlo,monospace;', '.abk-rc .ad{')],
  ['bookmarks all one colour', ui("var bm=h('span',{className:'abk-bm',style:{'--g':col}", "var bm=h('span',{className:'abk-bm',style:{'--g':'#8a97b8'}")],
  ['Coming up dropped', ui("soon.length>0&&h('div',null,", "false&&h('div',null,")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [TEST], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
