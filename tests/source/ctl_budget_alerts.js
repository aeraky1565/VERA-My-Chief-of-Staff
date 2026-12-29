// Negative controls for test_budget_alerts.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_budget_alerts');
const NAMES = ['WebApp.js', 'Code.js', 'MorningEmail.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const CONTROLS = [
  ['Check is not read', swap('WebApp.js', "else if (c === 'check') col.check = i;", '')],
  ['"Ceiling %" taken as the Ceiling', swap('WebApp.js', "else if (c === 'ceiling') col.ceiling = i;", "else if (c === 'ceiling %') col.ceiling = i;")],
  ['every ▲ is red', swap('WebApp.js', "level = /\\b(way|well)\\b/i.test(chk) ? 'red' : 'orange';", "level = 'red';")],
  ['● rows are left out', swap('WebApp.js', "else if (/^●/.test(chk)) level = 'amber';", '')],
  ['not sorted worst first', swap('WebApp.js', 'return out.sort(function(a, b) { return rank[a.level] - rank[b.level]; });', 'return out;')],
  ['the email takes every alert', swap('WebApp.js', "return (alerts || []).filter(function(a) { return a.level === 'red'; }).map(", 'return (alerts || []).map(')],
  ['the route drops the alerts', swap('WebApp.js', 'alerts: bgAlerts_(rows), ', '')],
  ['the morning email ignores the budget', swap('Code.js', "if (t) out.needs.push({ chip: 'Budget', text: t, area: 'Budget' });", '')],
  ['the Budget chip is grey', swap('MorningEmail.js', ", Budget: ['#fdecea', '#c62828']", '')],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_budget_alerts.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
