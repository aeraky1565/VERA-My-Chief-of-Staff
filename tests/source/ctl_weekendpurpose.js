// Negative controls for test_weekendpurpose.js (#279 part 2): undo ONE rule of the trip-aware
// weekend memo and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_wkp');
const FILES = ['WeekendPlanner.js', 'PTOStrategy.js', 'Co' + 'de.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_weekendpurpose.js';
const W = 'WeekendPlanner.js';
const CONTROLS = [
  ["the prompt ignores the trip's purpose", W, "      if (ctx.tripPurpose) lines.push.apply(lines, [''].concat(wkTripPurposeLines_(ctx.tripPurpose)));", ""],
  ["the run doesn't hand the purpose over", W, "    tripPurpose:      wpPurpose,\n", ""],
  ["the notes are left out", W, "  if (p.notes) out.push('- Notes: \"' + String(p.notes).slice(0, 600) + '\"');", ""],
  ["no limit on interest picks", W, "at most ONE suggestion from his own interests, clearly marked optional", "suggestions from his own interests"],
  ["family isn't put first", W, "suggest help-shaped, family-first things", "suggest things"],
  ["any number of questions", W, ".filter(function(q) { return q.length >= 8 && /\\?$/.test(q); }).slice(0, 2);", ".filter(function(q) { return q.length >= 8; });"],
  ["the questions are never asked", W, "    try { tdAskTrip_(wpTrip.startDate", "    try { if (false) tdAskTrip_(wpTrip.startDate"],
  ["a dry run asks them too", W, "if (!dryRun && wpTrip && (claudeResult.tripQuestions", "if (wpTrip && (claudeResult.tripQuestions"],
  ["the subject forgets the trip", W, "? (family ? 'Family weekend' : 'Weekend') + (city ? ' in ' + city : ' away')", "? 'Your weekend'"],
  ["a birthday any time goes in the subject", W, "    if (d !== 0 && d !== 1) return;", ""],
  ["the old fixed subject", W, "    sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, memoSubject, description,", "    sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, 'VERA: Weekend Memo', description,"],
  ["the radar shows past dates", W, ".filter(function(r) { return r.daysAway >= 0; })", ""],
  // Part 3
  ["no trip box", W, "  rows.push(htmlTripBox_(extras.trip));\n", ""],
  ["the box forgets an empty weekend", W, "  if (!weekend.length) lines.push('Nothing planned yet for either day');", ""],
  ["the trip notes aren't quoted", W, "return { title: title, lines: lines, quote: notes ?", "return { title: title, lines: lines, quote: false ?"],
  ["radar: the person isn't first", W, "? '<strong>' + escapeHtmlWknd_(d.person) + '</strong>’s ' + escapeHtmlWknd_(d.label.toLowerCase())", "? escapeHtmlWknd_(d.label)"],
  ["no person chips", W, "'<div style=\"font-size:14px;color:' + c.ink + ';line-height:1.5;padding:6px 0;border-bottom:1px solid ' + c.rule + ';\">' + wkChip_(x.who) + t", "'<div style=\"font-size:14px;color:' + c.ink + ';line-height:1.5;padding:6px 0;border-bottom:1px solid ' + c.rule + ';\">' + t"],
  ["time off isn't in the email", W, "  if (offBlock) { rows.push(htmlDivider_()); rows.push(offBlock); }", ""],
  ["the morning email still lists ideas every day", "PTOStrategy.js", "  if (opts && opts.morning) {", "  if (false) {"],
  ["chores count as missed outings", W, "return a && !WKND_NOT_OUTING_.test(String(a));", "return !!a;"],
  ["your own stay reads as guests again", W, "    if (WKND_OWN_STAY_.test(lower.replace(/^(saturday|sunday)\\s*·\\s*/, ''))) return;   // your own lodging\n", ""],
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
