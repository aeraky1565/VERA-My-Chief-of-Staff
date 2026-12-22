// Negative controls for test_apptbrief.js: revert ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_apptbrief');
const FILES = fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js'));
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.replace(from, () => to); };
const B = 'ApptBrief.js', R = 'Reminders.js';
const CONTROLS = [
  ['any title read as a visit', b => ({ [B]: swap(b[B], "  if (!/^dr:\\s*\\S/i.test(t)) return null;", "") })],
  ['who ignored', b => ({ [B]: swap(b[B], "var who = parts.length > 1 ? parts[0] : 'Ahmed'", "var who = 'Ahmed'") })],
  ['midnight fasting missed', b => ({ [B]: swap(b[B], "add('Nothing to eat or drink after midnight');", "add('Fasting: check how long before');") })],
  ['fasting hours dropped', b => ({ [B]: swap(b[B], "add('Fast for ' + m[1] + ' hours before');", "add('Fasting: check how long before');") })],
  ['any "id" read as ID', b => ({ [B]: swap(b[B], "/\\bphoto id\\b|\\bbring (your )?id\\b|\\bid card\\b|driver'?s licen[cs]e/i", "/id/i") })],
  ['arrive early ignored', b => ({ [B]: swap(b[B], "    if (prep.early) L.push('• Arrive by '", "    if (false) L.push('• Arrive by '") })],
  ['copay not read', b => ({ [B]: swap(b[B], "  var copay = (m = /co-?pay", "  var copay = (m = /zzco-?pay") })],
  ['someone else’s allergies', b => ({ [B]: swap(b[B], "return mine(i.person) && i.section === 'health'", "return i.section === 'health'") })],
  ['stopped medicines listed', b => ({ [B]: swap(b[B], " && !/^(no|false|stopped|inactive)$/i.test(abText_(r.active))", "") })],
  ['vault notes read', b => ({ [B]: swap(b[B], "return !n.vault && (!vic || n.share)", "return (!vic || n.share)") })],
  ['unshared notes to Victoria', b => ({ [B]: swap(b[B], "return !n.vault && (!vic || n.share)", "return !n.vault") })],
  ['her #visit notes in his brief', b => ({ [B]: swap(b[B], "return abIsVictoria_(a.who) ? hers : !hers;", "return true;") })],
  ['prep after the link', b => ({ [B]: swap(b[B], "  if (prep.items.length) bits.push(prep.items", "  if (false) bits.push(prep.items") })],
  ['not only at 7 PM', b => ({ [B]: swap(b[B], "  if (hour !== AB_HOUR_) return out;", "") })],
  ['sent twice', b => ({ [B]: swap(b[B], "      if (done.indexOf(a.id) !== -1) { out.skipped++; return; }", "") })],
  ['all-day events read', b => ({ [B]: swap(b[B], " || (ev.isAllDayEvent && ev.isAllDayEvent())", "") })],
  ['Victoria’s to Ahmed’s Slack', b => ({ [B]: swap(b[B], "      if (abIsVictoria_(a.who)) {", "      if (false) {") })],
  ['Ahmed not bcc’d', b => ({ [B]: swap(b[B], "bcc ? { bcc: bcc } : {}", "{}") })],
  ['a new Doc every time', b => ({ [B]: swap(b[B], "    if (id) { try { doc = DocumentApp.openById(id); }", "    if (false) { try { doc = DocumentApp.openById(id); }") })],
  ['marked sent when Slack failed', b => ({ [B]: swap(b[B], "      if (ok) { done.push(a.id); out.sent++; }", "      done.push(a.id); out.sent++;") })],
  ['hourlyCheck doesn’t run it', b => ({ [R]: swap(b[R], "if (typeof abEvening_ === 'function') abEvening_(now, hour);", "") })],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_apptbrief.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
