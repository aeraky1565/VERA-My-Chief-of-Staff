// ARIA page clean-up (Dec 29): a Draft or Watching row for a trip under way or over leaves the page and
// "Needs a look"; "Dates changed in VERA" shows only while ARIA's dates still differ from VERA's, and
// 5 days at most. ARIA's tracker is never written. Invented trips.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'Aria.js'), 'utf8');
const SET = fs.readFileSync(path.join(ROOT, 'Settings.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const c = { Math, Date, String, Number, Object, Array, JSON }; vm.createContext(c);
vm.runInContext('var ARIA_STALE_DAYS_ = 7; var ARIA_DATECHANGE_DAYS_ = ' + (SRC.match(/var ARIA_DATECHANGE_DAYS_ = (\d+);/) || [0, 'NaN'])[1] + ';\n' +
  ['ariaDays_', 'ariaSameTripKey_', 'ariaRowKey_', 'ariaUnderway_', 'ariaDateChangeLive_', 'ariaDateChangeSeen_', 'ariaGaps_'].map(n => fnSrc(SRC, n)).join('\n'), c);
const T = '2027-03-10';
const vt = [{ tripId: 'TRIP-NOW', label: 'Snow week', startDate: '2027-03-06', endDate: '2027-03-14' },
  { tripId: 'TRIP-SOON', label: 'Lake trip', startDate: '2027-04-05', endDate: '2027-04-13' },
  { tripId: 'TRIP-MOVED', label: 'Beach trip', startDate: '2027-05-10', endDate: '2027-05-17' }];
const w = [
  { tripId: 'TRIP-NOW', label: 'Snow week', status: 'draft', earliest: '2027-03-06', latest: '2027-03-14', dateChange: true },
  { tripId: 'TRIP-SOON', label: 'Lake trip', status: 'draft', earliest: '2027-04-05', latest: '2027-04-13', dateChange: true },
  { tripId: 'TRIP-MOVED', label: 'Beach trip', status: 'watching', earliest: '2027-05-03', latest: '2027-05-10', dateChange: true, origins: 'IAD', dests: 'MIA', ceiling: 300, tier: 'Weekly' },
  { tripId: 'TRIP-OLD', label: 'Autumn trip', status: 'watching', earliest: '2026-10-01', latest: '2026-10-08', origins: 'IAD', dests: 'SFO', ceiling: 300 },
  { tripId: 'TRIP-NOW', label: 'Snow week', status: 'booked', earliest: '2027-03-06', latest: '2027-03-14' },
];
c.vt = vt; c.w = w;
console.log('\ntrips under way or over');
{
  const g = vm.runInContext('ariaGaps_(vt, w, [], [], "' + T + '", {})', c);
  check('a draft for a trip under way is not "Still a draft"', !g.draft.some(x => x.id === 'TRIP-NOW') && g.draft.some(x => x.id === 'TRIP-SOON'), JSON.stringify(g.draft));
  check('…nor "Dates changed"', !g.dateChanged.some(x => x.id === 'TRIP-NOW'));
  check('a past window is not stale', !g.stale.some(x => x.id === 'TRIP-OLD'), JSON.stringify(g.stale));
  const by = {}; vt.forEach(t => { by[t.tripId] = t; }); c.by = by;
  check('booked rows are never hidden for it', vm.runInContext('ariaUnderway_(w[4], by, "' + T + '")', c) === false);
  check('a trip leaving today counts as under way', vm.runInContext('ariaUnderway_({tripId:"TRIP-SOON",status:"draft"}, by, "2027-04-05")', c) === true);
  check('the page drops those rows too (Booked stays)', /watch = watch\.filter\(function\(w\) \{ return !ariaUnderway_\(w, tripsById, today\); \}\);/.test(SRC));
}
console.log('\n"Dates changed in VERA"');
{
  const g = vm.runInContext('ariaGaps_(vt, w, [], [], "' + T + '", {})', c);
  check('dates that already match VERA: cleared, even with ARIA\'s flag on', !g.dateChanged.some(x => x.id === 'TRIP-SOON'));
  check('dates that still differ: listed', g.dateChanged.some(x => x.id === 'TRIP-MOVED'), JSON.stringify(g.dateChanged));
  const g4 = vm.runInContext('ariaGaps_(vt, w, [], [], "' + T + '", {"TRIP-MOVED":"2027-03-06"})', c);
  check('still listed on day 4', g4.dateChanged.some(x => x.id === 'TRIP-MOVED'));
  const g5 = vm.runInContext('ariaGaps_(vt, w, [], [], "' + T + '", {"TRIP-MOVED":"2027-03-05"})', c);
  check('gone after 5 days', !g5.dateChanged.some(x => x.id === 'TRIP-MOVED'));
  const s = vm.runInContext('ariaDateChangeSeen_(w, {"TRIP-MOVED":"2027-03-01","TRIP-GONE":"2027-01-01"}, "' + T + '")', c);
  check('first-seen days: kept, today for a new flag, dropped once unflagged', s['TRIP-MOVED'] === '2027-03-01' && s['TRIP-SOON'] === T && !('TRIP-GONE' in s), JSON.stringify(s));
  check('kept in VERA\'s own state, never ARIA\'s tracker', /ARIA:\s+\['ARIA_DATECHANGE_SEEN'\]/.test(SET) && /veraStateSet_\('ARIA', \{ ARIA_DATECHANGE_SEEN: JSON\.stringify\(dateSeen\) \}\)/.test(SRC));
  check('the cards drop the warning too once it\'s cleared', /if \(w\.dateChange && !ariaDateChangeLive_\(/.test(SRC));
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
