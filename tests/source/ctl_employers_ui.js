// Negative controls for test_employers_ui.js: break ONE rule of the Career › Employers page or the
// Resources employer grouping and confirm the browser test catches it. Skipped where there is no browser.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_employers_ui_out');
const FILES = ['docs/app.js', 'docs/index.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const A = 'docs/app.js', I = 'docs/index.html';
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const T = 'test_employers_ui.js';
const CONTROLS = [
  ['no word that Victoria’s paydays wait for a calendar', ui("'Paydays are saved but not on any calendar until you pick '", "'Paydays saved. '")],
  ['past jobs mixed into the live cards', ui("var live=emps.filter(function(e){return e.status!=='past';})", "var live=emps.filter(function(e){return true;})")],
  ['a new job saves without a start date', ui("||(f.mode==='new'&&!f.started)", "")],
  ['the form’s mode sent to the server', ui("delete body.mode;", "")],
  ['twice a month asks for no dates', ui("sched==='semimonthly'?[", "sched==='semimonthlyX'?[")],
  ['a half-worked save shown in green', ui("say(r.saved||'Saved.',!!r.bad);", "say(r.saved||'Saved.',false);")],
  ['a new link loses its kind', ui("tags:empTagsWith('',e.id,link.kind)", "tags:empTagsWith('',e.id,'')")],
  ['Unlink deletes the Resources row', ui("apiGet(apiUrl,apiToken,{action:'update_resource',id:l.id,tags:empTagsClean(l.tags)})", "apiGet(apiUrl,apiToken,{action:'delete_resource',id:l.id})")],
  ['no CONFIG note on the form', ui("'Fields marked CONFIG are your CONFIG rows: this shows what’s there now, and saving writes them back.'", "''")],
  ['Resources: employer groups not first', ui("order.sort(function(a,b){", "order.slice(0).sort(function(a,b){")],
  ['Resources: job tags shown as chips', ui("empTagsClean(r.tags).split(',')", "r.tags.split(',')")],
  ['Resources: past employers not folded', ui("(cat==='Past employers'&&!pastOpen?[]:grouped[cat])", "grouped[cat]")],
  ['Resources: the picker doesn’t show the job', ui("emp:empTagVal(r.tags,'emp')", "emp:''")],
  ['no ladder banner', ui("if(!form&&cur&&act&&cur.company&&String(act.company).trim().toLowerCase()!==String(cur.company).trim().toLowerCase())", "if(false)")],
  ['the prompt lists every unreached rung', ui("return rc?(!!c&&rc===c):r.moveType!=='external';", "return true;")],
  ['no-company rungs left out of the prompt', ui("return rc?(!!c&&rc===c):r.moveType!=='external';", "return rc?(!!c&&rc===c):r.moveType==='internal';")],
  ['Apply drops your choices', ui("var b=Object.assign({action:'career_ladder_switch'},sw);", "var b=Object.assign({action:'career_ladder_switch'},sw,{choices:{}});")],
  ['the map’s Show past does nothing', ui("onClick:function(){setPast(!past);}},past?'Show past: on':'Show past')", "onClick:function(){}},past?'Show past: on':'Show past')")],
  ['Employers missing from the Career tiles', ui("items:['northstar','readiness','employers']", "items:['northstar','readiness']")],
  ['closed stations not faded', ui("opacity:s.closed?0.38:undefined,", "")],
].map(c => [c[0], c[1], T]);

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  if (!HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
