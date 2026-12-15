// Negative controls for test_lists.js and test_lists_ui.js (#281): undo ONE rule of Quick list and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_lists');
const FILES = ['Lists.js', 'WebApp.js', 'docs/app.js', 'docs/index.html'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_lists.js', U = 'test_lists_ui.js', S = 'Lists.js', A = 'docs/app.js', W = 'WebApp.js', H = 'docs/index.html';
// The rules are shared word for word, so a rule is broken in both copies: only that rule fails.
const both = (from, to) => b => ({ [S]: swap(b[S], from, to), [A]: swap(b[A], from, to) });
const one = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const CONTROLS = [
  ['bullets are kept', both("var s = line.replace(/^\\s*(?:[-*•·▪◦]|\\d+[.)]|\\[\\s*[xX✓]?\\s*\\]|[☐☑✓✔])\\s*/, '').trim();", "var s = line.trim();"), T],
  ['a trailing day is ignored', both("if (d) { var iso = lsDay_(d[1], todayIso); if (iso) { date = iso; p = p.slice(0, d.index).trim(); } }", ""), T],
  ['" – " is part of the item', both("var note = '', m = s.match(/^(.*?)\\s+[–—-]\\s+(.+)$/);", "var note = '', m = null;"), T],
  ['any trip in 60 days is "before"', both("soon30 = today ? lsSoonTrips_(ctx.trips, today, 30) : []", "soon30 = today ? lsSoonTrips_(ctx.trips, today, 90) : []"), T],
  ['no errand rule', both("  if (LS_ERRAND_RE_.test(l)) return res('errand');\n", ""), T],
  ['a quantity isn’t Buy', both("|| LS_QTY_RE_.test(l) ", ""), T],
  ['Pack without a trip coming up', both("if (soon21.length && (LS_PACK_RE_.test(l)", "if ((LS_PACK_RE_.test(l)"), T],
  ['learned moves are ignored', both("  var learned = (ctx.learned || {})[l];", "  var learned = null;"), T],
  ['Undo removes a merged duplicate too', one(S, "if (r.home === 'shopping' && r.homeId && !/^dup\\|/.test(r.homeId))", "if (r.home === 'shopping' && r.homeId)"), T],
  ['a tick doesn’t reach Tasks', one(S, "else if (r.home === 'tasks' && r.homeId) webCompleteTask_(r.homeId);", ""), T],
  ['anyone can file', one(S, "function webListFile_(body) {\n  var refused = peopleOwnerOnly_(); if (refused) return refused;", "function webListFile_(body) {\n  var refused = null;"), T],
  ['a note per item', one(S, "notes[it.pile] = notes[it.pile] || { lines: [], rows: [] };\n          notes[it.pile].lines.push", "notes[it.text] = notes[it.text] || { lines: [], rows: [] };\n          notes[it.text].lines.push"), T],
  ['a kept list still asks', one(S, "g.ask = g.loose && !g.allDone && !g.kept &&", "g.ask = g.loose && !g.allDone &&"), T],
  ['one failing home stops the list', one(S, "} catch (e) { Logger.log('list_file ' + home + ': ' + e.message);", "} catch (e) { throw e; Logger.log('list_file ' + home + ': ' + e.message);"), T],
  ['the routes aren’t wired', one(W, "      case 'list_tick':                  return jsonOut_(webListTick_(body));\n", ""), T],
  ['Write a list isn’t on Home', one(A, "React.createElement(QuickList,{apiUrl:apiUrl,apiToken:apiToken,ql:ql,shopping:shopping,projects:projects,trips:qlTrips}),", ""), U],
  ['Home never reloads the lists', one(A, "window.addEventListener('vera-lists-changed',load);", ""), U],
  ['the quick actions wrap unevenly', one(H, ".fh-acts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));", ".fh-acts { display: flex;"), U],
].map(c => [c[0], c[1], c[2]]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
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
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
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
