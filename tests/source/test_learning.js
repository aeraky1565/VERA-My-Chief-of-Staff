// Learning from your corrections (Learning.js, plan B1, Nov 28). Pins:
//  - a receipt line's group or season you change on save is learned for that item, and the next
//    scan starts that way; a line left as shown confirms what was learned; a save not from a scan
//    VERA remembers teaches nothing;
//  - every scanned line carries a season (learned, else guessed), so turning it into 🎄 Home picks it up;
//  - the card per store: the same card twice in a row at a store, by the same person, is the one
//    suggested there, over the best grocery rate; a different card starts the count again; a card
//    no longer theirs is never suggested;
//  - the stores stay small (most recent kept), and Forget undoes any one;
//  - wiring: both scans apply it, every save notes it, Done shopping and Log a grocery run use the
//    learned season, the panel in System › Checks lists both with Forget.
// Runs in a vm over fake Script Properties and cache. Every item, store and card is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RL = read('Learning.js'), SET = read('Settings.js'), GQ = read('GroceryRun.js'), GR = read('Groceries.js'), PAN = read('Pantry.js'), WEB = read('WebApp.js'),
  SL = read('SignalLearning.js'), HP = read('HomePurchases.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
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

function ctx(today) {
  const props = {}, cache = {};
  const c = { JSON, Object, String, Number, Math, Array, parseInt, isFinite, Logger: { log() {} }, props, cache,
    Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => today || '2026-11-28' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] == null ? null : props[k], setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] == null ? null : cache[k], put: (k, v) => { cache[k] = v; } }) },
    veraLocked_: fn => fn() };
  vm.createContext(c);
  vm.runInContext([/var VERA_STATE_BUNDLES_ = \{[\s\S]*?\n\};/.exec(SET)[0], ...['veraStateProp_', 'veraStateNames_', 'veraStateGet_', 'veraStateSet_'].map(n => extractFn(SET, n)),
    extractFn(PAN, 'normalizeItemName_'), extractFn(HP, 'hpSeasonGuess_'), /var SL_MONTHS_ = .*;/.exec(SL)[0], /var SL_BROAD_HEADS_ = .*;/.exec(SL)[0], /var SL_FILLER_ = .*;/.exec(SL)[0], extractFn(SL, 'extractKeyPattern_'), extractFn(read('Notify.js'), 'notifMinutes_'), extractFn(read('Notify.js'), 'checkinAt_'), RL].join('\n'), c);
  return c;
}

console.log('Receipt lines');
{
  const c = ctx();
  const scan = () => c.rlScanLines_([{ name: 'christmas wreath', kind: 'home', food: false }, { name: 'paper towels', kind: 'supply', food: false }, { name: 'string lights', kind: 'supply', food: false }, { name: 'bananas', kind: 'grocery', food: true }]);
  let s = scan();
  check('every line carries a season: guessed from the name, else blank', s[0].season === 'Christmas' && s[2].season === '' && s.every(x => 'season' in x));
  check('nothing learned yet: the groups are as read', J(s.map(x => x.kind)) === J(['home', 'supply', 'supply', 'grocery']) && !s.some(x => x.learned));
  check('what VERA showed is remembered for the save', J(JSON.parse(c.cache.RL_GUESS || '{}')) === J({ 'christmas wreath': 'h|Christmas', 'paper towels': 's|', 'string lights': 's|', bananas: 'g|' }));
  // You save: string lights were Home · Christmas, the wreath is Home · Other, paper towels as shown.
  const changed = c.rlNoteLines_([{ name: 'string lights', kind: 'home', season: 'Christmas' }, { name: 'christmas wreath', kind: 'home', season: 'Other' }, { name: 'paper towels', kind: 'supply', food: false }]);
  check('two changes learned (group, season); the one left as shown isn’t stored', changed === 2 && J(Object.keys(c.rlItems_()).sort()) === J(['christmas wreath', 'string lights']), J(c.rlItems_()));
  s = scan();
  check('next scan: string lights start as 🎄 Home · Christmas, marked learned', s[2].kind === 'home' && s[2].season === 'Christmas' && s[2].learned === true && s[2].food === false, J(s[2]));
  check('…the wreath keeps the season you chose', s[0].season === 'Other' && s[0].learned === true);
  check('…the rest as read', s[1].kind === 'supply' && !s[1].learned && s[3].kind === 'grocery');
  c.rlNoteLines_([{ name: 'string lights', kind: 'home', season: 'Christmas' }]);
  check('saving it as shown confirms it: 2 times', c.rlParseItem_(c.rlItems_()['string lights']).times === 2);
  c.rlNoteLines_([{ name: 'string lights', kind: 'supply' }]);
  check('changing it back is learned too, the count starting again', J(c.rlParseItem_(c.rlItems_()['string lights'])) === J({ kind: 'supply', season: '', times: 1, at: '2026-11-28' }));
  const c2 = ctx();
  check('a save VERA didn’t scan teaches nothing', c2.rlNoteLines_([{ name: 'string lights', kind: 'home', season: 'Christmas' }]) === 0 && !c2.props.VERA_STATE_LEARN_ITEMS);
  check('the receipt’s matched name is the key when there is one', c.rlApply_([{ name: 'ks lights 100ct', match: 'string lights', kind: 'home' }], { 'string lights': 'h|Christmas|1|2026-11-28' })[0].season === 'Christmas');
  const big = {}; for (let i = 0; i < 150; i++) big['item ' + i] = 'h||1|2026-' + String(1 + (i % 12)).padStart(2, '0') + '-' + String(1 + (i % 28)).padStart(2, '0');
  c.rlItemsSave_(big);
  const kept = c.rlItems_();
  check('at most 120 items, the most recent kept, well under 9 KB', Object.keys(kept).length === 120 && c.props.VERA_STATE_LEARN_ITEMS.length < 8000, c.props.VERA_STATE_LEARN_ITEMS.length);
}

