// #286 Flight status: Airlabs first, aviationstack as backup, smarter polling. Pins:
//  - Airlabs' answer maps into the shared status (en-route → active, times, delay, gate, terminal,
//    source 'airlabs'); nothing for that flight, another day's flight, or "not found" is "none";
//    a refused key, a used-up month and other errors are problems;
//  - the order: Airlabs first; aviationstack when Airlabs has no key, is paused, used its month,
//    errors or has nothing; each keeps its own month count; a used month pauses Airlabs to the 1st;
//  - the poller runs while either service can answer, and waits only when neither can;
//  - the cadence: once 24–6 h out, every 3 h from 6 to 2 h, every 30 min in the last 2 h, every 3 h
//    after departure until it lands; a new band allows one look straight away;
//  - settings (both budgets), the Tests page row, the debug scan, the not-live stamp.
// Flight numbers, dates and answers are invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FLIGHT = read('FlightStatus.js'), FEAT = read('Features.js'), TP = read('TestsPage.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const pad = n => String(n).padStart(2, '0');
const T = s => new Date(s).getTime();

function world(o) {
  o = o || {};
  const C = { clock: T('2026-10-28T05:00:00'), props: Object.assign({}, o.props || {}), cfg: Object.assign({}, o.cfg || {}), store: {}, calls: [], health: [], logged: [] };
  const RealDate = Date;
  C.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(C.clock); } static now() { return C.clock; } };
  Object.assign(C, { JSON, Math, String, Object, Array, parseInt, isFinite, Number, encodeURIComponent,
    Logger: { log() {} }, TABS: { ITINERARY: 'Itinerary' }, Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => f === 'yyyy-MM' ? d.getFullYear() + '-' + pad(d.getMonth() + 1) : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in C.props ? C.props[k] : null), setProperty: (k, v) => { C.props[k] = String(v); } }) },
    getConfigValues: () => C.cfg, veraStoreGet_: k => C.store[k] || null, veraStoreSet_: (k, v) => { C.store[k] = v; },
    recordApiHealth_: (src, ok, err) => C.health.push([src, ok, err]), getApiHealth_: src => (C.healthState || {})[src] || { lastError: '' },
    veraLog_: (...a) => C.logged.push(a), recordHeartbeat_() {}, flushSystemLog_() {}, runLogStart_() {}, checkinTick_() {}, lhMorningCheck_() {}, featureOn_: () => true,
    UrlFetchApp: { fetch: url => {
      const al = /airlabs\.co/.test(url), num = /flight_iata=([A-Z0-9]+)/.exec(url)[1];
      C.calls.push((al ? 'airlabs:' : 'aviationstack:') + num);
      const a = al ? C.airlabs : C.aviationstack;
      if (!a) return { getResponseCode: () => 200, getContentText: () => J(al ? { response: null } : { data: [] }) };
      return { getResponseCode: () => a.code || 200, getContentText: () => J(a.body) };
    } } });
  vm.createContext(C);
  vm.runInContext(FLIGHT, C);
  C.checkStaleFlightStatus_ = () => {};
  C.getAviationStackKey_ = () => 'invented-av-key';
  return C;
}
const AL_GOOD = { response: { flight_iata: 'UA1369', status: 'en-route', dep_time: '2026-10-28 07:30', dep_estimated: '2026-10-28 07:55', dep_actual: '2026-10-28 07:58',
  arr_time: '2026-10-28 09:10', arr_estimated: '2026-10-28 09:30', dep_gate: 'B7', dep_terminal: '1', dep_delayed: 25 } };
const AV_GOOD = { data: [{ flight_status: 'scheduled', departure: { scheduled: '2026-10-28T07:30:00', gate: 'C3', terminal: '2', delay: 0 }, arrival: { scheduled: '2026-10-28T09:10:00' } }] };

console.log('\nAirlabs’ answer');
{
  const C = world();
  const p = C.alParse_(200, J(AL_GOOD), '2026-10-28');
  check('mapped into the shared status, from Airlabs', p.status === 'active' && p.dep_scheduled === '07:30' && p.dep_estimated === '07:55' && p.dep_actual === '07:58' && p.arr_scheduled === '09:10' && p.arr_estimated === '09:30'
    && p.delay_min === 25 && p.gate === 'B7' && p.terminal === '1' && p.source === 'airlabs', J(p));
  check('nothing for the flight: none', C.alParse_(200, J({ response: null }), '2026-10-28').none === true && C.alParse_(200, J({ error: { code: 'not_found', message: 'Flight not found' } }), '2026-10-28').none === true);
  check('another day’s flight (the next one): none', C.alParse_(200, J(AL_GOOD), '2026-10-29').none === true);
  check('a refused key, a used month, anything else: problems', C.alParse_(401, '{}').problem === 'key' && C.alParse_(200, J({ error: { code: 'wrong_api_key' } })).problem === 'key'
    && C.alParse_(200, J({ error: { code: 'month_limit_exceeded', message: 'Monthly limit' } })).problem === 'quota' && C.alParse_(429, '{}').problem === 'quota' && C.alParse_(500, 'oops').problem === 'other');
}

