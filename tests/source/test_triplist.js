// The trip list (TripList.js): "Before we go" to-dos and "While we're there" stops, stored once
// on the Trip List tab. Against in-memory sheets: add, edit, tick, delete; the owner's dated
// items mirrored as Tasks both ways (Victoria's never); the nightly sync; give it a time (to the
// Agenda); add to packing; Discover's save; the briefings' lines; chat. Plus the wiring.
// Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
require('./tripkey_helpers').rowIs(vm);
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('TripList.js'), CODE = read('Co' + 'de.js'), WEB = read('WebApp.js'), CHAT = read('Chat.js');
const NIGHT = read('NightlyRunner.js'), PRE = read('PreTripBriefing.js'), TDB = read('TravelDayBriefing.js'), TIDS = read('TripIds.js'), TRIPS = read('Trips.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const H = eval((CODE.match(/const TRIP_LIST_HEADERS\s*=\s*(\[[^\]]*\])/) || [])[1] || '[]');
const TH = eval((CODE.match(/const TASK_HEADERS\s*=\s*(\[[^\]]*\])/) || [])[1] || '[]');

function makeSheet(name, rows) {
  const s = { name, rows: rows.map(r => r.slice()) };
  s.getLastRow = () => s.rows.length;
  s.getRange = (r, c, n, w) => ({
    getValues: () => s.rows.slice(r - 1, r - 1 + (n || 1)).map(x => { const out = []; for (let i = 0; i < (w || 1); i++) out.push(x[c - 1 + i] === undefined ? '' : x[c - 1 + i]); return out; }),
    setValues: v => v.forEach((row, i) => { const t = s.rows[r - 1 + i] = s.rows[r - 1 + i] || []; row.forEach((x, j) => { t[c - 1 + j] = x; }); }),
    setValue: v => { const t = s.rows[r - 1] = s.rows[r - 1] || []; t[c - 1] = v; },
    setNumberFormat: () => {},
  });
  s.deleteRow = r => { s.rows.splice(r - 1, 1); };
  return s;
}

const TRIP = '2027-03-14|Vacation: Lisbon & Porto';
function ctx(o) {
  o = o || {};
  const sheets = {
    'Trip List': makeSheet('Trip List', [H].concat(o.list || [])),
    Tasks: makeSheet('Tasks', [TH].concat(o.tasks || [])),
    TripRecommendations: makeSheet('TripRecommendations', [['ID']].concat(o.recs || [])),
    PackingItems: makeSheet('PackingItems', [['ID']]),
    Itinerary: makeSheet('Itinerary', [['ID']].concat(o.itin || [])),
  };
  let n = 0;
  const c = {
    String, Number, Object, Array, Date, JSON, Math, RegExp, isNaN, isFinite, Error,
    Logger: { log: () => {} },
    TABS: { TRIP_LIST: 'Trip List', TASKS: 'Tasks', TRIP_RECOMMENDATIONS: 'TripRecommendations', PACKING_ITEMS: 'PackingItems', ITINERARY: 'Itinerary' },
    TRIP_LIST_HEADERS: H, TASK_HEADERS: TH, TRIP_RECS_HEADERS: new Array(14).fill('x'), ITINERARY_HEADERS: new Array(11).fill('x'),
    Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: { formatDate: (d, tz, f) => f === 'yyyyMMdd' ? (o.today || '2027-03-01').replace(/-/g, '') : (d instanceof Date && o.fmtReal ? d.toISOString().slice(0, 10) : (o.today || '2027-03-01')) },
    getSpreadsheet: () => ({ getSheetByName: x => sheets[x] || null }),
    ensureSheet: (ss, x, h) => sheets[x] || (sheets[x] = makeSheet(x, [h])),
    tripKeyForWrite_: k => k, tripIdCell_: () => 'TRIP-1',
    veraNewId_: p => p + '-' + (++n),
    taskNextId_: () => 'T-' + (++n),
    veraLocked_: fn => fn(),
    peopleWithOwner_: () => ({ people: [{ name: 'Ahmed', owner: true }, { name: 'Victoria' }] }),
    _veraWho_: o.who === undefined ? { name: 'Ahmed', owner: true } : o.who,
    webAddItineraryItem_: e => { sheets.Itinerary.rows.push(['ITIN-9', e.parameter.tripKey, e.parameter.type, e.parameter.title, e.parameter.date, e.parameter.startTime, '', e.parameter.location, e.parameter.notes]); return { ok: true, id: 'ITIN-9' }; },
    webAddPackingItem_: e => { sheets.PackingItems.rows.push(['PACK-1', e.parameter.tripKey, e.parameter.person, e.parameter.category, e.parameter.item, 'FALSE', 'manual', '', 'ready']); return { ok: true, id: 'PACK-1' }; },
    getUpcomingTravel_: () => o.travel || [], readPTOConfig_: () => ({}),
  };
  vm.createContext(c);
  vm.runInContext(SRC, c);
  c.__s = sheets;
  return c;
}
const call = (c, fn, p) => c[fn]({ parameter: p || {} });
const items = c => c.webTripList_({ parameter: { tripKey: TRIP } }).items;
const task = (c, id) => c.__s.Tasks.rows.slice(1).find(r => String(r[6]).indexOf('VERA trip list:' + id) !== -1);

