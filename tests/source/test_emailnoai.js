// Emails without AI (EmailNoAi.js, #260 phase 4). Booking emails: the booking markup airlines,
// hotels, car firms and restaurants embed (schema.org JSON-LD); plain patterns; a sender layout
// learned from an AI read (kept only when it reads back, nothing of the email stored); the scan with
// AI down (sure → row, unsure → "Check this booking" flag, neither → kept with VERA/No AI); a failed
// enrich no longer marks the email enriched. Inbox: sender rules learned from AI, your label changes
// win, AI down → known senders and unsubscribe mail labelled, the rest left for AI, no drafts.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const EN = read('EmailNoAi.js'), EP = read('EmailParser.js'), EA = read('EmailAdmin.js'), PR = read('PhotoRead.js'), CNA = read('ChatNoAi.js'), GW = read('AiGateway.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(start, j + 1); } }
  throw new Error('unbalanced: ' + name);
}
const TODAY = '2026-12-01';
let ROWS, FLAGS, MARKED, LABELS, RULES, CACHE, AI, AI_CALLS, PROPS, DRAFTS, THREADS, SLACK;
const rulesSheet = () => ({ getLastRow: () => RULES.length, getMaxRows: () => 1000,
  getRange: (r, c, nr, nc) => ({ getValues: () => RULES.slice(r - 1, r - 1 + (nr || 1)).map(row => Array.from({ length: nc || 1 }, (x, j) => row[c - 1 + j] ?? '')),
    setValues: v => { v.forEach((row, i) => { RULES[r - 1 + i] = row.slice(); }); }, setNumberFormat() { return this; } }), hideSheet() {} });
const itin = { getLastRow: () => ROWS.length + 1, getRange: (r, c, nr, nc) => ({ getValues: () => ROWS.slice(r - 2, r - 2 + (nr || 1)).map(x => Array.from({ length: nc || 11 }, (y, j) => x[c - 1 + j] ?? '')),
  setValues: v => { ROWS[r - 2] = v[0].slice(); }, setValue: v => { ROWS[r - 2][c - 1] = v; }, getValue: () => ROWS[r - 2][c - 1], setNumberFormat() { return this; } }) };
