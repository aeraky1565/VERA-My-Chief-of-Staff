// #316, the last strong fits: "What happens when you save" for adding the week's shopping (Kitchen), an
// Eyes order arriving and the usual contacts or a contacts prescription (Health), an important date (People),
// and every feature switch-off asking first with what stops (Settings). Each card comes from the code the
// save runs; the message after repeats it. Invented meals, lenses and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const MB = read('MealBoard.js'), PA = read('Pantry.js'), OH = read('OnHand.js'), EY = read('Eyes.js'), ID = read('ImportantDates.js'), WEB = read('WebApp.js');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ctx = code => { const c = { Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array, RegExp, parseInt, isNaN }; vm.createContext(c); vm.runInContext(code, c); return c; };

console.log('\nKitchen: adding the week’s shopping');
{
  const c = ctx(fnSrc(PA, 'normalizeItemName_') + '\n' + fnSrc(OH, 'mpCovers_') + '\n' + fnSrc(MB, 'mbIngredientsPlan_') + '\n' + fnSrc(MB, 'mbIngredientsLines_'));
  const stores = [{ tabId: 'wf', storeName: 'Whole Foods' }, { tabId: 'gi', storeName: 'Giant' }];
  const open = [{ tabId: 'wf', food: c.normalizeItemName_('eggs') }];
  const items = [{ name: 'Eggs', tabId: 'wf' }, { name: 'Spinach', tabId: 'wf' }, { name: 'Lemons', tabId: 'wf' }, { name: 'Rice', tabId: 'gi' }, { name: 'Spinach', tabId: 'wf' }, { name: 'Tahini', tabId: 'gone' }];
  const plan = c.mbIngredientsPlan_(items, stores, open);
  check('the plan: new ones by store; the same food once; already listed and gone stores left off', J(plan.add.map(x => x.name + '@' + x.store)) === J(['Spinach@Whole Foods', 'Lemons@Whole Foods', 'Rice@Giant']) && J(plan.skip) === J(['Eggs', 'Spinach']) && J(plan.unknown) === J(['Tahini']), J(plan));
  check('the card', J(c.mbIngredientsLines_(plan)) === J(['Adds 3 items: Whole Foods 2, Giant 1', 'Already on a list, left off: Eggs, Spinach', { t: 'Its store isn’t on your lists any more, left off: Tahini', warn: true }]), J(c.mbIngredientsLines_(plan)));
  const add = fnSrc(MB, 'webMealIngredientsAdd_');
  check('the route: a preview writes nothing; the save adds exactly the plan and says the same', add.indexOf('if ((body || {}).preview)') !== -1 && add.indexOf('if ((body || {}).preview)') < add.indexOf('veraLocked_(') && /plan\.add\.forEach\(function\(x\) \{ addShoppingItem_\(x\.tabId, x\.name\);/.test(add) && /lines: mbIngredientsLines_\(plan\) \};/.test(add));
}

console.log('\nEyes: an order arriving, the usual contacts, a prescription');
{
  const consts = EY.slice(EY.indexOf('var EY_RX_TAB_'), EY.indexOf('// The numbers a prescription carries'));
  const c = ctx(consts + '\n' + ['eyText_', 'eyUtc_', 'eyDays_', 'eyAddDays_', 'eyLife_', 'eyAddMonths_', 'eyLifeAdd_', 'eyChangeTag_', 'eySupply_', 'eySupplyLines_'].map(n => fnSrc(EY, n)).join('\n'));
  const usual = [{ person: 'Sam', what: 'Contacts', lensesPerPack: '6', lensLife: 'month' }];
  const orders = [{ id: 'EO-1', person: 'Sam', what: 'Contacts', date: '2026-12-10', boxes: '1', received: '' }];
  const before = c.eySupply_('Sam', orders, usual, '2026-12-24', {}, '2028-01-01', null);
  const after = c.eySupply_('Sam', [Object.assign({}, orders[0], { received: '2026-12-22' })], usual, '2026-12-24', {}, '2028-01-01', null);
  const l = c.eySupplyLines_(before, after, 'Counting starts Dec 22: ' + after.pairs + ' pairs');
  check('order received: pairs, the next change, the run-out and the reorder', J(l) === J(['Counting starts Dec 22: 6 pairs', 'Next “Change contacts” (pair 2 of 6) is due Fri Jan 22', 'They run out around Tue Jun 22', 'Reorder Task and flag from Sat May 22; High from Tue Jun 8']), J(l));
  const rx = c.eySupply_('Sam', [Object.assign({}, orders[0], { received: '2026-12-22' })], usual, '2026-12-24', {}, '2027-03-01', null);
  const rl = c.eySupplyLines_(after, rx, '');
  check('a prescription that runs out first: the reorder comes earlier, and amber says book the exam', rl.includes('Reorder Task and flag from Thu Apr 22 (was Sat May 22); High from Tue Jun 8') && J(rl[rl.length - 1]) === J({ t: 'The prescription expires Mon Mar 1, before they run out: book the exam first', warn: true }), J(rl));
  const two = c.eySupply_('Sam', [Object.assign({}, orders[0], { received: '2026-12-22' })], [Object.assign({}, usual[0], { lensLife: '2weeks' })], '2026-12-24', {}, '2028-01-01', null);
  const ul = c.eySupplyLines_(after, two, '');
  check('the usual lens lasting 2 weeks: recounted, with what it was', ul.includes('They run out around Tue Mar 16 (was Tue Jun 22)') && ul.some(x => /due Tue Jan 5 \(was Fri Jan 22\)/.test(x)), J(ul));
  check('nothing to count yet, or on the way: said plainly', /Not counted yet/.test(c.eySupplyLines_(null, null, '')[0]) && /On the way/.test(c.eySupplyLines_(null, { onWay: true }, '')[0]));
  const rec = fnSrc(EY, 'webEyeOrderReceived_'), us = fnSrc(EY, 'webEyeUsualSave_'), sv = fnSrc(EY, 'webEyeSave_');
  check('the routes: each preview answers before anything is written; each save carries the lines', rec.indexOf('if (b.preview)') < rec.indexOf('tiLocked_(') && rec.indexOf('if (b.preview)') !== -1 && /r\.lines = lines;/.test(rec)
    && us.indexOf('if (b.preview)') !== -1 && us.indexOf('if (b.preview)') < us.indexOf('tiLocked_(') && /lines: lines \}; \}\);/.test(us)
    && sv.indexOf('if (b.preview)') !== -1 && sv.indexOf('if (b.preview)') < sv.indexOf('tiLocked_(') && sv.indexOf('if (b.preview)') < sv.indexOf('veraDriveSave_') && /lines: rxLines \};/.test(sv));
  check('the page, the previews and the saves count the same way', /people\.forEach\(function\(p\) \{ supply\[p\] = eySupplyOf_\(p, cur\.current, orders, usual, exams, ticks, today\); \}\);/.test(EY) && /before = eySupplyOf_\(person/.test(EY) && /after: eySupplyOf_\(person, inp\.current, inp\.orders, inp\.usual, exams, ticks, today\)/.test(EY));
}

