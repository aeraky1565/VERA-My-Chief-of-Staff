// #280: what a trip is for, and asking when VERA doesn't know (TripDetails.js). Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const TD = read('TripDetails.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), FT = read('FlagsTasks.js'), APP = read('docs/app.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

function ctx(o) {
  o = o || {};
  const notes = {}, meta = Object.assign({}, o.meta || {}), writes = [], resolved = [], upserts = [];
  const flagRows = o.flagRows || [];
  const c = {
    String, Number, JSON, Math, Date, Array, Object, RegExp,
    Logger: { log: () => {} }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: () => o.today || '2026-12-14' },
    TABS: { FLAGS: 'Flags', ITINERARY: 'Itinerary' }, ITINERARY_HEADERS: new Array(11).fill('x'),
    veraNoteGet_: k => notes[k] || '', veraNoteSet_: (k, v) => { notes[k] = v; }, veraLocked_: fn => fn(),
    tripIdForKey_: k => (o.ids || {})[k] || '',
    tripRowIs_: (cell, id, key) => String(cell) === key,
    webGetTripMeta_: e => Object.assign({ context: '', notes: '', characteristics: '', traveler: '' }, meta[e.parameter.tripKey] || {}),
    webSetTripMeta_: e => { writes.push(['context', e.parameter.tripKey, e.parameter.context]); meta[e.parameter.tripKey] = Object.assign({}, meta[e.parameter.tripKey], { context: e.parameter.context }); },
    setTripBriefing_: (k, t) => { writes.push(['notes', k, t]); meta[k] = Object.assign({}, meta[k], { notes: t }); },
    getUpcomingTravel_: () => o.trips || [], readPTOConfig_: () => ({}),
    resolveFlagsWithPrefix_: (s, k) => { resolved.push(k); return 1; },
    upsertKeyedFlags_: (s, prefix, src, wanted) => { upserts.push({ prefix, src, wanted }); },
    getSpreadsheet: () => ({ getSheetByName: n => n === 'Flags'
      ? { getLastRow: () => flagRows.length + 1, getRange: () => ({ getValues: () => flagRows }) }
      : (n === 'Itinerary' && o.itin ? { getLastRow: () => o.itin.length + 1, getRange: () => ({ getValues: () => o.itin }) } : null) }),
  };
  vm.createContext(c); vm.runInContext(TD, c);
  c.__ = { notes, meta, writes, resolved, upserts };
  return c;
}
const run = (c, s, vars) => { Object.assign(c, vars || {}); return vm.runInContext(s, c); };

console.log('Pure pieces');
{
  const c = ctx();
  const R = t => ['I', 'k', t, 'x', '2026-12-14'];
  check('pace: nothing but the stay and travel is open', c.tdPace_([R('arranged_stay'), R('flight')]) === 'open' && c.tdPace_([]) === 'open');
  check('…a couple of plans is some, four or more is full', c.tdPace_([R('dining'), R('city_tour')]) === 'some' && c.tdPace_([R('dining'), R('city_tour'), R('beach'), R('spa')]) === 'full');
  check('questions: blank Context asks the kind, blank Notes asks what it’s for', J(c.tdQuestions_({ context: '', notes: '' }, {}).map(x => x.id)) === J(['kind', 'notes']));
  check('…a filled trip asks nothing', c.tdQuestions_({ context: 'Family Trip', notes: 'Invented reason' }, {}).length === 0);
  check('…an answered or Not needed question isn’t asked again', c.tdQuestions_({ context: '', notes: '' }, { answered: ['kind'], skip: ['notes'] }).length === 0);
  check('…another feature’s question is asked, once', J(c.tdQuestions_({ context: 'X', notes: 'Y' }, { extra: [{ id: 'baby', q: 'Whose baby?' }] })) === J([{ id: 'baby', q: 'Whose baby?' }])
    && c.tdQuestions_({ context: 'X', notes: 'Y' }, { extra: [{ id: 'baby', q: 'Whose baby?' }], answered: ['baby'] }).length === 0);
  const trips = [{ label: 'On it', startDate: '2026-12-10', endDate: '2026-12-20' }, { label: 'Soon', startDate: '2027-01-10', endDate: '2027-01-12' },
                 { label: 'Far', startDate: '2027-02-20', endDate: '2027-02-22' }, { label: 'Family cal', startDate: '2026-12-20', endDate: '2026-12-22', isExtendedFamily: true },
                 { label: 'Over', startDate: '2026-11-01', endDate: '2026-11-05' }];
  check('trips checked: the one you’re on and those within 30 days; not further, not over, not the family calendar', J(c.tdTripsToCheck_(trips, '2026-12-14').map(t => t.label)) === J(['On it', 'Soon']));
  check('answers are added on the end, dated; nothing replaced', c.tdAppendNotes_('Invented visit', ['their first, due around Christmas', 'dinner Dec 24'], 'Dec 14') === 'Invented visit · Dec 14: their first, due around Christmas · Dec 14: dinner Dec 24');
  check('…to empty notes, no leading dot', c.tdAppendNotes_('', ['A reason'], 'Dec 14') === 'Dec 14: A reason');
  check('…the same answer twice isn’t added twice', c.tdAppendNotes_('X · Dec 14: A reason', ['A reason'], 'Dec 15') === 'X · Dec 14: A reason');
  check('an answer is made safe: one line, no formula start, at most 400 characters', c.tdText_('=HYPERLINK("x")\nmore') === 'HYPERLINK("x") more' && c.tdText_('a'.repeat(500)).length === 400);
  const f = c.tdFlagFor_({ label: 'Vacation: Invented Boston', startDate: '2027-01-12', endDate: '2027-01-14' }, [{ id: 'kind', q: 'What kind of trip is it?' }, { id: 'notes', q: 'What’s it for?' }]);
  check('the flag: trip, dates and the question; Medium', f.flag === 'Invented Boston (Jan 12 – Jan 14): what’s this trip for?' && f.urgency === 'Medium' && /What kind of trip is it\? · What’s it for\?/.test(f.reason), J(f));
  const g = c.tdFlagFor_({ label: 'Invented Chicago', startDate: '2026-12-13', endDate: '2027-01-02' }, [{ id: 'baby', q: 'Whose baby, and when is it due?' }]);
  check('…another feature’s question: "1 thing VERA doesn’t know"', g.flag === 'Invented Chicago (Dec 13 – Jan 2): 1 thing VERA doesn’t know' && /^Whose baby, and when is it due\? /.test(g.reason), J(g));
}

