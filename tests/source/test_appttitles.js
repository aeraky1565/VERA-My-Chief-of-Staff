// #295 Loose appointment titles (ApptTitles.js): a title that only loosely looks like a doctor
// visit is counted in Health › Appointments, marked loose, and an upcoming one gets one Low flag
// offering "DR: <Who> - <What>": Rename, ✎ Edit first, or Not a doctor visit. Car, pet and other
// bookings are never caught; past visits are never flagged; nothing is renamed on its own.
// Invented titles, calendars and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const pad = n => String(n).padStart(2, '0');
const fmt = (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()));
const DAY = 86400000;

function fakeEv(id, title, start, cal) {
  const e = { id, title, start, renamed: [], getId: () => id, getTitle: () => e.title, getStartTime: () => e.start, getDescription: () => '',
    setTitle: t => { e.title = t; e.renamed.push(t); }, isRecurringEvent: () => false };
  return e;
}
function fakeCal(name, evs) { return { getName: () => name, getId: () => name + '@cal.test', getEvents: (a, b) => evs.filter(e => e.start >= a && e.start < b), getEventById: id => evs.find(e => e.id === id) || null }; }
function fakeFlags() {
  const HEAD = ['ID', 'Date', 'Source', 'Flag', 'Reason', 'Urgency', 'Acknowledged', 'Snoozed', 'Resolved', 'Key', 'Snoozed Until', 'Due'];
  const grid = [HEAD];
  return { grid, getLastRow: () => grid.length, getLastColumn: () => HEAD.length,
    getRange: (r, c, nr, nc) => ({ getValues: () => grid.slice(r - 1, r - 1 + (nr || 1)).map(x => { const o = []; for (let i = 0; i < (nc || 1); i++) o.push(x[c - 1 + i] == null ? '' : x[c - 1 + i]); return o; }),
      setValue: v => { grid[r - 1][c - 1] = v; } }) };
}
function ctx(cals, skipCals) {
  const store = {}, flags = fakeFlags(), raised = [];
  const c = { String, Number, Math, Object, Date, JSON, Array, RegExp, isNaN, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmt },
    CalendarApp: { getAllCalendars: () => cals, getDefaultCalendar: () => cals.find(x => x.getName() === 'Ahmed') || cals[0], getCalendarById: id => cals.find(x => x.getId() === id) || null },
    getConfigValues: () => ({ skip_calendars: skipCals || '' }),
    getSpreadsheet: () => ({ getSheetByName: () => flags }),
    TABS: { FLAGS: 'Flags' }, FLAG_HEADERS: flags.grid[0],
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    veraNoteGet_: k => (k in store ? store[k] : null), veraNoteSet_: (k, v) => { store[k] = String(v); return true; },
    upsertKeyedFlags_: (sh, prefix, source, wanted) => { raised.push({ prefix, source, wanted }); Object.keys(wanted).forEach(k => { if (!flags.grid.some(r => r[9] === k)) flags.grid.push(['F' + flags.grid.length, '', source, wanted[k].flag, wanted[k].reason, wanted[k].urgency, 'No', '', 'No', k, '', wanted[k].due]); }); },
  };
  c.__store = store; c.__flags = flags; c.__raised = raised;
  vm.createContext(c);
  vm.runInContext(read('Calendar.js'), c);
  vm.runInContext(read('ApptTitles.js'), c);
  return c;
}

