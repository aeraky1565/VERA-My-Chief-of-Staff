// Negative controls for test_ptopage_ui.js (the PTO page cleanup and Days off together, Dec 30) (Money › Phone plan · Next bill, full dashboard): break ONE
// rule at a time and confirm the browser test catches it. Skipped where there's no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_ptopage_ui_out');
const FILES = ['PhonePlan.js', 'docs/app.js', 'docs/dashboard-lite.html', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const A = 'docs/app.js', I = 'docs/index.html';
const full = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const LT = 'docs/dashboard-lite.html';
const both = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to), [LT]: swap(b[LT], from, to) });
const lite = (from, to) => b => ({ [LT]: swap(b[LT], from, to) });
const CONTROLS = [
  ['no Office days switch', full("ptoCur==='ahmed'&&React.createElement(PtoAhmedSwitch,{view:ahView,onView:setAhViewKeep}),", "")],
  ['Office days shown under time off too', full("ptoCur==='ahmed'&&ahView!=='office'&&", "ptoCur==='ahmed'&&")],
  ['the switch not remembered', full("try{localStorage.setItem('vera_pto_ahmed_view',v);}catch(e){}", "")],
  ['no Next line', full("nextPTO?React.createElement(React.Fragment,null,React.createElement(\"span\",null,\"🌴 Next: \"", "false?React.createElement(React.Fragment,null,React.createElement(\"span\",null,\"🌴 Next: \"")],
  ['no Plan summary', full("summary:planSummary,badge:planBadge", "summary:'',badge:planBadge")],
  ['no deadline badge', full("summary:planSummary,badge:planBadge", "summary:planSummary,badge:''")],
  ['no accrual badge', full('accrualCap&&accrualCap.atRisk?"accrual cap close":""', '""')],
  ['folds not remembered', full("try{localStorage.setItem(storeKey,n?'1':'0');}catch(e){}", "")],
  ['folded still shows the body', full("open?h('div',{className:'pto-fold-body',style:{marginTop:10}},children):null", "h('div',{className:'pto-fold-body',style:{marginTop:10}},children)")],
  ['Days off together not in Plan', full(',apiUrl&&React.createElement("div",{className:"pto-section pto-dot-wrap"},React.createElement(DaysOffTogether,{apiUrl:apiUrl,apiToken:apiToken,embedded:true}))', '')],
  ['Upcoming travel back', full('React.createElement(PtoFold,{className:"pto-year-fold"', '(upcomingTravel||[]).length>0&&React.createElement("div",{className:"pto-section"},React.createElement("div",{className:"pto-section-title"},"✈️ Upcoming Travel (Shared Chaos)"),upcomingTravel.map(function(t,i){return React.createElement("div",{key:i},t.label);})),React.createElement(PtoFold,{className:"pto-year-fold"')],
  ['the chart back to rows', b => { const o = {}; o[I] = swap(b[I], '.pto-month-cols { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 4px; }', '.pto-month-cols { display: block; }'); return o; }],
  ['the bars fill sideways', full("style:{height:(s.v/scale*100)+'%'}", "style:{width:(s.v/scale*100)+'%'}")],
  ['the year view not remembered', full("try{localStorage.setItem('vera_pto_year_view',k);}catch(e){}", "")],
  ['Events view shows the chart', full("v==='events'?events:v==='holidays'?holidays:chart", "v==='holidays'?holidays:chart")],
  ['lite: card not on Today', lite("        {activeTab === 'overview' && <DaysOffTogether apiUrl={apiUrl} apiToken={apiToken} />}\n", "")],
  ['lite: shows every line at once', both("shown=all?rows:rows.slice(0,n)", "shown=rows")],
  ['the filter ignores both-of-you lines', both("return f==='both'||r.who===f||r.who==='both';", "return f==='both'||r.who===f;")],
  ['no 💡 hint', both("r.hint?h('span',{className:'dot-hint'", "false?h('span',{className:'dot-hint'")],
  ['planned looks booked', both("r.status==='planned'?'planned, not booked yet':'on the work calendar'", "'on the work calendar'")],
  ['no empty message', both("f==='both'?'Neither of you has days off in the next 6 months.'", "f==='both'?''")],
  ['the block differs between dashboards', lite("Dates only. Planned breaks show until they’re booked at work.", "Dates only.")],
];
let allBit = true;
if (!HAS_BROWSER) { console.log('No browser here: the ' + CONTROLS.length + ' PTO page UI controls are skipped (run them with CHROMIUM_PATH set).'); console.log('\nALL CONTROLS BIT (browser controls skipped)'); process.exit(0); }
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_ptopage_ui.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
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
