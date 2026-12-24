// Negative controls for test_save_medium.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_save_medium');
const BASE = {};
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const A = ['docs/app.js'], L = ['docs/dashboard-lite.html'], BOTH = ['docs/app.js', 'docs/dashboard-lite.html'];
const CONTROLS = [
  ['＋ Task forgets the flag resolves', swapIn(BOTH, "+'. The flag resolves when you tick it.';},", "+'.';},")],
  ['days read wrong', swapIn(BOTH, "return SF_WD_[d.getDay()]+' '+SF_MON_[d.getMonth()]+' '+d.getDate();}", "return SF_MON_[d.getMonth()]+' '+d.getDate();}")],
  ['the blocks drift apart', swapIn(A, "var SF_MON_=['Jan',", "var SF_MON_=['JAN',")],
  ['Bring back has no line under Set', swapIn(A, "back&&back!==(n.backOn||'')&&h('div',{className:'nq-back-fx'", "false&&h('div',{className:'nq-back-fx'")],
  ['a trip list move only notes it', swapIn(BOTH, "var m=sfFx_('tripListMove',{item:it.item,to:'agenda'});setNote(m);sfSay_({msg:m});", "setNote('Moved to the Agenda.');")],
  ['monthly perks reset in a year', swapIn(BOTH, "return m===11?p(y+1,0):p(y,m+1);}", "return p(y+1,0);}")],
  ['a notification says saved before it is', swapIn(A, "apiGet(apiUrl,apiToken,params).then(function(r){if(r&&r.ok===false)throw new Error(r.error||'refused');if(said)sfSay_({msg:said});})", "(said&&sfSay_({msg:said}),apiGet(apiUrl,apiToken,params))")],
  ['a failed meal change is silent again', swapIn(BOTH, ".catch(function(err){sfSay_({bad:true,msg:'Didn’t save: '+((err&&err.message)||'no answer')+'. Nothing changed.'});}).then(function(){setBusy(false);});}", ".catch(function(){}).then(function(){setBusy(false);});}")],
  ['the calendars grid says only "saved"', swapIn(A, "'✓ '+c.l+' ('+c.s+'): '+(e.target.checked?'VERA now reads ':'VERA stops reading ')+cal+' for it.'", "c.l+' calendars'")],
  ['lite hides a failed HOA link', swapIn(L, ".catch(function(e) { sfSay_({ bad: true, msg: 'HOA link not saved: ' + e.message + '. Nothing changed.' }); });", ".catch(function() {});")],
  ['gifts say nothing', swapIn(A, "sfSay_({msg:sfFx_('giftState',{state:'given',idea:gi.Idea,person:gi.Person})});", "")],
  ['a staple says nothing', swapIn(BOTH, "sfSay_({msg:sfFx_('pantryStaple',{item:i.name||i.normalized,on:on})});", "")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_save_medium.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