console.log('\nthe order: Airlabs first, aviationstack as backup');
{
  let C = world({ props: { AIRLABS_KEY: 'k' } }); C.airlabs = { body: AL_GOOD }; C.aviationstack = { body: AV_GOOD };
  let r = C.fetchFlightStatus_('UA1369', '2026-10-28');
  check('Airlabs answers: its status, aviationstack not asked', r && r.source === 'airlabs' && r.gate === 'B7' && J(C.calls) === J(['airlabs:UA1369']), J(C.calls));
  check('…counted against Airlabs’ month only', C.props.AIRLABS_USED === '2026-10:1' && !C.props.AVIATIONSTACK_USED);
  const cases = [
    ['no Airlabs key', { props: {} }, null],
    ['Airlabs paused', { props: { AIRLABS_KEY: 'k', AIRLABS_BACKOFF_UNTIL: String(T('2026-11-01T00:00:00')) } }, null],
    ['Airlabs’ month used', { props: { AIRLABS_KEY: 'k', AIRLABS_USED: '2026-10:1000' } }, null],
    ['Airlabs errors', { props: { AIRLABS_KEY: 'k' } }, { code: 500, body: 'oops' }],
    ['Airlabs has nothing', { props: { AIRLABS_KEY: 'k' } }, { body: { response: null } }]];
  cases.forEach(([name, o, al]) => {
    const W = world(o); W.airlabs = al; W.aviationstack = { body: AV_GOOD };
    const x = W.fetchFlightStatus_('UA1369', '2026-10-28');
    check(name + ': aviationstack answers', x && x.source === 'aviationstack' && x.gate === 'C3' && W.calls[W.calls.length - 1] === 'aviationstack:UA1369' && (W.props.AVIATIONSTACK_USED || '') === '2026-10:1', J([W.calls, x && x.source]));
  });
  C = world({ props: { AIRLABS_KEY: 'k', AIRLABS_USED: '2026-10:500' }, cfg: { flight_status_airlabs_budget: '500' } }); C.aviationstack = { body: AV_GOOD };
  r = C.fetchFlightStatus_('UA1369', '2026-10-28');
  check('Airlabs’ budget comes from the setting', r && r.source === 'aviationstack' && C.calls.length === 1, J(C.calls));
  C = world({ props: { AIRLABS_KEY: 'k' } }); C.airlabs = { body: { error: { code: 'month_limit_exceeded', message: 'limit' } } }; C.aviationstack = { body: AV_GOOD };
  r = C.fetchFlightStatus_('UA1369', '2026-10-28');
  check('Airlabs says its month is used: paused until the 1st, aviationstack answers meanwhile', r && r.source === 'aviationstack' && Number(C.props.AIRLABS_BACKOFF_UNTIL) === new Date(2026, 10, 1).getTime()
    && C.health.some(h => h[0] === 'airlabs' && h[1] === false && /using aviationstack meanwhile/.test(h[2])), J(C.props));
  check('…and the next lookup skips Airlabs', (C.calls = [], C.fetchFlightStatus_('UA1369', '2026-10-28'), J(C.calls) === J(['aviationstack:UA1369'])), J(C.calls));
  C = world({ props: { AIRLABS_KEY: 'k', AVIATIONSTACK_BACKOFF_UNTIL: String(T('2026-10-29T00:00:00')) } }); C.airlabs = { code: 500, body: 'x' };
  check('both out: nothing', C.fetchFlightStatus_('UA1369', '2026-10-28') === null && J(C.calls) === J(['airlabs:UA1369']));
}

console.log('\nthe poller runs while either can answer');
{
  const flight = { src: 'calendar', calId: 'CAL-x', num: 'UA1369', date: '2026-10-28', time: '07:30', dep: T('2026-10-28T07:30:00'), tripKey: 't' };
  let C = world({ props: { AIRLABS_KEY: 'k', AVIATIONSTACK_USED: '2026-10:100' } }); C.airlabs = { body: AL_GOOD };
  C.refreshFlightDays_ = () => ({ at: C.clock, flights: [flight] });
  let r = C.checkFlightStatuses_(false);
  check('aviationstack’s month used, Airlabs available: still looked up (Airlabs)', r.polled === 1 && J(C.calls) === J(['airlabs:UA1369']) && JSON.parse(C.store.FLIGHT_STATUS_CACHE)['CAL-x'].status.source === 'airlabs', J([r, C.calls]));
  C = world({ props: { AVIATIONSTACK_BACKOFF_UNTIL: String(T('2026-10-28T09:00:00')) } });
  C.refreshFlightDays_ = () => ({ at: C.clock, flights: [flight] });
  r = C.checkFlightStatuses_(false);
  check('no Airlabs key and aviationstack backing off: nothing asked, and it says until when', r.polled === 0 && r.paused === T('2026-10-28T09:00:00') && C.calls.length === 0, J(r));
  C = world({ props: { AIRLABS_KEY: 'k', AIRLABS_USED: '2026-10:1000', AVIATIONSTACK_USED: '2026-10:100' } });
  C.refreshFlightDays_ = () => ({ at: C.clock, flights: [flight] });
  r = C.checkFlightStatuses_(false);
  check('both months used: nothing asked, and it says why', r.polled === 0 && r.budget === 100 && r.used === 100 && C.calls.length === 0, J(r));
}

