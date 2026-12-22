// #311 Yearly steps (YearlySteps.js): System › Yearly steps, two lists per season (Year-end, New year).
// ☐ you tick; 👁 VERA sees it done nightly; ⏱ VERA runs it on Jan 1 night (PTO close-out as today, the
// Household Split copy, the flags and logs tidy, the year views). Each step once a year; a job VERA ran
// or a step VERA still sees can't be unticked; one Medium flag per list while steps are left.
// Invented figures, flags and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const FLAG_HEADERS = ['ID', 'Date', 'Source', 'Flag', 'Reason', 'Urgency', 'Acknowledged', 'Snoozed', 'Resolved', 'Key', 'Snoozed Until', 'Due'];
const MEM_HEADERS = ['ID', 'Timestamp', 'Type', 'Who', 'Title', 'Detail', 'Context', 'Scope', 'Category'];

function sheet(name, rows) {
  const s = { name, rows: rows.map(r => r.slice()),
    getName: () => name, getLastRow: () => s.rows.length,
    getRange: (r, c, nr, nc) => ({
      getValues: () => s.rows.slice(r - 1, r - 1 + nr).map(x => { const o = []; for (let i = 0; i < nc; i++) o.push(x[c - 1 + i] === undefined ? '' : x[c - 1 + i]); return o; }),
      setValues: v => { v.forEach((row, i) => { while (s.rows.length < r + i) s.rows.push([]); const t = s.rows[r - 1 + i]; row.forEach((x, j) => { t[c - 1 + j] = x; }); }); },
      clearContent: () => { for (let i = 0; i < nr; i++) { const t = s.rows[r - 1 + i]; if (t) for (let j = 0; j < nc; j++) t[c - 1 + j] = ''; } s.rows = s.rows.filter((x, i) => i === 0 || x.some(v => v !== '' && v !== undefined)); } }),
    getDataRange: () => s.getRange(1, 1, s.rows.length, Math.max(...s.rows.map(x => x.length))) };
  return s;
}
function ctx(o) {
  o = o || {};
  const store = {}, raised = [], logs = [];
  const flags = sheet('Flags', [FLAG_HEADERS].concat(o.flags || []));
  const mem = sheet('Memory Log', [MEM_HEADERS].concat(o.mem || []));
  const book = { tabs: {}, getSheetByName: n => book.tabs[n] || null, insertSheet: n => (book.tabs[n] = sheet(n, [])) };
  if (o.archive) book.tabs['Flags archive'] = sheet('Flags archive', [FLAG_HEADERS.concat(['Archived'])].concat(o.archive));
  const split = { tabs: { 'Household Split': sheet('Household Split', [[o.splitTitle || 'Household split', ''], ['Line', 'Amount'], ['Rent', '=B9']]) } };
  split.tabs['Household Split'].getParent = () => split.ss;
  split.ss = { getSheetByName: n => split.tabs[n] || null };
  split.tabs['Household Split'].copyTo = () => { const c = sheet('copy', split.tabs['Household Split'].rows); c.setName = n => { split.tabs[n] = c; c.name = n; return c; }; return c; };
  if (o.splitThere) split.tabs['Household Split 2026'] = sheet('Household Split 2026', [['x']]);
  const c = { String, Number, Math, Object, Array, Date, JSON, RegExp, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: d => d.toISOString().slice(0, 10) },
    FLAG_HEADERS, MEMORY_LOG_HEADERS: MEM_HEADERS, TABS: { FLAGS: 'Flags', MEMORY_LOG: 'Memory Log' },
    getSpreadsheet: () => ({ getSheetByName: n => (n === 'Flags' ? flags : n === 'Memory Log' ? mem : null) }),
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    upsertKeyedFlags_: (sh, prefix, source, wanted) => { raised.push({ prefix, source, wanted }); },
    runLogBook_: () => book, bgSplitSheet_: () => (o.noSplit ? { error: 'The budget tracker isn’t connected (Script Property SAT_SHEET_ID).' } : { sheet: split.tabs['Household Split'] }),
    ptoYearTick_: () => ['Ahmed 2026 closed: 3 day(s) carried into 2027'], ptoYearState_: () => (o.pto || {}),
    ysMissing_: () => (o.missing || []), HP_RAMADAN_STARTS_: [], getConfigValues: () => ({}),
    getGoals_: () => (o.goals || []), getUpcomingTripsForLegs_: () => (o.trips || []),
    webGetHealthAccounts_: () => ({ fsa: o.fsa || [] }), subRows_: () => (o.subs || []),
    CalendarApp: { getDefaultCalendar: () => ({ getEvents: () => (o.holidays || []).map(t => ({ isAllDayEvent: () => true, getTitle: () => t })) }) },
    veraLog_: (a, b, st, msg) => logs.push(st + ': ' + msg),
  };
  c.__store = store; c.__raised = raised; c.__flags = flags; c.__mem = mem; c.__book = book; c.__split = split; c.__logs = logs;
  vm.createContext(c); vm.runInContext(read('YearlySteps.js'), c);
  if (o.today) c.ystToday_ = () => o.today;
  return c;
}

