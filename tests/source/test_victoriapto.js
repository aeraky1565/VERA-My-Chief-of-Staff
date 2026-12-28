// #264 Victoria's PTO accrual. Pins:
//  - she accrues 6.6 h on the 6th and the 20th (both from Config, with those defaults);
//  - her balance = the balance entered in Config, as of its date, + every accrual after that
//    date up to today, − the vacation she has taken since (8 h a weekday);
//  - an accrual on the balance date itself is already in the balance; a day past a short
//    month's end falls on its last day; months and years roll over;
//  - the next accrual, and the year end (accruals still to come − vacation planned);
//  - with no balance entered, nothing is guessed: the card asks for it;
//  - the PTO page shows it, Config › Time off has the four fields, webGetPTO_ sends it.
// Invented numbers.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PTO = read('PTO.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), IDX = read('docs/index.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; const m = /\)\s*\{/g; m.lastIndex = a; let d = 0, j = src.indexOf('{', m.exec(src).index); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };

const c = vm.createContext({ Date, String, Number, Math, isNaN, parseInt, parseFloat, JSON });
['ptoDays_', 'vpaDays_', 'vpaAddDays_', 'vpaDates_', 'victoriaAccrual_'].forEach(n => vm.runInContext(fnSrc(PTO, n), c));
const cfg = (o) => Object.assign({ balanceHours: '50', balanceDate: '2026-12-01', accrualHours: 6.6, accrualDays: '6,20' }, o || {});

console.log('\nThe accrual days');
{
  check('"6,20" → the 6th and the 20th; junk and repeats dropped, sorted', J(c.vpaDays_('20, 6,6,x,0,32')) === J([6, 20]) && J(c.vpaDays_('')) === J([]));
  check('dates after the balance date, up to today', J(c.vpaDates_([6, 20], '2026-12-01', '2027-01-07')) === J(['2026-12-06', '2026-12-20', '2027-01-06']));
  check('an accrual on the balance date is already in the balance', J(c.vpaDates_([6, 20], '2026-12-06', '2026-12-20')) === J(['2026-12-20']));
  check('the 31st in a short month falls on its last day', J(c.vpaDates_([31], '2027-01-31', '2027-03-31')) === J(['2027-02-28', '2027-03-31']));
  check('nothing when today is the balance date or before', c.vpaDates_([6, 20], '2026-12-01', '2026-12-01').length === 0 && c.vpaDates_([6, 20], '2026-12-10', '2026-12-01').length === 0);
}

console.log('\nHer balance');
{
  const a = c.victoriaAccrual_(cfg(), [], '2026-12-21', '2026-12-31');
  check('50 h on Dec 1 + 6.6 h on Dec 6 and Dec 20 = 63.2 h (7.9 days)', a.hoursNow === 63.2 && a.daysNow === 7.9 && a.accruals === 2 && a.accrued === 13.2, J(a));
  check('the next accrual: Jan 6, 6.6 h', a.nextDate === '2027-01-06' && a.nextHours === 6.6);
  check('the year end, with nothing more to come this year', a.yearEndHours === 63.2);
  const ev = [{ type: 'Vacation', status: 'Used', startDate: '2026-12-15', weekdays: 2 }, { type: 'Vacation', status: 'Used', startDate: '2026-11-20', weekdays: 3 },
              { type: 'Vacation', status: 'Planned', startDate: '2027-01-02', weekdays: 1 }, { type: 'PTO-Personal', status: 'Used', startDate: '2026-12-16', hours: 4, weekdays: 1 }];
  const b = c.victoriaAccrual_(cfg(), ev, '2026-12-21', '2027-12-31');
  check('vacation taken after the balance date comes off (8 h a weekday); before it, and personal time, don’t', b.taken === 16 && b.hoursNow === 47.2, J(b));
  check('the year end adds the accruals still to come and takes off what’s planned', b.planned === 8 && b.yearEndHours === Math.round((47.2 + 24 * 6.6 - 8) * 10) / 10, J(b));
  check('a different amount and days from Config', c.victoriaAccrual_(cfg({ accrualHours: '4', accrualDays: '15' }), [], '2026-12-21', '2026-12-31').hoursNow === 54);
  check('no balance entered: nothing guessed, it asks', c.victoriaAccrual_(cfg({ balanceHours: '' }), [], '2026-12-21', '2026-12-31').needsBalance === true
        && c.victoriaAccrual_(cfg({ balanceDate: 'Dec 1' }), [], '2026-12-21', '2026-12-31').needsBalance === true && c.victoriaAccrual_(cfg({ balanceHours: 'lots' }), [], '2026-12-21', '2026-12-31').needsBalance === true);
  check('a balance of 0 is a balance', c.victoriaAccrual_(cfg({ balanceHours: '0' }), [], '2026-12-07', '2026-12-31').hoursNow === 6.6);
}

console.log('\nWired in');
{
  check('Config: 6.6 h on the 6th and 20th by default; the balance and its date read as typed', /accrualHours:\s+parseFloat\(raw\['accrual_hours'\] \|\| '6\.6'\)/.test(PTO) && /accrualDays:\s+String\(raw\['accrual_days'\] \|\| '6,20'\)/.test(PTO) && /balanceHours:\s+raw\['balance_hours'\]/.test(PTO) && /balanceDate:\s+raw\['balance_date'\]/.test(PTO));
  check('webGetPTO_ sends it with Victoria’s stats', /victoriaStats\.accrual = victoriaAccrual_\(vCfg, vPtoResult\.events, /.test(fnSrc(WEB, 'webGetPTO_')));
  check('the PTO page shows it on her view, and asks when the balance is missing', /stats\.accrual&&React\.createElement\(PtoAccrualCard,\{a:stats\.accrual\}\)/.test(APP) && /Enter Victoria’s balance in Config › Time off/.test(APP) && IDX.includes('function PtoAccrualCard('));
  check('Config › Time off: the balance, its date, the hours and the days', ['victoria_pto_balance_hours', 'victoria_pto_balance_date', 'victoria_pto_accrual_hours', 'victoria_pto_accrual_days'].every(k => APP.includes("key:'" + k + "'")));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
