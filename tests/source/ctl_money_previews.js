// Negative controls for test_money_previews.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_money_previews');
const BASE = {};
['WebApp.js', 'BillSchedule.js', 'Budget.js', 'docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const W = ['WebApp.js'], B = ['BillSchedule.js'], G = ['Budget.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['the nudge is on the due day itself', swapIn(B, "'VERA’s “due tomorrow” nudge comes ' + nice(add(n1, -1))", "'VERA’s “due tomorrow” nudge comes ' + nice(n1)")],
  ['autopay bills warn about trips', swapIn(B, "  if (n1 && !after.autopay) (trips || []).forEach(", "  if (n1) (trips || []).forEach(")],
  ['a trip clash isn’t amber', swapIn(B, "pay it before you go, or turn on autopay', warn: true });", "pay it before you go, or turn on autopay', warn: false });")],
  ['an unchanged balance is still reported', swapIn(B, "if (la && (!lb || lb.balance !== la.balance || lb.day !== la.day))", "if (la)")],
  ['the account move isn’t said', swapIn(B, "  if (before && bsText_(before.account) !== bsText_(after.account)) out.push(", "  if (false) out.push(")],
  ['the bill preview saves', swapIn(B, "  if (body.preview) return { ok: true, preview: true, lines: lines };\n  return tiLocked_(function() {\n    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), at = -1;", "  return tiLocked_(function() {\n    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), at = -1;")],
  ['the account preview saves', swapIn(B, "  if (body.preview) return { ok: true, preview: true, lines: lines };\n  return tiLocked_(function() {\n    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), w = ", "  return tiLocked_(function() {\n    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), w = ")],
  ['the shares are swapped', swapIn(G, "ppl[0].name + ' ' + money(amt * split) + ', ' + ppl[1].name + ' ' + money(amt * (1 - split))", "ppl[0].name + ' ' + money(amt * (1 - split)) + ', ' + ppl[1].name + ' ' + money(amt * split)")],
  ['the add-bill preview writes the tracker', swapIn(G, "  if (body && body.preview) {   // #316", "  if (false) {   // #316")],
  ['the sync preview marks bills paid', swapIn(W, "var dry = bsSyncPaidFromTx_(bsRows, txs, al, currMonth, function() {});", "var dry = bsSyncPaidFromTx_(bsRows, txs, al, currMonth, bsSetPaid_);")],
  ['a sync preview falls through to the old sheet', swapIn(W, "  if (!bsRows && p.preview) return { ok: true, preview: true, lines: ['The tracker can’t be read just now, so VERA can’t check'] };\n", '')],
  ['sync marks at once again', swapIn(A, "className:'bills-sync-btn',onClick:function(){setSyncAsk(true);}", "className:'bills-sync-btn',onClick:onSyncTransactions")],
  ['the bill edit card is gone in lite', swapIn(L, "    h(SavePreview,{apiUrl:props.apiUrl,apiToken:props.apiToken,body:bsEditBody(b,e,kind)}),\n", '')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_money_previews.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