console.log('\nthe season and the lists');
{
  const c = ctx();
  check('December belongs to its own year; January to the year before', c.ystSeason_('2026-12-22') === 2026 && c.ystSeason_('2027-01-10') === 2026 && c.ystSeason_('2027-06-01') === 2026);
  const v = c.ystView_(2026, {}, {}, '2026-12-22');
  check('Year-end has the 8 steps drawn, New year the 7', v.lists.end.map(r => r.id).join() === 'perks,fsa,subs,ptopreview,tax,ptoclose,split,tidy' && v.lists.new.map(r => r.id).join() === 'figures,ptoallow,holidays,yearviews,goals,vacation,splitcheck');
  check('titles name the year', v.lists.end.find(r => r.id === 'split').title === 'Copy Household Split to “Household Split 2026” (values only)' && v.lists.new.find(r => r.id === 'goals').title === 'Goals for 2027');
  check('before Jan 1 the jobs wait, and aren’t counted as left', v.lists.end.find(r => r.id === 'tidy').state === 'later' && v.lists.end.find(r => r.id === 'tidy').canRun === false && v.left.end === 5, J(v.left));
  check('🔧 steps VERA could automate later are marked', v.lists.end.filter(r => r.later).map(r => r.id).join() === 'perks,tax' && !v.lists.new.some(r => r.later));
}

console.log('\nseen, ticked, locked');
{
  const c = ctx();
  const v = c.ystView_(2026, { perks: { state: 'done', by: 'you', on: '2026-12-10' }, goals: { state: 'done', by: 'you' }, split: { state: 'done', by: 'auto', on: '2027-01-01', note: 'Copied' } }, { figures: true, goals: false }, '2027-01-02');
  const g = n => [].concat(v.lists.end, v.lists.new).find(r => r.id === n);
  check('seen by VERA: done and locked', g('figures').state === 'done' && g('figures').by === 'seen' && g('figures').locked);
  check('ticked but VERA doesn’t see it: stays ticked, says so, not locked', g('goals').state === 'done' && g('goals').by === 'you' && g('goals').notSeen && !g('goals').locked);
  check('VERA ran it: ✓🔒, can run again', g('split').locked && g('split').by === 'auto' && g('split').canRun);
  const ui = { React: { createElement() {} } }; vm.createContext(ui);
  const APP = read('docs/app.js'); ui.VERA_GOTO_ = {};
  vm.runInContext(APP.slice(APP.indexOf('// ---- Yearly steps (#311)'), APP.indexOf('function YstRow(')), ui);
  check('the screen says which', ui.ystStateUI_(g('split')) === '✓🔒 VERA ran it Jan 1' && ui.ystStateUI_(g('figures')) === '👁 Seen by VERA' && ui.ystStateUI_(g('goals')) === '✓ Ticked · VERA doesn’t see it yet' && ui.ystStateUI_(g('tidy')) === 'Needs you');
}

