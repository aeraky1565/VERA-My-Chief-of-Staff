// #287 Pickups (Pickups.js): a flight someone lands on and one of you drives to meet. Typed in
// Travel › Pickups (or Chat), or found: Victoria's last flight home on a trip she takes alone.
// Out by = landing + 20 min (45 with customs); leave home = out by − the drive at that hour.
// The day before: a lookup every 6 h; on the day: every 30 min until it lands. Joint Chaos gets
// "✦ ✈️ Pickup: <who>, <flight>" (all day until times are known, then timed, moved on changes).
// The driver hears on the day: tracking, a 15+ min move, cancelled, landed. Victoria with no Slack
// id gets an email. Ahmed's own flights are never pickups. Invented flights, names and times.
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
const iso = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d, '', 'yyyy-MM-dd'); };
const TODAY = iso(0), TOMORROW = iso(1);

function fakeCal() {
  const evs = [];
  const cal = { evs, getName: () => 'Joint Chaos', getEventById: id => evs.find(e => e.id === id && !e.deleted) || null };
  return cal;
}
function fakeEv(cal, o) {
  const e = { id: 'EV' + (cal.evs.length + 1), title: o.title, desc: o.description, allDay: !!o.day, start: o.start || o.day, end: o.end || null, deleted: false, moves: 0,
    getId: () => e.id, getTitle: () => e.title, setTitle: t => { e.title = t; }, setDescription: d => { e.desc = d; },
    setTime: (s, en) => { e.start = s; e.end = en; e.allDay = false; e.moves++; }, setAllDayDate: d => { e.start = d; e.allDay = true; }, deleteEvent: () => { e.deleted = true; } };
  cal.evs.push(e);
  return e;
}
function ctx(o) {
  o = o || {};
  const store = {}, cal = o.noCal ? null : fakeCal(), sent = [], mails = [], looked = [], drives = [];
  const c = { String, Number, Math, Object, Date, JSON, Array, RegExp, isNaN, parseInt, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: fmt },
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    veraSharedCal_: () => cal,
    veraTitle_: t => '✦ ' + String(t).replace(/^✦\s*/, ''), veraDesc_: d => String(d) + '\n\nAdded by VERA.',
    veraCreateEvent_: (feature, x) => { const ev = fakeEv(x.cal, Object.assign({}, x, { title: '✦ ' + x.title })); ev.feature = feature; return { event: ev, id: ev.id, calendarName: 'Joint Chaos' }; },
    getSlackAhmedUserId_: () => 'U_AHMED', veraSetting_: k => (o.vicSlack || 'PASTE_VICTORIA_USER_ID'),
    sendSlackMessage_: (to, text) => { sent.push({ to, text }); return { ok: true }; },
    getConfigValues: () => ({ victoria_email: 'victoria@example.test', home_airports: 'IAD, DCA' }),
    sendVeraEmail_: (to, subj, body, opts, kind) => { mails.push({ to, subj, body, kind }); return true; },
    TABS: { TRIP_META: 'TripMeta' },
    getSpreadsheet: () => ({ getSheetByName: n => n === 'TripMeta' ? { getLastRow: () => (o.meta || []).length + 1, getDataRange: () => ({ getValues: () => [['Trip Key', 'Context', 'Notes', 'Updated Date', 'Traveler']].concat(o.meta || []) }) } : null }),
    FLIGHT_DAYS_MAX_AGE_MS_: 1, refreshFlightDays_: () => ({ flights: o.flights || [] }), getUpcomingTripsForLegs_: () => o.trips || [],
    fetchFlightStatus_: (num, date) => { looked.push(num + '@' + date); const s = o.status && o.status[num]; return s ? Object.assign({}, typeof s === 'function' ? s() : s) : null; },
    webAirportDrive_: p => { drives.push(p); return o.drive == null ? { ok: false } : { ok: true, total: o.drive }; },
    veraLog_: () => {},
  };
  c.__store = store; c.__cal = cal; c.__sent = sent; c.__mails = mails; c.__looked = looked; c.__drives = drives;
  vm.createContext(c);
  vm.runInContext(read('Pickups.js'), c);
  return c;
}
const list = c => JSON.parse(c.__store.PICKUPS || '[]');
const age = (c, ms) => { const l = list(c); l.forEach(p => { p.checkedAt = (p.checkedAt || 0) - ms; }); c.__store.PICKUPS = J(l); };