console.log('\nPeople: an important date');
{
  const c = ctx(ID);
  const today = new Date(2026, 11, 24);
  const l = c.idSaveLines_({ date: '3rd sun of sep', person: 'Victoria', leadTime: '30', addToCalendar: 'Joint Chaos', calendarLeadDays: '14' }, [], today, { medDays: 7, highDays: 1, wants: true });
  check('the next date worked out from the rule, the flags, the calendar', J(l) === J(['Next: Sun Sep 19, 2027 (worked out each year from “3rd sun of sep”)', 'A flag from Fri Aug 20 (30 days before); Medium from Sun Sep 12; High the day before', 'Goes on Joint Chaos for Sun Sep 19, placed 14 days ahead (Sun Sep 5)']), J(l));
  const nog = c.idSaveLines_({ date: '03-14', person: 'Pat', leadTime: '30' }, [], today, { wants: false });
  check('someone without a Gift Ideas card: only the day itself; no calendar line when it isn’t added', J(nog) === J(['Next: Sun Mar 14, 2027', 'Only a flag on the day: Pat has no card in Gift Ideas']), J(nog));
  check('a date VERA can’t read: amber', J(c.idSaveLines_({ date: 'whenever' }, [], today, {})) === J([{ t: 'VERA can’t read that date: use MM-DD, YYYY-MM-DD or a rule like “3rd sun of sep”', warn: true }]));
  const add = fnSrc(WEB, 'webAddImportantDate_'), up = fnSrc(WEB, 'webUpdateImportantDate_');
  check('the routes: previews write nothing; saves carry the lines', add.indexOf('if (p.preview)') !== -1 && add.indexOf('if (p.preview)') < add.indexOf('appendRow') && /lines: roSayLines_\(lines, p\.reachOut, person\) \};/.test(add) && up.indexOf('if (p.preview)') !== -1 && up.indexOf('if (p.preview)') < up.indexOf('setValue') && /return \{ ok: true, id: id, lines: roSayLines_\(lines, p\.reachOut, fields\.Person\) \};/.test(up));
}

