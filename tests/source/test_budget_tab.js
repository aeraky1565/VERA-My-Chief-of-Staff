// The tracker's new Budget tab (Dec 29): VERA reads it, never writes it. Each category row gives
// value = its monthly Suggested amount (else its Total), so Groceries' budget and Money's spending
// bars keep reading value as before; the old A–D layout still reads. Invented numbers.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const WA = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8'), GR = fs.readFileSync(path.join(ROOT, 'Groceries.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { String, Number, Math, isFinite, parseFloat, isNaN }; vm.createContext(c);
vm.runInContext([fnSrc(WA, 'bgBudgetRows_'), fnSrc(GR, 'grMoney_'), fnSrc(GR, 'grBudgetFrom_')].join('\n'), c);
const NEW = [
  ['Budget: what we usually pay (monthly)'], ['Yellow cells are inputs.'],
  ['Category', 'What’s in it', 'Total', 'Ahmed (60%)', 'Victoria (40%)', 'Avg spend', 'Suggested', 'Per year'],
  ['Rent', 'Housing', 2800, 1680, 1120, '', 2900, 34800],
  ['Groceries', 'Food', 700, 420, 280, '', 750, 9000],
  ['Restaurants & takeout', 'Restaurants, takeout, delivery', '', '', '', '', '', ''],
  ['Utilities', 'Electric, Water, Internet', 210, 126, 84, 205, '', ''],
  ['A month', '', 3710, 2226, 1484, '', 3650, 43800],
  [], ['Household items, a month', '', 40]];
c.NEW = NEW;
const r = vm.runInContext('bgBudgetRows_(NEW)', c);
console.log('\nthe new tab');
check('one row per category, stopping at "A month"', r.map(x => x.label).join('|') === 'Rent|Groceries|Restaurants & takeout|Utilities', r.map(x => x.label).join('|'));
check('value is the Suggested amount', r[0].value === 2900 && r[1].value === 750);
check('…else the Total when Suggested is blank', r[3].value === 210 && r[3].suggested === null);
check('…and nothing when both are blank', r[2].value === null);
check('the shares, total and avg spend come along', r[0].total === 2800 && r[0].ahmed === 1680 && r[0].victoria === 1120 && r[3].avgSpend === 205 && r[0].avgSpend === null);
check('the title, note and the typed extra below the table are not rows', !r.some(x => /budget:|yellow|household items/i.test(x.label)));
c.r = r;
c.NOTOT = [['Category', 'Total', 'Suggested'], ['Rent', 2800, 2900], [], ['Household items, a month', 40, '']];
check('a table with no totals row ends at its first blank row', vm.runInContext('bgBudgetRows_(NOTOT)', c).map(x => x.label).join('|') === 'Rent');
check('Groceries’ monthly budget reads the Groceries row’s Suggested', vm.runInContext('grBudgetFrom_(r, "groceries")', c) === 750);
c.STR = [['Category', 'Total', 'Suggested'], ['Groceries', '$700.00', '$800.00']];
check('formatted money strings still read', vm.runInContext('bgBudgetRows_(STR)[0].value', c) === 800);
console.log('\nthe old tab still reads');
c.OLD = [['CATEGORY', 'BUDGET', 'Ahmed', 'Victoria'], ['Rent', 3500], ['Groceries', 800]];
const o = vm.runInContext('bgBudgetRows_(OLD)', c);
check('A = label, B = value, as before', o.length === 3 && o[2].label === 'Groceries' && o[2].value === 800 && vm.runInContext('grBudgetFrom_(bgBudgetRows_(OLD), "groceries")', c) === 800);
console.log('\nthe route');
check('webGetBudget_ reads up to 12 columns and hands them to bgBudgetRows_', /var numCols = Math\.max\(1, Math\.min\(sheet\.getLastColumn\(\), 12\)\);/.test(WA) && /var rows = bgBudgetRows_\(data\);\n    return \{ ok: true, rows: rows, /.test(WA));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