console.log('\nthe pure parts');
{
  const c = ctx();
  check('flight numbers are tidied, junk refused', c.pkFlight_('ua 2332') === 'UA2332' && c.pkFlight_('B6 17') === 'B617' && c.pkFlight_('2332') === '' && c.pkFlight_('Mom') === '', J([c.pkFlight_('ua 2332'), c.pkFlight_('B6 17')]));
  check('landing: actual, else estimated, else scheduled', c.pkLands_({ arr_scheduled: '21:00', arr_estimated: '21:20', arr_actual: '21:12' }) === '21:12' && c.pkLands_({ arr_scheduled: '21:00', arr_estimated: '21:20' }) === '21:20' && c.pkLands_({ arr_scheduled: '21:00' }) === '21:00');
  const t = c.pkTimes_({ arr_scheduled: '21:40' }, false, 35);
  check('out by = landing + 20 min; leave = out by − the drive', t.outBy === '22:00' && t.leave === '21:25', J(t));
  const ti = c.pkTimes_({ arr_scheduled: '21:40' }, true, 35);
  check('international: 45 min for customs and bags', ti.outBy === '22:25' && ti.leave === '21:50', J(ti));
  check('no drive time: no leave time (not a guess)', c.pkTimes_({ arr_scheduled: '21:40' }, false, null).leave === '');
  check('after midnight wraps', c.pkAdd_('23:50', 20) === '00:10' && c.pkAdd_('00:10', -35) === '23:35');
  check('12-hour clock', c.pkClock_('21:05') === '9:05 PM' && c.pkClock_('00:10') === '12:10 AM' && c.pkClock_('12:30') === '12:30 PM');
  check('only Victoria’s trips are pickups', c.pkIsPickupTrip_('Victoria') && !c.pkIsPickupTrip_('Ahmed') && !c.pkIsPickupTrip_('') && !c.pkIsPickupTrip_('Both'));
  const now = 1e12;
  check('today: every 30 minutes', c.pkDue_({ date: TODAY, checkedAt: now - 31 * 60000 }, TODAY, TOMORROW, now) && !c.pkDue_({ date: TODAY, checkedAt: now - 10 * 60000 }, TODAY, TOMORROW, now));
  check('tomorrow: every 6 hours', c.pkDue_({ date: TOMORROW, checkedAt: now - 7 * 3600000 }, TODAY, TOMORROW, now) && !c.pkDue_({ date: TOMORROW, checkedAt: now - 2 * 3600000 }, TODAY, TOMORROW, now));
  check('later days, landed or stopped: not looked up', !c.pkDue_({ date: iso(3) }, TODAY, TOMORROW, now) && !c.pkDue_({ date: TODAY, done: true }, TODAY, TOMORROW, now) && !c.pkDue_({ date: TODAY, stopped: true }, TODAY, TOMORROW, now));
}

console.log('\nwhat the driver hears');
{
  const c = ctx(), p = { flight: 'UA2332', who: 'Mom' };
  const cur = (status, lands, outBy, leave, extra) => ({ status: Object.assign({ status }, extra || {}), lands, outBy, leave });
  const first = c.pkNews_(p, {}, cur('scheduled', '21:40', '22:00', '21:25'), true);
  check('first lookup on the day: tracking, lands, out, leave home', first === 'Tracking Mom’s UA2332: lands 9:40 PM, out about 10:00 PM. Leave home by 9:25 PM.', first);
  check('nothing the day before', c.pkNews_(p, {}, cur('scheduled', '21:40', '22:00', '21:25'), false) === '');
  check('a move under 15 min: quiet', c.pkNews_(p, { said: 'tracking', lands: '21:40' }, cur('active', '21:50', '22:10', '21:35'), true) === '');
  const late = c.pkNews_(p, { said: 'tracking', lands: '21:40' }, cur('active', '22:15', '22:35', '22:00'), true);
  check('a move of 15+ min: later, new times, Joint Chaos updated', /^Mom’s UA2332 is 35 min later: lands 10:15 PM, out about 10:35 PM\. Leave home by 10:00 PM\. Joint Chaos updated\.$/.test(late), late);
  check('earlier works too', /is 20 min earlier/.test(c.pkNews_(p, { said: 'tracking', lands: '21:40' }, cur('active', '21:20', '21:40', '21:05'), true)));
  const can = c.pkNews_(p, { said: 'tracking', lands: '21:40' }, cur('cancelled', '', '', ''), true);
  check('cancelled: said once', /^Mom’s UA2332 was cancelled/.test(can) && c.pkNews_(p, { said: 'cancelled' }, cur('cancelled', '', '', ''), true) === '', can);
  const land = c.pkNews_(p, { said: 'tracking', lands: '21:40' }, cur('landed', '21:31', '21:51', '', { arr_gate: 'C14', arr_baggage: '5' }), true);
  check('landed: gate, belt, stopped watching', land === 'Mom’s UA2332 landed at 9:31 PM. Gate C14, bags on belt 5. Stopped watching it.', land);
  check('Victoria’s flight reads as hers', /^Tracking Victoria’s UA9/.test(c.pkNews_({ flight: 'UA9', who: 'Victoria' }, {}, cur('scheduled', '21:40', '22:00', ''), true)));
}

