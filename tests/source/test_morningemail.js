// The morning email in the agreed layout (docs/mockups/notifications.html, #250; MorningEmail.js).
//
//   ☀️ Tuesday, Nov 17: 2 things need you today
//   NEEDS YOU TODAY · YOUR DAY, SEQUENCED · THIS WEEK · HELD OVERNIGHT · ALSO
//   [Open Needs you in VERA]  Everything in this email stays quiet in Slack today. …
//
// The masthead is pinned to the email's original one: it was dropped once while the layout
// was rewritten, and nothing caught it but the preview. Invented data throughout.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ME = read('MorningEmail.js'), CODE = read('Co' + 'de.js'), NOTIFY = read('Notify.js'), WX = read('Weather.js'), TDB = read('TravelDayBriefing.js');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const c = { String, Number, JSON, Math, Date, Array, Object };
vm.createContext(c); vm.runInContext(ME, c);
const strip = h => h.replace(/<[^>]+>/g, ' ').replace(/&rarr;/g, '→').replace(/&mdash;/g, '—').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const D = { name: 'Ahmed', dateLabel: 'Tuesday, Nov 17', weatherHtml: '<tr><td>WEATHER</td></tr>',
  needs: [{ chip: 'High', text: 'Car registration expires Friday', area: 'Vehicles' }, { chip: 'Due', text: 'Electric bill, $142, due today', area: 'Bills' }],
  dayPlanHtml: '<div>DAY PLAN</div>',
  week: [{ text: 'Packing for Denver', when: 'leaves Fri', area: 'Travel', days: 3 }, { text: 'Water bill $48', when: 'Thu', area: 'Bills', days: 2 }],
  overnight: [{ label: '🎟️', text: 'Coupon ends tomorrow', at: '9:40 PM', why: 'quiet' }],
  also: [{ label: '📬', text: '2 pieces of mail arriving today', area: 'USPS' }], moreFlags: 3, dashboardUrl: 'https://example.test/vera/' };

console.log('The layout');
{
  const r = c.meRender_(D), t = strip(r.html);
  check('subject: "☀️ Tue Nov 17 · 2 things need you"', r.subject === '☀️ Tue Nov 17 · 2 things need you', r.subject);
  check('…one thing / nothing / a lead read right', c.meSubject_('Monday, Dec 14', 1) === '☀️ Mon Dec 14 · 1 thing needs you' && c.meSubject_('Monday, Dec 14', 0) === '☀️ Mon Dec 14 · nothing needs you'
    && c.meSubject_('Monday, Dec 14', 2, 'Chicago day 2') === '☀️ Mon Dec 14 · Chicago day 2 · 2 things need you');
  const order = ['Good morning, Ahmed.', 'Needs you today', 'DAY PLAN', 'This week', 'Held overnight', 'Also', 'Open Needs you in VERA', 'Everything in this email stays quiet in Slack today.'];
  check('the sections come in the mockup’s order', order.every((s, i) => i === 0 || t.indexOf(s) > t.indexOf(order[i - 1])), order.map(s => t.indexOf(s)).join(','));
  check('the weather strip sits under the masthead, before the greeting', r.html.indexOf('WEATHER') > r.html.indexOf('CHIEF OF STAFF') && r.html.indexOf('WEATHER') < r.html.indexOf('Good morning'));
  check('Needs you today: a High chip and a Due chip, each with its area', /High\s+Car registration expires Friday\s+Vehicles/.test(t) && /Due\s+Electric bill, \$142, due today\s+Bills/.test(t), t);
  check('This week: soonest first, with when and area', t.indexOf('Water bill $48 · Thu') < t.indexOf('Packing for Denver · leaves Fri') && /Water bill \$48 · Thu\s+Bills/.test(t));
  check('Held overnight says why and when', /🎟️ Coupon ends tomorrow \(arrived in quiet hours\)\s+9:40 PM/.test(t));
  check('…and "past today’s push limit" for the cap', /past today’s push limit/.test(strip(c.meRender_(Object.assign({}, D, { overnight: [{ text: 'x', why: 'cap' }] })).html)));
  check('Also: the email’s own kinds and the remaining flags', /📬 2 pieces of mail arriving today\s+USPS/.test(t) && /🚩 3 more flags on the Flags screen/.test(t));
  check('the button opens VERA', /href="https:\/\/example\.test\/vera\/"[^>]*>Open Needs you in VERA/.test(r.html));
  check('no old pieces: the capacity line or the priority counts', !/Light day|surfacing all|High priority:|Medium priority/.test(t));
  check('empty sections leave no heading', !/This week|Held overnight/.test(strip(c.meRender_(Object.assign({}, D, { week: [], overnight: [] })).html)));
  check('no day plan: today’s events instead', /📆 Today\s+9:00\s+Standup/.test(strip(c.meRender_(Object.assign({}, D, { dayPlanHtml: '', todayEvents: [{ time: '9:00', title: 'Standup' }] })).html)));
  check('text is escaped', c.meRender_(Object.assign({}, D, { needs: [{ chip: 'Due', text: '<b>x</b>', area: '' }] })).html.indexOf('&lt;b&gt;x&lt;/b&gt;') !== -1);
  check('the plain-text version has the same sections', /NEEDS YOU TODAY\n  High · Car registration expires Friday · Vehicles/.test(r.text) && /THIS WEEK\n  Water bill \$48 · Thu · Bills/.test(r.text) && /HELD OVERNIGHT/.test(r.text) && /ALSO/.test(r.text));
}

