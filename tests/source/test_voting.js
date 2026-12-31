// Voting reminders (#305, Voting.js). Pins:
//  - elections: upcoming ones in the address's state, never the service's test election; a
//    voterinfo answer gives the early window (earliest start, latest end) and the polling place;
//  - Ahmed's own "Early Voting" / "Election Day" events count (VERA's ✦ ones don't); an own
//    Election Day with no election that day becomes one; an own early window joins the next election;
//  - the service is asked monthly, and weekly in the six weeks before a known election;
//  - the morning email: early voting's first day and the day before Election Day only, the
//    not-published line until the place is out, nothing once Voted;
//  - Slack at 8 AM (early voting's first day, Election Day), "Remind me at 5 PM", once each, none after Voted;
//  - Joint Chaos: "✦ 🇺🇸 🗳️ Early voting" (whole window) and "✦ 🇺🇸 🗳️ Election Day" in the voting
//    color, skipped when Ahmed has his own, redone only when what they show changed;
//  - the wiring: email, the 15-minute tick, the Slack taps, the nightly step, the feature, the notification, the Tests row.
// Every address, place and date is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const VT = read('Voting.js'), CODE = read('Co' + 'de.js'), ME = read('MorningEmail.js'), NOTIFY = read('Notify.js'), SLACK = read('Slack.js'), NR = read('NightlyRunner.js'),
  FEAT = read('Features.js'), NB = read('Neighborhood.js'), TP = read('TestsPage.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

// ---- a small world ----------------------------------------------------------------------------
function world(opts) {
  opts = opts || {};
  const store = {}, sent = [], made = [], deleted = [];
  const cal = { getId: () => 'jc', createAllDayEvent: (t, d, e, o) => { const ev = { t, d, e: o ? e : null, o: o || e, id: 'E' + (made.length + 1) }; made.push(ev); return { getId: () => ev.id, setColor() {} }; },
    getEventById: id => ({ deleteEvent: () => deleted.push(id) }), getEvents: () => opts.own || [] };
  const c = vm.createContext({ console, JSON, Date, Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => { const x = new Date(d), p = n => String(n).padStart(2, '0'); return f === 'H' ? String(x.getUTCHours()) : f === 'm' ? String(x.getUTCMinutes()) : x.getUTCFullYear() + '-' + p(x.getUTCMonth() + 1) + '-' + p(x.getUTCDate()); } },
    veraStoreGet_: k => store[k] || null, veraStoreSet_: (k, v) => { store[k] = v; }, getConfigValues: () => opts.cfg || { home_address: 'Example Run Dr, Sampletown, VA' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'KEY' }) }, recordApiHealth_() {},
    veraSharedCal_: () => cal, CalendarApp: { getDefaultCalendar: () => cal }, veraCreateEvent_: (f, o) => { const r = cal.createAllDayEvent('✦ ' + o.title, o.day, o.endDay, { description: o.description, location: o.location }); made[made.length - 1].feature = f; return { id: r.getId() }; },
    sendNudge_: (key, s, text, notif, due, blocks) => sent.push({ key, text, notif, blocks }), featureOn_: k => !(opts.off || []).includes(k) });
  vm.runInContext(VT, c);
  return { c, store, sent, made, deleted };
}
const { c } = world();

console.log('\nelections');
check('the state from an address', c.vtStateOf_('Example Run Dr, Sampletown, VA') === 'va' && c.vtStateOf_('1 Main St, Town, MD 20814') === 'md' && c.vtStateOf_('somewhere') === '');
const list = [{ id: '2000', name: 'VIP Test Election', electionDay: '2027-06-01', ocdDivisionId: 'ocd-division/country:us/state:va' },
  { id: '9001', name: 'Virginia Primary', electionDay: '2027-06-15', ocdDivisionId: 'ocd-division/country:us/state:va' },
  { id: '9002', name: 'Maryland General', electionDay: '2027-11-02', ocdDivisionId: 'ocd-division/country:us/state:md' },
  { id: '9003', name: 'Old Virginia Special', electionDay: '2026-01-10', ocdDivisionId: 'ocd-division/country:us/state:va' },
  { id: '9004', name: 'Virginia General', electionDay: '2027-11-02', ocdDivisionId: 'ocd-division/country:us/state:va/county:sample' }];
