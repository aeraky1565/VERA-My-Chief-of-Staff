// Negative controls for the complete Access tabs and the Lite Layout: revert ONE rule at a time and
// confirm test_litelayout.js (server) or test_litelayout_ui.js (the real pages) catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_litelayout_out');

const FILES = ['People.js', 'LiteLayout.js', 'SheetStyle.js', 'docs/app.js', 'docs/dashboard-lite.html', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const A = 'docs/app.js', I = 'docs/index.html', L = 'docs/dashboard-lite.html', P = 'People.js', LL = 'LiteLayout.js';
const both = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to), [L]: swap(b[L], from, to) });
const full = (from, to) => b => ({ [A]: swap(b[A], from, to), [I]: swap(b[I], from, to) });
const lite = (from, to) => b => ({ [L]: swap(b[L], from, to) });
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const NODE = 'test_litelayout.js', UI = 'test_litelayout_ui.js';

const CONTROLS = [
  // the server
  ['the sync appends instead of following the catalog', NODE, srv(P, "  if (!catalog || !catalog.length) { base.moved = 0;", "  if (true) { base = accessSyncAppend_(values, catalog, names); base.moved = 0;")],
  ['a moved page loses its ticks (was ignored)', NODE, srv(P, "    if (at === -1 && c.was && (c.was in byId)", "    if (false && at === -1 && c.was && (c.was in byId)")],
  ['rows the catalog lacks are dropped', NODE, srv(P, "  v.forEach(function(r, i) { if (i > 1 && !taken[i]) out.push(r); });", "")],
  ['a re-ordered tab isn’t written', NODE, srv(P, "plan.changed || !had", "!had")],
  ['the catalog drops "was"', NODE, srv(P, "o.was = String(c.was);", "o.was = '';")],
  ['the layout tab is rewritten every time', NODE, srv(LL, "  if (ss.getSheetByName(LITE_LAYOUT_TAB_) || !cat || !cat.length) return false;", "  if (!cat || !cat.length) return false;")],
  ['the seed ticks Top row (Lite would change on its own)', NODE, srv(LL, "m.label, LL_ICONS_[m.id] || '', i + 1, false,", "m.label, LL_ICONS_[m.id] || '', i + 1, true,")],
  ['the parser misses "slot 2"', NODE, srv(LL, "function llNum_(v) { var m = /-?\\d+/.exec(", "function llNum_(v) { var m = /^-?\\d+$/.exec(")],
  ['whoami sends no layout', NODE, srv(P, "  if (dash === 'lite') { try { out.layout = liteLayoutRead_(who.name); }", "  if (false) { try { out.layout = liteLayoutRead_(who.name); }")],
  // the dashboards
  ['Home Front ignores Access', UI, both("tabs:g.items.filter(function(id){return by[id]&&(!menu||veraCan_(menu+'/'+id));})", "tabs:g.items.filter(function(id){return by[id];})")],
  ['Finances ignores Access', UI, both("tabs:g.items.filter(function(k){return by[k]&&(!menu||veraCan_(menu+'/'+k));})", "tabs:g.items.filter(function(k){return by[k];})")],
  ['a hidden Money screen stays open', UI, both("  var subHidden=!!(props.menu&&props.sub&&gid&&!veraCan_(props.menu+'/'+finKey_(props.sub)));", "  var subHidden=false;")],
  ['PTO ignores Access', UI, full(".filter(function(t){return veraCan_('pto/'+t.id);});var ptoCur=", ";var ptoCur=")],
  ['the full dashboard doesn’t name its Home Front menu', UI, full("React.createElement(HfNav,{tabs:subTabs,menu:'home_front',", "React.createElement(HfNav,{tabs:subTabs,")],
  ['the catalog skips Home Front, Finances and PTO', UI, both("var add=function(name,area){if(done[name])return;done[name]=true;(menus[name]||VN_GROUPS[name]||[])", "var add=function(name,area){if(done[name])return;done[name]=true;(VN_GROUPS[name]||[])")],
  ['Prescriptions moves without its ticks', UI, both("var VERA_ACCESS_WAS={'lite:lite_health/prescriptions':'lite_family/prescriptions'};", "var VERA_ACCESS_WAS={};")],
  ['Lite has no Health tab', UI, lite("  { id: 'health',        label: '🩺 Health'   },\n", "")],
  ['a moved screen stays in its old tab', UI, lite("    var tab = LITE_SCREEN_TABS.indexOf(r.main) !== -1 ? r.main : s.tab;", "    var tab = s.tab;")],
  ['a hidden screen shows once moved', UI, lite("  var mine = screens.filter(function(s) { if (place[s.key].tab === t) where[s.key] = t; return place[s.key].tab === t && can(s); })", "  var mine = screens.filter(function(s) { if (place[s.key].tab === t) where[s.key] = t; return place[s.key].tab === t; })")],
  ['the bar ignores the layout', UI, lite("  if (!plan || !plan.bar) return LITE_BAR;", "  return LITE_BAR;")],
  ['no top row', UI, lite("{plan && plan.top.length > 0 && <LiteTopRow", "{false && <LiteTopRow")],
  ['All ignores the layout', UI, lite("  if (!plan) return LITE_ALL_GROUPS;", "  return LITE_ALL_GROUPS;")],
  ['a renamed screen keeps its old name', UI, lite("      labels[s.key] = place[s.key].label ?", "      labels[s.key] = false ?")],
];

const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[1];
  if (test === UI && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[2](BASE); }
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