console.log('\nwhat counts as a loose visit');
{
  const c = ctx([]);
  const s = t => { const m = c.atLoose_(t); return m ? m.suggested : null; };
  check('"Weight Management Appt 11am" → DR: Ahmed - Weight management', s('Weight Management Appt 11am') === 'DR: Ahmed - Weight management', s('Weight Management Appt 11am'));
  check('"DR Victoria - Annual physical - 9am": the capital DR is the tag, Victoria is who', s('DR Victoria - Annual physical - 9am') === 'DR: Victoria - Annual physical', s('DR Victoria - Annual physical - 9am'));
  check('"Dr Patel dermatology - Victoria": Dr Patel is the doctor, kept', s('Dr Patel dermatology - Victoria') === 'DR: Victoria - Dr Patel dermatology', s('Dr Patel dermatology - Victoria'));
  check('dentist, urgent care, eye exam, physical therapy are caught', s('Dentist cleaning') === 'DR: Ahmed - Dentist cleaning' && s('Urgent care') === 'DR: Ahmed - Urgent care' && s('Victoria eye exam') === 'DR: Victoria - Eye exam' && !!s('Physical therapy'));
  check('a bare "Doctor appointment 3pm" becomes a Visit', s('Doctor appointment 3pm') === 'DR: Ahmed - Visit', s('Doctor appointment 3pm'));
  check('already standard: left alone', s('DR: Ahmed - Physical') === null && s('✦ DR: Victoria - Dentist') === null);
  check('car and pet titles are never caught', s('BMW service appt') === null && s('Vet appt for Milo') === null && s('Car appointment') === null && s('Dog grooming appt') === null && s('Oil change appt') === null);
  check('other bookings are never caught', s('My Haircut Appointment ($25)') === null && s('Apartment Cleaning - Homeaglow') === null && s('Spa appointment') === null && s('Zoom call with Dr Lee') === null);
  check('ordinary events aren\'t caught', s('Team sync') === null && s('Lunch with Sam') === null && s('') === null);
  check('a new title is standard only with "DR:" and something after it', c.atStandard_('DR: Ahmed - Dentist') && !c.atStandard_('Dentist') && !c.atStandard_('DR:'));
}

console.log('\nthe nightly flags');
const now = Date.now();
const mkCals = () => {
  const mine = fakeCal('Ahmed', [fakeEv('E1', 'Weight Management Appt 11am', new Date(now + 17 * DAY)), fakeEv('E2', 'DR: Ahmed - Physical', new Date(now + 17 * DAY)),
    fakeEv('E3', 'Dentist checkup', new Date(now - 20 * DAY)), fakeEv('E4', 'Vet appt for Milo', new Date(now + 5 * DAY)), fakeEv('E5', 'Dermatology', new Date(now + 200 * DAY))]);
  const hol = fakeCal('Holidays', [fakeEv('H1', 'Doctor appointment', new Date(now + 3 * DAY))]);
  return [mine, hol];
};
{
  const cals = mkCals(), c = ctx(cals, 'Holidays');
  const r = c.atScan_();
  const w = c.__raised[0].wanted, keys = Object.keys(w);
  check('only the upcoming loose one is flagged (not standard, not past, not a vet visit, not 90+ days out, not a skipped calendar)', r.flags === 1 && J(keys) === '["APPTNAME|E1"]', J(keys));
  check('a Low flag with the standard in the reason, due on the day', w['APPTNAME|E1'].urgency === 'Low' && /Standard: “DR: Ahmed - Weight management”/.test(w['APPTNAME|E1'].reason) && /^\d{4}-\d{2}-\d{2}$/.test(w['APPTNAME|E1'].due) && c.__raised[0].source === 'Appointments');
  check('the card gets the title now and the suggestion', J(c.atFlagInfo_('APPTNAME|E1')) === J({ title: 'Weight Management Appt 11am', suggested: 'DR: Ahmed - Weight management', date: w['APPTNAME|E1'].due, calName: 'Ahmed' }));
  check('nothing is renamed by the scan', cals[0].getEventById('E1').renamed.length === 0);
  const ok = c.webApptTitleRename_({ id: 'APPTNAME|E1' });
  check('Rename: the event gets the suggestion, the flag resolves, the reply says so', ok.ok && cals[0].getEventById('E1').title === 'DR: Ahmed - Weight management' && c.__flags.grid.find(x => x[9] === 'APPTNAME|E1')[8] === 'Yes'
    && ok.message === 'Renamed to “DR: Ahmed - Weight management”. It’s in Appointments now.', J(ok));
}
{
  const cals = mkCals(), c = ctx(cals, 'Holidays');
  c.atScan_();
  const ed = c.webApptTitleRename_({ id: 'APPTNAME|E1', title: 'DR: Ahmed - Weight management (Prima)' });
  check('✎ Edit first: the edited title is used', ed.ok && cals[0].getEventById('E1').title === 'DR: Ahmed - Weight management (Prima)');
  check('an edited title without "DR:" is refused, nothing renamed', (() => { const cs = mkCals(), c2 = ctx(cs, 'Holidays'); c2.atScan_(); const r = c2.webApptTitleRename_({ id: 'APPTNAME|E1', title: 'Weight thing' }); return !r.ok && /Start it with “DR:”/.test(r.error) && cs[0].getEventById('E1').renamed.length === 0; })());
  check('a gone suggestion says so', /That suggestion is gone/.test(c.webApptTitleRename_({ id: 'APPTNAME|NOPE' }).error));
}
{
  const cals = mkCals(), c = ctx(cals, 'Holidays');
  c.atScan_();
  const sk = c.webApptTitleSkip_({ id: 'APPTNAME|E1' });
  check('Not a doctor visit: remembered, flag resolved, the reply says so', sk.ok && J(JSON.parse(c.__store.APPT_TITLE_SKIP)) === '["E1"]' && c.__flags.grid.find(x => x[9] === 'APPTNAME|E1')[8] === 'Yes' && /won’t count it or ask again/.test(sk.message));
  c.__raised.length = 0;
  check('…and never asked about again', c.atScan_().flags === 0 && Object.keys(c.__raised[0].wanted).length === 0);
}