check('upcoming, in the state, not the test election', J(c.vtPickElections_(list, 'va', '2026-12-21').map(e => e.id)) === J(['9001', '9004']));
const info = { earlyVoteSites: [{ address: { locationName: 'Government Center', line1: '12000 Example Pkwy', city: 'Sampletown' }, pollingHours: '8 AM–4:30 PM', startDate: '2027-10-15', endDate: '2027-10-30' },
  { address: { locationName: 'Library', line1: '1 Book Ln' }, startDate: '2027-10-08', endDate: '2027-10-31' }],
  pollingLocations: [{ address: { locationName: 'Example Elementary', line1: '4400 Sample Rd', city: 'Sampletown' }, pollingHours: '6 AM–7 PM' }] };
const p = c.vtParseVoterInfo_(info);
check('voterinfo: the early window spans every site, the first site shown', p.early.start === '2027-10-08' && p.early.end === '2027-10-31' && p.early.place === 'Government Center' && p.early.address === '12000 Example Pkwy, Sampletown');
check('voterinfo: the polling place and hours', p.poll.place === 'Example Elementary' && p.poll.hours === '6 AM–7 PM');
check('voterinfo: nothing published yet', J(c.vtParseVoterInfo_({})) === J({ early: null, poll: null }));

console.log('\nyour own events');
const own = c.vtOwnEvents_([{ title: 'Early Voting Window', start: '2027-10-15', end: '2027-11-01', allDay: true, location: 'Columbia Example Pike' },
  { title: 'Election Day', start: '2028-11-07', end: '2028-11-07', allDay: false, location: 'Braddock Example Rd' },
  { title: '✦ 🇺🇸 🗳️ Election Day', start: '2027-11-02', end: '2027-11-03', allDay: true }, { title: 'Dinner', start: '2027-11-02' }]);
check('Early Voting and Election Day count; VERA’s own and others don’t; all-day ends are the day after', own.length === 2 && own[0].kind === 'early' && own[0].end === '2027-10-31' && own[1].kind === 'day' && own[1].place === 'Braddock Example Rd', J(own));
const merged = c.vtMerge_([{ id: '9004', name: 'Virginia General', day: '2027-11-02', early: null, poll: null }], own);
check('an own early window joins the next election, with its place', merged[0].ownEarly && merged[0].early.start === '2027-10-15' && merged[0].early.place === 'Columbia Example Pike');
check('an own Election Day with no election that day becomes one', merged.length === 2 && merged[1].id === 'own-2028-11-07' && merged[1].ownDay && merged[1].poll.place === 'Braddock Example Rd');
check('the service’s place wins over your event’s', c.vtMerge_([{ id: '9', name: 'G', day: '2027-11-02', poll: { place: 'Example Elementary' } }], [{ kind: 'day', start: '2027-11-02', place: 'Elsewhere' }])[0].poll.place === 'Example Elementary');

console.log('\nhow often the service is asked');
check('never asked: ask', c.vtShouldRefresh_('', '', '2026-12-21'));
check('monthly', !c.vtShouldRefresh_('2026-12-01', '2027-06-15', '2026-12-21') && c.vtShouldRefresh_('2026-11-20', '2027-06-15', '2026-12-21'));
check('weekly in the six weeks before an election', c.vtShouldRefresh_('2027-05-20', '2027-06-15', '2027-05-27') && !c.vtShouldRefresh_('2027-05-24', '2027-06-15', '2027-05-27'));
check('not weekly further out', !c.vtShouldRefresh_('2027-03-01', '2027-06-15', '2027-03-08'));

