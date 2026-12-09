// System › Checks › Tests, release 3 on the server (TestsPage.js): Connections (free checks now,
// paid ones from their last real call) and the dry runs, which run a real piece of VERA and
// write nothing — the nightly flags call's dedup, the birthday sync's decisions, the email
// parser's routing, and the ARIA request round trip. Invented names and dates.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('TestsPage.js'), WEB = read('WebApp.js'), CODE = read('Co' + 'de.js'), ID = read('ImportantDates.js'), EP = read('EmailParser.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function ctx(extra) { const c = Object.assign({ Logger: { log() {} }, Date, Math, JSON, String, Number, Object, Array, parseInt, isNaN, RegExp, Set, LOW_CONF: 0.60, HIGH_CONF: 0.85, MATCH_ENRICH: 80, MATCH_HOLD: 50 }, extra || {}); vm.createContext(c); vm.runInContext(SRC, c); return c; }
const fnOf = (src, name) => { const i = src.indexOf('function ' + name + '('); let d = 0; for (let j = src.indexOf('{', i); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i, j + 1); } return ''; };

console.log('Connections');
{
  const c = ctx();
  check('a paid service with no call yet: worth knowing, never called now', J(c.trPaidConn_('ai', 'AI', [], 'ai')) === J({ key: 'ai', title: 'AI', lvl: 'warn', detail: 'no call recorded yet · not called now (it costs)', fix: 'ai' }));
  check('…its last call worked: fine', c.trPaidConn_('w', 'Weather', [{ lastSuccess: 5, lastFailure: 0, consecutiveFailures: 0 }], 'conn').lvl === 'ok');
  const bad = c.trPaidConn_('ai', 'AI', [{ lastSuccess: 5, lastFailure: 9, consecutiveFailures: 2, lastError: 'HTTP 401' }], 'ai');
  check('…its last call failed: red, saying why, with where to fix it', bad.lvl === 'bad' && /last call failed: HTTP 401/.test(bad.detail) && bad.fix === 'ai');
  const it = c.trConnItem_([{ key: 'gmail', title: 'Gmail', lvl: 'ok', detail: 'reads fine', fix: '' }, { key: 'slack', title: 'Slack', lvl: 'bad', detail: 'refused: invalid_auth', fix: 'conn' }]);
  check('the Overview item leads with what’s red, and keeps the rows', it.group === 'conn' && it.lvl === 'bad' && it.why === 'Slack: refused: invalid_auth' && it.fix === 'conn' && it.rows.length === 2);
  check('the paid services are not called here', !/veraAiFetch_|callClaude|fetchWithHealth_\('openweather|aviationstack\.com/.test(fnOf(SRC, 'trConnections_')));
}

console.log('\nThe flag dry run');
{
  const c = ctx();
  const fp = (s, f, k) => (k || f).toLowerCase(), sim = (k, set) => [...set].some(x => x.split('_')[0] === k.split('_')[0]);
  const d = c.trFlagDedup_([{ flag: 'Pay tax', key: 'tax_q4' }, { flag: 'Renew passport', key: 'passport_renew' }, { flag: 'Bill', key: 'verizon_dec' }, { flag: 'Bill again', key: 'verizon_jan', changed: true }, { flag: 'Pay tax', key: 'tax_q4' }],
    ['tax_q4', 'verizon_nov'], fp, sim);
  check('raised once, an exact repeat and a look-alike dropped, a changed one kept', J(d.keep.map(f => f.key)) === J(['passport_renew', 'verizon_jan']) && J(d.dupes.map(x => x.key + ':' + x.why)) === J(['tax_q4:already raised before', 'verizon_dec:a flag like it was raised before', 'tax_q4:already raised before']), J([d.keep, d.dupes]));
  const WF = fnOf(CODE, 'writeFlags');
  check('…which is the night’s own rule (exact fingerprint, then the fuzzy key unless it says what changed)', /if \(existing\.has\(fp\)\)/.test(WF) && /if \(flag\.key && !flag\.changed && keysAreSimilar_\(flag\.key, existing\)\)/.test(WF) && /if \(f\.key && !f\.changed && similar\(f\.key, seen\)\)/.test(SRC));
  const DRY = fnOf(SRC, 'webTestFlagsDry_');
  check('the dry run calls the same flags call the night does', /generateFlags\(events, tasks, summaries, nightlyUnstash_\('NIGHTLY_PTO_STATS'\), ledger, suppressed, undefined, events\)/.test(DRY));
  check('…and writes nothing: no flags, no held list, no prune, no PTO snapshot', !/writeFlags\(|flagHoldBackRun_\(|veraStoreSet_|fqPrune_\(|writePTOSnapshot_\(|appendRow|recordFlagsGenerated_/.test(DRY));
}

console.log('\nBirthdays');
{
  const c = ctx();
  const ev = [{ title: "Luca's Birthday", mmdd: '12-04' }, { title: "Lucas's Birthday", mmdd: '02-06' }, { title: 'Sam Birthday', mmdd: '01-09' }, { title: 'Dentist', mmdd: '01-10' }, { title: "Luca's Birthday", mmdd: '12-04' }];
  const rows = [{ label: "Lucas's Birthday", person: 'Lucas', mmdd: '02-06' }, { label: "Sam's Birthday", person: 'Sam', mmdd: '01-08' }, { label: 'Anniversary', person: 'Luca', mmdd: '12-04' }];
  const b = c.trBirthdayPreview_(ev, rows);
  check('Luca is new (not Lucas, and not an anniversary row): would be added', J(b.add) === J([{ person: 'Luca', mmdd: '12-04' }]), J(b.add));
  check('…Lucas already there', J(b.matched) === J([{ person: 'Lucas', mmdd: '02-06' }]));
  check('…Sam’s date would be corrected', J(b.fix) === J([{ person: 'Sam', from: '01-08', to: '01-09' }]));
  const SY = fnOf(ID, 'syncCalendarBirthdaysToImportantDates_');
  check('…the same name rule as the nightly sync', /var person  = title\.replace\(\/'\?s\?\\s\*birthday\\s\*\$\/i, ''\)\.trim\(\);/.test(SY) && /String\(e\['Person'\] \|\| ''\)\.trim\(\)\.toLowerCase\(\) === want/.test(SY));
  check('the read writes nothing', !/appendRow|setValue|deleteRow/.test(fnOf(SRC, 'webTestDatesRead_')));
}

console.log('\nThe email parser');
{
  const c = ctx();
  check('not a booking: left alone', c.trParseRoute_({ isConfirmation: false, confidence: 0.9 }, null).route === 'skip');
  check('unsure: a flag to confirm', c.trParseRoute_({ isConfirmation: true, confidence: 0.7 }, null).route === 'hold');
  check('sure, and matches an itinerary item: adds the details to it', c.trParseRoute_({ isConfirmation: true, confidence: 0.95 }, { score: 90, title: 'Hotel Lisbon', date: '2027-05-30' }).words === 'A booking that matches “Hotel Lisbon” on 2027-05-30: it would add the details to that itinerary item.');
  check('sure, a maybe match: asks you first', c.trParseRoute_({ isConfirmation: true, confidence: 0.95 }, { score: 60, title: 'Hotel' }).route === 'confirm');
  check('sure, no match: a new itinerary item', c.trParseRoute_({ isConfirmation: true, confidence: 0.95 }, { score: 10 }).route === 'create');
  check('…the same thresholds the scan uses', /const HIGH_CONF\s+= 0\.85/.test(EP) && /const LOW_CONF\s+= 0\.60/.test(EP) && /const MATCH_ENRICH\s+= 80/.test(EP) && /const MATCH_HOLD\s+= 50/.test(EP));
  const P = fnOf(SRC, 'webTestEmailParse_') + fnOf(SRC, 'webTestEmailList_');
  check('the parse dry run writes nothing and doesn’t mark the email read', !/markProcessed_|processConfirmedEmail_|writeFlags|createItineraryRowFromEmail_|enrichItineraryRow_|enQueue_|enUnqueue_/.test(P));
}

console.log('\nThe ARIA round trip');
{
  const sheet = { rows: [], appendRow(r) { this.rows.push(r.slice()); }, getLastRow() { return this.rows.length + 1; }, getRange(r, c, n) { const self = this; return { getValues: () => self.rows.slice(r - 2, r - 2 + n).map(x => [x[0]]) }; }, deleteRow(n) { this.rows.splice(n - 2, 1); } };
  const c = ctx({ ariaRequestsSheet_: () => sheet, ariaRequestToRow_: r => [r.id, r.kind, r.status], ariaReadRequests_: () => sheet.rows.map(x => ({ id: x[0] })), webAriaStatus_: () => ({ health: { level: 'ok', text: 'ARIA ran 6:52 AM' } }) });
  sheet.rows.push(['REQ-1', 'watch', 'active']);
  const r = c.webTestAriaRoundtrip_();
  check('writes a test request, reads it back, removes it', r.ok === true && r.steps.length === 4 && r.steps.every(s => s.ok) && J(sheet.rows) === J([['REQ-1', 'watch', 'active']]), J(r));
  check('…as status Test, so ARIA ignores it', /status: 'test'/.test(fnOf(SRC, 'webTestAriaRoundtrip_')));
  check('…and says when ARIA last ran', r.aria && /6:52/.test(r.aria.text));
}

console.log('\nRoutes');
check('owner-only', ['test_connections', 'test_flags_dry', 'test_dates_read', 'test_email_list', 'test_email_parse', 'test_aria_roundtrip'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(peopleOwnerOnly_\\(\\) \\|\\|").test(WEB)));
check('the morning check includes Connections (free)', /if \(env\.connRows\) items\.push\(trConnItem_\(env\.connRows\)\);/.test(SRC) && /var connRows = null; try \{ connRows = trConnections_\(\); \}/.test(SRC));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
