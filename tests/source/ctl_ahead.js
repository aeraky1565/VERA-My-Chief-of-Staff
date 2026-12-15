// Negative controls for test_ahead.js (#269 step 2): undo ONE rule of the Ahead page and confirm
// the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_ah');
const FILES = ['Notify.js', 'Ahead.js', 'WebApp.js', 'docs/app.js', 'ChatNoAi.js', 'Chat.js', 'Reminders.js', 'MorningEmail.js', 'Co' + 'de.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_ahead.js', A = 'Ahead.js';
const CONTROLS = [
  ["past deadlines are listed", A, "if (d.deadline && d.deadline >= todayIso && d.deadline <= until) out.push(d);", "if (d.deadline && d.deadline <= until) out.push(d);"],
  ["no 45-day limit", A, "if (d.deadline && d.deadline >= todayIso && d.deadline <= until) out.push(d);", "if (d.deadline && d.deadline >= todayIso) out.push(d);"],
  ["the contract's notice days are ignored", A, "deadline: ahAddDays_(c.endDate, -nd)", "deadline: c.endDate"],
  ["a 0-day notice reads as 60", A, "var nd = c.noticeDays === '' || c.noticeDays == null || isNaN(Number(c.noticeDays)) ? 60 : Number(c.noticeDays);", "var nd = Number(c.noticeDays) || 60;"],
  ["a policy loses its wording", A, "if (kind === 'Insurance') add(", "if (false) add("],
  ["a lease loses month-to-month", A, "options: ['Renew', 'Month-to-month', 'Give notice', 'Not sure yet']", "options: ['Renew', 'Give notice', 'Not sure yet']"],
  ["keeping a policy makes no check", A, ": { title: 'Check ' + n + '’s renewal: the new price, and autopay still on the right card', due: due };", ": null;"],
  ["the default isn't named", A, "(c.noticeSet === false ? ' (the '", "(false ? ' (the '"],
  ["ended contracts count", A, "if (!c.endDate || !/active/i.test(c.status || 'Active')) return;", "if (!c.endDate) return;"],
  ["any flag is a decision", A, "if (!/^(DECIDE|DECISION)[-_:]/i.test(k) && !aria) return;", ";"],
  ["decided ones stay listed", A, "if (r.choice) decided[r.key] = true;", "if (false) decided[r.key] = true;"],
  ["Ask me tomorrow hides it for good", A, "else if (r.askAgain && r.askAgain > todayIso) later[r.key] = true;", "else if (r.askAgain) later[r.key] = true;"],
  ["keeping it still makes a Task", A, "return /return/i.test(c) ? { title: d.title.replace(/^Keep or return /, 'Return '), due: due } : null;", "return { title: d.title.replace(/^Keep or return /, 'Return '), due: due };"],
  ["not sure still makes a Task", A, "if (/not sure|something else|wait/i.test(c)) return null;", ";"],
  ["chores become priorities", A, "&& !/VERA home (trash|upkeep):/.test(t.notes || ''); })", "; })"],
  ["all-day events count as meetings", A, "if (!e.allDay && e.day >= todayIso && e.day <= end)", "if (e.day >= todayIso && e.day <= end)"],
  ["clashes don't lead the priorities", A, "  cl.forEach(function(c) { pri.push(", "  [].forEach(function(c) { pri.push("],
  ["any choice is accepted", A, "if (!later && d.options.indexOf(choice) === -1) return", "if (false) return"],
  ["Good call is asked at once", A, "ahDays_(r.decided, today) >= 30", "ahDays_(r.decided, today) >= 0"],
  ["a formula start reaches the sheet", A, ".replace(/^[=+\\-@]+\\s*/, '')", ""],
  ["deciding isn't owner-only", "WebApp.js", "return jsonOut_(peopleOwnerOnly_() || webAheadDecide_(e.parameter));", "return jsonOut_(webAheadDecide_(e.parameter));"],
  ["no Ahead in All › Today", "docs/app.js", ",['🧭','Ahead','ahead']]}", "]}"],
  ["no Home card", "docs/app.js", "React.createElement(AheadCard,{apiUrl:apiUrl,apiToken:apiToken,onNavigate:onNavigate}),", ""],
  // Step 3
  ["no promise phrasing in Chat", "ChatNoAi.js", "if ((m = msg.match(/^(?:remind me (?:that )?i promised|i promised|promise:?)\\s+(.+)$/i))) {", "if (false) {"],
  ["the AI isn't told about promises", "Chat.js", "'- A PROMISE (#269): when Ahmed says he promised someone something", "'- A thing (#269): when Ahmed says he promised someone something"],
  ["nudged in the afternoon too", A, "if (hour < 18 || hour > 21) return 0;", "if (hour > 21) return 0;"],
  ["nudged every hour", A, "if (wasRecentlySent_(key, 3 * 1440)) return;", ""],
  ["promises due later are nudged tonight", A, "String(t.dueDate || '').slice(0, 10) === tomorrow;", "String(t.dueDate || '').slice(0, 10) >= tomorrow;"],
  ["the hourly check never nudges", "Reminders.js", "try { if (typeof ahPromiseNudges_ === 'function') ahPromiseNudges_(now, hour); }", "try { }"],
  ["a DECIDE- flag is listed twice", A, "if (d.kind === 'flag' || d.days == null || d.days > 7) return;", "if (d.days == null || d.days > 7) return;"],
  ["priorities every day", A, "  if (monday && ahead.week) {", "  if (ahead.week) {"],
  ["the email drops the priorities", "MorningEmail.js", "var pri = monday ? (d.priorities || []).slice(0, 3) : []", "var pri = []"],
  // TESS deadlines and WILLA's tight months
  ["TESS's 'open through' isn't read", "Notify.js", "|open|evergreen)", "|evergreen)"],
  ["a posting date reads as a deadline", "Notify.js", "(?:deadline|closes|", "(?:posted|deadline|closes|"],
  ["the Deadline column is ignored", "Notify.js", "if (/^\\d{4}-\\d{2}-\\d{2}$/.test(c)) return c;", ";"],
  ["the Slack follow-up keeps its old reader", "Notify.js", "var by = tessDeadline_(col(r, 'notes'), col(r, 'deadline') || col(r, 'closes'));", "var by = (String(col(r, 'notes')).match(/(?:deadline|closes|closing|apply by)\\s*:?\\s*(\\d{4}-\\d{2}-\\d{2})/i) || [])[1] || '';"],
  ["passed jobs are asked", A, "if (status !== 'new' && status !== 'saved') return null;", "if (status === 'applied') return null;"],
  ["Pass makes a Task", A, "return /^apply$/i.test(c) ? {", "return true ? {"],
  ["one item makes a month tight", A, "if (x.in + x.out < AH_TIGHT_MIN_ITEMS_ || x.outTotal <= x.inTotal) return;", "if (x.outTotal <= x.inTotal) return;"],
  ["money coming in is ignored", A, "if (x.in + x.out < AH_TIGHT_MIN_ITEMS_ || x.outTotal <= x.inTotal) return;", "if (x.in + x.out < AH_TIGHT_MIN_ITEMS_) return;"],
  ["RSUs don't count as in", A, "(rsus || []).forEach(function(r) {", "[].forEach(function(r) {"],
  ["income plan items count as out", A, "return (Number(p.amount) || 0) < 0 || /income|bonus|refund|payout/i.test(p.category || '');", "return false;"],
  ["plans that can't wait are asked", A, "if (!t || !p.canDefer || ahPlanIsIn_(p)", "if (!t || ahPlanIsIn_(p)"],
  ["a month already started is asked", A, "add({ key: 'tight|'", "out.push({ key: 'tight|'"],
  ["Ahead doesn't read TESS", A, "src.jobs = ahTessJobs_(", "src.nojobs = ahTessJobs_("],
  ["the page hides why", "docs/app.js", "d.why&&h('div',{className:'ah-why'", "false&&h('div',{className:'ah-why'"],
  ["morningNudge leaves Ahead out", "Co" + "de.js", "meFlags.clashes = meFlags.clashes.concat(meAhead.decisions)", "meFlags.clashes = meFlags.clashes"],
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
