// Negative controls for test_tax_returns.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_tax_returns');
const NAMES = ['Tax.js', 'PTOStrategy.js', 'Finance.js', 'WebApp.js', 'BillSchedule.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const CONTROLS = [
  ['a refund matches money out too', swap('Tax.js', "if (ret.kind === 'due' ? a >= 0 : a <= 0) return;", '')],
  ['lines before the filing date count', swap('Tax.js', 'if (d < 0 || d > TR_WINDOW_DAYS_) return;', 'if (d > TR_WINDOW_DAYS_) return;')],
  ['no time limit after filing', swap('Tax.js', 'if (d < 0 || d > TR_WINDOW_DAYS_) return;', 'if (d < 0) return;')],
  ['close amounts are never offered', swap('Tax.js', 'if (!exact && off > want * TR_CLOSE_) return;', 'if (!exact) return;')],
  ['any amount is offered', swap('Tax.js', 'if (!exact && off > want * TR_CLOSE_) return;', '')],
  ['"Not it" is forgotten', swap('Tax.js', 'if (no[key] || (taken && taken[key])) return;', 'if (taken && taken[key]) return;')],
  ['a line can match two returns', swap('Tax.js', 'if (no[key] || (taken && taken[key])) return;', 'if (no[key]) return;')],
  ['no limit of three', swap('Tax.js', '.slice(0, 3);\n}', ';\n}')],
  ['a different amount reads as matched', swap('Tax.js', "< 0.005 ? 'matched' : 'different';", "< 1e9 ? 'matched' : 'different';")],
  ['a new year starts empty', swap('Tax.js', "drafts: rets.length ? [] : trDrafts_(year)", 'drafts: []')],
  ['the year tabs are not read', swap('Finance.js', "    m = /^([A-Za-z]+)\\s+(\\d{4})$/.exec(String(n).trim());\n    if (m) out.push({ name: n, person: m[1] });\n", '')],
  ['Fixed category ignored', swap('Finance.js', "fixed && r[6] !== '' ? r[6] : r[3]", 'r[3]')],
  ['bill schedule still reads by hand', swap('BillSchedule.js', 'txReadRows_(ss).forEach', 'oldRead_(ss).forEach')],
  ['a route is missing', swap('WebApp.js', "      case 'tax_return_match':    return jsonOut_(webTaxReturnMatch_(e));\n", '')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_tax_returns.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