console.log('\nThe card per store');
{
  const c = ctx();
  c.rlNoteCard_('Costco', 'Ahmed', 'Costco Visa');
  check('once is not a habit: nothing suggested', c.rlCardFor_(c.rlCards_(), 'Costco', 'Ahmed', ['Costco Visa', 'Amex Gold']) === null);
  c.rlNoteCard_('costco ', 'Ahmed', 'Costco Visa');
  const s = c.rlCardFor_(c.rlCards_(), 'Costco', 'Ahmed', ['Costco Visa', 'Amex Gold']);
  check('twice in a row (any spelling of the store): suggested, and says why', s && s.card === 'Costco Visa' && s.learned && s.why === 'what you used at costco the last 2 times', J(s));
  check('…only for that person', c.rlCardFor_(c.rlCards_(), 'Costco', 'Victoria', ['Costco Visa']) === null);
  check('…never a card that is no longer theirs', c.rlCardFor_(c.rlCards_(), 'Costco', 'Ahmed', ['Amex Gold']) === null);
  c.rlNoteCard_('Costco', 'Ahmed', 'Amex Gold');
  check('a different card starts the count again', c.rlCardFor_(c.rlCards_(), 'Costco', 'Ahmed', ['Costco Visa', 'Amex Gold']) === null);
  c.rlNoteCard_('Costco', 'Ahmed', '');
  check('a run not on a card changes nothing', c.rlCards_()['costco|Ahmed'].split('|')[0] === 'Amex Gold');
}

console.log('\nWhat VERA learned, and Forget');
{
  const c = ctx();
  c.rlItemsSave_({ 'string lights': 'h|Christmas|2|2026-11-28', 'oat milk': 'g||1|2026-11-20' });
  c.rlNoteCard_('Costco', 'Ahmed', 'Costco Visa'); c.rlNoteCard_('Costco', 'Ahmed', 'Costco Visa'); c.rlNoteCard_('Target', 'Ahmed', 'Red Card');
  const l = c.rlLearnedLists_(c.rlItems_(), c.rlCards_());
  check('items, newest first, with group, season and times', J(l.items.map(x => [x.name, x.kind, x.season, x.times])) === J([['string lights', 'home', 'Christmas', 2], ['oat milk', 'grocery', '', 1]]));
  check('cards only where they are in force', J(l.cards.map(x => [x.store, x.who, x.card, x.times])) === J([['Costco', 'Ahmed', 'Costco Visa', 2]]), J(l.cards));
  check('Forget an item', c.webLearnForget_({ parameter: { type: 'item', key: 'string lights' } }).ok && !c.rlItems_()['string lights']);
  check('Forget a card', c.webLearnForget_({ parameter: { type: 'card', key: 'costco|Ahmed' } }).ok && !c.rlCards_()['costco|Ahmed']);
  check('…one it doesn’t know says so', c.webLearnForget_({ parameter: { type: 'item', key: 'nope' } }).ok === false && c.webLearnForget_({ parameter: { type: 'x', key: 'k' } }).ok === false);
}