console.log('\nthe tab');
check('16 columns, Trip ID last, Task ID before it', H.length === 16 && H[15] === 'Trip ID' && H[14] === 'Task ID' && H.slice(0, 4).join() === 'ID,Trip Key,Part,Item', J(H));

console.log('\nadding');
{
  const c = ctx();
  let r = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Chocolate shop in Chiado', part: 'while', city: 'Lisbon' });
  check('a stop: while, its city, no by-date, added by the asker', r.ok && r.item.part === 'while' && r.item.city === 'Lisbon' && r.item.byDate === '' && r.item.addedBy === 'Ahmed' && !r.item.task, J(r));
  check('…and no Task (no date, not a before item)', c.__s.Tasks.rows.length === 1);
  r = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Renew driving permit', part: 'before', byDate: '2027-03-05', city: 'Lisbon' });
  const t = task(c, r.item.id);
  check('the owner\'s dated before item: a Task due that day, tagged, city dropped', r.item.task && t && t[3] === '2027-03-05' && t[4] === 'Open' && /✈️ Renew driving permit \(Lisbon & Porto\)/.test(t[1]) && r.item.city === '', J(t));
  check('the row keeps the Task ID and the Trip ID', c.__s['Trip List'].rows[2][14] === t[0] && c.__s['Trip List'].rows[2][15] === 'TRIP-1');
  r = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Buy adapter', part: 'before' });
  check('an undated before item: no Task', !r.item.task && c.__s.Tasks.rows.length === 2);
  check('a bad link is refused', call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'x', link: 'javascript:alert(1)' }).ok === false);
  check('nothing to add → refused', call(c, 'webTripListAdd_', { tripKey: TRIP, item: '  ' }).ok === false);
  check('card order: before (dated first), then while', items(c).map(x => x.item).join('|') === 'Renew driving permit|Buy adapter|Chocolate shop in Chiado', J(items(c).map(x => x.item)));
}
{
  const c = ctx({ who: { name: 'Victoria', owner: false } });
  const r = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Order euros', part: 'before', byDate: '2027-03-03' });
  check('Victoria\'s dated item never becomes a Task', r.ok && !r.item.task && c.__s.Tasks.rows.length === 1 && r.item.addedBy === 'Victoria');
  check('…it is on her Today (3 days ahead), not anyone else\'s', c.webTripListDue_().items.map(x => x.item).join() === 'Order euros');
  c._veraWho_ = { name: 'Ahmed', owner: true };
  check('…and not on Ahmed\'s', c.webTripListDue_().items.length === 0);
  c.tripListSync_();
  check('…and the nightly sync never makes her one either', c.__s.Tasks.rows.length === 1);
}

console.log('\nticking, both ways');
{
  const c = ctx();
  const id = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Get visa', part: 'before', byDate: '2027-03-05' }).item.id;
  call(c, 'webTripListUpdate_', { id, done: 'true' });
  check('ticking the item closes its Task', task(c, id)[4] === 'Done' && items(c)[0].done && items(c)[0].doneBy === 'Ahmed');
  call(c, 'webTripListUpdate_', { id, done: 'false' });
  check('un-ticking opens it again', task(c, id)[4] === 'Open' && !items(c)[0].done);
  check('a Task ticked off ticks the item (complete_task hook)', c.tlTaskDone_(task(c, id)[6]) === true && items(c)[0].done);
  check('…once', c.tlTaskDone_(task(c, id)[6]) === false);
  check('a Task with no tag is ignored', c.tlTaskDone_('Buy milk') === false);
}

