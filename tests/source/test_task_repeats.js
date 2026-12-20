// Tasks that repeat on chosen days (#312). Pins:
//  - the rules: several weekdays ("every tue, thu"), weekdays, days of the month ("1st and 15th"),
//    the nth / last weekday of the month; each one's label reads back to the same rule;
//  - the next date after a due date for each, month ends kept (31st → Feb 28), and a late tick lands
//    on the next chosen day after today;
//  - old values keep their meaning ("Every Sunday", "Monthly", "every 2 weeks"), unreadable ones are refused;
//  - the rules are the same text on the server and in the dashboard, and both agree on every case;
//  - the task form: Custom… › On days (chips) and Monthly on (dates or a weekday) save those labels
//    and preview the next date; a saved rule opens in its mode; Chat knows the forms. Invented tasks.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WEB = read('WebApp.js'), APP = read('docs/app.js'), CHAT = read('Chat.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const block = src => { const a = src.indexOf('// ── CadenceRules'), b = src.indexOf('// ── end CadenceRules'); return a === -1 || b === -1 ? '' : src.slice(a, b); };

const S = { Date, Math, String, Number, JSON, parseInt };
vm.createContext(S);
vm.runInContext(block(WEB) + '\nvar DAY_NAMES_ = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];\n' +
  ['parseDayOfWeek_', 'nextWeekday_', 'isWeekdayAnchored_', 'parseCadence_', 'cadenceProblem_', 'addMonthsClamped_', 'computeNextDueDate_'].map(n => fnSrc(WEB, n)).join('\n'), S);
const C = { Date, Math, String, Number, JSON, parseInt };
vm.createContext(C);
vm.runInContext(APP.slice(APP.indexOf('var TC_UNITS='), APP.indexOf('const RECURRING_PRESETS=')), C);
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const next = (from, v) => { const [y, m, d] = from.split('-').map(Number); const r = S.computeNextDueDate_(new Date(y, m - 1, d), v); return r ? iso(r) : ''; };

console.log('\nreading the rules');
check('several weekdays, any spelling', ['every tue, thu', 'Every Tuesday and Thursday', 'tue & thu', 'Every Tue, Thu'].every(v => J(S.parseCadence_(v)) === J({ days: [2, 4] })), J(S.parseCadence_('tue & thu')));
check('weekdays', ['Weekdays', 'every weekday', 'mon-fri'].every(v => J(S.parseCadence_(v)) === J({ days: [1, 2, 3, 4, 5] })));
check('days of the month', J(S.parseCadence_('Monthly on the 1st and 15th')) === J({ monthDays: [1, 15] }) && J(S.parseCadence_('1st and 15th')) === J({ monthDays: [1, 15] }) && J(S.parseCadence_('monthly on the 31st')) === J({ monthDays: [31] }));
check('the nth or last weekday', J(S.parseCadence_('Monthly on the last Friday')) === J({ nth: -1, weekday: 5 }) && J(S.parseCadence_('2nd monday')) === J({ nth: 2, weekday: 1 }) && J(S.parseCadence_('the first sunday of the month')) === J({ nth: 1, weekday: 0 }));
check('old values keep their meaning', S.parseCadence_('Every Sunday').weekday === 0 && J(S.parseCadence_('Monthly')) === J({ unit: 'month', n: 1 }) && J(S.parseCadence_('every 2 weeks')) === J({ unit: 'week', n: 2 }));
check('nonsense still can’t be read, and saving it is refused', ['every tue, blursday', '15', 'monthly on the 40th', 'twice a month'].every(v => S.parseCadence_(v) === null) && /on chosen days \(every Tue, Thu\)/.test(S.cadenceProblem_('15')) && S.cadenceProblem_('Every Tue, Thu') === '');
const rules = [{ days: [2, 4] }, { days: [1, 2, 3, 4, 5] }, { days: [0, 6] }, { monthDays: [1, 15] }, { monthDays: [31] }, { nth: -1, weekday: 5 }, { nth: 2, weekday: 1 }];
check('each label reads back to its rule', rules.every(r => J(S.parseCadence_(S.cadRuleLabel_(r))) === J(r)), rules.map(r => S.cadRuleLabel_(r)).join(' | '));
check('the labels are plain words', J(rules.map(r => S.cadRuleLabel_(r))) === J(['Every Tue, Thu', 'Weekdays', 'Every Sun, Sat', 'Monthly on the 1st and 15th', 'Monthly on the 31st', 'Monthly on the last Friday', 'Monthly on the 2nd Monday']));

