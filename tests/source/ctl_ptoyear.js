// Negative controls for the year rollover (test_ptoyear.js): put back ONE old behaviour at a
// time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_pyr');

const FILES = ['PTO.js', 'PTOYear.js', 'YearSetup.js', 'ReachOut.js', 'HealthAccounts.js', 'HomePurchases.js', 'PTOStrategy.js', 'WebApp.js', 'Settings.js', 'NightlyRunner.js', 'Budget.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.replace(from, function() { return to; });
};
const TEST = 'test_ptoyear.js';

const CONTROLS = [
  ['the Eid al-Adha table’s end not named', b => ({ 'YearSetup.js': swap(b['YearSetup.js'], "    if (gap) out.push(", "    if (false) out.push(") })],
  ['it only looks one year ahead', b => ({ 'YearSetup.js': swap(b['YearSetup.js'], "[ny, ny + 1, ny + 2]", "[ny, ny + 1]") })],
  ['Ahmed’s year is read from pto_year again', b => ({ 'PTO.js': swap(b['PTO.js'],
    "    year:              typeof ptoYearNow_ === 'function' ? ptoYearNow_() : new Date().getFullYear(),\n",
    "    year:              parseInt(raw['year'] || String(new Date().getFullYear()), 10),\n") })],
  ['Victoria’s year falls back to pto_year again', b => ({ 'PTO.js': swap(b['PTO.js'],
    "    year:              typeof ptoYearNow_ === 'function' ? ptoYearNow_() : new Date().getFullYear(),   // from the date, as Ahmed's (PTOYear.js)",
    "    year:              parseInt(raw['year'] || shared['year'] || String(new Date().getFullYear()), 10),") })],
  ['VERA stops writing the year rows', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "try { setPTOConfigValue_(p.yearKey, String(nowYear)); wrote.push(p.yearKey); } catch (e) {}", "") })],
  ['Victoria is skipped at the year close (Ahmed only, as before)', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  PTO_YEAR_PEOPLE_.forEach(function(p) {\n    var rec = all[p.id] || null;",
    "  PTO_YEAR_PEOPLE_.filter(function(p) { return p.id === 'ahmed'; }).forEach(function(p) {\n    var rec = all[p.id] || null;") })],
  ['Victoria’s limit is ignored', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  var carry = limit == null ? left : Math.min(left, limit);", "  var carry = left;") })],
  ['0 means "no limit" again', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  return Math.max(0, Number(t));", "  return Number(t) > 0 ? Number(t) : null;") })],
  ['her balance isn’t re-anchored on Dec 31', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "    setPTOConfigValue_('victoria_pto_balance_date', res.year + '-12-31');\n", "") })],
  ['a missed year is skipped (only last year closed)', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  for (var y = closed + 1; y <= nowYear - 1; y++) out.push(y);", "  if (closed < nowYear - 1) out.push(nowYear - 1);") })],
  ['a provisional value overwrites your edit', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  if (String(rowValue == null ? '' : rowValue).trim() !== String(rec.wrote == null ? '' : rec.wrote).trim()) return 'edited';\n", "") })],
  ['it never becomes final in February', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "  if (today > nowYear + '-01-31') return 'expired';\n", "") })],
  ['January recomputes from the row VERA overwrote', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "      var base2 = p.id === 'ahmed' ? Number(r.base) || 0 : { hours: r.base, date: r.baseDate };",
    "      var base2 = ptoCloseBase_(p.id);") })],
  ['the December preview saves', b => ({ 'PTOYear.js': swap(b['PTOYear.js'],
    "    var res = ptoCloseCompute_(p.id, nowYear, ptoCloseBase_(p.id));\n",
    "    var res = ptoCloseCompute_(p.id, nowYear, ptoCloseBase_(p.id)); if (!res.error) ptoCloseWrite_(p, res);\n") })],
  ['the planner jumps to next year in October again', b => ({ 'PTOStrategy.js': swap(b['PTOStrategy.js'],
    "Number(today.slice(5, 7)) >= 7 ? y + 1 : y;", "Number(today.slice(5, 7)) >= 10 ? y + 1 : y;") })],
  ['the planner keys off cfg.year again', b => ({ 'PTOStrategy.js': swap(b['PTOStrategy.js'],
    "    else if (year === ty + 1) {", "    else if (year === cfg.year + 1) {") })],
  ['the old paychecks key is ignored again', b => ({ 'HealthAccounts.js': swap(b['HealthAccounts.js'],
    "  if (isNaN(pc) || pc <= 0) pc = haMoney_(cfg['hsa_paychecks_per_year']);\n", "") })],
  ['a limit carried from an older year isn’t labelled', b => ({ 'HealthAccounts.js': swap(b['HealthAccounts.js'],
    "  return f && Number(f) !== Number(year) ? f + ' limit, ' + year + ' not set' : '';", "  return '';") })],
  ['Budget switches to the new year before it’s set up', b => ({ 'Budget.js': swap(b['Budget.js'],
    "    if (num(y) == null && num(y - 1) != null) { setup = String(y); y = y - 1; }\n", "") })],
  ['the December flag runs all year', b => ({ 'YearSetup.js': swap(b['YearSetup.js'],
    "  if (today.slice(5, 7) !== '12') return { skipped: 'not December' };\n", "") })],
  ['the HSA plan is left off the setup list', b => ({ 'YearSetup.js': swap(b['YearSetup.js'],
    "  if (!has('hsa_annual_' + ny)) out.push(", "  if (false) out.push(") })],
];

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  fs.mkdirSync(OUT, { recursive: true });
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    fs.writeFileSync(path.join(OUT, f), files[f]);
  });
  const r = cp.spawnSync('node', [TEST], { cwd: __dirname, encoding: 'utf8',
    env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name);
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