console.log('\nthe morning email');
const E = { id: '9004', name: 'Virginia General', day: '2027-11-02', early: { start: '2027-10-15', end: '2027-10-30', place: 'Government Center', address: '12000 Example Pkwy', hours: '8 AM–4:30 PM' }, poll: { place: 'Example Elementary', address: '4400 Sample Rd', hours: '6 AM–7 PM' } };
let L = c.vtEmailLines_('2027-10-15', [E], {});
check('early voting’s first day', L.length === 1 && L[0].title === '🇺🇸 Early voting is open until Oct 30' && L[0].detail === 'Virginia General (Nov 2) · Government Center, 12000 Example Pkwy · 8 AM–4:30 PM', J(L));
L = c.vtEmailLines_('2027-11-01', [E], {});
check('the day before Election Day', L.length === 1 && L[0].title === '🇺🇸 Election Day is tomorrow' && /Your polling place: Example Elementary, 4400 Sample Rd · 6 AM–7 PM$/.test(L[0].detail), J(L));
check('other days: nothing', c.vtEmailLines_('2027-10-16', [E], {}).length === 0 && c.vtEmailLines_('2027-11-02', [E], {}).length === 0);
check('not published yet: says so', /The polling place isn’t published yet/.test(c.vtEmailLines_('2027-11-01', [Object.assign({}, E, { poll: null })], {})[0].detail));
check('after Voted: nothing', c.vtEmailLines_('2027-11-01', [E], { '9004': '2027-10-20' }).length === 0);

console.log('\nSlack');
check('8 AM on early voting’s first day', c.vtNudgeDue_('2027-10-15', 480, E, '', {}) === 'early' && c.vtNudgeDue_('2027-10-15', 479, E, '', {}) === null);
check('8 AM on Election Day, once', c.vtNudgeDue_('2027-11-02', 500, E, '', {}) === 'day' && c.vtNudgeDue_('2027-11-02', 600, E, '', { day: '2027-11-02' }) === null);
check('Remind me at 5 PM: then, once', c.vtNudgeDue_('2027-11-02', 1019, E, '', { day: 'x', remindAt: 1020 }) === null && c.vtNudgeDue_('2027-11-02', 1020, E, '', { day: 'x', remindAt: 1020 }) === 'later' && c.vtNudgeDue_('2027-11-02', 1100, E, '', { day: 'x', remindAt: 1020, later: 'x' }) === null);
check('voted early: no Election Day nudge', c.vtNudgeDue_('2027-11-02', 500, E, '2027-10-20', {}) === null);
const mDay = c.vtMessage_('day', E), mEarly = c.vtMessage_('early', E);
check('Election Day: ✓ Voted and Remind me at 5 PM', J(mDay.blocks[1].elements.map(b => b.action_id)) === J(['vote_done', 'vote_later']) && mDay.blocks[1].block_id === 'vote_row' && /Example Elementary/.test(mDay.text));
check('early voting: ✓ Voted only', J(mEarly.blocks[1].elements.map(b => b.action_id)) === J(['vote_done']) && /Early voting is open until Oct 30/.test(mEarly.text));
{
  const w = world();
  w.store.VT_DATA = J({ at: '2027-10-20', address: 'x', api: [E] });
  const r1 = w.c.vtTick_(new Date('2027-11-02T08:15:00Z')), r2 = w.c.vtTick_(new Date('2027-11-02T09:15:00Z'));
  check('the tick sends the Election Day nudge once, to voting', r1 === 'day' && r2 === '' && w.sent.length === 1 && w.sent[0].notif === 'voting' && w.sent[0].key === 'voting_9004_day');
  check('a tap: Remind me at 5 PM, then the 5 PM nudge', /5 PM/.test(w.c.vtTap_('later', '9004')) && w.c.vtTick_(new Date('2027-11-02T17:00:00Z')) === 'later' && w.sent.length === 2);
  check('a tap: Voted ends it', /Marked as voted/.test(w.c.vtTap_('done', '9004')) && JSON.parse(w.store.VT_VOTED)['9004'] && w.c.vtTick_(new Date('2027-11-02T18:00:00Z')) === '' && w.sent.length === 2);
  const off = world({ off: ['voting'] }); off.store.VT_DATA = w.store.VT_DATA;
  check('off in Feature flags: nothing', off.c.vtTick_(new Date('2027-11-02T08:15:00Z')) === '' && off.sent.length === 0);
}

