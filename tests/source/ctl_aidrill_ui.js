// Negative controls for test_aidrill_ui.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_aidrill_ui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["the launch month shows no night", swapIn(FULL, ":!v.night&&v.upcoming?h('span',{className:'ad-upcoming'}", ":false?h('span',{className:'ad-upcoming'}")],
  ["Pick offered in the launch month", swapIn(FULL, "!v.ran&&!v.early&&h('button',{type:'button',className:'ad-pick',", "!v.ran&&h('button',{type:'button',className:'ad-pick',")],
  ["the card hides why the night isn’t quiet", swapIn(FULL, "!v.quiet&&h('span',{className:'ad-why'", "false&&h('span',{className:'ad-why'")],
  ["paused features not named", swapIn(FULL, "L.paused.length>0&&h('div',{style:{fontSize:12,color:'#8a9abf'}},'⏸ '+L.paused.join(', '))", "null")],
  ["what broke not shown", swapIn(FULL, "L.broke.length>0&&h('div',{className:'ad-broke'", "false&&h('div',{className:'ad-broke'")],
  ["a broken drill reads green", swapIn(FULL, "st=v.retest?['bad','Something broke']:", "st=")],
  ["the card is silent on save", swapIn(FULL, "sfSay_({msg:d.message||'✓ Saved'});", "")],
  ["a refusal is silent", swapIn(FULL, "sfSay_({msg:(d&&d.error)||'That didn’t save.',bad:true});return;", "return;")],
  ["the picker sends no date", swapIn(FULL, "act('ai_drill_set',{date:d.date});", "act('ai_drill_set',{});")],
  ["the card keeps the old night", swapIn(FULL, "if(d.view)setV(Object.assign({},v,d.view));", "")],
  ["the flag’s nights send no date", swapIn(FULL, "onAction('ai_drill_set',flag.id,null,null,null,{date:d.date});", "onAction('ai_drill_set',flag.id);")],
  ["no Run one tonight on the flag", swapIn(FULL, "main==='drill'&&drill.kind==='pick'&&!drill.tonight&&h(\"button\"", "false&&h(\"button\"")],
  ["the re-test can be tapped twice", swapIn(FULL, "disabled:busy||drill.tonight,onClick:function(){onAction('ai_drill_tonight',flag.id);}", "disabled:busy,onClick:function(){onAction('ai_drill_tonight',flag.id);}")],
  ["Set this night without a date", swapIn(FULL, "disabled:busy||!drDate,onClick", "disabled:busy,onClick")],
];
const T = 'test_aidrill_ui.js';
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
