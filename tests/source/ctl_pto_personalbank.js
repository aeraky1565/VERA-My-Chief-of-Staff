// Negative controls for test_pto_personalbank.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pto_personalbank_out');
const FILES = ['PTO.js', 'PTOStrategy.js', 'PTOYear.js', 'docs/app.js'];
const BASE = {}; FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (f, from, to) => b => { if (b[f].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return { [f]: b[f].replace(from, () => to) }; };
const CONTROLS = [
  ['hours rounded to whole', swap('PTO.js', "personalHours:     parseFloat(raw['personal_hours'] || '0') || 0,", "personalHours:     parseInt(raw['personal_hours'] || '0', 10),")],
  ['FALSE read as resets', swap('PTO.js', "    // Sick / personal: with victoria_pto_personal_resets FALSE it's a banked balance at the start of the\n    // year that carries over in full (the year close re-anchors it), shown but never planned with.\n    personalHours:     parseFloat(raw['personal_hours'] || '0') || 0,\n    personalResets:    !/^(false|no|0)$/i.test(", "    personalHours:     parseFloat(raw['personal_hours'] || '0') || 0,\n    personalResets:    true || !/^(false|no|0)$/i.test(")],
  ['banked hours counted in the pace', swap('PTO.js', "var pk = cfg.personalResets === false ? 0 : 1;", "var pk = 1;")],
  ['no label in the stats', swap('PTO.js', "      personalLabel: cfg.personalResets === false ? 'Sick / personal' : 'Personal Time',\n", "")],
  ['the planner plans with it', swap('PTOStrategy.js', "personal = bank ? 0 : Math.floor", "personal = Math.floor")],
  ['a banked leftover offered', swap('PTOStrategy.js', "personalLeft: v.cfg && v.cfg.personalResets === false ? 0 :", "personalLeft:")],
  ['not carried at the close', swap('PTOYear.js', "    if (res.personalLeft != null) setPTOConfigValue_('victoria_pto_personal_hours', String(res.personalLeft));\n", "")],
  ['used hours not taken off', swap('PTOYear.js', " - persUsed * 100) / 100)", ") / 100)")],
  ['reset time re-anchored too', swap('PTOYear.js', "var persLeft = v.personalResets === false ?", "var persLeft = true ?")],
  ['the card keeps its old title', swap('docs/app.js', 'cfg.personalResets===false?"🩺 "+(cfg.personalLabel||"Sick / personal"):"☀️ Personal Time"', '"☀️ Personal Time"')],
  ['the month line nags to place it', swap('docs/app.js', 'stats.config&&stats.config.personalResets===false\n          ? React.createElement("span",{className:"foot-pers foot-bank"}', 'false\n          ? React.createElement("span",{className:"foot-pers foot-bank"}')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_pto_personalbank.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || ''), fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
