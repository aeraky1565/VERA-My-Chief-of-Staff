// Negative controls for card runs: put back ONE wrong behaviour at a time; test_cardrun.js must catch it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_cardrun');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const one = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const both = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const CONTROLS = [
  ['Mailings never gets the Written column', one('AddressBook.js', "  ensureTabColumns_(ss.getSheetByName(ADDRESS_BOOK_MAILINGS_), MAILING_HEADERS);\n", '')],
  ['Written is filed as Sent', one('WebApp.js', "findAddressBookRow_(sheet, id), { 'Written': written });", "findAddressBookRow_(sheet, id), { 'Sent': written });")],
  ['a column is added at the left, moving yours', one('AddressBook.js', "  var at = Math.max(sheet.getLastColumn(), 0) + 1;", "  var at = 1;")],
  ['bordering states are ignored', one('AddressBook.js', "? 'near' : 'domestic';", "? 'domestic' : 'domestic';")],
  ['abroad gets the domestic days', both("if(zone==='international')return {n:cd.international||21,why:'abroad'};", "")],
  ['Sundays count as delivery days', both("if(d.getDay()!==0&&!hol[abrIso_(d)])k--;", "if(!hol[abrIso_(d)])k--;")],
  ['no December extra', both("if(d.getMonth()===11&&cd.december){extra=cd.december;back(extra);}", "")],
  ['the tick deletes instead of putting back', both("return sent.length?write({action:'save_mailing',id:sent[0].id,householdId:x.id,event:event,planned:true})", "return sent.length?write({action:'delete_mailing',id:sent[0].id})")],
  ['receive-by renames the run every save', one('WebApp.js', "  var fields = { 'Receive By': rb };", "  var fields = { 'Event': event, 'Receive By': rb };")],
  ['export drops households with nobody listed', one('WebApp.js', "    if (!mem.length) { rows.push(base); return; }", "    if (!mem.length) return;")],
  ['export lets a formula through', one('WebApp.js', "if (/^[=+\\-@]/.test(t)) t = \"'\" + t;", "")],
  ['the id check skips Card Runs', one('WebApp.js', ", [rr, rSheet, 'runs']].forEach", "].forEach")],
  ['date cells read back as "Thu Nov 26 2026 …"', one('AddressBook.js', "      if (Object.prototype.toString.call(v) === '[object Date]') v = abCellDate_(v);\n", '')],
  ['a new run copies households that left the book', one('WebApp.js', "return hh[id] && !already[id];", "return !already[id];")],
  ['a new run doubles households already on it', one('WebApp.js', "return hh[id] && !already[id];", "return hh[id];")],
  ['a just-started run is not listed', one('WebApp.js', "  if (fresh.length) events = fresh.concat(events);\n", "")],
  ['home state not read from home_address', one('WebApp.js', "  var home = abHomeState_(cfg['home_address']);", "  var home = '';")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_cardrun.js'], { cwd: __dirname, encoding: 'utf8', timeout: 300000, env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