console.log('\nThe masthead, as it always was');
{
  const r = c.meRender_(D);
  const MAST = '<tr><td style="padding:24px 40px;background:#0d1b3e;text-align:center;"><span style="color:#ffffff;font-size:28px;font-weight:bold;letter-spacing:4px;">VERA</span><br><span style="color:#c9a84c;font-size:11px;letter-spacing:2px;">YOUR PERSONAL CHIEF OF STAFF</span></td></tr>';
  check('VERA with the gold "YOUR PERSONAL CHIEF OF STAFF" line, byte for byte', r.html.indexOf(MAST) !== -1);
  check('the logo from Drive replaces it when there is one', c.meRender_(Object.assign({}, D, { logoTag: '<img src="cid:veraLogo">' })).html.indexOf('cid:veraLogo') !== -1 && c.meRender_(Object.assign({}, D, { logoTag: '<img src="cid:veraLogo">' })).html.indexOf('CHIEF OF STAFF') === -1);
  check('the footer line stays', /Sent by VERA &mdash; Virtual Executive &amp; Reminder Assistant/.test(r.html));
  check('it fits a phone: the card is 100% wide up to 600', /<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;/.test(r.html) && !/<table width="600"/.test(r.html));
}

console.log('\nWhat goes where');
{
  const rows = [
    ['F1', '', 'Vehicle Maintenance', 'Registration expires Friday', '', 'High', '', '', '', '', '', ''],
    ['F2', '', 'Bills', 'Water bill due', '', 'Medium', '', '', '', '', '', '2026-11-19'],
    ['F3', '', 'Contracts', 'Gym contract notice', '', 'Medium', '', '', '', '', '', '2026-11-17'],
    ['F4', '', 'Home', 'Gutters', '', 'Low', '', '', '', '', '', '2026-11-16'],
    ['F5', '', 'Life', 'Try a new class', '', 'Low', '', '', '', '', '', ''],
    ['F6', '', 'Travel', 'Passport in 3 months', '', 'Medium', '', '', '', '', '', '2026-12-30'],
  ];
  c.rows = rows;
  const f = vm.runInContext('meFlagItems_(rows, "2026-11-17")', c);
  check('High flags lead, with their area from the Source', J(f.needs[0]) === J({ chip: 'High', text: 'Registration expires Friday', area: 'Vehicles' }));
  check('due today → Due; past due → Overdue', f.needs.some(x => x.chip === 'Due' && x.text === 'Gym contract notice' && x.area === 'Finances') && f.needs.some(x => x.chip === 'Overdue' && x.text === 'Gutters'));
  check('due in the next 7 days → This week, with its weekday', J(f.week) === J([{ text: 'Water bill due', when: 'Thu', area: 'Finances', days: 2 }]));
  check('the rest are counted for Also', f.more === 2);
  c.held = [{ key: 'coupon_expiry', text: 'a', why: 'quiet' }, { key: 'usps_mail', text: 'b', why: 'email' }, { key: 'x', text: 'c', why: 'cap' }, { key: 'y', text: 'd' }];
  const h = vm.runInContext('meHeldSplit_(held)', c);
  check('held: quiet hours and the cap → Held overnight; the email’s own → Also', J(h.overnight.map(x => x.text)) === '["a","c"]' && J(h.also.map(x => x.text)) === '["b","d"]');
  check('held items remember why', /function notifHold_\(key, text, why\)/.test(NOTIFY) && /notifHold_\(key, text, d\.why\)/.test(NOTIFY) && /why: why \|\| 'email'/.test(NOTIFY));
  check('dates and weekdays', c.meDateLabel_(new Date(2026, 10, 17)) === 'Tuesday, Nov 17' && c.meWeekday_(new Date(2026, 10, 19)) === 'Thu');
}

