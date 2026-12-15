// #269 step 2: the Ahead page — decisions with a deadline, the log, the week (Ahead.js). Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const AH = read('Ahead.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), CNA = read('ChatNoAi.js'), CHAT = read('Chat.js'), REM = read('Reminders.js'), ME = read('MorningEmail.js'), CODE = read('Co' + 'de.js');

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


console.log('\nStep 3: promises from Chat');
{
  check('what you said becomes the promise: 🤝, capitalised, no “to”', c.ahPromiseText_('Sam the photos') === '🤝 Sam the photos' && c.ahPromiseText_('to call Mom back.') === '🤝 Call Mom back' && c.ahPromiseText_('that I will send Dan the drill') === '🤝 Send Dan the drill' && c.ahPromiseText_('') === '', c.ahPromiseText_('that I will send Dan the drill'));
  const n = { String, Number, JSON, Math, Date, Array, Object, RegExp, Logger: { log() {} } };
  vm.createContext(n); vm.runInContext(CNA, n); vm.runInContext(AH, n);
  n.D = { today: '2026-12-14', tasks: [], flags: [], stores: [], lists: [] };
  const r = vm.runInContext('cnaIntent_("remind me I promised Sam the photos by Friday", D)', n);
  check('Chat without AI: “remind me I promised … by Friday” makes a 🤝 Task due Friday', r && r.kind === 'act' && /create_task/.test(J(r.action)) && /🤝 Sam the photos/.test(J(r.action)) && /2026-12-18/.test(J(r.action)), J(r));
  check('…and says it’ll nudge the evening before', /I’ll nudge you the evening before/.test(r.say));
  check('“I promised to call Mom Saturday” works too', /🤝 Call Mom/.test(J(vm.runInContext('cnaIntent_("I promised to call Mom Saturday", D)', n).action)));
  check('…it’s checked before plain tasks', CNA.indexOf("// ---- promises (#269)") < CNA.indexOf("// ---- tasks ----"));
  check('Chat with AI is told the same', /A PROMISE \(#269\): when Ahmed says he promised someone something/.test(CHAT) && /starting "🤝 "/.test(CHAT));
  c.PT = [{ id: 'T1', task: '🤝 Send Sam the photos', dueDate: '2026-12-15' }, { id: 'T2', task: 'Not a promise', dueDate: '2026-12-15' }, { id: 'T3', task: '🤝 Later one', dueDate: '2026-12-20' }];
  check('tonight’s nudges: promises due tomorrow only', J(vm.runInContext('ahPromisesDueTomorrow_(PT, "2026-12-14")', c).map(x => x.id)) === J(['T1']));
  const sent = [];
  Object.assign(c, { getOpenTasks: () => c.PT, wasRecentlySent_: k => sent.some(s => s[0] === k), sendNudge_: function() { sent.push([].slice.call(arguments)); } });
  check('not before 6 PM', vm.runInContext('ahPromiseNudges_(new Date("2026-12-14T15:00:00Z"), 15)', c) === 0 && sent.length === 0);
  vm.runInContext('ahPromiseNudges_(new Date("2026-12-14T23:00:00Z"), 19)', c);
  vm.runInContext('ahPromiseNudges_(new Date("2026-12-14T23:30:00Z"), 20)', c);
  check('one nudge per promise, the evening before, under its own setting', sent.length === 1 && sent[0][1] === 'Promise due tomorrow' && sent[0][2] === '🤝 Tomorrow: Send Sam the photos. You promised it.' && sent[0][3] === 'promise_nudge', J(sent));
  check('it runs on the hourly check, and has a notification row', /try \{ if \(typeof ahPromiseNudges_ === 'function'\) ahPromiseNudges_\(now, hour\); \}/.test(REM) && /\{ key: 'promise_nudge',\s+label: 'Promise Due Tomorrow'/.test(CODE));
}

console.log('\nStep 3: the morning email’s share');
{
  const ahead = { ok: true, decisions: [{ kind: 'contract', title: 'Invented lease: renew or give notice', from: 'Contracts', days: 3, deadline: '2026-12-17' }, { kind: 'flag', title: 'Already a flag', days: 1, deadline: '2026-12-15' }, { kind: 'cd', title: 'Far', days: 20, deadline: '2027-01-03' }],
    week: { priorities: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }], glance: { meetings: 9, busiest: 'Tue', bills: 2, trips: ['Invented Chicago Sat'] } } };
  c.AH0 = ahead;
  const mon = vm.runInContext('ahForEmail_(AH0, true)', c), tue = vm.runInContext('ahForEmail_(AH0, false)', c);
  check('decisions due within 7 days join Clashes & decisions; a DECIDE- flag isn’t added twice', J(mon.decisions) === J([{ kind: 'decide', text: 'Invented lease: renew or give notice', area: 'Contracts', days: 3, when: 'Thu' }]), J(mon.decisions));
  check('Mondays: 3 priorities and the glance; other days neither', J(mon.priorities) === J(['A', 'B', 'C']) && mon.glance === '9 meetings · Tue is the busiest · 2 bills due · leaving: Invented Chicago Sat' && tue.priorities.length === 0 && tue.glance === '' && tue.decisions.length === 1);
  const m = { String, Number, JSON, Math, Date, Array, Object, RegExp }; vm.createContext(m); vm.runInContext(ME, m);
  m.X = { name: 'Ahmed', dateLabel: 'Monday, Dec 14', todayIso: '2026-12-14', week: [{ kind: 'task', name: 'T', when: 'Thu', days: 3 }], priorities: ['Decide on the lease', 'Sort the refill', 'Send Sam the photos'], glance: '9 meetings · Tue is the busiest', dashboardUrl: 'https://example.test/' };
  const e = vm.runInContext('meRender_(X)', m), strip = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  check('the email: inside Your week, 3 priorities and the glance, with a link to swap or block', /🗓️ Your week · Mon Dec 14 – Sun Dec 20.*3 priorities\s+1\s+Decide on the lease\s+2\s+Sort the refill\s+3\s+Send Sam the photos\s+The week at a glance\s+9 meetings · Tue is the busiest/.test(strip(e.html)) && /Swap or block them in Ahead →/.test(e.html), strip(e.html).slice(0, 600));
  check('…and in the plain text', /3 PRIORITIES\n  1\. Decide on the lease/.test(e.text) && /THE WEEK AT A GLANCE\n  9 meetings/.test(e.text));
  m.X.dateLabel = 'Tuesday, Dec 15'; m.X.todayIso = '2026-12-15';
  check('not on a Tuesday', !/3 priorities|at a glance/i.test(vm.runInContext('meRender_(X)', m).html));
  check('morningNudge gathers it in its own step and hands it over', /nightlyStep_\(ctx, 'webAhead_', function\(\) \{\n\s+if \(typeof webAhead_ === 'function'\) meAhead = ahForEmail_\(webAhead_\(\), new Date\(todayStr \+ 'T12:00:00'\)\.getDay\(\) === 1\);/.test(CODE)
    && /meFlags\.clashes = meFlags\.clashes\.concat\(meAhead\.decisions\)/.test(CODE) && /priorities: meAhead\.priorities, glance: meAhead\.glance,/.test(CODE));
}

console.log('\nTESS deadlines (shared with the Slack follow-ups)');
{
  const NT = read('Notify.js');
  const n = { String, Number, JSON, Math, Date, Array, Object, RegExp, Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2026-12-14' } };
  vm.createContext(n); vm.runInContext(NT + '\n' + AH, n);
  const dl = (notes, cell) => n.tessDeadline_(notes, cell);
  check('each way TESS writes a closing date', dl('Verified; deadline 2026-11-12; pay top') === '2026-11-12' && dl('req R-1, posted 2026-11-13, closes 2026-11-26)') === '2026-11-26'
    && dl('posted ~2026-11-26, apply by 2027-01-27)') === '2027-01-27' && dl('evergreen, open through 2026-12-31)') === '2026-12-31'
    && dl('evergreen through 2026-12-31') === '2026-12-31' && dl('applications through 2026-11-30, possibly extended') === '2026-11-30');
  check('a posting or removal date isn’t a deadline', dl('posted 2026-11-10; Built In shows removed 2026-09-25') === '');
  check('a Deadline column wins over the notes', dl('closes 2026-11-26', '2026-12-20') === '2026-12-20' && dl('closes 2026-11-26', '') === '2026-11-26');
  const H = ['Date found', 'Company', 'Title', 'Tier', 'Score', 'Job link', 'Materials folder', 'Status', 'Notes'];
  const row = (co, title, status, notes, link) => ['2026-12-01', co, title, '1', '88', link || '', '', status, notes];
  n.R = [H, row('Invented Co', 'Director A', 'New', 'Remote; apply by 2027-01-10', 'https://jobs.example.test/a'), row('Invented Two', 'Director B', 'Saved', 'Hybrid; closes 2026-12-18'),
         row('Invented Three', 'Director C', 'Passed', 'closes 2026-12-20'), row('Invented Four', 'Director D', 'New', 'no date here'), row('Invented Five', 'Director E', 'Applied', 'closes 2026-12-22')];
  const jobs = vm.runInContext('ahTessJobs_(R)', n);
  check('New and Saved jobs with a closing date; not Passed, Applied or undated', J(jobs.map(j => j.company)) === J(['Invented Co', 'Invented Two']), J(jobs));
  n.S2 = { jobs: jobs };
  const d = vm.runInContext('ahCandidates_(S2, "' + TODAY + '")', n);
  check('a saved job: apply before it closes; a new match: apply or pass', d[0].title === 'Apply before it closes: Director B · Invented Two' && d[1].title === 'Apply or pass: Director A · Invented Co'
    && d[0].deadline === '2026-12-18' && d[0].from === 'TESS' && J(d[0].options) === J(['Apply', 'Pass', 'Not sure yet']) && d[1].url === 'https://jobs.example.test/a');
  n.X2 = d;
  check('Apply → a Task 2 days before it closes; Pass → nothing (passing stays in TESS)', J(vm.runInContext('ahNextStep_(X2[1], "Apply", "' + TODAY + '")', n)) === J({ title: 'Apply: Director A · Invented Co', due: '2027-01-08' })
    && vm.runInContext('ahNextStep_(X2[1], "Pass", "' + TODAY + '")', n) === null);
  check('the hourly Slack follow-up reads the same wording', /var by = tessDeadline_\(col\(r, 'notes'\), col\(r, 'deadline'\) \|\| col\(r, 'closes'\)\);/.test(NT)
    && n.actNowTessFollowPicks_([H, row('Invented Six', 'Director F', 'Saved', 'evergreen, open through 2026-12-16')], TODAY, [], { _: 1 }).picks.some(p => /Closes in 2 days/.test(p.kind)));
}

console.log('\nWILLA’s tight months');
{
  c.P = [{ item: 'Invented getaway', month: '2027-01', amount: 1200, category: 'Trip', canDefer: true },
         { item: 'Invented tuition', month: '2027-01', amount: 6000, category: 'School', canDefer: false },
         { item: 'Invented sofa', month: '2027-02', amount: 900, category: 'Home', canDefer: true },        // Feb: one item only
         { item: 'Invented bonus', month: '2027-03', amount: -5000, category: 'Income', canDefer: false },
         { item: 'Invented bikes', month: '2027-03', amount: 800, category: 'Fun', canDefer: true },        // Mar: more in than out
         { item: 'Invented lamp', month: '2026-12', amount: 300, category: 'Home', canDefer: true },
         { item: 'Invented rug', month: '2026-12', amount: 700, category: 'Home', canDefer: true }];        // Dec: tight, but already here
  c.RS = [{ month: '2027-01', value: 2000 }];
  c.CD = [{ name: 'Invented CD', matures: '2027-01-20', amount: 1000 }];
  const t = vm.runInContext('ahTightMonths_(P, RS, CD)', c);
  check('tight: 2+ items and more going out than in; RSUs, CDs and income count as in', J(Object.keys(t).sort()) === J(['2026-12', '2027-01']) && t['2027-01'].out === 2 && t['2027-01'].in === 2, J(Object.keys(t)));
  check('it says why', t['2027-01'].why === 'Jan 2027 is tight: 2 going out ($7,200), 2 coming in ($3,000).', t['2027-01'].why);
  c.S3 = { plans: c.P, rsus: c.RS, cds: [], willaUrl: 'https://docs.google.com/spreadsheets/d/invented/edit' };
  const d = vm.runInContext('ahCandidates_(S3, "' + TODAY + '")', c).filter(x => x.kind === 'tight');
  check('only a plan that can wait, in a tight month not yet started', J(d.map(x => x.item)) === J(['Invented getaway']), J(d.map(x => x.item)));
  check('…due the 1st of that month, keep it or push it', d[0].deadline === '2027-01-01' && d[0].title === 'Invented getaway ($1,200) lands in a tight month: keep it in Jan 2027 or push it?'
    && J(d[0].options) === J(['Keep it in Jan 2027', 'Push it later', 'Not sure yet']) && d[0].from === 'WILLA' && /^https:/.test(d[0].url));
  c.X3 = d;
  check('push → a Task to move it in WILLA; keep → nothing', J(vm.runInContext('ahNextStep_(X3[0], "Push it later", "' + TODAY + '")', c)) === J({ title: 'Move Invented getaway to a later month in WILLA', due: TODAY })
    && vm.runInContext('ahNextStep_(X3[0], "Keep it in Jan 2027", "' + TODAY + '")', c) === null);
  check('Ahead reads WILLA’s CDs, RSUs and Plan items, and TESS’s Tracker', /nwReadTabs_\(id, \['CDs', 'RSUs', 'Plan items'\]\)/.test(AH) && /src\.jobs = ahTessJobs_\(/.test(AH));
  check('the page shows why and links to it', /d\.why&&h\('div',\{className:'ah-why'/.test(APP) && /className:'ah-open',href:d\.url/.test(APP));
}

console.log('\nContracts by kind: a policy, a lease, the notice period');
{
  c.S4 = { contracts: [
    { id: 'p1', name: 'Invented jewelry cover', kind: 'Insurance', endDate: '2027-01-20', noticeDays: 30, noticeSet: false, status: 'Active' },
    { id: 'l1', name: 'Invented flat lease', kind: 'Housing', endDate: '2027-01-25', noticeDays: 30, noticeSet: false, status: 'Active' },
    { id: 'p2', name: 'Invented pet cover', kind: 'Insurance', endDate: '2027-01-10', noticeDays: 0, noticeSet: true, status: 'Active' },
    { id: 'o1', name: 'Invented gym', kind: 'Other', endDate: '2027-03-01', noticeDays: 60, noticeSet: true, status: 'Active' }] };
  const d = vm.runInContext('ahCandidates_(S4, "' + TODAY + '")', c), by = id => d.find(x => x.key.indexOf('contract|' + id + '|') === 0) || {};
  const p = by('p1'), l = by('l1');
  check('a policy: due 30 days before it ends; keep it or cancel; check the price and autopay', p.deadline === '2026-12-21' && p.title === 'Invented jewelry cover renews Jan 20: keep it or cancel?'
    && J(p.options) === J(['Keep it', 'Cancel it', 'Not sure yet']) && p.why === 'Notice: 30 days before it ends (the policy default). Check the renewal price, and that autopay stays set on the right card.', J(p));
  check('a lease: renew, go month-to-month, or give notice; notice in writing', l.deadline === '2026-12-26' && l.title === 'Invented flat lease ends Jan 25: renew, go month-to-month, or give notice?'
    && J(l.options) === J(['Renew', 'Month-to-month', 'Give notice', 'Not sure yet']) && /\(the lease default\)\. Notice goes in writing\./.test(l.why), J(l));
  check('a notice of 0 (cancel any time) is due on the end date, not 60 days before', by('p2').deadline === '2027-01-10' && by('p2').why === 'No notice needed: decide by the day it ends. Check the renewal price, and that autopay stays set on the right card.', J(by('p2')));
  check('its own period says nothing about a default', by('o1').deadline === '2026-12-31' && by('o1').why === 'Notice: 60 days before it ends.' && by('o1').title === 'Invented gym: renew or give notice');
  c.X4 = d;
  const step = (id, choice) => vm.runInContext('ahNextStep_(X4.filter(function(x) { return x.key.indexOf("contract|' + id + '|") === 0; })[0], ' + J(choice) + ', "' + TODAY + '")', c);
  check('next steps: keep a policy → check its renewal price and autopay; cancel → cancel before it renews', J(step('p1', 'Keep it')) === J({ title: 'Check Invented jewelry cover’s renewal: the new price, and autopay still on the right card', due: '2026-12-21' })
    && step('p1', 'Cancel it').title === 'Cancel Invented jewelry cover before it renews');
  check('…a lease: month-to-month → tell the landlord in writing; give notice → send it', step('l1', 'Month-to-month').title === 'Tell the landlord in writing: month-to-month after Invented flat lease ends' && step('l1', 'Give notice').title === 'Send notice: Invented flat lease');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
