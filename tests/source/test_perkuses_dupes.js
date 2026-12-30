// Perk Uses duplicates (Dec 29): ticking a perk logged a new row every time, because Sheets turns
// a period like "2026-11" or "2026-11-16" into a date and the "already logged?" check compared that
// date with the text. Now the check understands dates, and new periods go in as text. Invented rows.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const WA = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const pad = n => String(n).padStart(2, '0');
// Like Sheets: a typed "2026-11" or "2026-11-16" comes back as a Date; "2026" as a number; "'2026-11" as text.
const asSheets = v => { const s = String(v); if (/^'/.test(s)) return s.slice(1); let m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(s); if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1))); return /^\d+$/.test(s) ? Number(s) : v; };
function makeSS(uses) {
  const perks = [['ID', 'Card Name', 'Perk', 'Amount'], ['CP-2', 'Gold Card', 'Ride credit', 10], ['CP-14', 'Platinum Card', 'Trusted traveler', 120], ['CP-13', 'Platinum Card', 'Airline', 200]];
  const sheet = g => ({ getLastRow: () => g.length, getLastColumn: () => Math.max(1, ...g.map(r => r.length)), getRange: (r, c, nr, nc) => ({ getValues: () => g.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc).concat(Array(Math.max(0, nc - x.length)).fill(''))) }),
    appendRow: row => g.push(row.map(asSheets)), deleteRow: i => g.splice(i - 1, 1) });
  return { uses, ss: { getSheetByName: n => n === 'Card Perks' ? sheet(perks) : sheet(uses) }, sheet };
}
const c = { String, Number, Object, isNaN, Logger: { log() {} }, TABS: { PERK_USES: 'Perk Uses', CARD_PERKS: 'Card Perks' }, PERK_USE_HEADERS: ['Date', 'Perk ID', 'Card', 'Amount', 'Period'],
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: (d, tz, p) => p === 'yyyy-MM' ? d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) : p === 'yyyy-MM-dd' ? d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) : '2026-12-29' } };
vm.createContext(c);
vm.runInContext([fnSrc(WA, 'cardPerkUseLog_'), fnSrc(WA, 'cardPeriodSame_')].join('\n'), c);
const fresh = rows => { const m = makeSS(rows); c.getSpreadsheet = () => m.ss; c.ensureSheet = () => m.sheet(m.uses); return m; };

console.log('\nperiods Sheets already turned into dates');
let m = fresh([['Date', 'Perk ID', 'Card', 'Amount', 'Period'], [new Date(Date.UTC(2026, 10, 15)), 'CP-2', 'Gold Card', 10, asSheets('2026-11')]]);
check('a monthly perk already logged as a date is not logged again', c.cardPerkUseLog_('CP-2', '2026-11', true) === false && m.uses.length === 2, m.uses.length);
m = fresh([['Date', 'Perk ID', 'Card', 'Amount', 'Period'], ['', 'CP-14', 'Platinum Card', 120, asSheets('2026-11-16')]]);
check('a dated perk (every 4 years) is not logged again', c.cardPerkUseLog_('CP-14', '2026-11-16', true) === false && m.uses.length === 2, m.uses.length);
m = fresh([['Date', 'Perk ID', 'Card', 'Amount', 'Period'], ['', 'CP-13', 'Platinum Card', 200, asSheets('2026')]]);
check('a yearly period (a number) still matches', c.cardPerkUseLog_('CP-13', '2026', true) === false && m.uses.length === 2);
console.log('\nticking, ticking again, unticking');
m = fresh([['Date', 'Perk ID', 'Card', 'Amount', 'Period']]);
check('the first tick logs one row with the card and amount', c.cardPerkUseLog_('CP-2', '2026-12', true) === true && m.uses.length === 2 && m.uses[1][2] === 'Gold Card' && m.uses[1][3] === 10);
check('the period goes in as text, so it stays "2026-12"', m.uses[1][4] === '2026-12', String(m.uses[1][4]));
c.cardPerkUseLog_('CP-2', '2026-12', true); c.cardPerkUseLog_('CP-2', '2026-12', true);
check('ticking again and again adds nothing', m.uses.length === 2, m.uses.length);
check('another month is a new row', c.cardPerkUseLog_('CP-2', '2027-01', true) === true && m.uses.length === 3);
check('a different perk in the same month is its own row', c.cardPerkUseLog_('CP-13', '2026-12', true) === true && m.uses.length === 4);
check('unticking removes that month\'s row, even stored as a date', (() => { const n = fresh([['h'], ['', 'CP-2', 'Gold Card', 10, asSheets('2026-11')]]); return c.cardPerkUseLog_('CP-2', '2026-11', false) === true && n.uses.length === 1; })());
console.log('\nticks next to bank credits (Card worth, Dec 30)');
const HB = ['Date', 'Perk ID', 'Card', 'Amount', 'Period', 'Source', 'Bank Key', 'Bank Line'];
m = fresh([HB.slice(), ['2026-08-15', 'CP-13', 'Platinum Card', 179, '2026', 'confirmed', '2026-08-15|American Express|179.00', 'American Express']]);
check('ticking a perk the bank already shows just confirms it (no second row)', c.cardPerkUseLog_('CP-13', '2026', true) === false && m.uses.length === 2, m.uses.length);
check('unticking it leaves the bank credit alone', c.cardPerkUseLog_('CP-13', '2026', false) === false && m.uses.length === 2, m.uses.length);
m = fresh([HB.slice(), ['2026-08-15', 'CP-13', 'Platinum Card', 179, '2026', 'bank', 'k1', 'x'], ['2026-11-15', 'CP-13', 'Platinum Card', 200, '2026']]);
check('…but an old hand tick next to it is still removed by unticking', c.cardPerkUseLog_('CP-13', '2026', false) === true && m.uses.length === 2 && m.uses[1][6] === 'k1');
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