console.log('\nadding one (Travel › Pickups or Chat)');
{
  const c = ctx();
  const r = c.webPickupAdd_({ flight: 'ua 2332', date: TOMORROW, who: 'Mom', driver: 'Victoria', intl: 'true' });
  const l = list(c);
  check('saved, tidied, with who drives and customs', r.ok && l.length === 1 && l[0].flight === 'UA2332' && l[0].who === 'Mom' && l[0].driver === 'Victoria' && l[0].intl === true && l[0].source === 'typed', J(l[0]));
  check('the message says what happened, and where it went', /^Watching UA2332 for Mom on .* · Victoria drives\. Added “✦ ✈️ Pickup: Mom, UA2332” to Joint Chaos\.$/.test(r.message), r.message);
  const ev = c.__cal.evs[0];
  check('Joint Chaos: an all-day “✦ ✈️ Pickup: Mom, UA2332” until times are known, in the trips color', ev && ev.allDay && ev.title === '✦ ✈️ Pickup: Mom, UA2332' && ev.feature === 'trips' && /Victoria drives\.\nTimes come the day before\./.test(ev.desc) && l[0].eventId === ev.id, ev && J({ t: ev.title, d: ev.desc }));
  check('driver defaults to Ahmed', c.webPickupAdd_({ flight: 'B617', date: TOMORROW, who: 'Sam' }).pickup.driver === 'Ahmed');
  check('the same flight twice is refused', c.webPickupAdd_({ flight: 'UA2332', date: TOMORROW, who: 'Mom' }).ok === false);
  check('not a flight number: refused, with an example', /UA2332/.test(c.webPickupAdd_({ flight: 'Mom', date: TOMORROW, who: 'Mom' }).error));
  check('no date, a past date, or no one: refused', !c.webPickupAdd_({ flight: 'AA1', who: 'X' }).ok && !c.webPickupAdd_({ flight: 'AA1', date: iso(-1), who: 'X' }).ok && !c.webPickupAdd_({ flight: 'AA1', date: TOMORROW }).ok);
  check('a name starting with = is refused', !c.webPickupAdd_({ flight: 'AA2', date: TOMORROW, who: '=HYPERLINK("x")' }).ok);
  const nc = ctx({ noCal: true }).webPickupAdd_({ flight: 'AA3', date: TOMORROW, who: 'Lee' });
  check('no Joint Chaos: still saved, and it says so', nc.ok && /wasn’t found/.test(nc.message), nc.message);
}

