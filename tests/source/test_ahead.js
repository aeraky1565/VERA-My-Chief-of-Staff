// #269 step 2: the Ahead page — decisions with a deadline, the log, the week (Ahead.js). Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const AH = read('Ahead.js'), WEB = read('WebApp.js'), APP = read('docs/app.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const c = { String, Number, JSON, Math, Date, Array, Object, RegExp, Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2026-12-14' } };
vm.createContext(c); vm.runInContext(AH, c);
const TODAY = '2026-12-14';

const SRC = {
  contracts: [{ id: 'con_1', name: 'Invented lease', endDate: '2027-03-31', noticeDays: 90, status: 'Active' }, { id: 'con_2', name: 'Old gym', endDate: '2027-02-10', noticeDays: 30, status: 'Ended' }],
  cds: [{ name: 'Invented CD', matures: '2026-12-30' }, { name: 'Far CD', matures: '2027-06-01' }],
  returns: [{ id: 'PP1', item: 'Invented headphones', returnBy: '2026-12-18' }, { id: 'PP2', item: 'Old return', returnBy: '2026-12-01' }],
  cards: [{ id: 'C1', name: 'Invented Gold', fee: '$250', feeDate: '2027-01-01' }],
  flags: [{ id: 'F1', key: 'DECIDE-mlk', flag: 'Invented: take Fri Jan 15 off?', due: '2026-12-16' }, { id: 'F2', key: 'ARIA|TRIP-X|BOOK_NOW', flag: '✈️ Book now: Invented flight', due: '' }, { id: 'F3', key: 'ai_other', flag: 'Not a decision', due: '2026-12-15' }],
};

console.log('Decisions with a deadline');
{
  c.S = SRC;
  const d = vm.runInContext('ahCandidates_(S, "' + TODAY + '")', c);
  check('from each source, soonest first', J(d.map(x => x.kind)) === J(['book', 'flag', 'return', 'cd', 'contract', 'fee']), J(d.map(x => x.kind + ' ' + x.deadline)));
  const lease = d.find(x => x.kind === 'contract');
  check('a contract: decide by its end date less its notice days', lease.deadline === '2026-12-31' && lease.title === 'Invented lease: renew or give notice' && J(lease.options) === J(['Renew', 'Give notice', 'Not sure yet']));
  check('a CD, a return window and a card fee, each with its options', /roll it over or move it/.test(d.find(x => x.kind === 'cd').title) && J(d.find(x => x.kind === 'return').options) === J(['Keep it', 'Return it']) && /keep it for its \$250 annual fee/.test(d.find(x => x.kind === 'fee').title));
  check('ARIA’s book now and a DECIDE- flag; never another flag', d.find(x => x.kind === 'book').deadline === TODAY && d.find(x => x.kind === 'flag').deadline === '2026-12-16' && !d.some(x => /Not a decision/.test(x.title)));
  check('nothing past, nothing more than 45 days out, nothing ended', !d.some(x => /Old|Far/.test(x.title)));
  c.D = d;
  const log = [{ key: lease.key, choice: 'Renew' }, { key: d.find(x => x.kind === 'cd').key, choice: '', askAgain: '2026-12-15' }];
  c.L = log;
  const open = vm.runInContext('ahOpen_(D, L, "' + TODAY + '")', c);
  check('decided ones leave the list; “Ask me tomorrow” hides one until then', !open.some(x => x.kind === 'contract') && !open.some(x => x.kind === 'cd') && open.length === 4);
  check('…and it’s back the next day', vm.runInContext('ahOpen_(D, L, "2026-12-15")', c).some(x => x.kind === 'cd'));
  check('each says how many days are left', open.find(x => x.kind === 'return').days === 4);
}

console.log('\nThe next step after deciding');
{
  const d = vm.runInContext('ahCandidates_(S, "' + TODAY + '")', c);
  c.X = d;
  const step = (kind, choice) => vm.runInContext('ahNextStep_(X.filter(function(x) { return x.kind === "' + kind + '"; })[0], ' + J(choice) + ', "' + TODAY + '")', c);
  check('give notice → a Task to send it, due on the decide-by day', J(step('contract', 'Give notice')) === J({ title: 'Send notice: Invented lease', due: '2026-12-31' }));
  check('renew → a Task to renew', step('contract', 'Renew').title === 'Renew: Invented lease');
  check('return it → a Task to return it; keep it → nothing to do', step('return', 'Return it').title === 'Return Invented headphones' && step('return', 'Keep it') === null);
  check('downgrade a card → a call a few days before the fee', J(step('fee', 'Downgrade or cancel')) === J({ title: 'Call to downgrade or cancel Invented Gold', due: '2026-12-29' }));
  check('not sure → nothing', step('contract', 'Not sure yet') === null);
}