console.log('\nThe nightly check');
{
  const trips = [{ label: 'Invented Boston', startDate: '2027-01-02', endDate: '2027-01-04' }, { label: 'Invented Chicago', startDate: '2026-12-13', endDate: '2027-01-02' },
                 { label: 'Her trip', startDate: '2026-12-20', endDate: '2026-12-22' }];
  const c = ctx({ trips, ids: { '2027-01-02|Invented Boston': 'TRIP-B', '2026-12-13|Invented Chicago': 'TRIP-C' },
                  meta: { '2026-12-13|Invented Chicago': { context: 'Working Trip', notes: 'Invented visit' }, '2026-12-20|Her trip': { traveler: 'Victoria' } } });
  const r = run(c, 'checkTripDetails_()');
  const w = c.__.upserts[0];
  check('one flag, for the trip with nothing filled in, keyed by its Trip ID', r.flags === 1 && J(Object.keys(w.wanted)) === J(['TRIPINFO|TRIP-B']) && w.prefix === 'TRIPINFO|' && w.src === 'Travel', J(w));
  check('…a filled trip and Victoria’s own trip get none', !w.wanted['TRIPINFO|TRIP-C'] && !Object.keys(w.wanted).some(k => /Her/.test(k)));
  check('the questions are kept for the card', J(run(c, 'tdFlagInfo_("TRIPINFO|TRIP-B")')) === J({ label: 'Invented Boston', qs: [{ id: 'notes', q: 'What’s it for? Who you’re seeing, and anything already planned.' }], kinds: c.TD_KINDS_ }));
  check('another feature adds a question to a trip; asked once', run(c, 'tdAskTrip_("2026-12-13|Invented Chicago", [{ id: "baby", q: "Whose baby, and when is it due?" }])') === 1
    && run(c, 'tdAskTrip_("2026-12-13|Invented Chicago", [{ id: "baby", q: "Whose baby, and when is it due?" }])') === 0);
  run(c, 'checkTripDetails_()');
  check('…and the next night it has its flag', !!c.__.upserts[1].wanted['TRIPINFO|TRIP-C'] && /1 thing VERA doesn’t know/.test(c.__.upserts[1].wanted['TRIPINFO|TRIP-C'].flag));
  // You resolved Boston's flag by hand: its questions count as Not needed.
  const c2 = ctx({ trips, ids: { '2027-01-02|Invented Boston': 'TRIP-B' }, flagRows: [['Yes', 'TRIPINFO|TRIP-B']] });
  c2.__.notes['TD|TRIP-B'] = J({ tripKey: '2027-01-02|Invented Boston', ask: [{ id: 'kind', q: 'k' }, { id: 'notes', q: 'n' }] });
  run(c2, 'checkTripDetails_()');
  check('a flag you resolved by hand isn’t raised again', !c2.__.upserts[0].wanted['TRIPINFO|TRIP-B'] && J(JSON.parse(c2.__.notes['TD|TRIP-B']).skip) === J(['kind', 'notes']));
  check('it runs nightly', /S\('checkTripDetails_', 1, function\(\) \{ checkTripDetails_\(\); \}\)/.test(NR));
  check('it’s an automatic flag that says how it clears', /\{ prefix: 'TRIPINFO\|',\s+clears: 'Clears once you answer or mark it Not needed\.' \}/.test(FT));
}