console.log('\nthe tick: the day before, then the day');
{
  let st = { status: 'scheduled', arr_scheduled: '21:40', arr_iata: 'iad' };
  const c = ctx({ status: { UA2332: () => st }, drive: 35 });
  c.webPickupAdd_({ flight: 'UA2332', date: TOMORROW, who: 'Mom' });
  c.pkTick_();
  let p = list(c)[0], ev = c.__cal.evs[0];
  check('the day before: looked up, times placed, event timed (leave home → out by + 30)', c.__looked.length === 1 && p.lands === '21:40' && p.outBy === '22:00' && p.leave === '21:25' && !ev.allDay && ev.start.getHours() === 21 && ev.start.getMinutes() === 25 && ev.end.getHours() === 22 && ev.end.getMinutes() === 30, J({ p: [p.lands, p.outBy, p.leave], s: String(ev.start) }));
  check('the drive asked to the arrival airport, at out-by time, driving', J(c.__drives[0]) === J({ dir: 'out', code: 'IAD', date: TOMORROW, time: '22:00', mode: 'drive' }), J(c.__drives[0]));
  check('nobody told the day before', c.__sent.length === 0);
  check('the description has the times', /Lands 9:40 PM at IAD\.\nOut about 10:00 PM \(bags\)\.\nLeave home by 9:25 PM\./.test(ev.desc), ev.desc);
  c.pkTick_();
  check('not again within 6 hours', c.__looked.length === 1);

  // The day itself (move the pickup to today).
  const l = list(c); l[0].date = TODAY; c.__store.PICKUPS = J(l);
  age(c, 7 * 3600000); c.pkTick_();
  check('on the day: Ahmed gets “Tracking …” by Slack DM', c.__sent.length === 1 && c.__sent[0].to === 'U_AHMED' && /^✈️ Tracking Mom’s UA2332: lands 9:40 PM/.test(c.__sent[0].text), J(c.__sent));
  age(c, 10 * 60000); c.pkTick_();
  check('not again within 30 minutes', c.__looked.length === 2);
  st = { status: 'active', arr_scheduled: '21:40', arr_estimated: '22:20', arr_iata: 'IAD' };
  age(c, 31 * 60000); c.pkTick_();
  p = list(c)[0]; ev = c.__cal.evs[0];
  check('40 min late: told, event moved, drive asked again for the new time', c.__sent.length === 2 && /is 40 min later/.test(c.__sent[1].text) && p.outBy === '22:40' && ev.start.getHours() === 22 && ev.start.getMinutes() === 5 && c.__drives.length === 2 && c.__drives[1].time === '22:40', J({ s: c.__sent[1] && c.__sent[1].text, o: p.outBy }));
  st = { status: 'active', arr_scheduled: '21:40', arr_estimated: '22:25', arr_iata: 'IAD' };
  age(c, 31 * 60000); c.pkTick_();
  check('5 more minutes: no message, but the event follows', c.__sent.length === 2 && list(c)[0].outBy === '22:45');
  st = { status: 'landed', arr_scheduled: '21:40', arr_actual: '22:21', arr_iata: 'IAD', arr_gate: 'C14', arr_baggage: '5' };
  age(c, 31 * 60000); c.pkTick_();
  p = list(c)[0];
  check('landed: told once, then not looked up again', c.__sent.length === 3 && /landed at 10:21 PM\. Gate C14, bags on belt 5\. Stopped watching it\./.test(c.__sent[2].text) && p.done === true, c.__sent[2] && c.__sent[2].text);
  age(c, 31 * 60000); c.pkTick_();
  check('done: no more lookups', c.__looked.length === 5, c.__looked.length);
}

console.log('\nVictoria drives');
{
  const st = { status: 'scheduled', arr_scheduled: '13:05' };
  const c = ctx({ status: { DL88: st }, drive: 30 });
  c.webPickupAdd_({ flight: 'DL88', date: TODAY, who: 'Sam', driver: 'Victoria' });
  c.pkTick_();
  check('no Slack id for her: an email to her instead', c.__sent.length === 0 && c.__mails.length === 1 && c.__mails[0].to === 'victoria@example.test' && /Tracking Sam’s DL88/.test(c.__mails[0].body), J(c.__mails));
  const c2 = ctx({ status: { DL88: st }, drive: 30, vicSlack: 'U_VIC' });
  c2.webPickupAdd_({ flight: 'DL88', date: TODAY, who: 'Sam', driver: 'Victoria' });
  c2.pkTick_();
  check('with her Slack id: a DM to her', c2.__sent.length === 1 && c2.__sent[0].to === 'U_VIC' && c2.__mails.length === 0, J(c2.__sent));
}

console.log('\nVictoria’s flights home are found');
{
  const K = iso(-4) + '|Lisbon', K2 = iso(-2) + '|Ski week';
  const trips = [{ tripKey: K, startDate: iso(-4), endDate: TOMORROW }, { tripKey: K2, startDate: iso(-2), endDate: TOMORROW }];
  const flights = [{ num: 'TP203', date: TOMORROW, dep: 2, tripKey: K }, { num: 'TP1350', date: TOMORROW, dep: 1, tripKey: K }, { num: 'UA77', date: TOMORROW, dep: 1, tripKey: K2 }, { num: 'TP1', date: iso(-4), dep: 0, tripKey: K }];
  const c = ctx({ trips, flights, meta: [[K, '', '', '', 'Victoria'], [K2, '', '', '', 'Ahmed']] });
  const r = c.pkTick_(), l = list(c);
  check('her last flight on the trip’s last day, Ahmed drives', r.found === 1 && l.length === 1 && l[0].flight === 'TP203' && l[0].who === 'Victoria' && l[0].driver === 'Ahmed' && l[0].source === 'victoria', J(l));
  check('Ahmed’s own trip home is never a pickup', !l.some(p => p.flight === 'UA77'));
  check('it goes on Joint Chaos too', c.__cal.evs.length === 1 && c.__cal.evs[0].title === '✦ ✈️ Pickup: Victoria, TP203');
  c.pkTick_();
  check('found once, not again', list(c).length === 1);
  c.webPickupStop_({ id: l[0].id });
  c.pkTick_();
  check('stopped: stays stopped, event deleted', list(c).length === 1 && list(c)[0].stopped && c.__cal.evs[0].deleted, J(list(c)));
}

