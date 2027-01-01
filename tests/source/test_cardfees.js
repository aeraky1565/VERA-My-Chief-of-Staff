// Card annual fees on the Bills calendar (CardFees.js): each card's "Annual fee renews on" date
// becomes one yearly all-day series on Bills, with no end date, "✦ 💳 <card> annual fee · $N".
// A new date or fee rebuilds it; a closed card, a $0 fee or no date stops it after today; a deleted
// card's series goes. A month alone puts nothing on the calendar until the day is set. Bills only,
// no credits line. Invented cards and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const J = JSON.stringify;
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const pad = n => String(n).padStart(2, '0');
const fmt = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const TODAY = fmt(new Date()), Y = +TODAY.slice(0, 4);

function rec() { const r = { yearly: false, until: null, addYearlyRule() { r.yearly = true; return r; }, until_(d) { r.until = d; return r; } }; r.until = null; r['until'] = function(d) { r.untilAt = d; return r; }; return r; }
function ctx(o) {
  o = o || {};
  const store = {}, series = {}, made = [], dropped = [], ended = [];
  const cal = { getName: () => 'Bills', getEventSeriesById: id => series[id] || null };
  const c = { String, Number, Math, Object, Array, Date, JSON, Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'X' }, Utilities: { formatDate: d => fmt(d) },
    CalendarApp: { newRecurrence: rec },
    veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { store[k] = String(v); return true; },
    hrBillsCal_: () => (o.noCal ? { why: 'no Bills calendar is set (Settings › Calendars › Bills)' } : { cal }),
    hrDropSeries_: (cl, id) => { dropped.push(id); delete series[id]; },
    veraCreateSeries_: (feature, x) => { const id = 'S' + (made.length + 1); const s = { id, feature, title: '✦ ' + x.title, day: x.day, recurrence: x.recurrence, description: x.description, setRecurrence: (r, start) => { ended.push({ id, until: r.untilAt, start }); } }; series[id] = s; made.push(s); return { id }; },
    webGetCards_: () => ({ cards: o.cards || [] }),
  };
  c.__store = store; c.__series = series; c.__made = made; c.__dropped = dropped; c.__ended = ended;
  vm.createContext(c); vm.runInContext(read('CardFees.js'), c);
  return c;
}
const card = (x) => Object.assign({ id: 'CC-1', cardName: 'Amex Gold', last4: '1007', annualFee: 325, feeMonth: Y + '-11-14', active: 'Yes', closed: '' }, x || {});

console.log('\nthe date and the plan');
{
  const c = ctx();
  check('a full date gives month and day; a month alone gives none', J(c.cfMonthDay_('2026-11-14')) === J({ m: 11, d: 14 }) && J(c.cfMonthDay_('11-14')) === J({ m: 11, d: 14 }) && c.cfMonthDay_('11') === null && c.cfMonthDay_('November') === null && c.cfMonthDay_('') === null);
  check('Feb 29 renews on Feb 28', J(c.cfMonthDay_('2028-02-29')) === J({ m: 2, d: 28 }));
  check('the next renewal: this year if still ahead, else next year', c.cfNext_({ m: 12, d: 31 }, TODAY) === Y + '-12-31' && c.cfNext_({ m: 1, d: 1 }, Y + '-06-01') === (Y + 1) + '-01-01');
  const p = c.cfPlan_(card(), TODAY);
  check('the event: “💳 Amex Gold annual fee · $325”', p.want && p.title === '💳 Amex Gold annual fee · $325', p.title);
  check('its text: amount, card, where to decide — no credits line', p.description === 'Amount: $325\nCard: Amex Gold ••1007\nKeep or downgrade: Finances › Cards' && !/credit/i.test(p.description), p.description);
  check('no event: closed, $0 fee, month only, no date', !c.cfPlan_(card({ closed: '2026-01' }), TODAY).want && !c.cfPlan_(card({ active: 'No' }), TODAY).want && !c.cfPlan_(card({ annualFee: 0 }), TODAY).want
    && /add the day/.test(c.cfPlan_(card({ feeMonth: '11' }), TODAY).why) && /no renewal date/.test(c.cfPlan_(card({ feeMonth: '' }), TODAY).why));
}

