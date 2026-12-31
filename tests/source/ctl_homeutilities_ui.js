// Negative controls for test_homeutilities_ui.js: revert ONE rule at a time in the dashboard and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_homeutilities_ui');
const BASE = {};
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to) });
const TEST = 'test_homeutilities_ui.js';
const ONLY = process.env.CTL_ONLY || '';
const CONTROLS = [
  ['no Not tied to a home section', ui("hm.kind==='main'&&(d.otherUtilities||[]).length?h('div'", "false?h('div'")],
  ['Not tied to a home still sends the home', ui("home:f.noHome?'':hm.id,noHome:!!f.noHome,", "home:hm.id,noHome:!!f.noHome,")],
  ['Not tied to a home still offers the move', ui("    sameType&&!f.noHome?h('label'", "    sameType?h('label'")],
  ['no Utilities tab', ui(".concat(typeof HmUtilities==='function'?[['util','⚡ Utilities']]:[])", "")],
  ['the Overview lists ended utilities too', ui("(hm.utilities||[]).filter(function(u){return !u.ended;}).length?['Utilities',hm.utilities.filter(function(u){return !u.ended;})", "(hm.utilities||[]).length?['Utilities',hm.utilities.filter(function(u){return true;})")],
  ['the full account number shown', ui("u.account?'Acct '+utLast4C_(u.account):''", "u.account?'Acct '+u.account:''")],
  ['ended rows not greyed', ui("opacity:u.ended?.55:1", "opacity:1")],
  ['no website fallback for the pay link', ui("(u.payLink||c.website)?h('a',{href:/^https?:/.test(u.payLink||c.website)?(u.payLink||c.website):'https://'+(u.payLink||c.website)", "(u.payLink)?h('a',{href:/^https?:/.test(u.payLink)?(u.payLink):'https://'+(u.payLink)")],
  ['Delete without asking', ui("h('button',{type:'button',className:'ut-del',onClick:function(){setDel(u.id);}", "h('button',{type:'button',className:'ut-del',onClick:function(){props.post({action:'home_utility_delete',id:u.id});}")],
  ['the flag left off the Overview', ui("body=[head].concat((typeof HmUtilities==='function'?d.utilityFlags||[]:[])", "body=[head].concat(([])")],
  ['the form ignores the move-in day', ui("starts:hm.since&&hm.since>(d.today||'')?hm.since:''", "starts:''")],
  ['no same-account offer', ui("var sameCo=f&&f.companyId?others.filter", "var sameCo=false?others.filter")],
  ['Same account copies only the number', ui("account:u.account,dueDay:u.dueDay?String(u.dueDay):''", "account:u.account,dueDay:''")],
  ['no move offer', ui("var sameType=f&&!f.id?others.filter", "var sameType=false?others.filter")],
  ['the move ends on the start day', ui("var dd=new Date(Date.UTC(+p[0],+p[1]-1,+p[2]-1));", "var dd=new Date(Date.UTC(+p[0],+p[1]-1,+p[2]));")],
  ['the company not sent', ui("if(f.coName&&(newCo||f.companyId))body.company=", "if(false)body.company=")],
  ['other numbers not parsed', ui("contacts:utContactsParse_(f.coContacts)", "contacts:[]")],
  ['a new company saves with no name', ui("disabled:busy||(f.companyId==='__new'&&!f.coName)", "disabled:busy")],
  ['no first bill month for quarterly', ui("f.cadence&&f.cadence!=='Monthly'?field('First bill month'", "false?field('First bill month'")],
  ['the save is silent', ui("props.post(body,function(r){setF(null);props.flash(r&&r.message?r.message:'Saved.');});", "props.post(body,function(r){setF(null);});")],
  ['the card form has no payment day', ui("inp('payDay','Payment Day (blank = due day)'),", "")],
  ['the card autopay not read', ui("payDay:card&&card.payDay?String(card.payDay):'',autopay:card&&card.autopay||''", "payDay:card&&card.payDay?String(card.payDay):'',autopay:''")],
];
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.filter(([n]) => !ONLY || n === ONLY).forEach(([name, mut]) => {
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
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-12).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
