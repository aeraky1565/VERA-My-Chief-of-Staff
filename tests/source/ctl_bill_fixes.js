// Negative controls for test_bill_fixes.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_bill_fixes');
const BASE = {};
['WebApp.js', 'BillSchedule.js', 'Claude.js', 'Chat.js', 'docs/app.js'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const W = ['WebApp.js'], B = ['BillSchedule.js'], C = ['Claude.js'], CH = ['Chat.js'], A = ['docs/app.js'];
const CONTROLS = [
  ['sync writes the old sheet again', swapIn(W, "  if (bsRows) {\n    var txs = getTransactionMatchMap_(currMonth)", "  if (false) {\n    var txs = getTransactionMatchMap_(currMonth)")],
  ['sync re-marks a bill already paid', swapIn(W, "if (!bill || String(row[6] || '').trim() === month || !matched[idx]) return;", "if (!bill || !matched[idx]) return;")],
  ['sync marks a bill every 2 weeks', swapIn(W, "    if (/bi-?weekly/i.test(String(row[3] || ''))) return;\n", '')],
  ['the sync toast says only a count', swapIn(A, "showToast(result.synced?'💳 Marked paid from this month’s transactions: '+((result.bills||[]).join(', ')||result.synced+' bill'+(result.synced!==1?'s':''))+'.':'No new bills found paid in this month’s transactions.');", "showToast('💳 '+result.synced+' marked paid');")],
  ['a past bill is unpaid again', swapIn(B, "  return !rd.days.some(function(d) { return d >= day; });", "  return false;")],
  ['due today counts as passed', swapIn(B, "  return !rd.days.some(function(d) { return d >= day; });", "  return !rd.days.some(function(d) { return d > day; });")],
  ['no due day is unpaid again', swapIn(B, "  if (rd.paid || !rd.due || !rd.day) return true;", "  if (rd.paid) return true;\n  if (!rd.due || !rd.day) return false;")],
  ['the AI hears UNPAID for past bills', swapIn(C, " : b.settled ? (b.dueDay === null ? ' [no due day: nothing to flag]' : ' [due date passed: counts as paid]') : ' [UNPAID]';", " : ' [UNPAID]';")],
  ['the AI’s rules forget past bills', swapIn(C, "bills whose due date has passed (they count as paid), or bills with no due day.", "and nothing else.")],
  ['Chat says UNPAID for past bills', swapIn(CH, "b.settled ? ' (due date passed or none: counts as paid)' : ' — UNPAID'", "' — UNPAID'")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_bill_fixes.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
