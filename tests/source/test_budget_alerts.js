// Budget alerts (Dec 29): VERA reads the Budget tab's Check and Ceiling columns; rows whose Check is
// ▲ (red: "way" / "well", orange: the rest) or ● (amber) become alerts, worst first. The morning email
// gets one line with the red ones only. Invented numbers.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const WA = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8');
const CODE = fs.readFileSync(path.join(ROOT, 'Code.js'), 'utf8'), ME = fs.readFileSync(path.join(ROOT, 'MorningEmail.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) return 'function ' + name + '(){ throw new Error("missing ' + name + '"); }'; let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { String, Number, Math, isFinite, parseFloat, isNaN }; vm.createContext(c);
vm.runInContext([fnSrc(WA, 'bgBudgetRows_'), fnSrc(WA, 'bgAlerts_'), fnSrc(WA, 'bgAlertEmailText_')].join('\n'), c);
const H = ['Category', 'What’s in it', 'Total', 'Ahmed (60%)', 'Victoria (40%)', 'Avg spend', 'Suggested', 'Per year', '% of take-home', 'Ceiling %', 'Ceiling', 'Check'];
const R = (label, sugg, ceil, chk) => [label, '', sugg, '', '', '', sugg, '', '', '', ceil, chk];
c.TAB = [['Budget'], ['note'], H,
  R('Rent', 3100, 3300, '● too close to the ceiling'),
  R('Groceries', 900, 1000, '▲ slightly over the ceiling'),
  R('Restaurants & takeout', 700, 500, '▲ way over the ceiling'),
  R('Utilities', 180, 400, '✓ way under the ceiling'),
  R('Medical', 600, '', 'not counted (before take-home)'),
  R('Savings', 1500, 2200, '▲ well below the floor'),
  ['A month', '', 6980]];
console.log('\nreading the tab');
const rows = vm.runInContext('bgBudgetRows_(TAB)', c);
check('Check and Ceiling come along with each row', rows[0].check === '● too close to the ceiling' && rows[0].ceiling === 3300 && rows[2].ceiling === 500, JSON.stringify(rows[0]));
check('"Ceiling %" is not mistaken for the Ceiling column', rows[0].ceiling === 3300);
check('a blank Ceiling reads as nothing', rows[4].ceiling === null);
console.log('\nthe alerts');
c.rows = rows;
const al = vm.runInContext('bgAlerts_(rows)', c);
check('only ▲ and ● rows, worst first', al.map(a => a.label + ':' + a.level).join('|') === 'Restaurants & takeout:red|Savings:red|Groceries:orange|Rent:amber', al.map(a => a.label + ':' + a.level).join('|'));
check('"way over" and "well below the floor" are red', al[0].level === 'red' && al[1].level === 'red');
check('"slightly over" is orange, "too close" is amber', al[2].level === 'orange' && al[3].level === 'amber');
check('✓ rows and the Medical note are left out', !al.some(a => /Utilities|Medical/.test(a.label)));
check('the wording drops the symbol and keeps your words', al[0].wording === 'way over the ceiling' && al[1].wording === 'well below the floor', al[0].wording);
check('amount and ceiling ride along; Savings says floor', al[0].amount === 700 && al[0].ceiling === 500 && al[1].floor === true && al[0].floor === false);
c.NONE = [H, R('Rent', 3000, 3300, '✓ comfortably under the ceiling')];
check('nothing flagged → no alerts', vm.runInContext('bgAlerts_(bgBudgetRows_(NONE)).length', c) === 0);
c.OLD = [['CATEGORY', 'BUDGET'], ['Rent', 3500]];
check('the old layout (no Check column) → no alerts, no error', vm.runInContext('bgAlerts_(bgBudgetRows_(OLD)).length', c) === 0);
console.log('\nthe morning email: red only');
c.al = al;
const t = vm.runInContext('bgAlertEmailText_(al)', c);
check('one line naming the red rows in your words', t === 'Restaurants & takeout way over the ceiling · Savings well below the floor', t);
check('orange and amber stay out of the email', !/Groceries|Rent/.test(t));
check('no red → an empty line (nothing sent)', vm.runInContext('bgAlertEmailText_(bgAlerts_(bgBudgetRows_(NONE)))', c) === '' && vm.runInContext('bgAlertEmailText_([{label:"Rent",level:"amber",wording:"x"}])', c) === '');
check('the route hands the alerts to the dashboard', /var rows = bgBudgetRows_\(data\);\n    return \{ ok: true, rows: rows, alerts: bgAlerts_\(rows\), configured: true \};/.test(WA));
check('the morning email adds a Budget item from the red line', /sub_\('budget', function\(\) \{[\s\S]{0,260}bgAlertEmailText_\(b\.alerts\)[\s\S]{0,80}out\.needs\.push\(\{ chip: 'Budget', text: t, area: 'Budget' \}\)/.test(CODE));
check('…with a red chip', /Budget: \['#fdecea', '#c62828'\]/.test(ME));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