console.log('\nThe week');
{
  const open = vm.runInContext('ahOpen_(ahCandidates_(S, "' + TODAY + '"), [], "' + TODAY + '")', c);
  c.O = open;
  c.CL = [{ id: 'F9', flag: '💊 Invented-statin refill due Thu Dec 24, during Invented Chicago (Dec 19 – Jan 2)', due: '2026-12-18' }];
  c.TK = [{ id: 'T1', task: '🤝 Send Sam the photos', dueDate: '2026-12-18', daysUntilDue: 4, notes: '' }, { id: 'T2', task: 'Invented overdue thing', isOverdue: true, daysUntilDue: -5, notes: '' },
          { id: 'T3', task: 'Take the trash out', dueDate: '2026-12-15', daysUntilDue: 1, notes: 'VERA home trash:H1|Tue' }, { id: 'T4', task: 'Invented Task Thu', dueDate: '2026-12-17', daysUntilDue: 3, notes: '' }];
  c.EV = [{ day: '2026-12-15', allDay: false }, { day: '2026-12-15', allDay: false }, { day: '2026-12-15', allDay: false }, { day: '2026-12-16', allDay: false }, { day: '2026-12-16', allDay: true }];
  c.BL = [{ name: 'Electric', days: 2 }, { name: 'Far', days: 9 }];
  c.TR = [{ label: 'Invented Chicago', startDate: '2026-12-19' }];
  const w = vm.runInContext('ahWeek_(O, CL, TK, EV, BL, TR, "' + TODAY + '")', c);
  check('decisions due this week only', J(w.decisions.map(x => x.kind)) === J(['book', 'flag', 'return']), J(w.decisions.map(x => x.kind)));
  check('clashes this week and open promises', w.clashes.length === 1 && J(w.promises) === J([{ id: 'T1', text: 'Send Sam the photos', due: '2026-12-18' }]));
  check('priorities: the clash first, then decisions, promises, overdue, then this week’s Tasks', w.priorities[0].text === 'Sort the clash: Invented-statin refill due Thu Dec 24' && w.priorities[1].text.indexOf('Decide: ') === 0
    && w.priorities.some(x => x.text === 'Keep a promise: Send Sam the photos') && w.priorities.some(x => x.text === 'Clear an overdue Task: Invented overdue thing') && w.priorities.some(x => x.text === 'Invented Task Thu'), J(w.priorities.map(x => x.text)));
  check('…never a home chore', !w.priorities.some(x => /trash/.test(x.text)));
  check('the glance: meetings (not all-day), the busiest day, bills this week, trips leaving', J(w.glance) === J({ meetings: 4, busiest: 'Tue', bills: 1, trips: ['Invented Chicago Sat'] }), J(w.glance));
  check('the Home card counts', J(vm.runInContext('ahCounts_(W)', Object.assign(c, { W: w }))) === J({ decisions: 3, clashes: 1, promises: 1 }));
}

console.log('\nSaving');
{
  check('the routes are wired; deciding, Good call and blocking are owner-only', /case 'ahead':\s+return jsonOut_\(webAhead_\(\)\);/.test(WEB) && /case 'ahead_decide':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webAheadDecide_\(e\.parameter\)\);/.test(WEB)
    && /case 'ahead_good_call':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webAheadGoodCall_/.test(WEB) && /case 'ahead_block':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webAheadBlock_/.test(WEB));
  check('a choice must be one of the options', /if \(!later && d\.options\.indexOf\(choice\) === -1\) return \{ ok: false, error: 'Pick one of the options shown\.' \};/.test(AH));
  check('Ask me tomorrow: logged with no choice, asked again tomorrow', /later \? '' : choice, ahText_\(p\.note\), later \? '' : today, '', later \? ahAddDays_\(today, 1\) : ''\]\]\);/.test(AH));
  check('Good call? after 30 days', /askGoodCall: !r\.goodCall && r\.decided && ahDays_\(r\.decided, today\) >= 30/.test(AH));
  check('notes are made safe for the sheet', c.ahText_('=SUM(1)\nnext') === 'SUM(1) next');
  check('a block goes on your calendar at 7 PM, 10–120 minutes', /Math\.max\(10, Math\.min\(120, Number\(p\.minutes\) \|\| 30\)\)/.test(AH) && /, 19, 0, 0\)/.test(AH));
}

console.log('\nThe page');
{
  check('in All › Today, after Tasks, and a main tab', /\['✅','Tasks','tasks'\],\['🧭','Ahead','ahead'\]\]\}/.test(APP) && /\{id:'tasks',label:'Tasks'\},\{id:'ahead',label:'Ahead'\}/.test(APP));
  check('rendered when picked', /activeTab==='ahead'&&React\.createElement\(AheadView,\{apiUrl:apiUrl,apiToken:apiToken,onGoto:handleGoto\}\)/.test(APP));
  check('the Home card, after the Tests line', /React\.createElement\(TestsHomeLine,\{apiUrl:apiUrl,apiToken:apiToken\}\),React\.createElement\(AheadCard,/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