console.log('\nediting moves the Task with it');
{
  const c = ctx();
  const id = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Get visa', part: 'before', byDate: '2027-03-05' }).item.id;
  call(c, 'webTripListUpdate_', { id, byDate: '2027-03-08', item: 'Get e-visa' });
  check('a new by-date moves the due date; new words, new Task text', task(c, id)[3] === '2027-03-08' && /Get e-visa/.test(task(c, id)[1]));
  call(c, 'webTripListUpdate_', { id, byDate: '' });
  check('no by-date any more: the open Task goes', !task(c, id) && !items(c)[0].task);
  call(c, 'webTripListUpdate_', { id, byDate: '2027-03-09' });
  check('a date again: a Task again', task(c, id) && task(c, id)[3] === '2027-03-09');
  call(c, 'webTripListUpdate_', { id, part: 'while', city: 'Porto' });
  check('made a stop: no Task, no by-date, its city kept', !task(c, id) && items(c)[0].byDate === '' && items(c)[0].city === 'Porto');
  call(c, 'webTripListDelete_', { id });
  check('deleted: gone', items(c).length === 0);
  const id2 = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Passport photos', part: 'before', byDate: '2027-03-04' }).item.id;
  call(c, 'webTripListDelete_', { id: id2 });
  check('deleting an item deletes its open Task', !task(c, id2));
}

console.log('\nthe nightly sync');
{
  const c = ctx();
  const a = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Get visa', part: 'before', byDate: '2027-03-05' }).item.id;
  const b = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Order euros', part: 'before', byDate: '2027-03-06' }).item.id;
  task(c, a)[4] = 'Done';                                       // ticked in Slack: no hook ran
  c.__s.Tasks.rows = c.__s.Tasks.rows.filter(r => r !== task(c, b));   // deleted by hand in Tasks
  let r = c.tripListSync_();
  check('a Task ticked elsewhere ticks its item', items(c).find(x => x.id === a).done && r.ticked === 1, J(r));
  check('a Task deleted by hand is not made again', !task(c, b) && c.__s['Trip List'].rows.find(x => x[0] === b)[14] === '-');
  r = c.tripListSync_();
  check('…not the next night either', !task(c, b) && r.ticked === 0, J(r));
  // A row typed straight into the sheet by the owner, with a date: the sync gives it its Task.
  c.__s['Trip List'].rows.push(['TL-x', TRIP, 'before', 'Book seats', '2027-03-07', '', '', '', 'open', '', '', 'Ahmed', 'typed', '2027-03-01', '', '']);
  c.tripListSync_();
  check('an owner\'s dated row with no Task gets one', task(c, 'TL-x') && task(c, 'TL-x')[3] === '2027-03-07');
}

console.log('\ngive it a time, add to packing');
{
  const c = ctx();
  const id = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Chocolate shop', part: 'while', city: 'Lisbon', link: 'https://x.test/choc', note: 'closes Mondays' }).item.id;
  check('a day is required', call(c, 'webTripListToAgenda_', { id }).ok === false);
  const r = call(c, 'webTripListToAgenda_', { id, date: '2027-03-16', startTime: '15:00' });
  const it = c.__s.Itinerary.rows[1];
  check('it becomes an Agenda item: that day, that time, its city as the place, note and link kept', r.ok && it[3] === 'Chocolate shop' && it[4] === '2027-03-16' && it[5] === '15:00' && it[7] === 'Lisbon' && /closes Mondays · https:\/\/x\.test\/choc/.test(it[8]), J(it));
  check('…and leaves the list', items(c).length === 0);
  const id2 = call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Buy a travel adapter', part: 'before' }).item.id;
  const p = call(c, 'webTripListToPacking_', { id: id2 });
  const pk = c.__s.PackingItems.rows[1];
  check('to packing: "Buy a" dropped, to buy, for the asker; the list item stays', p.ok && pk[4] === 'Travel adapter' && pk[8] === 'to buy' && pk[2] === 'Ahmed' && items(c).length === 1, J(pk));
}