console.log('\nthe cadence');
{
  const C = world();
  check('24–6 h: once; 6–2 h: every 3 h; last 2 h: every 30 min; in the air: every 3 h', [1440, 361, 360, 121, 120, 0, -1, -600].map(m => C.flightPollIntervalMin_(m)).join() === '1440,1440,180,180,30,30,180,180');
  check('the bands', [1440, 361, 360, 121, 120, 0, -1].map(m => C.flightPhase_(m)).join() === '0,0,1,1,2,2,3');
  const dep = T('2026-10-28T07:30:00'), at = s => T('2026-10-28T' + s + ':00'), soon = (now, last, gap) => C.flightTooSoon_((dep - at(now)) / 60000, last ? at(last) : 0, dep, at(now), gap || 15);
  check('never tried: not too soon', !soon('05:00', ''));
  check('a new band allows a look straight away (the day-before look, then 6 h out)', !C.flightTooSoon_(360, T('2026-10-27T12:00:00'), dep, at('01:30'), 15));
  check('…but not within the gap', C.flightTooSoon_(360, at('01:25'), dep, at('01:30'), 15) === true);
  check('entering the last 2 hours: looked at 21 minutes after the last try, not made to wait 30', !C.flightTooSoon_(119, at('05:10'), dep, at('05:31'), 15) && C.flightTooSoon_(110, at('05:31'), dep, at('05:40'), 15));
  check('inside a band: its spacing', soon('03:00', '01:30') && !soon('04:31', '01:30') && soon('05:45', '05:31') && !soon('06:01', '05:31'));
  check('the Config gap stretches it', soon('06:01', '05:31', 60) && !soon('06:31', '05:31', 60));
  check('due from 24 h before until 18 h after departure', C.flightDueForCheck_(1440, false) && !C.flightDueForCheck_(1441, false) && C.flightDueForCheck_(-1080, false) && !C.flightDueForCheck_(-1081, false));
  check('a landed or cancelled flight stops being asked', /if \(!forceRefresh && \(prev\.status === 'landed' \|\| prev\.status === 'cancelled'\)\) \{ skipped\+\+; return; \}/.test(FLIGHT));
  check('both loops use the band-aware spacing', (FLIGHT.match(/if \(!forceRefresh && flightTooSoon_\(mins, lastTry, f\.dep, now, gap\)\) \{ skipped\+\+; return; \}/g) || []).length === 2);
}

console.log('\nsettings, the Tests page, the debug scan, the not-live stamp');
{
  const S = { Logger: { log() {} }, JSON, Math, Date, String, Object, Array, parseInt, Utilities: { formatDate: () => '2026-10' }, Session: { getScriptTimeZone: () => 'UTC' },
    asUsed_: () => 3, asBudget_: () => 100, alUsed_: () => 214, alBudget_: () => 1000 };
  vm.createContext(S); vm.runInContext(FEAT, S);
  const f = vm.runInContext('featureByKey_("flight_status")', S);
  check('Flight status: an Airlabs budget (1,000) and aviationstack marked backup', f.cfg.some(x => x.c === 'flight_status_airlabs_budget' && x.def === '1000' && x.type === 'num') && f.cfg.some(x => x.c === 'flight_status_monthly_budget' && /backup/.test(x.l)));
  check('…its count line names both', vm.runInContext('featureUsage_(featureByKey_("flight_status"), {})', S) === 'Lookups this month: Airlabs 214 of 1000 · aviationstack 3 of 100');
  check('the Tests page shows both services', /\['flights', 'Flight status', \['airlabs', 'aviationstack'\], 'conn'\]/.test(TP));
  check('the debug scan reports the Airlabs key', /Airlabs Key \(first choice\)/.test(FLIGHT) && /MISSING — add AIRLABS_KEY in Settings › API keys/.test(FLIGHT));
  const C = world(); C.healthState = { airlabs: { lastError: 'the Airlabs key was refused' }, aviationstack: { lastError: 'monthly quota' } };
  check('a status that stopped refreshing says Airlabs’ reason first', C.stampFlightFetchFailure_({ status: 'scheduled' }).fetchError === 'the Airlabs key was refused');
  check('no key in the code', !/airlabs\.co[^\n]*api_key=[a-z0-9-]{12,}/i.test(FLIGHT));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
