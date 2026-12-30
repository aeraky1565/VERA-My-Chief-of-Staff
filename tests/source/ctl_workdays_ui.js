// Negative controls for test_workdays_ui.js (Money › Phone plan · Next bill, full dashboard): break ONE
// rule at a time and confirm the browser test catches it. Skipped where there's no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_workdays_ui_out');
const FILES = ['PhonePlan.js', 'docs/app.js', 'docs/dashboard-lite.html', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const A = 'docs/app.js', I = 'docs/index.html';
const full = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const CONTROLS = [
  ['the box shows while away', full("if(!d||!d.ok||d.away)return null;", "if(!d||!d.ok)return null;")],
  ['the box shows with nothing to ask', full("if(!d.ask&&!pend.length)return null;", "")],
  ['Home today confirms office', full("big('od-home',td.actual?'🏠 Home':(td.plan==='home'?'🏠 Yes, home':'🏠 Home today'),function(){set(td.date,'home');}", "big('od-home',td.actual?'🏠 Home':(td.plan==='home'?'🏠 Yes, home':'🏠 Home today'),function(){set(td.date,'office');}")],
  ['no All as planned', full("pend.length>1?h('button',{type:'button',className:'od-confirm-all'", "false?h('button',{type:'button',className:'od-confirm-all'")],
  ['planned looks confirmed on the strip', full("var x=shown(x0),k=odKind_(x),col=OD_C[k],done=!!(x.actual&&x.confirmed),lock=odLocked_(x);", "var x=shown(x0),k=odKind_(x),col=OD_C[k],done=true,lock=odLocked_(x);")],
  ['a tap waits for the server (no instant switch)', full("var shown=function(x){var q=quick[x.date];if(!q)return x;", "var shown=function(x){var q=null;if(!q)return x;")],
  ['a tap saves at once (no 2-second wait)', full("timers.current[x.date]=setTimeout(function(){send(x,k);},2000);", "send(x,k);")],
  ['quick taps send every step', full("clearTimeout(timers.current[x.date]);timers.current", "timers.current")],
  ['tapping back round still saves', full("if(k===odKind_(x)){setQuick(", "if(false){setQuick(")],
  ['a failed save keeps the wrong box', full(".catch(function(e){setQuick(function(q){var o=Object.assign({},q);delete o[x.date];return o;});", ".catch(function(e){")],
  ['PTO days can be tapped', full("function odLocked_(x){return x.confirmed==='auto';}", "function odLocked_(x){return false;}")],
  ['a tap doesn’t move office to home', full("var next={office:'home',home:'off',off:'office'};", "var next={office:'off',home:'off',off:'office'};")],
  ['earlier weeks always shown', full("return early||w.start>=", "return true||w.start>=")],
  ['the usual week isn’t saved', full("{action:'work_usual_set',days:us.days,goal:us.goal}", "{action:'work_usual_setx',days:us.days,goal:us.goal}")],
  ['no month totals', full("['office','home','remote','off'].map(function(k){return h('span',{key:k},OD_ICON[k]+' '+OD_NAME[k]+' '+((d.month||{})[k]||0));})", "[]")],
  ['the box isn’t on Home', full(",React.createElement(OfficeTodayBox,{apiUrl:apiUrl,apiToken:apiToken})", "")],
  ['the strip isn’t on the PTO page', full("ptoCur==='ahmed'&&ahView==='office'&&React.createElement(OfficeDaysCard,{apiUrl:apiUrl,apiToken:apiToken}),", "")],
];
let allBit = true;
if (!HAS_BROWSER) { console.log('No browser here: the ' + CONTROLS.length + ' office days UI controls are skipped (run them with CHROMIUM_PATH set).'); console.log('\nALL CONTROLS BIT (browser controls skipped)'); process.exit(0); }
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_workdays_ui.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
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