console.log('\nthe flags');
{
  const c = ctx();
  const f = c.ystFlags_(c.ystView_(2026, {}, {}, '2026-12-22'), '2026-12-22');
  check('in December: one Medium flag per list, naming what’s left', J(Object.keys(f)) === J(['YEARLY|end|2026', 'YEARLY|new|2026']) && f['YEARLY|end|2026'].urgency === 'Medium' && /^📅 Year-end steps: 5 left$/.test(f['YEARLY|end|2026'].flag) && /Use card credits/.test(f['YEARLY|end|2026'].reason), J(f));
  const j = c.ystFlags_(c.ystView_(2026, {}, {}, '2027-01-10'), '2027-01-10');
  check('in January: only the New year flag, until Jan 15', J(Object.keys(j)) === J(['YEARLY|new|2026']) && J(c.ystFlags_(c.ystView_(2026, {}, {}, '2027-01-16'), '2027-01-16')) === '{}');
  const all = {}; ['perks', 'fsa', 'subs', 'ptopreview', 'tax'].forEach(id => { all[id] = { state: 'done', by: 'you' }; });
  check('a list that’s all set: no flag', !c.ystFlags_(c.ystView_(2026, all, {}, '2026-12-22'), '2026-12-22')['YEARLY|end|2026']);
}

console.log('\nwhat VERA sees');
{
  const c = ctx({ goals: [{ year: 2027 }], trips: [{ startDate: '2027-04-02' }], fsa: [{ year: 2026, balance: 120, carryover: 640 }], subs: [{ status: 'Active', billing: 'Yearly', nextCharge: '2027-01-20', updated: '2026-12-05' }], holidays: ['Company holiday'], pto: { ahmed: { closed: 2026 }, victoria: { closed: 2026 } }, splitThere: true, splitTitle: 'Household split (2027 figures)' });
  const s = c.ystSense_(2026, '2027-01-02');
  check('figures, goals, vacation, FSA, subscriptions, holidays, PTO close, year views, and the Household Split copy', J(s) === J({ figures: true, goals: true, vacation: true, fsa: true, subs: true, holidays: true, ptoclose: true, yearviews: true, split: true, splitcheck: true }), J(s));
  const n = ctx({ missing: [{ key: 'fsa_limit_2027' }], goals: [{ year: 2026 }], fsa: [{ year: 2026, balance: 900, carryover: 640 }], subs: [{ status: 'Active', billing: 'Yearly', nextCharge: '2027-02-10', updated: '2026-06-01' }], pto: { ahmed: { closed: 2025 } } }).ystSense_(2026, '2026-12-22');
  check('…and when they aren’t', n.figures === false && n.goals === false && n.vacation === false && n.fsa === false && n.subs === false && n.holidays === false && n.ptoclose === false && n.yearviews === false && n.split === false && n.splitcheck === false, J(n));
}

console.log('\nthe Household Split copy, done by hand');
{
  const both = ctx({ splitThere: true, splitTitle: 'Household split (2027 figures)' }).ystSense_(2026, '2026-12-22');
  const noTab = ctx({ splitTitle: 'Household split (2027 figures)' }).ystSense_(2026, '2026-12-22');
  const noYear = ctx({ splitThere: true, splitTitle: 'Household split (2026 figures)' }).ystSense_(2026, '2026-12-22');
  const noTracker = ctx({ noSplit: true }).ystSense_(2026, '2026-12-22');
  check('seen when “Household Split 2026” exists and the live tab says 2027', both.split === true);
  check('not seen without the 2026 tab, or while the live tab still says 2026', noTab.split === false && noYear.split === false);
  check('no budget tracker: no answer, rather than a wrong one', !('split' in noTracker) && !('splitcheck' in noTracker));
  check('the 2027 figures check is done on the same two signals', both.splitcheck === true && noTab.splitcheck === false && noYear.splitcheck === false);
  const fc = ctx().ystView_(2026, {}, { splitcheck: true }, '2026-12-22').lists.new.find(r => r.id === 'splitcheck');
  check('…and shows seen, locked, even before Jan 1', fc.kind === 'seen' && fc.state === 'done' && fc.by === 'seen' && fc.locked);
  const c = ctx();
  const row = c.ystView_(2026, {}, { split: true }, '2026-12-22').lists.end.find(r => r.id === 'split');
  check('it shows as seen, and is locked', row.state === 'done' && row.by === 'seen' && row.locked);
  const j = ctx({ today: '2027-01-01', splitThere: true, splitTitle: 'Household split (2027 figures)', pto: {} });
  j.ystNightly_();
  check('Jan 1 night doesn’t copy it again', !JSON.parse(j.__store.YEARLY_STEPS)['2026'].split && !j.__logs.some(l => /split/.test(l)));
  const g = ctx({ today: '2026-12-22', splitThere: true, splitTitle: 'Household split (2027 figures)' });
  const v = g.webYearlySteps_();
  check('opening the page checks now, not tonight', v.lists.end.find(r => r.id === 'split').by === 'seen' && JSON.parse(g.__store.YEARLY_STEPS).seen_2026.split === true);
}

