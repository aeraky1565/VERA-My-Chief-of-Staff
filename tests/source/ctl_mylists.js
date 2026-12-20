// Negative controls for test_mylists.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_mylists');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ["Just me lists show to everyone", swapIn(["MyLists.js"], "function mlCanSee_(list, who) { return !!list && !list.archived && (list.shared || list.owner === who); }", "function mlCanSee_(list, who) { return !!list && !list.archived; }")],
  ["deleted lists still show", swapIn(["MyLists.js"], "return !!list && !list.archived && (list.shared", "return !!list && (list.shared")],
  ["anyone can delete", swapIn(["MyLists.js"], "  if (f.list.owner !== mlWho_()) return { ok: false, error: 'Only ' + f.list.owner + ' can delete “' + f.list.title + '”.' };\n", "")],
  ["anyone can make it private", swapIn(["MyLists.js"], "      if (f.list.owner !== who && !shared) return { ok: false, error: 'Only ' + f.list.owner + ' can make this list private.' };\n", "")],
  ["commas don’t split", swapIn(["MyLists.js"], "var today = mlNow_(), parsed = typeof lsParse_ === 'function' ? lsParse_(String(b.text || ''), today)", "var today = mlNow_(), parsed = false ? lsParse_(String(b.text || ''), today)")],
  ["a single item loses its note", swapIn(["MyLists.js"], "(parsed.length === 1 && note) ? note : String(p.note || '')", "String(p.note || '')")],
  ["who it’s for is dropped", swapIn(["MyLists.js"], "p.date || ''), parsed.length === 1 ? time : '', forWho, '', '',", "p.date || ''), parsed.length === 1 ? time : '', '', '', '',")],
  ["ticks don’t say who", swapIn(["MyLists.js"], "  sh.getRange(r, col('Done By')).setValue(done ? mlWho_() : '');\n", "")],
  ["done items stay mixed in", swapIn(["MyLists.js"], "      return (a.done ? 1 : 0) - (b.done ? 1 : 0) || ", "      return ")],
  ["export copies done items too", swapIn(["MyLists.js"], "  var open = mlItems_().filter(function(x) { return x.list === f.list.id && !x.done; });", "  var open = mlItems_().filter(function(x) { return x.list === f.list.id; });")],
  ["Victoria can export", swapIn(["MyLists.js"], "  if (!mlIsOwner_()) return { ok: false, error: 'Exporting to Google Tasks works from Ahmed’s dashboard only.' };\n", "")],
  ["export doesn’t say it’s a copy", swapIn(["MyLists.js"], " It’s a copy: changes here won’t update it.' };", "' };")],
  ["Sort leaves filed items on the list", swapIn(["MyLists.js"], "reverse().forEach(function(x) { sh.deleteRow(x.row); n++; });", "reverse().forEach(function(x) { n++; });")],
  ["the loose pile stays loose", swapIn(["Lists.js"], "    if (loose.length && typeof mlFromQuickList_ === 'function') {", "    if (false) {")],
  ["Mine shows everything", swapIn(["docs/app.js", "docs/index.html", "docs/dashboard-lite.html"], "if(filter==='mine')return i.who===me||i.who==='Both';", "if(filter==='mine')return true;")],
  ["lite has no Our lists", swapIn(["docs/dashboard-lite.html"], "sub === 'ourlists' ? <MyListsView apiUrl={apiUrl} apiToken={apiToken} /> : ", "")],
  ["the dashboards’ screens drift", swapIn(["docs/dashboard-lite.html"], "return who==='Ahmed'?'A':who==='Victoria'?'V'", "return who==='Ahmed'?'Ah':who==='Victoria'?'V'")],
  ["Home still lists Quick lists", swapIn(["docs/app.js", "docs/index.html"], "showPacing&&/*#__PURE__*/React.createElement(\"div\",{style:{display:'flex',alignItems:'center',gap:1", "React.createElement(QlCard,{apiUrl:apiUrl,apiToken:apiToken,ql:ql}),showPacing&&/*#__PURE__*/React.createElement(\"div\",{style:{display:'flex',alignItems:'center',gap:1")],
  ["no route for ticks", swapIn(["WebApp.js"], "      case 'mylist_tick':                return jsonOut_(webMyListTick_(body));\n", "")],
];
const T = 'test_mylists.js';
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
