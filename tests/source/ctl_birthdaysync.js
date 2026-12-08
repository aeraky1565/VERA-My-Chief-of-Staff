// Negative controls for test_birthdaysync.js: put back ONE wrong behaviour at a time; the test must catch it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const SRC_DIR = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, 'ctl_birthdaysync');
const BASE = fs.readFileSync(path.join(SRC_DIR, 'ImportantDates.js'), 'utf8');
const swap = (from, to) => () => { if (BASE.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return BASE.split(from).join(to); };
const CONTROLS = [
  ['the import looks only 30 days ahead', swap('366 * 86400000', '30 * 86400000')],
  ['"Luca" matches inside "Lucas" again', swap("return String(e['Person'] || '').trim().toLowerCase() === want ||", "return String(e['Person'] || '').toLowerCase().indexOf(want) !== -1 ||")],
  ['everyone gets the 30/7-day reminders', swap('      if (!importantDatesWantsReminders_(person, gifting)) {', '      if (false) {')],
  ['no day-of note for people without a card', swap("        if (daysUntil !== 0) return;\n        flags.push(", "        if (true) return;\n        flags.push(")],
  ['a date with no person loses its reminders', swap('  if (!gifting || !p) return true;', '  if (!gifting) return true;')],
  ['days counted from now, not midnight', swap('(targetDate.getTime() - today0.getTime())', '(targetDate.getTime() - now.getTime() - 15 * 3600000)')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  let src; try { src = mut(); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  fs.writeFileSync(path.join(OUT, 'ImportantDates.js'), src);
  const r = cp.spawnSync('node', ['test_birthdaysync.js'], { cwd: __dirname, encoding: 'utf8', timeout: 120000, env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || ''), fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log(allBit ? '\nALL CONTROLS BIT' : '\nSOME CONTROLS DID NOT BITE');
process.exit(allBit ? 0 : 1);