console.log('\nthe jobs');
{
  const c = ctx();
  check('Household Split: dry run says what it would do', /^Dry run: would copy Household Split to “Household Split 2026”/.test(c.ystRunSplit_(2026, true).message) && !c.__split.tabs['Household Split 2026']);
  const r = c.ystRunSplit_(2026, false), cp = c.__split.tabs['Household Split 2026'];
  check('…copies it, values only, and says so', r.ok && cp && cp.rows[2][1] === '=B9' && /values only/.test(r.message), r.message);
  check('…once: a second run copies nothing', /already there/.test(c.ystRunSplit_(2026, false).message));
  check('no budget tracker: says why', /SAT_SHEET_ID/.test(ctx({ noSplit: true }).ystRunSplit_(2026, false).error));
  const old = ['F1', '2025-06-01', 'x', 'old resolved', '', 'Low', 'No', 'No', 'Yes', 'K1', '', ''];
  const openOld = ['F2', '2025-06-01', 'x', 'old open', '', 'Low', 'No', 'No', 'No', 'K2', '', ''];
  const snoozed = ['F3', '2025-06-01', 'x', 'old snoozed ack', '', 'Low', 'Yes', 'Yes', 'No', 'K3', '2027-03-01', ''];
  const fresh = ['F4', '2026-11-01', 'x', 'new resolved', '', 'Low', 'No', 'No', 'Yes', 'K4', '', ''];
  const plan = c.ystTidyPlan_([old, openOld, snoozed, fresh], '2027-01-01');
  check('the tidy moves only resolved or acknowledged flags over a year old; open and snoozed stay', plan.move.map(r => r[0]).join() === 'F1' && plan.keep.map(r => r[0]).join() === 'F2,F3,F4');
  const t = ctx({ flags: [old, openOld, snoozed, fresh], mem: [['M1', '2025-03-01', 'x'], ['M2', '2026-10-01', 'x']], archive: [['A1', '2023-05-01'], ['A2', '2025-01-01']] });
  check('dry run counts, changes nothing', /1 resolved flag\(s\) older than a year would move/.test(t.ystRunTidy_('2027-01-01', true).message) && t.__flags.rows.length === 5);
  const tr = t.ystRunTidy_('2027-01-01', false);
  check('runs: the flag moves to VERA-Logs › Flags archive with the day, the rest stay', t.__flags.rows.slice(1).map(r => r[0]).join() === 'F2,F3,F4' && t.__book.tabs['Flags archive'].rows.some(r => r[0] === 'F1' && r[12] === '2027-01-01'), J(t.__flags.rows.map(r => r[0])));
  check('…the archive keeps 2 more years; the Memory Log keeps a year; it says so', !t.__book.tabs['Flags archive'].rows.some(r => r[0] === 'A1') && t.__book.tabs['Flags archive'].rows.some(r => r[0] === 'A2') && t.__mem.rows.slice(1).map(r => r[0]).join() === 'M2' && /^Moved 1 resolved flag\(s\) to VERA-Logs › Flags archive, dropped 1 archived over 3 years old, trimmed 1 Memory Log row/.test(tr.message), tr.message);
}