console.log('\nSaving on the card: added, never replaced');
{
  const K = '2026-12-13|Invented Chicago';
  const c = ctx({ ids: { [K]: 'TRIP-C' }, meta: { [K]: { context: '', notes: 'Invented visit with family' } } });
  c.__.notes['TD|TRIP-C'] = J({ tripKey: K, label: 'Invented Chicago', ask: [{ id: 'kind', q: 'k' }, { id: 'baby', q: 'Whose baby?' }], extra: [{ id: 'baby', q: 'Whose baby?' }] });
  const bad = run(c, 'webTripDetailsSave_({ id: "TRIPINFO|TRIP-C", kind: "Space Trip" })');
  check('a kind that isn’t on the list is refused', bad.ok === false && /kinds of trip/.test(bad.error));
  check('nothing typed is refused, with what to do', /Not needed/.test(run(c, 'webTripDetailsSave_({ id: "TRIPINFO|TRIP-C", answers: "{}" })').error));
  check('another flag’s key is refused', run(c, 'webTripDetailsSave_({ id: "ai_other" })').ok === false);
  const r = run(c, 'webTripDetailsSave_({ id: "TRIPINFO|TRIP-C", kind: "Family Trip", answers: JSON.stringify({ baby: "Invented: their first, due around Christmas", nope: "ignored" }) })');
  check('the kind fills Context', c.__.writes.some(w => w[0] === 'context' && w[2] === 'Family Trip') && r.context === 'Family Trip', J(c.__.writes));
  check('the answer goes on the end of the notes, dated; what you wrote stays', r.notes === 'Invented visit with family · Dec 14: Invented: their first, due around Christmas', r.notes);
  check('…only answers to its own questions', !/ignored/.test(r.notes));
  check('nothing left: the flag resolves', r.left === 0 && J(c.__.resolved) === J(['TRIPINFO|TRIP-C']));
  check('…and those questions aren’t asked again', run(c, 'tdQuestions_({ context: "", notes: "" }, JSON.parse(veraNoteGet_("TD|TRIP-C")))').every(x => x.id === 'notes'));
  const c2 = ctx({ meta: { k2: {} } });
  c2.__.notes['TD|B'] = J({ tripKey: 'k2', ask: [{ id: 'kind', q: 'k' }, { id: 'notes', q: 'n' }] });
  const s = run(c2, 'webTripDetailsSave_({ id: "TRIPINFO|B", skip: "1" })');
  check('Not needed: nothing written, the flag resolves, not asked again', s.ok && s.left === 0 && c2.__.writes.length === 0 && J(c2.__.resolved) === J(['TRIPINFO|B']) && J(JSON.parse(c2.__.notes['TD|B']).skip) === J(['kind', 'notes']));
  check('the route is wired', /case 'trip_details_save': return jsonOut_\(webTripDetailsSave_\(e\.parameter\)\);/.test(WEB));
  check('the Flags list carries the questions', /if \(f\.key\.indexOf\('TRIPINFO\|'\) === 0 && !f\.resolved\) \{ var ti = tdFlagInfo_\(f\.key\); if \(ti\) f\.tripInfo = ti; \}/.test(WEB));
}

console.log('\nThe reader');
{
  const K = '2026-12-13|Invented Chicago';
  const c = ctx({ meta: { [K]: { context: 'Working Trip', notes: 'Invented visit', characteristics: 'city' } },
                  itin: [['I1', K, 'arranged_stay', 'Stay', '2026-12-13'], ['I2', 'other', 'dining', 'x', '2026-12-14']] });
  check('tripDetails_: context, notes, characteristics and pace from the itinerary', J(run(c, 'tripDetails_(K)', { K })) === J({ context: 'Working Trip', notes: 'Invented visit', characteristics: 'city', pace: 'open', traveler: '' }));
}

console.log('\nThe card');
{
  check('a trip details flag is answered on the card: kinds, one box per question, Save and Not needed', /var trip=!isDone&&flag\.tripInfo\|\|null;/.test(APP) && /className:"trip-kind"/.test(APP) && /className:"trip-answer"/.test(APP)
    && /onAction\('trip_details_save',flag\.key,null,null,null,\{kind:tKind,answers:JSON\.stringify\(tAns\)\}\)/.test(APP) && /\{skip:'1'\}/.test(APP));
  check('…Save waits for an answer', /disabled:busy\|\|!tFilled,onClick:tSave/.test(APP));
  check('the action passes its extra fields', /const params=Object\.assign\(\{id\},extra\|\|\{\}\);/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