const label = n => ({ addToThread: t => { (LABELS[t.id] = LABELS[t.id] || []).includes(n) || LABELS[t.id].push(n); }, removeFromThread: t => { LABELS[t.id] = (LABELS[t.id] || []).filter(x => x !== n); }, getName: () => n });
const S = {
  console, JSON, Math, String, Number, Object, Array, isNaN, isFinite, parseInt, parseFloat, RegExp, Date,
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? TODAY : f === 'yyyyMMdd' ? '20261201' : TODAY + ' 09:00' },
  CacheService: { getScriptCache: () => ({ get: k => CACHE[k] || null, put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  getSpreadsheet: () => ({ getSheetByName: n => n === 'VERA Rules' ? (RULES ? rulesSheet() : null) : n === 'Itinerary' ? itin : null }),
  ensureSheet: (ss, name, headers) => { if (name === 'VERA Rules') { RULES = [headers.slice()]; return rulesSheet(); } return itin; },
  TABS: { ITINERARY: 'Itinerary', EMAIL_FOLLOW_UPS: 'Email Follow-ups' }, ITINERARY_HEADERS: Array(11).fill('h'),
  writeFlags: f => FLAGS.push(...f), markProcessed_: (id, subj, mode, outcome) => MARKED.push([id, mode, outcome]),
  slugify_: s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-'), tripActualsOnBooking_: () => {}, dateCellToIso_: v => String(v),
  GmailApp: { getUserLabelByName: n => label(n), createLabel: n => label(n), getMessageById: id => ({ getThread: () => ({ id: 'th-' + id }), createDraftReply: b => DRAFTS.push([id, b]) }),
    getThreadById: id => ({ getLabels: () => (LABELS[id] || []).map(n => ({ getName: () => n })) }) },
  CLAUDE_MODEL: 'm', getApiKey: () => 'k',
  veraAiFetch_: (task, o) => { AI_CALLS.push(task); const r = AI(task, JSON.parse(o.payload)); return { getResponseCode: () => r[0], getContentText: () => J(r[0] === 200 ? { content: [{ type: 'text', text: r[1] }], stop_reason: 'end_turn' } : { type: 'error', error: { type: 'vera_ai_off', message: 'x' } }) }; },
};
vm.createContext(S);
vm.runInContext(PR + '\n' + CNA + '\n' + EN + '\nvar EA_LABELS = { needs_reply: "VERA/Needs Reply", follow_up: "VERA/Follow-up", informational: "VERA/Informational", promotional: "VERA/Promotional" };\n' +
  ['callClaudeBatch_', 'parseBatchResponse_', 'epNoAiBatch_', 'processConfirmedEmail_', 'findMatchingItineraryRow_', 'fuzzyTokenScore_', 'callClaudeEnrich_', 'callClaudeCreateEnrich_', 'epHoldForAi_',
   'createItineraryRowFromEmail_', 'enrichItineraryRow_', 'callClaudeJsonDetailed_', 'buildConfirmMatchFlagObj_', 'buildNewBookingFlagObj_', 'buildEnrichFlagObj_', 'buildConfirmHoldFlagObj_', 'hasPendingDeadline_', 'buildCancellationDeadlineFlagObj_', 'buildTravelSearchQuery_']
    .map(n => extractFn(EP, n)).join('\n') + '\nvar _epAiCode_ = 200; var HIGH_CONF = 0.85, LOW_CONF = 0.6, MATCH_ENRICH = 80, MATCH_HOLD = 50;\n' +
  ['eaNextScan_', 'eaThreadCats_', 'eaNoteCorrections_'].map(n => extractFn(EA, n)).join('\n') + '\nvar EA_LAST_BATCH_KEY_ = "EMAIL_ADMIN_LAST_BATCH";', S);
const reset = () => { ROWS = []; FLAGS = []; MARKED = []; LABELS = {}; RULES = null; CACHE = {}; AI = () => [503, '']; AI_CALLS = []; PROPS = {}; DRAFTS = []; SLACK = []; vm.runInContext('_prRules_ = null;', S); };
reset();
const ld = o => '<html><body>Thanks!<script type="application/ld+json">' + J(Object.assign({ '@context': 'http://schema.org' }, o)) + '</script></body></html>';

// ---- markup ----
const FLIGHT = ld({ '@type': 'FlightReservation', reservationNumber: 'RXJ34P', totalPrice: '412.30', priceCurrency: 'USD', airplaneSeat: '23C',
  reservationFor: { '@type': 'Flight', flightNumber: '110', airline: { '@type': 'Airline', name: 'United', iataCode: 'UA' },
    departureAirport: { '@type': 'Airport', name: 'Washington Dulles', iataCode: 'IAD' }, departureTime: '2027-01-10T08:15:00-05:00',
    arrivalAirport: { '@type': 'Airport', name: 'Cancun', iataCode: 'CUN' }, arrivalTime: '2027-01-10T11:40:00-05:00' } });
let m = S.enMarkup_(FLIGHT);
check('markup: a flight → type, title, date, times, airport, code, seat, price', m && m.via === 'markup' && J(m.basic) === J({ type: 'flight', title: 'UA 110 IAD→CUN', date: '2027-01-10', startTime: '08:15', endTime: '11:40', location: 'Washington Dulles' }) &&
  m.rich.confirmationNumber === 'RXJ34P' && m.rich.seatAssignment === '23C' && m.rich.totalPaid === 412.3 && m.rich.totalCurrency === 'USD' && m.rich.origin === 'IAD' && m.rich.dest === 'CUN', J(m));
m = S.enMarkup_(ld({ '@type': 'LodgingReservation', reservationNumber: 'H778812', checkinTime: '2027-01-10T15:00:00', checkoutTime: '2027-01-15T11:00:00',
  reservationFor: { '@type': 'LodgingBusiness', name: 'Hyatt Ziva Cancun', address: { streetAddress: 'Blvd. Kukulcan Km 9.5', addressLocality: 'Cancun' } } }));
check('markup: a hotel → check-in day and time, address, check-out', m.basic.type === 'hotel' && m.basic.title === 'Hyatt Ziva Cancun' && m.basic.date === '2027-01-10' && m.basic.startTime === '15:00' && /Kukulcan.*Cancun/.test(m.basic.location) && m.rich.checkOutDate === '2027-01-15');
m = S.enMarkup_(ld({ '@type': 'RentalCarReservation', reservationNumber: 'C123456', pickupTime: '2027-01-10T12:00:00', dropoffTime: '2027-01-15T10:00:00', pickupLocation: { name: 'CUN Airport' }, reservationFor: { rentalCompany: { name: 'Hertz' } } }));
check('markup: a rental car', m.basic.type === 'car_rental' && m.basic.title === 'Hertz' && m.basic.location === 'CUN Airport' && m.rich.returnDate === '2027-01-15');
m = S.enMarkup_(ld({ '@type': 'FoodEstablishmentReservation', reservationNumber: '4821937', partySize: 2, startTime: '2026-12-18T19:30:00', reservationFor: { '@type': 'FoodEstablishment', name: 'Le Diplomate', address: '1601 14th St NW, Washington' } }));
check('markup: a restaurant, with party size', m.basic.type === 'dining' && m.basic.title === 'Le Diplomate' && m.basic.startTime === '19:30' && m.rich.partySize === 2);
check('markup: @graph and arrays are found; non-reservation markup is ignored', S.enMarkup_('<script type="application/ld+json">{"@graph":[{"@type":"Organization"},{"@type":"EventReservation","reservationFor":{"name":"Hamilton","startDate":"2027-02-01T20:00"}}]}</script>').basic.type === 'show' &&
  S.enMarkup_(ld({ '@type': 'Organization', name: 'X' })) === null && S.enMarkup_('<p>no markup</p>') === null);
check('markup: broken JSON is skipped, not thrown', S.enMarkup_('<script type="application/ld+json">{oops</script>') === null);

// ---- plain patterns, learned layout ----
const OT = { subject: 'Your reservation at Le Diplomate is confirmed', from: 'OpenTable <reservations@opentable.com>', html: '',
  body: 'Your table for 2 is confirmed. Date: Friday, December 18, 2026 at 7:30 PM. Confirmation number: 4821937. Party of 2.' };
let r = S.enRead_(OT, S.prRulesIndex_([]), TODAY);
check('plain: date, time, code, type and the place from the subject', r.basic.date === '2026-12-18' && r.basic.startTime === '19:30' && r.rich.confirmationNumber === '4821937' && r.basic.type === 'dining' && r.basic.title === 'Le Diplomate', J(r));
check('plain alone is never sure (it becomes a check-this flag)', r.via === 'plain' && r.sure === false && r.looks === true);
check('plain: words after a booking word aren’t a code ("confirmed", "details"); a real code is', S.enConf_('Your booking is confirmed for Friday') === '' && S.enConf_('Your reservation details are below') === '' && S.enConf_('Record locator: KX7Q2P') === 'KX7Q2P');
let L = S.enLearn_(OT, { type: 'dining', date: '2026-12-18', title: 'Le Diplomate' }, { confirmationNumber: '4821937' }, TODAY);
check('learn: the sender layout (type, label words), kept only because it reads back', L.length === 1 && L[0].kind === 'email' && L[0].key === 'opentable.com' && L[0].rule.type === 'dining' && L[0].rule.conf === 'confirmation number');
check('learn: nothing of the email is stored (no code, date, place)', !/4821937|Diplomate|december|2026/i.test(J(L)));
check('learn: AI’s answer that the email doesn’t back up isn’t kept', S.enLearn_(OT, { type: 'dining', date: '2027-03-03', title: 'x' }, {}, TODAY).length === 0);
check('learn: an email with markup needs no layout', S.enLearn_(Object.assign({}, OT, { html: FLIGHT }), { type: 'flight', date: '2027-01-10' }, {}, TODAY).length === 0);
const OT2 = { subject: 'Your reservation at Rose\'s Luxury is confirmed', from: 'OpenTable <reservations@opentable.com>', html: '', body: 'Your table for 4 is confirmed. Date: Saturday, January 9, 2027 at 8:00 PM. Confirmation number: 5550123. Party of 4.' };
r = S.enRead_(OT2, { email: { 'opentable.com': { rule: L[0].rule, status: 'active' } } }, TODAY);
check('learned: the next email from that sender is read and sure', r.via === 'learned' && r.sure && r.basic.date === '2027-01-09' && r.rich.confirmationNumber === '5550123' && r.basic.title === 'Rose\'s Luxury', J(r));
check('learned: a rule waiting for review isn’t used', S.enRead_(OT2, { email: { 'opentable.com': { rule: L[0].rule, status: 'review' } } }, TODAY).via === 'plain');

// ---- the scan with AI down ----
const cand = (id, o) => Object.assign({ id, subject: 's', body: '', html: '', from: 'X <a@b.com>', thread: { id: 'th-' + id } }, o);
reset();
S.epNoAiBatch_([cand('m1', { subject: 'Your United flight', html: FLIGHT, from: 'United <unitedairlines@united.com>' }), cand('m2', OT), cand('m3', { subject: 'Your order has shipped', body: 'Thanks for shopping.' })]);
check('AI down, markup → an Itinerary row, marked read without AI', ROWS.length === 1 && ROWS[0][2] === 'flight' && ROWS[0][3] === 'UA 110 IAD→CUN' && JSON.parse(ROWS[0][9]).readWithoutAi === 'markup' && MARKED.some(x => x[0] === 'm1' && x[2] === 'created_no_ai'), J(ROWS));
check('…its flag says read without AI · check it', FLAGS.some(f => /read without AI · check it/.test(f.flag)));
check('AI down, plain only → a "Check this booking" flag, held', FLAGS.some(f => /Check this booking/.test(f.flag) && /4821937/.test(f.reason)) && MARKED.some(x => x[0] === 'm2' && x[1] === 'held' && x[2] === 'no_ai'));
check('AI down, not a booking it can tell → kept unprocessed with VERA/No AI', !MARKED.some(x => x[0] === 'm3') && J(LABELS['th-m3']) === J(['VERA/No AI']));
check('no AI was called for any of them', AI_CALLS.length === 0);
check('the scan picks the No-AI queue up again', /label:vera-no-ai/.test(S.buildTravelSearchQuery_()));
reset(); LABELS['th-m1'] = ['VERA/No AI']; AI = (t) => t === 'email_parse' ? [200, J({ basic: { type: 'flight', title: 'UA 110', date: '2027-01-10' }, rich: { confirmationNumber: 'RXJ34P' } })] : [503, ''];
S.processConfirmedEmail_(cand('m1', { subject: 'Your United flight', body: 'UA 110 Jan 10 confirmation RXJ34P' }), { vendor: 'United', date: '2027-01-10', confidence: 0.95 });
check('with AI back, the kept email is read and leaves the queue', ROWS.length === 1 && J(LABELS['th-m1']) === J([]) && MARKED.some(x => x[2] === 'created'));
check('the extraction calls go out as email_parse (Never AI for emails covers them)', J(AI_CALLS) === J(['email_parse']));
reset(); ROWS = [['ITIN-1', '', 'dining', 'Diplomate', '2026-12-18', '', '', '', '', '{}', '']]; AI = () => [503, ''];
S.processConfirmedEmail_(cand('m9', OT), { vendor: 'Diplomate', date: '2026-12-18', confidence: 0.95 });
check('AI down mid-way on an enrich (a close match) → kept for later, not marked enriched with nothing', !MARKED.length && J(LABELS['th-m9']) === J(['VERA/No AI']) && ROWS[0][9] === '{}');
reset(); ROWS = [['ITIN-1', '', 'dining', 'Le Diplomate', '2026-12-18', '', '', '', '', '{}', '']]; AI = () => [503, ''];
S.processConfirmedEmail_(cand('m7', OT), { vendor: 'Le Diplomate', date: '2026-12-18', confidence: 0.95 });
check('…and on a held match too', !MARKED.length && !FLAGS.length && J(LABELS['th-m7']) === J(['VERA/No AI']));
reset(); AI = () => [503, ''];
S.processConfirmedEmail_(cand('m8', { subject: 'United', html: FLIGHT, from: 'United <u@united.com>' }), { vendor: 'United', date: '2027-01-10', confidence: 0.95 });
check('AI down mid-way on a new booking with markup → the markup read creates it', ROWS.length === 1 && MARKED.some(x => x[0] === 'm8'));

// ---- inbox ----
const items = [{ id: 'e1', from: 'Sam Lee <sam@friends.org>', body: 'Are you free Friday?' }, { id: 'e2', from: 'Deals <deals@shop.com>', body: '50% off. Unsubscribe here.' }, { id: 'e3', from: 'Bank <alerts@bank.com>', listUnsub: '<mailto:u@bank.com>' }, { id: 'e4', from: 'New Person <np@x.org>', body: 'Hello' }];
let ups = S.enSortLearn_(items, [{ id: 'e1', category: 'needs_reply' }, { id: 'e3', category: 'informational' }, { id: 'e4', category: 'bogus' }]);
check('inbox: each AI sort teaches a rule per sender address; unknown categories ignored', J(ups.map(u => [u.key, u.rule.category])) === J([['sam@friends.org', 'needs_reply'], ['alerts@bank.com', 'informational']]));
const rules = { sender: { 'sam@friends.org': { rule: { category: 'needs_reply' }, status: 'active' }, 'alerts@bank.com': { rule: { category: 'informational' }, status: 'active' } } };
let so = S.enSortNoAi_(items, rules);
check('inbox AI down: known senders get their label (learned beats the unsubscribe header)', J(so.sorted.map(x => [x.id, x.category, x.via])) === J([['e1', 'needs_reply', 'learned'], ['e2', 'promotional', 'rules'], ['e3', 'informational', 'learned']]));
check('inbox AI down: an unknown sender with no unsubscribe link is left for AI', J(so.left) === J(['e4']));
check('inbox: a sender rule under review isn’t used', S.enSortNoAi_([items[0]], { sender: { 'sam@friends.org': { rule: { category: 'needs_reply' }, status: 'review' } } }).left.length === 1);
const corr = S.enSortCorrections_([{ thread: 't1', key: 'sam@friends.org', category: 'needs_reply' }, { thread: 't2', key: 'alerts@bank.com', category: 'informational' }, { thread: 't3', key: 'x@y.z', category: 'promotional' }],
  { t1: ['informational'], t2: ['informational'], t3: ['promotional', 'informational'] });
check('inbox: a label you changed becomes that sender’s rule (yours); unchanged or doubled labels aren’t', corr.length === 1 && corr[0].key === 'sam@friends.org' && corr[0].rule.category === 'informational' && corr[0].ev === 'you' && corr[0].source === 'you');
reset(); LABELS = { t1: ['VERA/Informational'] };
const P = { getProperty: k => PROPS[k] || null, setProperty: (k, v) => { PROPS[k] = v; } };
PROPS.EMAIL_ADMIN_LAST_BATCH = J([{ thread: 't1', key: 'sam@friends.org', category: 'needs_reply' }]);
check('inbox: corrections are read from Gmail at the next sort and saved', S.eaNoteCorrections_(P) === 1 && RULES[1][0] === 'sender' && RULES[1][3] === 'you' && PROPS.EMAIL_ADMIN_LAST_BATCH === '[]');
const now = new Date('2026-12-01T12:00:00Z');
check('inbox: the window stays open at the oldest email left for AI', S.eaNextScan_(now, [new Date('2026-11-29T08:00:00Z'), new Date('2026-11-30T08:00:00Z')]).toISOString() === '2026-11-29T07:59:59.000Z' && S.eaNextScan_(now, []).getTime() === now.getTime());
check('inbox: no draft replies without AI, sorted mail skipped next time, AI-down detected', /if \(!noAi\) createEmailDraft_\(msgId, draftBody\);/.test(EA) && /eaThreadCats_\(item\.thread\)\.length\) alreadySorted/.test(EA) && /if \(_eaAiCode_ !== 200 && typeof enSortNoAi_ === 'function'\)/.test(EA) && /_eaAiCode_ = responseCode;/.test(EA));
check('inbox: each AI sort feeds the sender rules', /prRulesSave_\(enSortLearn_\(batchPayload, classifications\)\)/.test(EA));
check('booking scan: AI down goes to the no-AI reader, not dropped', /if \(!results\.length && _epAiCode_ !== 200 && typeof enRead_ === 'function'\) \{\s*epNoAiBatch_\(batch\);/.test(EP) && /_epAiCode_ = response\.getResponseCode\(\);/.test(EP));

// ---- gateway, page ----
check('phase 4 or later is live; the AI page gets the emails and inbox counts', Number((GW.match(/var AI_PHASE_SHIPPED_ = (\d+);/) || [])[1]) >= 4 && /out\.emails = prRulesCounts_\(\{ email: r\.email \}\);/.test(GW) && /out\.inbox = prRulesCounts_\(\{ sender: r\.sender \}\);/.test(GW));
check('rule kinds email and sender are kept and counted', J(S.prRulesCounts_({ email: { a: { status: 'active' } }, sender: { b: { status: 'review' } } })) === J({ stores: 0, lines: 0, fields: 0, phrases: 0, emails: 1, senders: 1, active: 1, review: 1 }));
check('AI page: emails and inbox say how they work without AI', /Reads the booking data airlines and hotels put in their emails/.test(APP) && /Labels senders it learned from AI/.test(APP));
check('both email jobs stay off by default (left to you)', /if \(String\(enabled \|\| ''\)\.trim\(\)\.toLowerCase\(\) !== 'true'\)/.test(EP) && /if \(enabled !== 'true'\)/.test(EA));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
