// HOA & flyers per neighborhood (#273 part 2): who gets scanned (each neighborhood with a site, its extra
// pages too; where you live falls back to Config's link; no profiles → Config's link as before), the flags
// (where you live: everything, keyed as before; elsewhere: only what you'd act on, keyed and labelled with the
// neighborhood), a scan per neighborhood and logged with it, Scan now for one, and flyers saved with their
// neighborhood. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const NW = read('NeighborhoodWatcher.js'), WEB = read('WebApp.js'), NB = read('Neighborhood.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1); }
  throw new Error('unbalanced: ' + name);
}
const FETCHED = [], FLAGS = [], LOG = [['ID', 'Scanned At', 'URL', 'Items Found', 'New Flags', 'Notes']];
let CFG_URL = 'https://hoa.example/', NGS = [], AI = '[]';
const logSheet = { getLastRow: () => LOG.length, getRange: (r, c) => ({ getValue: () => (LOG[r - 1] || [])[c - 1] || '', setValue: v => { LOG[r - 1][c - 1] = v; } }), appendRow: row => LOG.push(row) };
const S = {
  NEIGHBORHOOD_HOA_URL_KEY: 'NEIGHBORHOOD_HOA_URL', veraSetting_: () => CFG_URL, webGetNeighborhoods_: () => ({ neighborhoods: NGS }),
  fetchTracked_: (src, url) => { FETCHED.push(url); return { getContentText: () => '<html><body><h1>' + url + '</h1><p>Board meeting Jan 12</p></body></html>' }; },
  veraAiFetch_: () => ({ getResponseCode: () => 200, getContentText: () => J({ content: [{ text: AI }] }) }), getApiKey: () => 'k', CLAUDE_MODEL: 'm',
  writeFlags: f => FLAGS.push(...f), recordFlagsGenerated_: () => {}, getSuppressedKeyPatterns_: () => ['hoa_meeting_old_one'], recordFeedResult_: () => {}, veraLog_: () => {}, recordHeartbeat_: () => {}, flushSystemLog_: () => {}, runLogStart_: () => {},
  featureOn_: () => true, Logger: { log() {} }, Utilities: { formatDate: () => '2026-12-10' }, Session: { getScriptTimeZone: () => 'UTC' },
  SpreadsheetApp: { openById: () => ({ getSheetByName: n => n === 'NEIGHBORHOOD_HOA_SCANS' ? logSheet : null }) }, CONFIG: { SHEET_ID: 'x' }, TABS: { NEIGHBORHOOD_HOA_SCANS: 'NEIGHBORHOOD_HOA_SCANS' },
};
vm.createContext(S);
['hoaTargets_', 'hoaText_', 'hoaFlagsFor_', 'hoaScanTarget_', 'scanHoaWebsite_'].forEach(n => vm.runInContext(extractFn(NW, n), S));
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

console.log('\nwho gets scanned');
check('no neighborhood profiles yet: Config’s link, as before', J(run('hoaTargets_()')) === J([{ ngId: '', name: '', here: true, urls: ['https://hoa.example/'] }]));
NGS = [{ id: 'N1', name: 'Oakwood', here: true, hoaWebsite: '', scanPages: 'https://hoa.example/news.html, https://hoa.example/letters.html' },
  { id: 'N2', name: 'Dune Way', here: false, hoaWebsite: 'https://dune.example/', scanPages: 'https://dune.example/' },
  { id: 'N3', name: 'Pine Court', here: false, hoaWebsite: '', scanPages: '' }];
const T = run('hoaTargets_()');
check('each neighborhood with a site, plus its extra pages (no repeats); where you live falls back to Config’s link; none without a site', J(T) === J([
  { ngId: 'N1', name: 'Oakwood', here: true, urls: ['https://hoa.example/', 'https://hoa.example/news.html', 'https://hoa.example/letters.html'] },
  { ngId: 'N2', name: 'Dune Way', here: false, urls: ['https://dune.example/'] }]), J(T));
check('page text: scripts, styles and tags out', run('hoaText_("<script>x()</script><style>.a{}</style><p>Pool <b>opens</b> May 1</p>")') === 'Pool opens May 1');

console.log('\nthe flags');
const ITEMS = [{ type: 'meeting', title: 'Board meeting Jan 12', date: '2027-01-12' }, { type: 'notice', title: 'New bike rule' }, { type: 'event', title: 'Pool party' }, { type: 'meeting', title: 'Old one' }];
let f = run('hoaFlagsFor_(I, T, ["hoa_meeting_old_one"])', { I: ITEMS, T: T[0] });
check('where you live: every item, keyed as before ([HOA], hoa_<type>_<title>), a suppressed one skipped', J(f.map(x => x.key)) === J(['hoa_meeting_board_meeting_jan_12', 'hoa_notice_new_bike_rule', 'hoa_event_pool_party']) && f.every(x => /^\[HOA\] /.test(x.flag)) && f[0].urgency === 'Medium' && f[2].urgency === 'Low');
f = run('hoaFlagsFor_(I, T, [])', { I: ITEMS, T: T[1] });
check('elsewhere: only what you’d act on (the notice), keyed and labelled with the neighborhood', J(f.map(x => [x.key, x.flag])) === J([['hoa_n2_notice_new_bike_rule', '[HOA · Dune Way] New bike rule']]));

console.log('\nscanning');
AI = J(ITEMS.slice(0, 2));
let r = run('scanHoaWebsite_()');
check('a weekly run scans every neighborhood’s pages', J(FETCHED) === J(['https://hoa.example/', 'https://hoa.example/news.html', 'https://hoa.example/letters.html', 'https://dune.example/']) && r.sites === 2 && r.items === 4 && r.flags === 3, J(r));
check('…each scan logged with its neighborhood (the column named on first use)', LOG[0][6] === 'Neighborhood' && J(LOG.slice(1).map(x => [x[6], x[3], x[4]])) === J([['N1', 2, 2], ['N2', 2, 1]]) && /news\.html/.test(LOG[1][2]));
FETCHED.length = 0;
r = run('scanHoaWebsite_("N2")');
check('Scan now for one neighborhood scans only its pages', J(FETCHED) === J(['https://dune.example/']) && r.sites === 1);
check('Scan now sends the neighborhood and reports what it found', /var ng = \(\(e && e\.parameter\) \|\| \{\}\)\.ng;\s*var r = scanHoaWebsite_\(ng \? String\(ng\) : undefined\) \|\| \{\};/.test(WEB) && /case 'run_hoa_scan':\s+return jsonOut_\(webRunHoaScan_\(e\)\);/.test(WEB));
S.featureOn_ = () => false; FETCHED.length = 0;
check('off in Feature Flags: nothing fetched', (run('scanHoaWebsite_()'), FETCHED.length === 0)); S.featureOn_ = () => true;

console.log('\nflyers');
check('a flyer is saved with its neighborhood (a Neighborhood column after Photo and Event ID)', /var NB_PHOTO_COL_ = 13, NB_EVENT_COL_ = 14, NB_NG_COL_ = 15;/.test(NB) && /\[\['Photo', 'Event ID', 'Neighborhood'\]\]/.test(NB)
  && /var ngF = \(b\.neighborhood \|\| ''\)\.toString\(\)\.trim\(\);\s*if \(ngF\) \{ nbEnsureCols_\(sh\); sh\.getRange\(sh\.getLastRow\(\), NB_NG_COL_\)\.setValue\(ngF\.slice\(0, 40\)\); \}/.test(WEB));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