console.log('\nkeeping Bills in line');
{
  const cards = [card(), card({ id: 'CC-2', cardName: 'Costco Visa', annualFee: 0 }), card({ id: 'CC-3', cardName: 'Delta Platinum', annualFee: 350, feeMonth: '3' })];
  const c = ctx({ cards });
  const r = c.cfSync_();
  const s = c.__made[0];
  check('one series, for the card with a fee and a full date', c.__made.length === 1 && s.title === '✦ 💳 Amex Gold annual fee · $325' && s.feature === 'card_fee', J(c.__made.map(x => x.title)));
  check('yearly, with no end date, starting at the next renewal', s.recurrence.yearly && s.recurrence.untilAt === undefined && fmt(s.day) === c.cfNext_({ m: 11, d: 14 }, TODAY));
  check('the others are skipped, and say why', r.results.filter(x => x.did === 'skipped').map(x => x.name + ': ' + x.why).join(' | ') === 'Costco Visa: it has no annual fee | Delta Platinum: only the month is set: add the day');
  check('the words for the card', c.cfWords_(r.results[0]) === 'Its annual fee is on Bills every Nov 14.' && c.cfWords_(r.results[2]) === 'Its fee isn’t on Bills yet: only the month is set, add the day.');
  c.cfSync_();
  check('run again: kept, nothing new', c.__made.length === 1);
  cards[0].feeMonth = Y + '-12-02';
  const r2 = c.cfSync_();
  check('a new date: the old one goes (it hadn’t started yet), a new series from the next renewal', c.__made.length === 2 && c.__dropped.indexOf('S1') !== -1 && !c.__series.S1 && r2.results[0].did === 'updated' && c.cfWords_(r2.results[0]) === 'Its annual fee is on Bills every Dec 2.', J(c.__dropped));
  cards[0].annualFee = 395;
  c.cfSync_();
  check('a new fee: rebuilt with the new amount', c.__made.length === 3 && c.__made[2].title === '✦ 💳 Amex Gold annual fee · $395');
  cards[0].closed = Y + '-01';
  const r3 = c.cfSync_();
  check('closed: it stops (past years stay), and says so', r3.results[0].did === 'removed' && c.cfWords_(r3.results[0]) === 'Its annual fee came off Bills: the card is closed.' && !(J(JSON.parse(c.__store.CARD_FEE_SERIES)).includes('CC-1')));
  const c2 = ctx({ cards: [card()] }); c2.cfSync_();
  const c3 = c2; c3.webGetCards_ = () => ({ cards: [] });
  const r4 = c3.cfSync_([]);
  check('a deleted card: its series goes', c3.__dropped.indexOf('S1') !== -1 && r4.results[0].did === 'removed');
  const c4 = ctx({ cards: [card()] }); c4.cfSync_(); c4.webGetCards_ = () => { throw new Error('sheet busy'); };
  const d4 = c4.__dropped.length, r4b = c4.cfSync_();
  check('Credit Cards can’t be read: fee events stay, and it says why', c4.__dropped.length === d4 && r4b.ok === false && /could not be read/.test(r4b.error) && J(JSON.parse(c4.__store.CARD_FEE_SERIES)).includes('CC-1'), J(r4b));
  const nc = ctx({ cards: [card()], noCal: true }), r5 = nc.cfSync_();
  check('no Bills calendar: nothing made, it says why', nc.__made.length === 0 && r5.results[0].did === 'skipped' && nc.cfWords_(r5.results[0]) === 'Its fee isn’t on the calendar: no Bills calendar is set (Settings › Calendars › Bills).');
}

{
  const c = ctx({ cards: [card()] });
  c.__store.CARD_FEE_SERIES = JSON.stringify({ 'CC-1': { id: 'OLD', sig: 'x', first: (Y - 2) + '-11-14', name: 'Amex Gold' } });
  c.__series.OLD = { setRecurrence: (r) => { c.__ended.push({ id: 'OLD', until: r.untilAt, yearly: r.yearly }); } };
  c.cfSync_();
  check('a series that already ran: cut after today, so past years stay', c.__ended.length === 1 && c.__ended[0].yearly && fmt(c.__ended[0].until) === TODAY && c.__dropped.indexOf('OLD') === -1, J(c.__ended));
}

console.log('\nwired in');
{
  const W = read('WebApp.js'), N = read('NightlyRunner.js'), NB = read('Neighborhood.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
  check('the date reads back as yyyy-MM-dd', /feeMonth:\s+cardDay_\(r\[14\]\),/.test(W));
  check('adding, editing and deleting a card keep Bills in line, and say so', /fx = cfSyncFor_\(id\); \} catch \(fxErr\) \{ Logger\.log\('webAddCard_ fee/.test(W) && /fx = cfSyncFor_\(id\); \} catch \(fxErr\) \{ Logger\.log\('webUpdateCard_ fee/.test(W) && /try \{ cfSync_\(\); \} catch \(fxErr\) \{ Logger\.log\('webDeleteCard_ fee/.test(W)
    && /return \{ ok: true, id: id, message: 'Added ' \+ cardName/.test(W));
  check('nightly', /S\('cfNightly_', 3, function\(\) \{ cfNightly_\(\); \}\)/.test(N));
  check('its own calendar color', /\{ k: 'card_fee', l: 'Card annual fees \(Bills\)', d: '5' \}/.test(NB));
  check('the form: a date, not a month list, in both dashboards', [APP, LITE].every(s => /'Annual fee renews on'\),h\('input',\{type:'date',className:'ch-fee-date'/.test(s) && !/sel\('feeMonth','Annual fee month'/.test(s)));
  check('the save says what happened', /const r=await apiGet\(apiUrl,apiToken,params\);setModal\(null\);await load\(\);sfSay_\(\{msg:\(r&&r\.message\)\|\|'Saved\.'\}\);/.test(APP));
  const u = { React: { createElement() {} } }; vm.createContext(u);
  const a = APP.indexOf('function chFeeWhen_('), b = APP.indexOf('/** The Card Hub fields added to the card', a);
  vm.runInContext(APP.slice(a, b), u);
  check('the cards show when it renews', u.chFeeWhen_({ feeMonth: '2026-11-14' }) === ' · renews Nov 14' && u.chFeeWhen_({ feeMonth: 'March' }) === ' · renews in Mar (add the day)' && u.chFeeWhen_({ feeMonth: '' }) === '');
  check('the hint under the date says what saving does', /On Bills every year/.test(u.chFeeHint_({ annualFee: '325', feeMonth: '2026-11-14' })) && /pick the day/.test(u.chFeeHint_({ annualFee: '325', feeMonth: '11' })) && /nothing goes on the calendar/.test(u.chFeeHint_({ annualFee: '', feeMonth: '2026-11-14' })));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