console.log('\nJoint Chaos');
{
  const w = world();
  let r = w.c.vtSyncCalendar_([E], '2027-06-01');
  check('both events, in the voting color, the early one across the window', r.added === 2 && w.made.every(m => m.feature === 'voting') && w.made[0].t === '✦ 🇺🇸 🗳️ Early voting' && w.made[1].t === '✦ 🇺🇸 🗳️ Election Day' && w.made[0].e !== null, J(w.made.map(m => m.t)));
  check('with the place and hours', w.made[1].o.location === 'Example Elementary, 4400 Sample Rd' && /6 AM–7 PM/.test(w.made[1].o.description));
  r = w.c.vtSyncCalendar_([E], '2027-06-02');
  check('nothing changed: nothing redone', r.added === 0 && r.updated === 0 && w.made.length === 2);
  r = w.c.vtSyncCalendar_([Object.assign({}, E, { poll: { place: 'New Example School', address: '', hours: '6 AM–7 PM' } })], '2027-06-03');
  check('the place changed: that event redone, the old one deleted', r.updated === 1 && w.made.length === 3 && w.deleted.length === 1 && /New Example School/.test(w.made[2].o.location));
  const w2 = world();
  w2.c.vtSyncCalendar_([Object.assign({}, E, { ownDay: true, ownEarly: true })], '2027-06-01');
  check('your own events: none added', w2.made.length === 0);
  const w3 = world();
  w3.c.vtSyncCalendar_([Object.assign({}, E, { day: '2028-11-07', early: null })], '2027-06-01');
  check('more than a year out: not yet', w3.made.length === 0);
}

console.log('\nthe wiring');
check('the morning email gets the lines', /voting: \(function\(\) \{ try \{ return typeof vtEmailBox_ === 'function' \? vtEmailBox_\(todayStr\) : null;/.test(CODE) && /if \(d\.voting && d\.voting\.length\) d\.voting\.forEach/.test(ME) && /if \(d\.voting && d\.voting\.length\) d\.voting\.forEach\(function\(v\) \{ lines\.push\('', v\.title, '  ' \+ v\.detail\); \}\);/.test(ME) && /if \(d\.voting && d\.voting\.length\) d\.voting\.forEach\(function\(v\) \{\n\s+body \+=/.test(ME));
check('the 15-minute tick, before the reminders switch', /try \{ if \(typeof vtTick_ === 'function'\) vtTick_\(new Date\(\)\); \}[^\n]*\n\s*if \(String\(cfg\['reminders_enabled'\]/.test(NOTIFY));
check('the Slack taps', /actionId === 'vote_done' \|\| actionId === 'vote_later'\) \{[\s\S]{0,200}vtTap_\(actionId === 'vote_done' \? 'done' : 'later', value\)/.test(SLACK) && /function vtAfterTap_\(blocks, reply\)/.test(SLACK));
check('the nightly step', /S\('vtNightly_', 2, function\(\) \{ return vtNightly_\(\); \}\),/.test(NR));
check('the feature, with its step, notification and address', /k: 'voting', n: 'Voting reminders'[^\n]*\n\s*steps: \['vtNightly_'\], notif: \['voting'\], cfg: \[\{ c: 'voting_address'/.test(FEAT));
check('the notification', /\{ key: 'voting',\s+label: 'Voting Reminders'/.test(CODE));
check('the color, on the server and in Settings', /\{ k: 'voting', l: 'Voting', d: '9' \}/.test(NB) && /\['voting','Voting','9'\]/.test(APP));
check('the Tests page row', /\['voting', 'Voting \(Google elections\)', \['google_civic'\], 'conn'\]/.test(TP));
check('no real names or addresses in Voting.js', !/Eraky|L[a-z]{3}le R[a-z]{2}er|A[a-z]{4}dale|@[a-z0-9-]+\./i.test(VT));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