console.log('\nthe next date');
check('Tue → Thu → next Tue', next('2026-12-22', 'Every Tue, Thu') === '2026-12-24' && next('2026-12-24', 'Every Tue, Thu') === '2026-12-29');
check('weekdays skip the weekend', next('2026-12-25', 'Weekdays') === '2026-12-28');
check('1st and 15th', next('2027-01-01', 'Monthly on the 1st and 15th') === '2027-01-15' && next('2027-01-15', 'Monthly on the 1st and 15th') === '2027-02-01');
check('the 31st keeps to the month’s end', next('2027-01-31', 'Monthly on the 31st') === '2027-02-28' && next('2027-02-28', 'Monthly on the 31st') === '2027-03-31');
check('the last Friday, and the 2nd Monday', next('2026-12-20', 'Monthly on the last Friday') === '2026-12-25' && next('2026-12-25', 'Monthly on the last Friday') === '2027-01-29' && next('2026-12-20', 'Monthly on the 2nd Monday') === '2027-01-11');
{ // a late tick: webCompleteTask_ takes today as the base when the due date passed (not weekday-anchored)
  const late = (due, today, v) => { const b = new Date(due + 'T00:00:00'), t = new Date(today + 'T00:00:00'); const from = (S.isWeekdayAnchored_(v) && b < t) ? null : (b < t ? t : b); return from ? iso(S.computeNextDueDate_(from, v)) : 'anchored'; };
  check('a late tick lands on the next chosen day after today', late('2026-12-22', '2026-12-23', 'Every Tue, Thu') === '2026-12-24' && late('2026-12-15', '2026-12-23', 'Every Tue, Thu') === '2026-12-24');
}

console.log('\nthe dashboard agrees');
check('the rules are the same text in both places', block(WEB).length > 500 && block(WEB) === block(APP));
const cases = ['Every Tue, Thu', 'Weekdays', 'every sat, sun', 'Monthly on the 1st and 15th', 'Monthly on the 31st', 'Monthly on the last Friday', 'Monthly on the 2nd Monday', 'Every Sunday', 'Monthly', 'Every 3 weeks'];
const dates = ['2026-12-20', '2026-12-31', '2027-01-31', '2027-02-28', '2028-02-29'];
const diff = [];
cases.forEach(v => { if (J(C.tcParse_(v)) !== J(S.parseCadence_(v))) diff.push('parse ' + v);
  dates.forEach(d => { if (C.tcNext_(d, v) !== next(d, v)) diff.push(v + ' @ ' + d + ': ' + C.tcNext_(d, v) + ' vs ' + next(d, v)); }); });
check('same reading and the same next date for every case', !diff.length, diff.join(' | '));
check('Chat knows the forms', /"Every Tue, Thu" or "Weekdays"/.test(CHAT) && /"Monthly on the 1st and 15th"/.test(CHAT) && /"Monthly on the last Friday"/.test(CHAT));