console.log('\nWiring');
check('its own Script Properties bundles', /LEARN_ITEMS:\s+\['LEARN_ITEMS'\]/.test(SET) && /LEARN_CARDS:\s+\['LEARN_CARDS'\]/.test(SET));
check('both scans apply it: Log a grocery run and Done shopping', /if \(typeof rlScanLines_ === 'function'\) lines = rlScanLines_\(lines\);/.test(extractFn(GQ, 'gqClean_')) && /rlScanLines_\(lines\)/.test(extractFn(PAN, 'readReceipt_')));
check('…and the scan sends each line’s season', /season: l\.season \|\| '', learned: !!l\.learned/.test(extractFn(GQ, 'gqClean_')));
check('every save notes what changed: pantry lines, Done shopping, Home lines', /rlNoteLines_\(items\)/.test(extractFn(GQ, 'webGqLog_')) && /rlNoteLines_\(b\.items/.test(extractFn(WEB, 'webReceiptLog_')) && /rlNoteLines_\(homeLines\.map/.test(extractFn(GR, 'webGroceryLog_')));
check('a saved run notes its card', /rlNoteCard_\(x\.store, x\.who, x\.card\)/.test(extractFn(GR, 'webGroceryLog_')));
check('the setup suggests the learned card first', /suggested: used \|\| grBestCard_\(/.test(extractFn(GR, 'webGrocerySetup_')));
check('the route and the panel data', /case 'learn_forget':\s*return jsonOut_\(webLearnForget_\(e\)\)/.test(WEB) && /out\.receipts = rl\.items; out\.cards = rl\.cards;/.test(extractFn(SL, 'webSignalLearned_')));
const blk = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); return i === -1 || j === -1 ? '' : s.slice(i, j); };
const GRB = blk(APP, '// ---- GroceryRun (Log a grocery run', '// ---- /GroceryRun ----'), SHB = blk(APP, '// ---- ShopList (Shopping tab)', '// ---- /ShopList ----');
check('the screens take the learned season: both dashboards', /function rcSeasonFor_\(x\)\{return x&&x\.season\?String\(x\.season\):rcSeasonGuess_/.test(GRB) && GRB === blk(LITE, '// ---- GroceryRun (Log a grocery run', '// ---- /GroceryRun ----') && SHB === blk(LITE, '// ---- ShopList (Shopping tab)', '// ---- /ShopList ----'));
check('…on reading and on turning a line into 🎄 Home', (GRB.match(/rcSeasonFor_\(x\)/g) || []).length === 3 && (SHB.match(/rcSeasonFor_\(x\)/g) || []).length === 2 && !/rcSeasonGuess_\(x\.name\)|[^ ]rcSeasonGuess_\(name\)/.test(GRB + SHB));


console.log('\nSnooze habits');
{
  const c = ctx();
  // 2026-11-28 is a Saturday: Monday is 2 days out, so the menu's "Monday" isn't offered; use a Wednesday.
  const W = '2026-11-25';
  check('what each snooze was: Tomorrow, 2 days, Monday, A week, Slack’s 3 days, a picked date', J(['2026-11-26', '2026-11-27', '2026-11-30', '2026-12-02', '', '2026-12-25'].map((u, i) => c.rlSnoozeChoice_(u, i === 4 ? 3 : null, W)))
    === J(['tomorrow', '2days', 'monday', 'week', 'd3', 'date']));
  check('…and back to a day', c.rlSnoozeUntil_('monday', W) === '2026-11-30' && c.rlSnoozeUntil_('d3', W) === '2026-11-28' && c.rlSnoozeUntil_('week', W) === '2026-12-02' && c.rlSnoozeUntil_('date', W) === '');
  let m = {};
  m = c.rlSnoozeRun_(m, 'pto_burn', 'monday', W); m = c.rlSnoozeRun_(m, 'pto_burn', 'monday', W);
  check('twice is not yet a habit', c.rlSnoozeUsual_(m, 'pto_burn') === null);
  m = c.rlSnoozeRun_(m, 'pto_burn', 'monday', W);
  check('three times in a row: the usual, with its label', J(c.rlSnoozeUsual_(m, 'pto_burn')) === J({ choice: 'monday', label: 'Monday', times: 3, at: W }));
  m = c.rlSnoozeRun_(m, 'pto_burn', 'tomorrow', W);
  check('a different choice starts the count again', c.rlSnoozeUsual_(m, 'pto_burn') === null);
  ['date', 'date', 'date'].forEach(x => { m = c.rlSnoozeRun_(m, 'gift', x, W); });
  check('a date you pick is never suggested', c.rlSnoozeUsual_(m, 'gift') === null);
  ['', '', ''].forEach(() => c.rlNoteSnooze_('PTO_BURN_BEHIND_2026_11', '2026-11-30', null, W));
  const kind = c.extractKeyPattern_('PTO_BURN_BEHIND_2026_11');
  check('a real snooze is noted under the flag’s kind', c.rlUsualSnoozeFor_('PTO_BURN_BEHIND_2026_12').choice === 'monday' && !!c.rlSnoozes_()[kind], J(c.rlSnoozes_()));
  check('Forget a snooze habit', c.webLearnForget_({ parameter: { type: 'snooze', key: kind } }).ok && !c.rlUsualSnoozeFor_('PTO_BURN_BEHIND_2026_12'));
}

console.log('\nThe morning check-in time');
{
  const c = ctx();
  let t = {};
  const day = n => '2026-11-' + String(n).padStart(2, '0');
  [60, 55, 70, 50, 65, 58, 62].forEach((w, i) => { t = c.rlCiSent_(t, day(2 + i), 390, false); t = c.rlCiAnswer_(t, day(2 + i), 390 + w); t = c.rlCiAnswer_(t, day(2 + i), 390 + w + 200); });
  check('only the day’s first answer counts', t.wd.length === 7 && t.wd[0] === '2026-11-02:60', J(t.wd));
  check('seven days: too soon to suggest', c.rlCiSuggest_(t, {}, '2026-11-28').length === 0);
  t = c.rlCiSent_(t, day(20), 390, false); t = c.rlCiAnswer_(t, day(20), 450);
  let sg = c.rlCiSuggest_(t, { morning_checkin_time: '06:30' }, '2026-11-28');
  check('eight days, usually about an hour late: move the 6:30 workday check-in to 7:30', sg.length === 1 && sg[0].which === 'wd' && sg[0].key === 'morning_checkin_time' && sg[0].from === '06:30' && sg[0].to === '07:30' && sg[0].wait === 60, J(sg));
  check('…said plainly', /usually answer about 60 min after the 6:30 AM check-in \(8 days\)\. Move it to 7:30 AM\?/.test(sg[0] && sg[0].text), sg[0] && sg[0].text);
  check('weekends are counted apart', c.rlCiSuggest_(t, {}, '2026-11-28').every(x => x.which !== 'we'));
  let q = {}; for (let i = 1; i <= 9; i++) { q = c.rlCiSent_(q, day(i), 390, false); q = c.rlCiAnswer_(q, day(i), 390 + 30); }
  check('answering within 45 minutes: no suggestion', c.rlCiSuggest_(q, {}, '2026-11-28').length === 0);
  let late = {}; for (let i = 1; i <= 9; i++) { late = c.rlCiSent_(late, day(i), 510, true); late = c.rlCiAnswer_(late, day(i), 510 + 180); }
  const lw = c.rlCiSuggest_(late, {}, '2026-11-28')[0];
  check('never later than 10:00', lw && lw.which === 'we' && lw.to === '10:00', J(lw));
  let odd = c.rlCiSent_({}, day(1), 390, false); odd = c.rlCiAnswer_(odd, day(2), 500);
  check('an answer on another day than the check-in teaches nothing', !odd.wd);
  check('Not now holds it back until its date', c.rlCiSuggest_(Object.assign({}, t, { later: { wd: '2026-12-20' } }), {}, '2026-11-28').length === 0 && c.rlCiSuggest_(Object.assign({}, t, { later: { wd: '2026-11-20' } }), {}, '2026-11-28').length === 1);
  c.rlTimingSave_(t);
  const saved = []; c.webSetConfigValue_ = e => { saved.push(e.parameter); return { ok: true }; }; c.getConfigValues = () => ({ morning_checkin_time: '06:30' });
  const r = c.webLearnCheckin_({ parameter: { which: 'wd', do: 'apply' } });
  check('Move it sets the Config time and starts counting again', r.ok && J(saved) === J([{ key: 'morning_checkin_time', value: '07:30' }]) && !c.rlTiming_().wd, J(r));
  c.rlTimingSave_(t);
  const l = c.webLearnCheckin_({ parameter: { which: 'wd', do: 'later' } });
  check('Not now: 30 days', l.ok && l.until === '2026-12-28' && c.rlTiming_().later.wd === '2026-12-28');
  check('…nothing to move says so', c.webLearnCheckin_({ parameter: { which: 'we', do: 'apply' } }).ok === false);
}

console.log('\nWiring (B2)');
{
  const SLK = read('Slack.js'), REM = read('Reminders.js');
  check('its own bundles', /LEARN_SNOOZE:\s+\['LEARN_SNOOZE'\]/.test(SET) && /LEARN_TIMING:\s+\['LEARN_TIMING'\]/.test(SET));
  check('every snooze is noted', /rlNoteSnooze_\(String\(flagKey\), until, days, ftToday_\(\)\)/.test(extractFn(WEB, 'webSnooze_')));
  check('Flags carry the usual snooze', /f\.usualSnooze = \{ choice: u\.choice, label: u\.label \}/.test(extractFn(WEB, 'webGetFlags_')));
  check('Slack’s snooze button uses it, and the tap honours it', /'Snooze: ' \+ u\.label : 'Snooze 3 days'/.test(extractFn(SLK, 'buildFlagBlocks_')) && /rlSnoozeUntil_\(sv\[1\], ftToday_\(\)\)/.test(extractFn(SLK, 'handleSlackInteractionSync_')));
  check('the check-in going out and your first answer are noted', /rlNoteCheckinSent_\(now, weekend\)/.test(extractFn(REM, 'checkMorningWellnessCheckin_')) && /rlNoteCheckinAnswer_\(new Date\(\)\)/.test(extractFn(SLK, 'handleSlackInteractionSync_')));
  check('Move it is yours alone', /case 'learn_checkin':\s*return jsonOut_\(peopleOwnerOnly_\(\) \|\| webLearnCheckin_\(e\)\)/.test(WEB));
  check('the panel data', /out\.snoozes = /.test(extractFn(SL, 'webSignalLearned_')) && /out\.checkin = rlCiSuggest_\(/.test(extractFn(SL, 'webSignalLearned_')));
  check('the morning email is left alone', !/morning_nudge_time|morning_email/.test(RL));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
const PAGES = process.env.VERA_PAGES_ROOT || ROOT;
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the panel: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const LEARNED = { ok: true, patterns: 12, quiet: [], kept: [], engaged: [], newThisWeek: [],
    receipts: [{ key: 'string lights', name: 'string lights', kind: 'home', season: 'Christmas', times: 2, at: '2026-11-28' }, { key: 'oat milk', name: 'oat milk', kind: 'grocery', season: '', times: 1, at: '2026-11-20' }],
    cards: [{ key: 'costco|Ahmed', store: 'Costco', who: 'Ahmed', card: 'Costco Visa', times: 3, at: '2026-11-28' }],
    snoozes: [{ key: 'pto_burn', label: 'pto burn', choice: 'monday', usual: 'Monday', times: 4 }],
    checkin: [{ which: 'wd', key: 'morning_checkin_time', from: '06:30', to: '07:30', wait: 60, days: 9, text: 'On workdays you usually answer about 60 min after the 6:30 AM check-in (9 days). Move it to 7:30 AM?' }] };
  for (const width of [390, 1280]) {
    console.log('\n@' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(PAGES, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(learned => {
      window.__ev = [];
      window.apiGet = (u, t, p) => { window.__ev.push(p); if (p.action === 'signal_learned') return Promise.resolve(JSON.parse(JSON.stringify(learned)));
        if (p.action === 'signal_regroup') return Promise.resolve({ ok: true, dry: true, before: 12, after: 12, merges: [] }); return Promise.resolve({ ok: true }); };
      document.querySelectorAll('.modal-overlay').forEach(n => n.remove()); const root = document.getElementById('root'); if (root) root.style.display = 'none';
      const d = document.createElement('div'); d.id = 'sl'; d.style.padding = '0 16px'; document.body.appendChild(d);
      ReactDOM.createRoot(d).render(React.createElement(SysLearned, { apiUrl: 'u', apiToken: 't' }));
      const f = document.createElement('div'); f.id = 'fc'; f.style.padding = '0 16px'; document.body.appendChild(f); window.__acts = [];
      ReactDOM.createRoot(f).render(React.createElement(FlagCard, { flag: { id: 'F1', date: '2026-11-25', source: 'Nightly', flag: 'PTO burn behind', reason: 'r', urgency: 'Low', key: 'pto_burn_behind', usualSnooze: { choice: 'week', label: 'A week' } }, onAction: function(a, id, x, until, label) { window.__acts.push([a, id, until, label]); }, busy: false, today: '2026-11-25' }));
    }, LEARNED);
    await page.waitForTimeout(400);
    const t = await page.$eval('#sl', n => n.innerText).catch(() => '');
    check('From your receipts: each item with its group, season and times', /From your receipts · 2/i.test(t) && /string lights/.test(t) && /🎄 Home · Christmas · 2 times/.test(t) && /🥕 Grocery · 1 time\b/.test(t), t);
    check('Cards by store: store, who, card, how many times', /Cards by store · 1/i.test(t) && /Costco · Ahmed/.test(t) && /Costco Visa, the last 3 times/.test(t), t);
    await page.click('#sl .sl-item[data-key="string lights"] .sl-forget'); await page.waitForTimeout(80);
    await page.click('#sl .sl-card .sl-forget'); await page.waitForTimeout(80);
    const sent = (await page.evaluate(() => window.__ev)).filter(e => e.action === 'learn_forget').map(e => e.type + ':' + e.key);
    check('Forget sends learn_forget for that one', J(sent) === J(['item:string lights', 'card:costco|Ahmed']), J(sent));
    const t2 = await page.$eval('#sl', n => n.innerText).catch(() => '');
    check('the check-in suggestion, with Move it and Not now', /Morning check-in time/.test(t2) && /Move it to 7:30 AM\?/.test(t2) && !!(await page.$('#sl .sl-ci-apply')) && !!(await page.$('#sl .sl-ci-later')), t2);
    check('Snooze habits: the kind, its usual, Forget', /Snooze habits · 1/i.test(t2) && /pto burn/.test(t2) && /Usually Monday · 4 times in a row/.test(t2), t2);
    await page.click('#sl .sl-ci-apply'); await page.waitForTimeout(80);
    await page.click('#sl .sl-snooze .sl-forget'); await page.waitForTimeout(80);
    const ev2 = (await page.evaluate(() => window.__ev));
    check('Move it sends learn_checkin apply; Forget sends the snooze', ev2.some(e => e.action === 'learn_checkin' && e.which === 'wd' && e.do === 'apply') && ev2.some(e => e.action === 'learn_forget' && e.type === 'snooze' && e.key === 'pto_burn'));
    await page.click('#fc .btn-snooze'); await page.waitForTimeout(60);
    const menu = await page.$$eval('#fc .flag-snooze-menu [role=menuitem]', ns => ns.map(n => n.innerText));
    check('Flags: your usual snooze comes first, marked', /^A week/.test(menu[0] || '') && /you usually pick this/.test(menu[0] || '') && !!(await page.$('#fc .flag-snooze-usual')) && menu.filter(x => /^A week/.test(x)).length === 1, J(menu));
    await page.click('#fc .flag-snooze-usual'); await page.waitForTimeout(40);
    check('…and snoozes a week from today', J(await page.evaluate(() => window.__acts)) === J([['snooze', 'F1', '2026-12-02', 'A week']]));
    check('no sideways scroll, no page errors', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