console.log('\nchanges from the screen');
{
  const c = ctx({ status: { AA10: { status: 'scheduled', arr_scheduled: '18:00' } }, drive: 40 });
  const p = c.webPickupAdd_({ flight: 'AA10', date: TOMORROW, who: 'Lee' }).pickup;
  c.pkTick_();
  const u = c.webPickupUpdate_({ id: p.id, driver: 'Victoria', intl: 'true' });
  const x = list(c)[0];
  check('driver and customs change; out by moves to +45; says so', u.ok && x.driver === 'Victoria' && x.intl && x.outBy === '18:45' && x.leave === '18:05' && /Victoria drives, with customs time/.test(u.message), J({ x: [x.driver, x.outBy, x.leave], m: u.message }));
  check('a driver other than the two is refused', !c.webPickupUpdate_({ id: p.id, driver: 'Bob' }).ok);
  const s = c.webPickupStop_({ id: p.id });
  check('stop: event deleted, says so', s.ok && c.__cal.evs[0].deleted && /Taken off Joint Chaos/.test(s.message), s.message);
  const g = c.webGetPickups_();
  check('the list: today and the screen fields', g.ok && g.today === TODAY && g.pickups.length === 1 && g.pickups[0].stopped === true && g.pickups[0].outBy === '18:45');
}

console.log('\nwired in');
{
  const FS = read('FlightStatus.js'), WA = read('WebApp.js'), CH = read('Chat.js'), app = read('docs/app.js');
  check('the 15-minute flight trigger runs the pickups', /if \(typeof pkTick_ === 'function'\) pkTick_\(\);/.test(FS));
  check('arrival airport, gate and belt read from both services', /arr_iata: r\.arr_iata \|\| '', arr_gate: r\.arr_gate \|\| '', arr_baggage: r\.arr_baggage \|\| ''/.test(FS) && /arr_iata:\s+arr\.iata \|\| '', arr_gate: arr\.gate \|\| '', arr_baggage: arr\.baggage \|\| ''/.test(FS));
  check('routes: pickups, add, update, stop', /case 'pickups':\s+return jsonOut_\(webGetPickups_\(\)\)/.test(WA) && /case 'pickup_add':\s+return jsonOut_\(webPickupAdd_\(e\.parameter\)\)/.test(WA) && /case 'pickup_update':/.test(WA) && /case 'pickup_stop':/.test(WA));
  check('Chat can add one', /'ACTION:add_pickup\|\{flight\}/.test(CH) && /type === 'add_pickup'/.test(CH) && /webPickupAdd_\(\{ flight: args\[0\]/.test(CH));
  check('Travel has a 🛬 Pickups tab', /\{id:'pickups',label:'🛬 Pickups'/.test(app) && /sub==='pickups'&&React\.createElement\(PickupsView/.test(app));
  check('Home shows today’s and tomorrow’s pickups', /React\.createElement\(PickupCard,\{apiUrl:apiUrl,apiToken:apiToken,onNavigate:onNavigate\}\)/.test(app));
  // The screen's line, run for real.
  const blk = app.slice(app.indexOf('// ---- Pickups (#287)'), app.indexOf('// ---- /Pickups ----'));
  const u = { React: { createElement() {} } }; vm.createContext(u); vm.runInContext(blk, u);
  check('the line: lands, out about, leave home', u.pkLineUI_({ lands: '21:40', arr: 'IAD', outBy: '22:00', leave: '21:25' }) === 'Lands 9:40 PM at IAD · out about 10:00 PM · leave home 9:25 PM', u.pkLineUI_({ lands: '21:40', arr: 'IAD', outBy: '22:00', leave: '21:25' }));
  check('the line before times and after landing', u.pkLineUI_({}) === 'Times come the day before' && u.pkLineUI_({ status: 'landed', lands: '21:31', outBy: '21:51', leave: '21:00' }) === 'Landed 9:31 PM · out about 9:51 PM' && u.pkLineUI_({ status: 'cancelled' }) === 'Cancelled');
  check('the add form says what VERA does with it', /VERA watches the flight on the day, puts the pickup on Joint Chaos and tells the driver when to leave\./.test(blk) && /International \(allow 45 min/.test(blk));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
