// Negative controls for test_subscriptions.js: break ONE rule of Home Front › Subscriptions and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_sub');
const FILES = ['Subscriptions.js', 'Code.js', 'TripIdeas.js', 'WebApp.js', 'NightlyRunner.js', 'Chat.js', 'Settings.js', 'FlagsTasks.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_subscriptions.js';
const CONTROLS = [
  ["the calendar sync inside the lock", "Subscriptions.js", "    return { ok: true, id: id, perk: perk, bill: bill };\n  });", "    var cal0 = ''; try { if (typeof utSyncSub_ === 'function') cal0 = utSyncSub_(id); } catch (e) {}\n    return { ok: true, id: id, perk: perk, bill: bill };\n  });"],
  ["the calendar box not saved", "Subscriptions.js", "(b.onCalendar && paid === 'Card' && !perk ? 'Yes' : '')", "''"],
  ["an edit forgets the calendar box", "Subscriptions.js", "b.onCalendar === undefined ? (old && old.onCalendar ? 'Yes' : '') :", "b.onCalendar === undefined ? '' :"],
  ["a Verizon perk put on the calendar", "Subscriptions.js", "(b.onCalendar && paid === 'Card' && !perk ? 'Yes' : '')", "(b.onCalendar ? 'Yes' : '')"],
  ["yearly not \u00f7 12", "Subscriptions.js", "if (/year|annual/.test(b)) return 12;", "if (/year|annual/.test(b)) return 1;"],
  ["a quarterly credit counted whole", "Subscriptions.js", "if (/quarter/.test(f)) return subRound_(a / 3);", "if (/quarter/.test(f)) return a;"],
  ["a trial costs its price", "Subscriptions.js", "today < end ? { price: 0, state: 'trial'", "today < end ? { price: price, state: 'trial'"],
  ["cancel ends a day early", "Subscriptions.js", "return today <= end ? { price: price, state: 'ending' }", "return today < end ? { price: price, state: 'ending' }"],
  ["someone else's counted", "Subscriptions.js", "r.counted = !r.other && !r.included && !r.phone && now.state !== 'ended';", "r.counted = !r.included && !r.phone && now.state !== 'ended';"],
  ["credit applied on the wrong card", "Subscriptions.js", "else if (r.counted && s.paidThrough === 'Card' && p && !subSameCard_(p.card, s.card)) r.warn", "else if (false) r.warn"],
  ["shared credit dearest first", "Subscriptions.js", "sort(function(a, b) { return a.monthly - b.monthly; })", "sort(function(a, b) { return b.monthly - a.monthly; })"],
  ["no meter for an unused streaming credit", "Subscriptions.js", "if (meterIds.indexOf(p.id) === -1 && /stream|", "if (false && meterIds.indexOf(p.id) === -1 && /stream|"],
  ["dismissed still shown", "Subscriptions.js", "if (dismissed.indexOf(n.key) === -1) needs.push(n);", "needs.push(n);"],
  ["quiet ignored", "Subscriptions.js", "if (!m.subs.length && !m.quiet) add(", "if (!m.subs.length) add("],
  ["no overlap hint", "Subscriptions.js", "if (dup.length) add({ key: 'overlap|'", "if (false) add({ key: 'overlap|'"],
  ["trial flagged at 7 days", "Subscriptions.js", "var SUB_TRIAL_DAYS_ = 3, SUB_INTRO_DAYS_ = 7,", "var SUB_TRIAL_DAYS_ = 3, SUB_INTRO_DAYS_ = 14,"],
  ["set-to-cancel never ends", "Subscriptions.js", "if (r.state === 'ended' && subText_(grid[i][21]) === 'Active')", "if (false)"],
  ["perks not marked", "Subscriptions.js", "try { var m = webMarkCardPerkUsed_(", "try { var m = null; ("],
  ["yearly marked any month", "Subscriptions.js", "if (last && last >= subPeriodStart_(p.freq, today) && last <= today) out.push(r.perk);", "out.push(r.perk);"],
  ["verizon perk gets a bill", "Subscriptions.js", "if (!bill && b.addBill && paid === 'Card' && price != null)", "if (!bill && b.addBill && price != null)"],
  ["formulas allowed", "Subscriptions.js", "if (texts.some(function(x) { return /^[=+@-]/.test(", "if (false && texts.some(function(x) { return /^[=+@-]/.test("],
  ["login shown to everyone", "Subscriptions.js", "if (!owner) c.rows.forEach(", "if (false) c.rows.forEach("],
  ["seeds every visit", "Subscriptions.js", "var st = subState_(); if (st.seeded) return 0;", "var st = subState_();"],
  ["card perks reminder ignores quiet", "Code.js", "    if (quietPerks.indexOf(id) !== -1) return;   // \"Stop reminding me\" in Home Front \u203a Subscriptions\n", ""],
    ["verizon perk counted","Subscriptions.js","r.counted = !r.other && !r.included && !r.phone && now.state !== 'ended';","r.counted = !r.other && !r.included && now.state !== 'ended';"],
  ["no nightly step","NightlyRunner.js","    S('checkSubscriptions_', 3, function() { checkSubscriptions_(); }),   // Subscriptions.js: before the perk check, so credits a subscription used are already marked\n",""],
  ["no-card lines one per subscription","Subscriptions.js","  else if (noCard.length > 1) add(","  else if (false) add("],
  ["overlap ignores a claimed benefit","Subscriptions.js","    if (rows.some(function(o) { return o !== r && o.included &&","    if (false && rows.some(function(o) { return o !== r && o.included &&"],
  ["no chat second pass", "Chat.js", " || x.indexOf('SUBS:') === 0 || ", " || "],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]);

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