console.log('\nAppointments counts them');
{
  const HT = read('HealthTracker.js');
  check('a loose title is counted, as its suggested person and type, unless skipped', /looseHit = typeof atLoose_ === 'function' \? atLoose_\(title\) : null;\n\s*if \(!looseHit \|\| atSkip\.indexOf\(event\.getId\(\)\) !== -1\) return;/.test(HT)
    && /if \(looseHit\) \{ person = looseHit\.who; apptType = looseHit\.what; provider = ''; \}/.test(HT));
  check('…marked loose, unless a standard title for the same visit exists', /loose:             !!looseHit,/.test(HT) && /if \(!looseHit\) apptMap\[key\]\.loose = false;/.test(HT) && /loose:          !!a\.loose,/.test(HT));
}

console.log('\nold events on shared calendars (Dec 23 bug)');
{
  // Invented: a shared calendar with year-old bookings that only say "appointment", one real DR: visit, one upcoming loose visit.
  const shared = fakeCal('Family shared', [fakeEv('S1', 'Tailor fitting appointment', new Date(now - 400 * DAY)), fakeEv('S2', 'Northside motors appointment', new Date(now - 380 * DAY)), fakeEv('S3', 'DR: Ahmed - Cardiology', new Date(now - 500 * DAY))]);
  const mine = fakeCal('Ahmed', [fakeEv('T1', 'Tailor fitting appointment', new Date(now - 400 * DAY)), fakeEv('D1', 'DR: Ahmed - Dentist', new Date(now - 300 * DAY)), fakeEv('L1', 'Weight Management Appt 11am', new Date(now + 17 * DAY)),
    fakeEv('L2', 'Ortho appointment', new Date(now + 200 * DAY))]);
  const c = ctx([shared, mine], '');
  const written = [];
  c.writeFlags = rows => rows.forEach(f => { written.push(f); c.__flags.grid.push(['F' + c.__flags.grid.length, '', f.source, f.flag, f.reason, f.urgency, 'No', '', 'No', f.key, '', '']); });
  vm.runInContext(read('HealthTracker.js'), c);
  const appts = c.getHealthAppointments_();
  const names = appts.map(a => a.type).sort();
  check('past loose titles are never a last visit', !names.some(n => /tailor|motors/i.test(n)), J(names));
  check('an upcoming loose title (next 90 days) is still counted, as scheduled, no last visit', appts.some(a => a.type === 'Weight management' && a.loose && a.scheduledNext && !a.lastVisit), J(appts));
  check('…one more than 90 days out is not', !names.some(n => /ortho/i.test(n)), J(names));
  check('a standard DR: visit still counts', appts.some(a => a.type === 'Dentist' && a.lastVisit), J(appts));
  check('nothing on a shared family calendar counts, even a DR: title', !names.some(n => /cardiology/i.test(n)), J(names));
  // An open flag left from before the fix, plus a snoozed-then-resolved one that must stay untouched.
  c.__flags.grid.push(['F9', '', 'Health Tracker', 'Tailor fitting (Ahmed) is overdue by 35 days', '', 'High', 'No', '', 'No', 'health_appt_ahmed_tailor_fitting', '', '']);
  c.__flags.grid.push(['F10', '', 'Appointments', 'Looks like a doctor visit', '', 'Low', 'No', '', 'No', 'APPTNAME|L1', '', '']);
  c.checkHealthAppointments_();
  check('only the real overdue visit is flagged', J(written.map(f => f.key)) === '["health_appt_ahmed_dentist"]', J(written.map(f => f.key)));
  check('an open flag that is no longer due is resolved', c.__flags.grid.find(r => r[9] === 'health_appt_ahmed_tailor_fitting')[8] === 'Yes');
  check('…the real one stays open, other flags untouched', c.__flags.grid.find(r => r[9] === 'health_appt_ahmed_dentist')[8] === 'No' && c.__flags.grid.find(r => r[9] === 'APPTNAME|L1')[8] === 'No');
  written.length = 0; c.checkHealthAppointments_();
  check('the next night raises nothing twice', written.length === 0 && c.__flags.grid.find(r => r[9] === 'health_appt_ahmed_dentist')[8] === 'No');
}

