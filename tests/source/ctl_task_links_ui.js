// Negative controls for test_task_links_ui.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_task_links_ui');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["no Joint Chaos switch", swapIn(["docs/app.js", "docs/index.html"], "\"Show on Joint Chaos (Victoria sees it)\",onCal&&!dueDate", "\"Show on Joint Chaos\",onCal&&!dueDate")],
  ["the switch isn’t saved", swapIn(["docs/app.js", "docs/index.html"], "recurring:effectiveRecurring,onCalendar:onCal,gtList:", "recurring:effectiveRecurring,onCalendar:false,gtList:")],
  ["the lists load at once", swapIn(["docs/app.js", "docs/index.html"], "const[gtOn,setGtOn]=useState(false);", "const[gtOn,setGtOn]=useState(false);React.useEffect(()=>{if(loadGtLists)loadGtLists();},[]);")],
  ["the default list isn’t picked", swapIn(["docs/app.js", "docs/index.html"], "setGtList(r.defaultList||(ls[0]&&ls[0].id)||'');", "setGtList((ls[0]&&ls[0].id)||'');")],
  ["a task already in Google offers it again", swapIn(["docs/app.js", "docs/index.html"], "!(isEdit&&task.google)&&loadGtLists&&React.createElement(\"div\",{className:\"tk-gt\"", "loadGtLists&&React.createElement(\"div\",{className:\"tk-gt\"")],
  ["an edit never sends the list", swapIn(["docs/app.js", "docs/index.html"], "gtList:!(isEdit&&task.google)&&gtOn&&gtList?gtList:''", "gtList:!isEdit&&gtOn&&gtList?gtList:''")],
  ["a list failure is silent", swapIn(["docs/app.js", "docs/index.html"], "gtErr&&React.createElement(\"span\",{className:\"tk-gt-err\"", "false&&React.createElement(\"span\",{className:\"tk-gt-err\"")],
  ["no 🔗 on tied chores", swapIn(["docs/app.js", "docs/index.html"], "chTieOf_(c)&&h('span',{className:'ch-tie-mark'", "false&&h('span',{className:'ch-tie-mark'")],
  ["the Tied chip shows everything", swapIn(["docs/app.js", "docs/index.html"], "shown=chFilter_(all,who).filter(function(c){return !tiedOnly||!!chTieOf_(c);})", "shown=chFilter_(all,who)")],
  ["untying doesn’t ask", swapIn(["docs/app.js", "docs/index.html"], "if(!v&&chTieOf_(c)&&!window.confirm(", "if(false&&!window.confirm(")],
  ["the upkeep form drops the switch", swapIn(["docs/app.js", "docs/index.html"], "onCalendar:!!f.onCalendar,lastDone", "lastDone")],
  ["lite shows no 🔗", swapIn(["docs/dashboard-lite.html"], "className=\"ch-tie-mark\"", "className=\"ch-tie-x\"")],
];
const T = 'test_task_links_ui.js';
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