console.log('\nDiscover');
{
  const rec = ['REC-1', TRIP, '2027-03-16', 'dining', 'Manteigaria custard tarts', 'Tarts', 'why', '€', 'https://m.test', 'pending', 'ai', '', 'Rua do Loreto 2, 1200-108 Lisboa, Portugal', ''];
  const c = ctx({ recs: [rec] });
  const r = call(c, 'webTripListSaveRec_', { recId: 'REC-1' });
  check('a suggestion saved: a stop with its city from the address, its link, marked Discover', r.ok && r.item.part === 'while' && r.item.city === 'Lisboa' && r.item.link === 'https://m.test' && r.item.source === 'discover', J(r.item));
  check('…and the suggestion is marked saved', c.__s.TripRecommendations.rows[1][9] === 'saved');
}

console.log('\nthe briefings (pure)');
{
  const it = (id, part, item, x) => Object.assign({ id, part, item, done: false, city: '', byDate: '', addedBy: 'Ahmed' }, x || {});
  const L = [it('1', 'while', 'Chocolate shop', { city: 'Lisbon' }), it('2', 'while', 'Tiles', { city: 'Porto' }), it('3', 'while', 'Postcards'), it('4', 'while', 'Done one', { city: 'Lisbon', done: true }), it('5', 'before', 'Visa')];
  check('a day in Lisbon: that city\'s open stops; no-city ones only on day 1', J(c0().tlStopsFor_(L, 'Lisboa', false).map(x => x.item)) === J(['Chocolate shop']) && J(c0().tlStopsFor_(L, 'Lisbon', true).map(x => x.item)) === J(['Chocolate shop', 'Postcards']));
  check('which city a day is in, from its places ("…, 1100 Lisboa, Portugal")', c0().tlCityOfDay_(L, ['Rua X 12, 1100-001 Lisboa, Portugal']) === 'Lisbon' && c0().tlCityOfDay_(L, ['Ribeira hotel, Cais 1, 4050 Porto']) === 'Porto' && c0().tlCityOfDay_(L, ['Madrid']) === '');
  const c = ctx({ who: { name: 'Victoria', owner: false } });
  call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Order euros', part: 'before', byDate: '2027-03-10' });
  c._veraWho_ = { name: 'Ahmed', owner: true };
  call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Buy adapter', part: 'before' });
  call(c, 'webTripListAdd_', { tripKey: TRIP, item: 'Chocolate shop', part: 'while', city: 'Lisbon' });
  check('pre-trip: the open before items, whose they are when not the owner\'s', J(c.tlBriefingLines_(TRIP)) === J(['Order euros (by 2027-03-10) — Victoria', 'Buy adapter']), J(c.tlBriefingLines_(TRIP)));
  check('travel-day section: "On your list in Lisbon"; nothing → no section', /On your list in Lisbon/.test(c.buildTravelTripListSection_({ city: 'Lisbon', stops: ['Chocolate shop'] })) && c.buildTravelTripListSection_({ city: '', stops: [] }) === '');
}
function c0() { return ctx(); }