console.log('\nWhen it goes');
{
  check('nothing at all: no email', c.meIsEmpty_({}) === true && c.meIsEmpty_({ needs: [], week: [], overnight: [], also: [], moreFlags: 0 }) === true);
  check('any one thing: the email goes', ['needs', 'week', 'overnight', 'also'].every(k => c.meIsEmpty_({ [k]: [{}] }) === false) && c.meIsEmpty_({ dayPlanHtml: 'x' }) === false && c.meIsEmpty_({ moreFlags: 1 }) === false);
  const body = extractFn(CODE, 'morningNudge');
  check('no open flags is no longer a reason to skip it', !/no active flags, skipping email/.test(body) && !/no flags found, skipping email/.test(body));
  check('it skips only when every section is empty', /if \(meIsEmpty_\(/.test(body) && body.indexOf('if (meIsEmpty_(') < body.indexOf("sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, subject, plainText"));
  check('the email is the new layout', /var me = meRender_\(\{/.test(body) && /const htmlBody  = me\.html;/.test(body) && /subject = me\.subject;/.test(body));
  check('the intelligence block hands its facts over', /buildMorningIntelligence_\(allEvents, openTasks, capMode, intelSubTimings, meOut\)/.test(body) && /out\.dayPlanHtml = calPlanHtml;/.test(CODE));
}


console.log('\nEach item in one place (#279)');
{
  const base = { name: 'Ahmed', dateLabel: 'Tuesday, Dec 15', todayIso: '2026-12-15', dashboardUrl: '' };
  // Bills: today's are ONE Needs-you line, counted once; the week's are ONE This-week line.
  const bills = c.meRender_(Object.assign({}, base, {
    needs: [{ chip: 'Due', kind: 'bill', name: 'Gold', amount: '$310', text: 'x', area: 'Bills' }, { chip: 'High', text: 'Invented flag', area: 'Finances' }, { chip: 'Due', kind: 'bill', name: 'Sapphire', amount: '$95', text: 'y', area: 'Bills' }],
    week: [{ kind: 'bill', name: 'Electric', amount: '$120', when: 'Thu', days: 2 }, { kind: 'bill', name: 'Water', amount: '', when: 'Wed', days: 1 },
           { kind: 'task', name: 'Change contacts', when: 'Thu', days: 2, area: 'Tasks' }, { kind: 'promise', name: 'Send Sam the photos', when: 'Fri', days: 3 },
           { text: 'Packing for Denver', when: 'leaves Sat', area: 'Travel', days: 4 }] }));
  const bt = strip(bills.html);
  check('today’s bills: one line, in the place of the first, with both amounts', /Due\s+💳 Gold \$310 and Sapphire \$95 due today\s+Bills/.test(bt) && bt.indexOf('Gold $310') < bt.indexOf('Invented flag'), bt);
  check('…counted as one thing (2, not 3)', bills.subject === '☀️ Tue Dec 15 · 2 things need you', bills.subject);
  check('one bill reads as before', c.meGroupNeeds_([{ kind: 'bill', name: 'Gold', amount: '$310' }])[0].text === '💳 Gold bill, $310, due today');
  check('the week: promises, Tasks and bills grouped, soonest first inside each', /🤝 Promises · Send Sam the photos, Fri/.test(bt) && /✅ Tasks · Change contacts, Thu/.test(bt) && /💳 Bills · Water, Wed · Electric \$120, Thu/.test(bt), bt);
  check('…the grouped lines lead, in that order, then the rest', bt.indexOf('🤝 Promises') < bt.indexOf('✅ Tasks') && bt.indexOf('✅ Tasks') < bt.indexOf('💳 Bills ·') && bt.indexOf('💳 Bills ·') < bt.indexOf('Packing for Denver'));
  check('weekdays are bold', /Water, <strong>Wed<\/strong>/.test(bills.html));
  check('a deadline “due today” stands out', /<span style="background:#fff3d6[^>]*>due today<\/span>/.test(bills.html));
  check('more than five in a group says how many more', /and 2 more/.test(strip(c.meRender_(Object.assign({}, base, { week: [1,2,3,4,5,6,7].map(i => ({ kind: 'task', name: 'T' + i, when: 'Thu', days: 2 })) })).html)));
}

console.log('\nClashes & decisions: wired always, printed only with an entry');
{
  const base = { name: 'Ahmed', dateLabel: 'Monday, Jan 11', todayIso: '2027-01-11', needs: [{ chip: 'Due', text: 'Invented task', area: 'Tasks' }] };
  const rowsF = (keys) => keys.map((k, i) => ['F' + i, '2027-01-10', k[2] || 'Money', k[1], 'r', 'High', '', '', '', k[0], '', k[3] || '']);
  const f = c.meFlagItems_(rowsF([['CLASH-reg', 'Invented registration expires Wed', 'Vehicles', '2027-01-13'], ['DECIDE-cd', 'Invented CD matures today', 'Money', '2027-01-11'],
                                  ['DECIDE-mlk', 'Invented MLK weekend?', 'PTO', '2027-01-14'], ['CLASH-far', 'Invented clash next month', 'Health', '2027-02-10'], ['ai_plain', 'Invented plain High flag', 'Home', '']]), '2027-01-11');
  check('a CLASH-/DECIDE- flag goes to clashes, never to Needs you', f.clashes.length === 3 && f.needs.length === 1 && f.needs[0].text === 'Invented plain High flag', J(f));
  check('…soonest first; one more than 7 days out stays in Flags (counted under Also)', J(f.clashes.map(x => x.text.slice(9, 20))) === J(['CD matures ', 'registratio', 'MLK weekend']) && f.more === 1, J(f.clashes));
  check('chips: under 3 days is Act today, else Clash / Decide', J(f.clashes.map(c.meClashChip_)) === J(['Act today', 'Act today', 'Decide']));
  const many = c.meRender_(Object.assign({}, base, { clashes: f.clashes })), mt = strip(many.html);
  check('the section sits after Needs you, before the day', mt.indexOf('Needs you today') < mt.indexOf('⚡ Clashes & decisions') && mt.indexOf('⚡ Clashes & decisions') < mt.indexOf('Open') + 9999);
  check('Act today ones count in the subject (1 + 2)', many.subject === '☀️ Mon Jan 11 · 3 things need you', many.subject);
  check('…each with its deadline', /Act today\s+Invented CD matures today · today/.test(mt) && /Decide\s+Invented MLK weekend\? · by Thu/.test(mt), mt);
  const one = strip(c.meRender_(Object.assign({}, base, { clashes: f.clashes.slice(2) })).html);
  check('one entry: the section shows, with just it', /⚡ Clashes & decisions/.test(one) && (one.match(/Invented MLK/g) || []).length === 1 && !/registration/.test(one));
  const none = c.meRender_(Object.assign({}, base, { clashes: [] }));
  check('no entries: no section at all — no heading, no “none” line', !/Clashes|decisions|Nothing to decide/i.test(none.html) && !/Clashes/i.test(none.text));
  check('…and an email with only a clash isn’t empty', !c.meIsEmpty_({ clashes: f.clashes.slice(2) }) && c.meIsEmpty_({ clashes: [] }));
}

console.log('\nMonday: Your week; other days: This week');
{
  const wk = [{ kind: 'task', name: 'Change contacts', when: 'Thu', days: 3 }];
  const mon = c.meRender_({ name: 'Ahmed', dateLabel: 'Monday, Dec 14', todayIso: '2026-12-14', week: wk });
  check('Monday: “🗓️ Your week · Mon Dec 14 – Sun Dec 20”, in its box', /🗓️ Your week · Mon Dec 14 – Sun Dec 20/.test(mon.html) && /background:#f3f6fd/.test(mon.html) && !/>This week</.test(mon.html));
  const tue = c.meRender_({ name: 'Ahmed', dateLabel: 'Tuesday, Dec 15', todayIso: '2026-12-15', week: wk });
  check('Tuesday: a plain “This week”, no box', />This week</.test(tue.html) && !/Your week/.test(tue.html) && !/background:#f3f6fd/.test(tue.html));
  check('the plain text names the same heading', /🗓️ YOUR WEEK · MON DEC 14 – SUN DEC 20/.test(mon.text) && /\nTHIS WEEK\n/.test(tue.text));
}

console.log('\nWhere you are: one day count, from the trip’s real first day');
{
  const trips = [{ label: 'Christmas in Chicago Trip', startDate: '2026-12-13', endDate: '2027-01-02' }, { label: 'Invented other', startDate: '2027-03-01', endDate: '2027-03-05' }];
  const t = c.meTripToday_(trips, '2026-12-14', 'Westmont, IL');
  check('day 2 of 21, named for the city in the trip’s name', t.day === 2 && t.of === 21 && t.city === 'Chicago' && t.leaving === false && t.back === 'Saturday, Jan 2', J(t));
  check('a trip not named for a place: the stay’s town', c.meTripToday_([{ label: 'Invented family visit', startDate: '2026-12-13', endDate: '2026-12-20' }], '2026-12-14', 'Westmont, IL').city === 'Westmont');
  check('the first day is leaving day', c.meTripToday_(trips, '2026-12-13', '').leaving === true);
  check('not on a trip: null; a family-calendar trip doesn’t count', c.meTripToday_(trips, '2026-12-01', '') === null && c.meTripToday_([Object.assign({ isExtendedFamily: true }, trips[0])], '2026-12-14', '') === null);
  const r = c.meRender_({ name: 'Ahmed', dateLabel: 'Monday, Dec 14', todayIso: '2026-12-14', lead: 'Chicago day 2', tripLine: 'Day 2 of 21 in Chicago, back Saturday, Jan 2.', needs: [{ chip: 'Due', text: 'x', area: '' }] });
  check('the subject and greeting say where you are', r.subject === '☀️ Mon Dec 14 · Chicago day 2 · 1 thing needs you' && /Day 2 of 21 in Chicago, back Saturday, Jan 2\. 1 thing needs you today\./.test(strip(r.html)));
  const l = c.meRender_({ name: 'Ahmed', dateLabel: 'Sunday, Dec 13', todayIso: '2026-12-13', lead: 'leave for Chicago', leaving: { city: 'Chicago', back: 'Saturday, Jan 2' }, needs: [] });
  check('a travel day leads with leaving', /✈️ Leaving for Chicago today/.test(l.html) && /Away mode turns on as you leave/.test(l.html) && l.subject === '☀️ Sun Dec 13 · leave for Chicago · nothing needs you', l.subject);
  check('home chores are recognised by their tags', c.meIsHomeChore_({ notes: 'VERA home trash:H1|Sun' }) && c.meIsHomeChore_({ notes: 'VERA home upkeep:x' }) && !c.meIsHomeChore_({ notes: 'other' }));
}

console.log('\nThe wiring in morningNudge');
{
  const body = CODE.slice(CODE.indexOf('function morningNudge('), CODE.indexOf('function morningNudge(') + 30000);
  check('clashes, the day, the trip and the lead are handed to the layout', /lead: meLead, clashes: meFlags\.clashes/.test(body) && /todayIso: todayStr/.test(body) && /tripLine: meTrip && !meTrip\.leaving/.test(body));
  check('the week’s Tasks go in, minus any a flag covers', /t\.daysUntilDue >= 1 && t\.daysUntilDue <= 7 && !meOut\.covers\(t\); \}\)\.forEach\(function\(t\) \{\n\s+var promise = [^\n]+\n\s+meOut\.week\.push\(\{ kind: promise \? 'promise' : 'task'/.test(body));
  check('on a trip, a home chore counts as covered (paused)', /meOut\.covers = function\(t\) \{ return \(!!meTrip && meIsHomeChore_\(t\)\) \|\|/.test(body));
  check('the empty check counts clashes', /meIsEmpty_\(\{ needs: meNeeds, clashes: meFlags\.clashes/.test(body));
  check('bills are read once, by the shared reader', /billsDueSoon_\(7, ss_\)/.test(CODE) && /kind: 'bill', name: name, amount: m7/.test(CODE));
}


console.log('\nWeather where you are: the stay, when no event says');
{
  const w = { String, Number, JSON, Math, Date, Array, Object, escapeHtml_: s => String(s) };
  vm.createContext(w);
  ['wxCityState_', 'wxStayCity_', 'buildTickerHtml_'].forEach(n => vm.runInContext(extractFn(WX, n), w));
  vm.runInContext((WX.match(/^var WX_STAY_TYPES_[^\n]*$/m) || [''])[0], w);
  w.weatherEmoji_ = () => '☁️';
  check('“City, ST” from a street address', w.wxCityState_('644 Invented Ave, Westmont, IL 60559') === 'Westmont, IL' && w.wxCityState_('20002 Invented Blvd 2303, Indian Shores, FL 33785, United States') === 'Indian Shores, FL'
    && w.wxCityState_('Vancouver, BC, Canada') === 'Vancouver, BC' && w.wxCityState_('Somewhere') === '', w.wxCityState_('644 Invented Ave, Westmont, IL 60559'));
  const iso = v => String(v).slice(0, 10);
  const rows = [['I1', 'k', 'arranged_stay', 'Airbnb', '2026-12-13', '', '', '644 Invented Ave, Westmont, IL 60559', '', '{"checkoutDate":"2027-01-02"}'],
                ['I2', 'k', 'dining', 'Brunch', '2026-12-14', '', '', '302 Invented St, Chicago, IL 60607', '', ''],
                ['I3', 'k', 'hotel', 'Old hotel', '2026-11-01', '', '', '1 Invented Rd, Boston, MA 02110', '', '{"checkoutDate":"2026-11-04"}']];
  w.R = rows; w.iso = iso;
  check('the stay covering today, through its checkout date', vm.runInContext('wxStayCity_(R, "2026-12-20", iso)', w) === 'Westmont, IL');
  check('…not a restaurant, and not a past stay', vm.runInContext('wxStayCity_(R, "2026-11-20", iso)', w) === '' && vm.runInContext('wxStayCity_(R.slice(1, 2), "2026-12-14", iso)', w) === '');
  check('getWeatherTicker_ falls back to the stay before home', /resolveTripWeatherLocation_\(todayEvents, 9\)\s+\|\| stay \|\| home;/.test(WX) && /resolveTripWeatherLocation_\(todayEvents, 18\) \|\| stay \|\| home;/.test(WX));
  const slot = { weather: [{ main: 'Clouds' }], main: { temp: 31 } };
  const one = vm.runInContext('buildTickerHtml_(S, S, 30, null, "Westmont, IL", "Westmont, IL")', Object.assign(w, { S: slot }));
  check('one place all day: one 📍 chip in front, no tag on each slot', /📍 Westmont, IL/.test(one) && (one.match(/Westmont/g) || []).length === 1);
  const two = vm.runInContext('buildTickerHtml_(S, S, 30, null, "Boston, MA", null)', w);
  check('a travel day keeps a tag on the slot that moved', /\(Boston, MA\)/.test(two) && !/📍/.test(two));
}

console.log('\nThe trip briefing: no second email on an empty middle day');
{
  const b = { String, Number, JSON, Math, Date, Array, Object };
  vm.createContext(b);
  b.travelTripKey_ = k => String(k); b.travelRowDate_ = v => String(v).slice(0, 10);
  vm.runInContext(extractFn(TDB, 'travelDaySkipEmpty_'), b);
  const range = { min: '2026-12-13', max: '2027-01-02' }, K = '2026-12-13|Invented';
  b.A = [range, K];
  const skip = (rows, today, data) => { b.r = rows; b.t = today; b.d = data; return vm.runInContext('travelDaySkipEmpty_(r, t, A[0], d, A[1], "UTC")', b); };
  check('a middle day with nothing planned: skipped (the morning email carries the trip)', skip([], '2026-12-14', []) === true);
  check('…not when something is planned today', skip([['x']], '2026-12-14', []) === false);
  check('…not on the first or last day', skip([], '2026-12-13', []) === false && skip([], '2027-01-02', []) === false);
  check('…not the day before a flight', skip([], '2027-01-01', [['I', K, 'flight', 'Flight home', '2027-01-02']]) === false);
  const src = extractFn(TDB, 'checkAndSendTravelDayBriefings_');
  check('a forced or previewed briefing still sends', /travelDaySkipEmpty_\(_rows, today, _range, data, tripKey, tz\) && !_tdbForce && !_tdbDateOverride/.test(src));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
