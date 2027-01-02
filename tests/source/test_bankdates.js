// Bank dates read as the day the cell means, whatever the time zone (review finding, Jan 2): the tax bank
// lines, the Bill Schedule's month match and the transaction match map use cwDay_ (CardWorth.js), the fix
// Card worth got on Dec 30. A cell for Jan 1 read in New York's zone used to come out Dec 31.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fn(src, name) { const s = src.indexOf('function ' + name + '('); if (s === -1) return ''; let d = 0; for (let j = src.indexOf('{', s); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1); } return ''; }
const CW = read('CardWorth.js'), TAX = read('Tax.js'), BS = read('BillSchedule.js'), WEB = read('WebApp.js');

// A Jan 1 cell from a GMT sheet is midnight GMT, which is 7 PM Dec 31 in New York.
const jan1 = new Date(Date.UTC(2027, 0, 1));
const nyFormat = (d, tz, f) => { const x = new Date(d.getTime() - 5 * 3600e3); const s = x.toISOString(); return f === 'yyyy-MM' ? s.slice(0, 7) : s.slice(0, 10); };

console.log('\nthe tax bank lines');
{
  const c = { String, parseFloat, Date, Math, Logger: { log() {} }, Session: { getScriptTimeZone: () => 'America/New_York' }, Utilities: { formatDate: nyFormat },
    veraSettingId_: () => 'TX', SpreadsheetApp: { openById: () => ({}) }, txReadRows_: () => [[jan1, 'Checking', 'IRS TREAS 310 TAX REF', 'Taxes', '', '1234.00']] };
  vm.createContext(c); vm.runInContext(fn(CW, 'cwDay_') + '\n' + fn(TAX, 'trBankLines_'), c);
  let out = null; try { out = c.trBankLines_(); } catch (e) { out = [{ date: 'threw: ' + e.message }]; }
  check('a refund on Jan 1 reads Jan 1, not Dec 31', out && out[0] && out[0].date === '2027-01-01', out && out[0] && out[0].date);
}

console.log('\nthe Bill Schedule and the match map');
check('the Bill Schedule matches by the month the cell means', /ym = d && typeof d\.getFullYear === 'function' \? cwDay_\(d\)\.slice\(0, 7\)/.test(BS) && !/Utilities\.formatDate\(d, tz, 'yyyy-MM'\)/.test(BS));
check('the transaction match map too', /dateStr = cwDay_\(dateVal\)\.slice\(0, 7\);/.test(WEB) && !/dateStr = Utilities\.formatDate\(dateVal, tz, 'yyyy-MM'\);/.test(WEB));
{
  const c = { Date, Math }; vm.createContext(c); vm.runInContext(fn(CW, 'cwDay_'), c);
  check('…and the helper itself: Jan 1 from a GMT sheet is January, a Dec 31 cell in New York is still Dec 31',
    c.cwDay_(jan1).slice(0, 7) === '2027-01' && c.cwDay_(new Date(Date.UTC(2026, 11, 31, 5))) === '2026-12-31');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