console.log('\nchat');
{
  const c = ctx();
  const P = (t) => c.tlParseChat_(t, '2027-03-01');
  let p = P('add chocolate shop in Chiado to the Lisbon trip list');
  check('"add X to the Lisbon trip list": a stop, the trip named', p && p.item === 'Chocolate shop in Chiado' && p.part === 'while' && p.trip === 'Lisbon', J(p));
  p = P('put get visa on the trip list by March 1');
  check('"…by March 1": a before item, dated (next year when the day has passed this year)', p && p.part === 'before' && p.byDate === '2027-03-01' && p.item === 'Get visa' && p.trip === '', J(p));
  p = c.tlParseChat_('add renew permit to the trip list by Feb 2', '2027-03-01');
  check('…a February date in March means next February', p && p.byDate === '2028-02-02', J(p));
  p = P('trip list: buy adapter before we go');
  check('"trip list: … before we go": a before item, undated', p && p.part === 'before' && p.byDate === '' && p.item === 'Buy adapter', J(p));
  check('anything else is not a trip list line', P('add milk to the shopping list') === null && P('what is on my trip list?') === null);
  const trips = [{ tripKey: '2026-12-01|Old', label: 'Old', startDate: '2026-12-01', endDate: '2026-12-05' }, { tripKey: TRIP, label: 'Vacation: Lisbon & Porto', startDate: '2027-03-14', endDate: '2027-03-22' }, { tripKey: '2027-06-01|Rome', label: 'Rome', startDate: '2027-06-01', endDate: '2027-06-08' }];
  check('which trip: named, else the next one; past trips never', c.tlPickTrip_(trips, 'rome', '2027-03-01').label === 'Rome' && c.tlPickTrip_(trips, '', '2027-03-01').tripKey === TRIP && c.tlPickTrip_(trips, 'old', '2027-03-01') === null);
  const d = ctx({ travel: [{ startDate: '2027-03-14', endDate: '2027-03-22', label: 'Vacation: Lisbon & Porto' }],
    itin: [['H1', TRIP, 'hotel', 'Alfama hotel', '2027-03-14', '', '', 'Rua X 12, 1100-001 Lisbon, Portugal', '', '', '']] });
  const reply = d.tlChatAdd_('add chocolate shop in Lisbon to the Lisbon trip list');
  check('the reply says what was added and where; the city read from the trip\'s stays', /Added to Lisbon & Porto · While we’re there · Lisbon\./.test(reply) && d.__s['Trip List'].rows[1][5] === 'Lisbon' && d.__s['Trip List'].rows[1][12] === 'chat', reply);
  check('a dated one says it is in Tasks too', /It’s in your Tasks too/.test(d.tlChatAdd_('add get visa to the trip list by March 5')));
  check('no such trip: says so, adds nothing', /couldn’t find an upcoming trip called “Tokyo”/.test(d.tlChatAdd_('add sushi to the Tokyo trip list')) && d.__s['Trip List'].rows.length === 3);
  check('not a trip list line → empty (chat carries on)', d.tlChatAdd_('hello') === '');
}

console.log('\nwiring');
check('the tab is set up, renamed with its trip and stamped with Trip IDs', /TRIP_LIST:\s*'Trip List'/.test(CODE) && /ensureSheet\(ss, TABS\.TRIP_LIST,\s*TRIP_LIST_HEADERS\)/.test(CODE) &&
  /\{ tab: TABS\.TRIP_LIST,\s*headers: TRIP_LIST_HEADERS \}/.test(TIDS) && /\{ name: 'TRIP_LIST',\s*tab: TABS\.TRIP_LIST,\s*col: 2 \}/.test(TRIPS));
check('the routes', ['trip_list', 'trip_list_add', 'trip_list_update', 'trip_list_delete', 'trip_list_to_agenda', 'trip_list_to_packing', 'trip_list_due', 'trip_list_save_rec'].every(a => WEB.indexOf("case '" + a + "':") !== -1));
check('a Task ticked off ticks its item', /if \(typeof tlTaskDone_ === 'function' && notes\.indexOf\('VERA trip list:'\) !== -1\) \{ try \{ tlTaskDone_\(notes\);/.test(WEB));
check('the nightly sync runs', /S\('tripListSync_', 3, function\(\) \{ tripListSync_\(\); \}\)/.test(NIGHT));
check('the pre-trip flag and 48-hour email list what is still open', /tlBriefingLines_\(trip\.tripKey\)/.test(PRE) && /readinessSection, tripListSection, actionSection\]/.test(PRE) && /\{ id: 'trip_list', data: tripListHtml \}/.test(PRE));
check('the travel-day email gets the day\'s stops', /\{ id: 'trip_list',\s*builder: typeof buildTravelTripListSection_ === 'function' \? buildTravelTripListSection_ : function\(\) \{ return ''; \}, data: tripListData \}/.test(TDB) && /tlDayStops_\(tripKey, _dayTexts/.test(TDB));
check('chat catches trip list lines before AI (works with AI off)', CHAT.indexOf('tlChatAdd_(trimmedMsg)') !== -1 && CHAT.indexOf('tlChatAdd_(trimmedMsg)') < CHAT.indexOf('callClaudeChat_(\n      trimmedMsg'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