console.log('\nthe screens');
{
  const blk = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  const EYB = s => blk(s, '// ---- EyesTab (', '// ---- /EyesTab ----'), MBB = s => blk(s, '// ---- MealBoard (', '// ---- /MealBoard ----'), SFB = s => blk(s, '// ---- SaveFeedback (', '// ---- /SaveFeedback ----');
  check('the shared blocks stay word for word', EYB(APP).length > 1000 && EYB(APP) === EYB(LITE) && MBB(APP).length > 1000 && MBB(APP) === MBB(LITE) && SFB(APP) === SFB(LITE));
  check('the card can ask through a screen’s own helper', /Promise\.resolve\(p\.ask\?p\.ask\(q\):p\.how==='get'\?apiGet\(p\.apiUrl,p\.apiToken,q\):apiPost\(p\.apiUrl,p\.apiToken,q\)\)/.test(APP));
  check('Kitchen: the card above “Add N to lists”, and the message after', /h\(SavePreview,\{ask:props\.post,body:\{action:'meal_ingredients_add',items:picked\.items\}\}\)/.test(APP) && /props\.say\(r\.lines&&r\.lines\.length\?'Done: '\+sfLinesText_\(r\.lines\)/.test(APP));
  check('Eyes: “They arrived today” asks first, with the card', /onClick:function\(\)\{setRecAsk\(o\.id\);\}/.test(APP) && /h\(SavePreview,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:\{action:'eye_order_received',id:o\.id\}\}\)/.test(APP) && !/onClick:function\(\)\{post\(\{action:'eye_order_received',id:o\.id\},function\(\)\{flash\('Marked received: the count starts today\.'\);\}\);\}/.test(APP));
  check('Eyes: the card on the usual contacts and on a contacts prescription', /h\(SavePreview,\{apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:Object\.assign\(\{action:'eye_usual_save',person:who\},uform\)\}\)/.test(APP) && /form\.kind==='contacts'&&form\.exam\?h\(SavePreview,\{key:'pv',apiUrl:props\.apiUrl,apiToken:props\.apiToken,body:\{action:'eye_save'/.test(APP));
  check('Dates: the card in the form, and the message after', /React\.createElement\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,how:'get',body:Object\.assign\(editEntry\?\{action:'update_important_date',id:editEntry\.ID\}:\{action:'add_important_date'\},fl\)\}\)/.test(APP) && (APP.match(/showToast\('Saved\. '\+sfLinesText_\(/g) || []).length >= 2 && /React\.createElement\(DatesHome,\{apiUrl:apiUrl,apiToken:apiToken,/.test(APP));
  check('Settings: every Off asks first with what stops', /\/\/ #316: every Off asks first, with what stops \(from the feature list\)\.\n    if\(f\.state==='on'\)return setSheet\(\{f:f,mode:'off'\}\);/.test(APP) && !/if\(f\.risky\|\|deps\.length\|\|\(f\.notif\|\|\[\]\)\.length\|\|\(f\.t\|\|\[\]\)\.length>2\)return setSheet/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