console.log('\nnightly and Jan 1');
{
  const c = ctx({ today: '2026-12-22' });
  c.ystNightly_();
  check('December: nothing runs; the flags go up', !c.__logs.length && J(Object.keys(c.__raised[0].wanted)) === J(['YEARLY|end|2026', 'YEARLY|new|2026']) && c.__raised[0].source === 'System');
  const j = ctx({ today: '2027-01-01', pto: { ahmed: { closed: 2026 }, victoria: { closed: 2026 } } });
  j.ystNightly_();
  const rec = JSON.parse(j.__store.YEARLY_STEPS)['2026'];
  check('Jan 1 night: the four jobs run once and are recorded as VERA’s', ['ptoclose', 'split', 'tidy', 'yearviews'].every(id => rec[id] && rec[id].state === 'done' && rec[id].by === 'auto'), J(rec));
  const before = j.__logs.length; j.ystNightly_();
  check('…and not again the next night', j.__logs.length === before);
  const p = ctx({ today: '2027-01-01', pto: {} }); p.ystNightly_();
  check('PTO close-out is recorded only once PTOYear.js has closed it', !JSON.parse(p.__store.YEARLY_STEPS)['2026'].ptoclose);
}

console.log('\nticks and runs from the screen');
{
  const c = ctx({ today: '2026-12-22' });
  const r = c.webYearlyStepSet_({ id: 'perks', state: 'done' });
  check('tick: saved and said', r.ok && r.message === 'Ticked: Use card credits that reset Jan 1.' && r.view.lists.end[0].state === 'done');
  check('skip and untick say so', /^Skipped for this year: Tax documents/.test(c.webYearlyStepSet_({ id: 'tax', state: 'skipped' }).message) && /^Unticked: Use card credits/.test(c.webYearlyStepSet_({ id: 'perks', state: 'open' }).message));
  c.__store.YEARLY_STEPS = J({ '2026': { split: { state: 'done', by: 'auto', on: '2027-01-01' } }, seen_2026: { figures: true } });
  check('a job VERA ran can’t be unticked', /Run again/.test(c.webYearlyStepSet_({ id: 'split', state: 'open' }).error));
  check('a step VERA still sees can’t be unticked', /still sees/.test(c.webYearlyStepSet_({ id: 'figures', state: 'open' }).error));
  check('before Jan 1 a job won’t run, but a dry run does', /runs on Jan 1 night/.test(c.webYearlyStepRun_({ id: 'split' }).error) && /^Dry run/.test(c.webYearlyStepRun_({ id: 'split', dry: 'true' }).message));
  check('a ticked step that isn’t a job can’t be “run”', !c.webYearlyStepRun_({ id: 'perks' }).ok);
}

console.log('\nwired in');
{
  const W = read('WebApp.js'), N = read('NightlyRunner.js'), F = read('FlagsTasks.js'), APP = read('docs/app.js');
  check('routes', /case 'yearly_steps':\s+return jsonOut_\(webYearlySteps_\(\)\)/.test(W) && /case 'yearly_step_set':/.test(W) && /case 'yearly_step_run':/.test(W));
  check('nightly', /S\('ystNightly_', 3, function\(\) \{ ystNightly_\(\); \}\)/.test(N));
  check('its flag says how it clears', /prefix: 'YEARLY\|',/.test(F));
  check('System › Checks › Yearly steps', /\{id:'yearly',label:'📅 Yearly steps'\}/.test(APP) && /'id_check','yearly','script_props'\]/.test(APP) && /cur==='yearly'&&h\(SysYearlySteps,/.test(APP));
  check('the Home card, Dec 1 – Jan 15, opens it', /React\.createElement\(YearlyHomeCard,\{apiUrl:apiUrl,apiToken:apiToken,onNavigate:onNavigate\}\)/.test(APP) && /if\(!d\|\|!d\.home\)return null;/.test(APP) && /window\.addEventListener\('vera-open-yearly',f\)/.test(APP));
  check('a locked step shows a green tick with a lock, not a greyed-out box', /r\.locked\?h\('span',\{className:'yst-locked',role:'img'/.test(APP) && /background:'#43a047'[^}]*\}\},'✓',h\('span',\{'aria-hidden':'true'[^}]*\}\},'🔒'\)\)/.test(APP));
  check('Run again… asks first', /window\.confirm\('Run “'\+r\.title\+'” again\? It already ran this year\.'\)/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
