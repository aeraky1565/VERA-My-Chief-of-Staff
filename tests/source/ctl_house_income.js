// Negative controls for test_house_income.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_house_income');
const BASE = {};
['FinSummary.js', 'WillaHomes.js', 'docs/app.js', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const F = ['FinSummary.js'], A = ['docs/app.js'], L = ['docs/dashboard-lite.html'];
const CONTROLS = [
  ['a biweekly year’s extra paychecks are missed', swapIn(F, "(py ? py / pm : 12)", "12")],
  ['bonuses are left out', swapIn(F, "var total = Math.round(pay + bonus + (rent || 0));", "var total = Math.round(pay + (rent || 0));")],
  ['management fees are not taken off', swapIn(F, "return s + mo * (rr - Math.round(rr * (Number(r.mgmtPct) || 0)));", "return s + mo * rr;")],
  ['rent counts twelve months whenever it started', swapIn(F, "var mo = whMonthsIn_(year, r.rentedSince || '', year + '-12')", "var mo = 12")],
  ['WILLA unread looks like no rentals', swapIn(F, "rentRead: rentals !== null };", "rentRead: true };")],
  ['Victoria gets it too', swapIn(F, "  if (typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_()) return null;\n", '')],
  ['the summary doesn’t send it', swapIn(F, "      income: fsTry_(function() { return fsHouseIncomeNow_(S.budget, S.today); }) },", " },")],
  ['the tile shows take-home big, not gross', swapIn(A, "fsuMoney_(T.income.gross!=null?T.income.gross:T.income.year)", "fsuMoney_(T.income.year)")],
  ['the take-home line under it is dropped', swapIn(A, "+' · take-home '+fsuMoney_(T.income.year)+' · '+fsuMoney_(T.income.month)+' a month'", "")],
  ['gross counts a regular month × 12, missing extra paychecks', swapIn(F, "(Number(p.grossPer) || 0) * (py || pm * 12)", "(Number(p.grossPer) || 0) * pm * 12")],
  ['gross leaves out bonus and rent', swapIn(F, "var gross = Math.round(grossPay + bonus + (rent || 0));", "var gross = Math.round(grossPay);")],
  ['lite’s summary drifts', swapIn(L, "tile('income','House income',", "tile('income','Household income',")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_house_income.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
