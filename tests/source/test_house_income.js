// House income (Dec 24): one total for the year in Money's summary, beside Net worth, with the month in
// smaller type. The full year expected: both take-homes from the tracker (with a biweekly year's extra
// paychecks), its bonus deposits, and WILLA's rent less management. Owner only. Invented figures.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const FS = read('FinSummary.js'), WH = read('WillaHomes.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { Logger: { log() {} }, JSON, Math, Number, Object, Array, String, isFinite }; vm.createContext(c);
vm.runInContext(fnSrc(WH, 'whMonthsIn_') + '\n' + fnSrc(FS, 'fsHouseIncome_'), c);

console.log('\nthe full year expected');
{
  // Ahmed paid twice a month ($3,925 a paycheck → $7,850 a month, 24 a year); Victoria every 2 weeks ($2,500 a paycheck, 2 a month, 26 a year).
  const computed = { people: [{ key: 'a', takeHome: 7850, perMonth: 2, perYear: 24, grossPer: 5000 }, { key: 'v', takeHome: 5000, perMonth: 2, perYear: 26, grossPer: 3200 }] };
  const model = { bonus: { bonus: { a: 12000, v: '' } } };
  const rentals = [{ rent: 2000, mgmtPct: 0.08, rentedSince: '2024-05' }, { rent: 1500, mgmtPct: 0.1, rentedSince: '2026-07' }, { rent: 1800, mgmtPct: 0, rentedSince: '2027-02' }];
  const r = c.fsHouseIncome_(computed, model, rentals, 2026);
  // pay 7850×12 + 5000×13 = 94,200 + 65,000 = 159,200; bonus 12,000; rent (2000−160)×12 + (1500−150)×6 + 0 = 22,080 + 8,100 = 30,180.
  check('take-home a year counts a biweekly year’s extra paychecks', r.pay === 159200, r.pay);
  check('bonus deposits are in; a blank one counts as none', r.bonus === 12000, r.bonus);
  check('rent less management, for the months each place is rented this year; one not rented yet counts nothing', r.rent === 30180, r.rent);
  check('the total, and the month under it', r.year === 201380 && r.month === Math.round(201380 / 12) && r.rentRead === true, J(r));
  // gross pay 5000×24 + 3200×26 = 120,000 + 83,200 = 203,200; plus the same bonus and rent = 245,380.
  check('gross: each paycheck’s gross × paychecks a year', r.grossPay === 203200, r.grossPay);
  check('gross total adds the same bonus and rent, with its month', r.gross === 245380 && r.grossMonth === Math.round(245380 / 12), J(r));
  check('gross paid monthly with no paycheck count: a paycheck × 12', c.fsHouseIncome_({ people: [{ takeHome: 6000, grossPer: 9000 }] }, null, [], 2026).gross === 108000);
  const off = c.fsHouseIncome_(computed, model, null, 2026);
  check('WILLA unread: take-home and bonuses only, and it says so', off.year === 171200 && off.rent === null && off.rentRead === false, J(off));
  check('no rentals in WILLA: nothing added, nothing to warn about', c.fsHouseIncome_(computed, {}, [], 2026).rentRead === true && c.fsHouseIncome_(computed, {}, [], 2026).year === 159200);
  check('paid monthly with no paycheck count: a month × 12', c.fsHouseIncome_({ people: [{ takeHome: 6000 }] }, null, [], 2026).year === 72000);
}

console.log('\nwho sees it, and where');
{
  const now = fnSrc(FS, 'fsHouseIncomeNow_');
  check('only the owner gets it (WILLA is his)', /if \(typeof peopleOwnerOnly_ === 'function' && peopleOwnerOnly_\(\)\) return null;/.test(now));
  check('WILLA failing leaves the tracker’s part and marks it', /catch \(e\) \{ Logger\.log\('house income: WILLA unread: ' \+ e\.message\); rentals = null; \}/.test(now));
  check('the summary route sends it with the tiles', /income: fsTry_\(function\(\) \{ return fsHouseIncomeNow_\(S\.budget, S\.today\); \}\) \},/.test(FS));
  const blk = s => s.slice(s.indexOf('// ---- FinSummary ('), s.indexOf('// ---- /FinSummary ----'));
  check('the tile sits with Net worth, gross big and take-home (year and month) under it; shared word for word', /T\.income&&!T\.income\.error\?tile\('income','House income',fsuMoney_\(T\.income\.gross!=null\?T\.income\.gross:T\.income\.year\),\(T\.income\.gross!=null\?'Gross'/.test(APP) && /' · take-home '\+fsuMoney_\(T\.income\.year\)\+' · '\+fsuMoney_\(T\.income\.month\)\+' a month'/.test(APP) && blk(APP).length > 1000 && blk(APP) === blk(LITE));
  check('WILLA unread shows in amber on the tile', /T\.income\.rentRead\?null:h\('span',\{className:'fsu-income-warn',style:\{fontSize:11,color:'#f6d27a'/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