console.log('\nwiring and the card');
{
  const WA = read('WebApp.js'), NR = read('NightlyRunner.js'), app = read('docs/app.js');
  check('the two routes', /case 'appt_title_rename': return jsonOut_\(webApptTitleRename_\(e\.parameter\)\);/.test(WA) && /case 'appt_title_skip':\s+return jsonOut_\(webApptTitleSkip_\(e\.parameter\)\);/.test(WA));
  check('the flag carries its titles', /f\.key\.indexOf\('APPTNAME\|'\) === 0 && !f\.resolved\) \{ var ai = atFlagInfo_\(f\.key\); if \(ai\) f\.apptTitle = ai; \}/.test(WA));
  check('nightly, after the clashes', /S\('checkClashes_', 3,[^\n]*\n\s*S\('atScan_', 3, function\(\) \{ atScan_\(\); \}\),/.test(NR));
  check('the card: Now and Standard, Rename, ✎ Edit first, Not a doctor visit', /var appt=!isDone&&flag\.apptTitle\|\|null;/.test(app) && /main=trip\?'trip':gym\?'gym':appt\?'appt':/.test(app)
    && /className:"appt-suggested"/.test(app) && /onAction\('appt_title_rename',flag\.key,null,null,null,\{title:apEdit!=null\?apEdit:appt\.suggested\}\)/.test(app)
    && /'✎ Edit first'/.test(app) && /onAction\('appt_title_skip',flag\.key\);\}\},'Not a doctor visit'\)/.test(app));
  check('…Rename stays off while an edited title lacks "DR:"', /disabled:busy\|\|apEdit!=null&&!\/\^dr:\\s\*\\S\/i\.test\(apEdit\)/.test(app));
  check('…and each says what happened', /appt_title_rename:res&&res\.message\?res\.message:'✓ Renamed',appt_title_skip:res&&res\.message\?res\.message:/.test(app));
  check('Appointments marks a loose title', /a\.loose&&h\('div',\{className:'ap-loose'/.test(app));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