(async () => {
  let chromium; try { chromium = require('playwright').chromium; } catch (e) { chromium = null; }
  let browser = null; try { browser = chromium && await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}); } catch (e) { browser = null; }
  if (!browser) { console.log('\n(no browser here: the form checks are skipped)'); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  for (const width of (process.env.VERA_CTL_FAST ? [412] : [412, 1280])) {
    console.log('\nthe task form @' + width);
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'domcontentloaded' });
    const mount = (task) => page.evaluate((task) => { window.__saved = null; document.body.innerHTML = '<div id="tf"></div>';
      ReactDOM.createRoot(document.getElementById('tf')).render(React.createElement(TaskFormModal, { task, onSave: t => { window.__saved = t; }, onClose() {}, busy: false })); }, task);
    const saved = () => page.evaluate(() => window.__saved && window.__saved.recurring);
    const nextTxt = () => page.$eval('.tc-next', n => n.innerText).catch(() => '');
    await mount(null); await page.waitForTimeout(150);
    await page.fill('.modal input.form-input', 'Water the plants'); await page.fill('.modal input[type="date"]', '2026-12-22');
    await page.selectOption('.tc-preset', 'custom'); await page.selectOption('.tc-mode', 'days'); await page.waitForTimeout(80);
    check('On days shows the seven day chips', (await page.$$('.tc-day')).length === 7);
    await page.click('.tc-day[aria-label="Thursday"]'); await page.click('.tc-day[aria-label="Tuesday"]'); await page.waitForTimeout(80);
    check('…picked days are pressed, and the next date shows', (await page.$$eval('.tc-day[aria-pressed="true"]', ns => ns.map(n => n.getAttribute('aria-label')))).join() === 'Tuesday,Thursday' && /Every Tue, Thu · next after Dec 22, 2026: Dec 24, 2026/.test(await nextTxt()), await nextTxt());
    await page.click('.modal .btn-primary'); await page.waitForTimeout(80);
    check('it saves "Every Tue, Thu"', (await saved()) === 'Every Tue, Thu');
    await mount(null); await page.waitForTimeout(120);
    await page.fill('.modal input.form-input', 'Nothing picked'); await page.selectOption('.tc-preset', 'custom'); await page.selectOption('.tc-mode', 'days'); await page.click('.modal .btn-primary'); await page.waitForTimeout(80);
    check('no days picked: nothing is saved as one-time by mistake', (await page.evaluate(() => window.__saved)) === null);
    await page.selectOption('.tc-mode', 'month'); await page.fill('.tc-mdates', '1, 15'); await page.waitForTimeout(80);
    check('Monthly on dates saves "Monthly on the 1st and 15th"', /Monthly on the 1st and 15th/.test(await nextTxt()) && (await page.click('.modal .btn-primary'), await page.waitForTimeout(60), await saved()) === 'Monthly on the 1st and 15th', await nextTxt());
    await page.selectOption('.tc-mmode', 'weekday'); await page.selectOption('.tc-nth', '-1'); await page.selectOption('.tc-wd', '5'); await page.waitForTimeout(60); await page.click('.modal .btn-primary'); await page.waitForTimeout(60);
    check('…or a weekday: "Monthly on the last Friday"', (await saved()) === 'Monthly on the last Friday');
    await mount({ id: 'T1', task: 'Gym', dueDate: '2026-12-22', notes: '', recurring: 'Every Tue, Thu' }); await page.waitForTimeout(150);
    check('a saved day rule opens on its days', (await page.$eval('.tc-preset', n => n.value)) === 'custom' && (await page.$eval('.tc-mode', n => n.value)) === 'days' && (await page.$$('.tc-day[aria-pressed="true"]')).length === 2);
    await mount({ id: 'T2', task: 'Rent', dueDate: '2027-01-01', notes: '', recurring: 'Monthly on the 2nd Monday' }); await page.waitForTimeout(150);
    check('a saved weekday-of-month rule opens on it', (await page.$eval('.tc-mode', n => n.value)) === 'month' && (await page.$eval('.tc-mmode', n => n.value)) === 'weekday' && (await page.$eval('.tc-nth', n => n.value)) === '2' && (await page.$eval('.tc-wd', n => n.value)) === '1');
    await mount({ id: 'T3', task: 'Dentist', dueDate: '2027-01-31', notes: '', recurring: 'Every 6 months' }); await page.waitForTimeout(150);
    check('Every N still opens as before', (await page.$eval('.tc-mode', n => n.value)) === 'every' && (await page.$eval('.tc-n', n => n.value)) === '6');
    check('no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errors.length, errors.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
