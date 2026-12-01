// Photos without AI (PhotoRead.js, #260 phase 2): Drive OCR (the copy is always deleted), the plain
// readers on realistic OCR text (two receipts, glasses and contacts prescriptions, a gift card, a
// coupon, an Uber receipt, a flyer, a schedule), the learned rules (kept only when they read the AI's
// answer back, counted, corrected, set aside for review), the one flow (AI ok → learn; AI off or
// failing → rules; neither → a plain error) and each reader wired to it. Everything is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PR = read('PhotoRead.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const extract = (src, name) => { const at = src.indexOf('function ' + name + '('); if (at === -1) throw new Error('missing ' + name); return src.slice(at, src.indexOf('\n}\n', at) + 3); };
const varLine = (src, name) => { const m = src.match(new RegExp('var ' + name + '\\s*=[\\s\\S]*?;[^\\n]*\\n')); if (!m) throw new Error('missing var ' + name); return m[0]; };

// ---- the world: Drive OCR, a Rules tab, the AI gateway ------------------------------------
let OCR_TEXT = '', OCR_THROW = false, CREATED = [], REMOVED = [], HEALTH = [], RULES = null, AI = null, AI_CALLS = [], CACHE = {};
function rulesSheet() {
  return { getLastRow: () => RULES.length, getMaxRows: () => 1000,
    getRange: (r, c, nr, nc) => ({
      getValues: () => RULES.slice(r - 1, r - 1 + (nr || 1)).map(row => Array.from({ length: nc || 1 }, (x, j) => row[c - 1 + j] ?? '')),
      setValues: v => { v.forEach((row, i) => { RULES[r - 1 + i] = row.slice(); }); },
      setNumberFormat() { return this; } }),
    hideSheet() {} };
}
const S = {
  console, JSON, Math, Date, String, Number, Object, Array, isNaN, isFinite, parseInt, parseFloat, RegExp, Buffer,
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: () => '2026-12-01', base64Decode: s => Buffer.from(s, 'base64'), newBlob: (bytes, mime, name) => ({ bytes, mime, name }) },
  Drive: { Files: {
    create: (meta, blob, opts) => { const id = 'DOC' + (CREATED.length + 1); CREATED.push({ id, meta, mime: blob.mime, opts }); return { id }; },
    remove: id => { REMOVED.push(id); } } },
  DocumentApp: { openById: id => ({ getBody: () => ({ getText: () => { if (OCR_THROW) throw new Error('conversion failed'); return OCR_TEXT; } }) }) },
  veraDriveFolderId_: k => k === 'check' ? 'CHECK-FOLDER' : '',
  recordApiHealth_: (src, ok, detail) => HEALTH.push({ src, ok, detail }),
  getSpreadsheet: () => ({ getSheetByName: n => n === 'VERA Rules' && RULES ? rulesSheet() : null }),
  ensureSheet: (ss, name, headers) => { RULES = [headers.slice()]; return rulesSheet(); },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  CacheService: { getScriptCache: () => ({ get: k => CACHE[k] || null, put: (k, v) => { CACHE[k] = v; }, remove: k => { delete CACHE[k]; } }) },
  getApiKey: () => 'k', CLAUDE_MODEL: 'm',
  veraAiFetch_: (task, o) => { AI_CALLS.push(task); const r = AI(task, JSON.parse(o.payload)); return { getResponseCode: () => r[0], getContentText: () => J(r[0] === 200 ? { content: [{ type: 'text', text: r[1] }] } : { type: 'error', error: { type: r[0] === 503 ? 'vera_ai_off' : 'overloaded', message: 'x' } }) }; },
};
vm.createContext(S);
try { vm.runInContext(PR, S); } catch (e) { check('PhotoRead.js loads', false, e.message); }
// The helpers the readers lean on, from their own files.
const PANTRY = read('Pantry.js'), GQ = read('GroceryRun.js'), EY = read('Eyes.js'), GC = read('GiftCards.js'), WEB = read('WebApp.js'), NW = read('NeighborhoodWatcher.js'), SCH = read('Scheduler.js'), AR = read('AirportRide.js');
vm.runInContext(PANTRY.match(/var PANTRY_AISLES_ = \[[\s\S]*?\]\];\n/)[0] + extract(PANTRY, 'pantryAisle_') + extract(PANTRY, 'normalizeItemName_') + extract(GQ, 'gqStoreMatch_'), S);
const reset = () => { OCR_TEXT = ''; OCR_THROW = false; CREATED = []; REMOVED = []; HEALTH = []; RULES = null; AI_CALLS = []; CACHE = {}; S._prRules_ = null; vm.runInContext('_prRules_ = null;', S); };
const B64 = Buffer.from('a photo').toString('base64');

// ---- OCR ---------------------------------------------------------------------------------
reset(); OCR_TEXT = 'TRADER JOE\'S\nBANANAS 0.29';
let o = S.veraOcr_(B64, 'image/jpeg');
check('OCR: the photo becomes a Google Doc in the _VERA check folder, read in English', o.ok && o.text.indexOf('BANANAS') !== -1 && CREATED[0].meta.mimeType === 'application/vnd.google-apps.document' && J(CREATED[0].meta.parents) === J(['CHECK-FOLDER']) && CREATED[0].opts.ocrLanguage === 'en');
check('OCR: the temporary Doc is deleted', J(REMOVED) === J(['DOC1']));
check('OCR: API health records drive:ocr', HEALTH.length === 1 && HEALTH[0].src === 'drive:ocr' && HEALTH[0].ok === true);
reset(); OCR_THROW = true;
o = S.veraOcr_(B64, 'image/png');
check('OCR: reading fails → not ok, and the Doc is still deleted', !o.ok && /conversion failed/.test(o.error) && J(REMOVED) === J(['DOC1']) && HEALTH[0].ok === false);
reset();
check('OCR: a data: prefix is stripped; a non-photo is refused without touching Drive', S.veraOcr_('data:image/jpeg;base64,' + B64, 'image/jpg').ok === false && CREATED.length === 1 && S.veraOcr_(B64, 'text/html').ok === false && CREATED.length === 1);
check('OCR: PDFs are read too', S.veraOcr_(B64, 'application/pdf').error === '' && CREATED.length === 2);

// ---- the plain readers -----------------------------------------------------------------------
const COSTCO = 'COSTCO\nWHOLESALE\nFairfax #123\n4725 West Ox Rd\nE 512515 KS ORG BANANAS 1.99 E\nE 1234567 KS PAPER TOWEL 22.99 A\nE 98765 ROTISSERIE CHKN 4.99 E\nSUBTOTAL 29.97\nTAX 1.38\n**** TOTAL 31.35\nVISA 31.35\n11/28/2026 14:32';
let r = S.prReceipt_(COSTCO, S.prRulesIndex_([]), { stores: ['Costco', 'Giant'], list: ['Bananas'], today: '2026-12-01' });
check('receipt: one of your stores from the header', r.obj.store === 'Costco' && r.unsure.indexOf('store') === -1);
check('receipt: the date and the total (not the subtotal or the card line)', r.obj.date === '2026-11-28' && r.obj.total === 31.35);
check('receipt: three items, prices, no subtotal/tax/total/payment lines', r.obj.items.length === 3 && J(r.obj.items.map(x => x.price)) === J([1.99, 22.99, 4.99]), J(r.obj.items));
check('receipt: paper towels are a supply, bananas food and matched to the list', r.obj.items[1].food === false && r.obj.items[1].kind === 'supply' && r.obj.items[0].food === true && r.obj.items[0].match === 'Bananas');
check('receipt: each item carries its line fingerprint (letters only)', r.obj.items[0].rk === 'e ks org bananas' && !/\d/.test(r.obj.items.map(x => x.rk).join('')));
check('receipt: nothing learned yet', r.learned === false && r.used.length === 0);
const TJ = 'TRADER JOE\'S\n6394 Springfield Plaza\nSpringfield VA 22150\nStore #652 - (703) 555-0100\nSALE TRANSACTION\nBANANAS ORGANIC\n0.29\nGREEK YOGURT PLAIN\n5.49\nMANDARINS 2 LB BAG\n3.99\nItems in Transaction:3\nBalance to pay $9.77\nVISA $9.77\n12/01/2026 10:15';
r = S.prReceipt_(TJ, S.prRulesIndex_([]), { stores: ['Trader Joe\'s'], today: '2026-12-01' });
check('receipt: a name line then a price line is one item (Trader Joe’s layout)', J(r.obj.items.map(x => [x.name, x.price])) === J([['bananas organic', 0.29], ['greek yogurt plain', 5.49], ['mandarins bag', 3.99]]), J(r.obj.items.map(x => [x.name, x.price])));
check('receipt: "Balance to pay" is the total; the store and date are read', r.obj.total === 9.77 && r.obj.store === 'Trader Joe\'s' && r.obj.date === '2026-12-01');
r = S.prReceipt_('CORNER MARKET\n1/2/2027\nMILK 3.49', S.prRulesIndex_([]), { today: '2026-12-01' });
check('receipt: an unknown store is the header, title-cased and marked to check; a future date isn’t used', r.obj.store === 'Corner Market' && r.unsure.indexOf('store') !== -1 && r.obj.date !== '2027-01-02');

const GLASSES = 'Dr. Maya Patel, O.D.\nFairfax Eye Care\nExam Date: 11/15/2026\n      SPH    CYL    AXIS   ADD\nOD  -2.25  -0.75   180   +1.50\nOS  -2.00  -0.50   x175   +1.50\nPD 63\nExpires: 11/15/2028';
let g = S.prEyeRx_(GLASSES, 'glasses').obj;
check('glasses Rx: each eye’s SPH, CYL, AXIS and ADD', g.odSph === '-2.25' && g.odCyl === '-0.75' && g.odAxis === '180' && g.odAdd === '+1.50' && g.osSph === '-2.00' && g.osCyl === '-0.50' && g.osAxis === '175' && g.osAdd === '+1.50', J(g));
check('glasses Rx: PD, exam, expiry and doctor', g.pd === '63' && g.exam === '2026-11-15' && g.expires === '2028-11-15' && /Patel/.test(g.doctor));
const CONTACTS = 'CONTACT LENS PRESCRIPTION\nBrand: Acuvue Oasys 2-week\n     PWR    BC    DIA\nOD  -2.50   8.4   14.0\nOS  -2.25   8.4   14.0\nExam: 10/02/2026   Expires: 10/02/2027\nDr. Sam Lee OD';
g = S.prEyeRx_(CONTACTS, 'contacts').obj;
check('contacts Rx: power per eye, BC and DIA', g.odSph === '-2.50' && g.osSph === '-2.25' && g.bc === '8.4' && g.dia === '14.0', J(g));
check('contacts Rx: exam and expiry on one line are told apart; lens and wear', g.exam === '2026-10-02' && g.expires === '2027-10-02' && /Acuvue/.test(g.lens) && g.wear === '2-week');
check('Rx: no OD/OS rows → nothing', S.prEyeRx_('Thank you for visiting', 'glasses') === null);

const CARD = 'Target\nGiftCard\n$50.00\nCard Number\n0412 3456 7890 1234\nAccess Number 98765432';
let c = S.prGiftCard_(CARD, S.prRulesIndex_([]), { stores: [] });
check('gift card: store, number, access number as PIN, balance', c.obj.store === 'Target' && c.obj.number === '0412 3456 7890 1234' && c.obj.pin === '98765432' && c.obj.balance === 50 && c.obj.kind === 'Gift card', J(c.obj));
check('gift card: read by pattern, so number and PIN are marked to check', c.unsure.indexOf('number') !== -1 && c.unsure.indexOf('pin') !== -1);
check('gift card: a Visa card is Prepaid; MM/YY is the month’s last day', S.prGiftCard_('VISA\nPrepaid\n4111 1111 1111 1111\nVALID THRU 02/28\nCVV 123', S.prRulesIndex_([]), {}).obj.expires === '2028-02-29' && S.prGiftCard_('VISA\n4111 1111 1111 1111', S.prRulesIndex_([]), {}).obj.kind === 'Prepaid');

const COUPON = 'Bed Bath & Beyond\n$75 OFF\nwhen you spend $150 or more\nOffer Code: SAVE75NOW\nValid in-store and online through 12/31/2026';
c = S.prCoupon_(COUPON, S.prRulesIndex_([]), { today: '2026-12-01' }).obj;
check('coupon: store, discount, minimum, code, expiry and channel', c.store === 'Bed Bath & Beyond' && c.discount === '$75 OFF' && c.minSpend === '150' && c.offerCode === 'SAVE75NOW' && c.expires === '2026-12-31' && c.channel === 'Both', J(c));
check('coupon: 20% off online only', S.prCoupon_('Old Navy\n20% OFF\nShop online. Use code FALL20', S.prRulesIndex_([]), {}).obj.discount === '20%' + ' OFF' && S.prCoupon_('Old Navy\n20% OFF\nShop online. Use code FALL20', S.prRulesIndex_([]), {}).obj.channel === 'Online');
check('coupon: no discount and no code → nothing', S.prCoupon_('Hello neighbour', S.prRulesIndex_([]), {}) === null);

const UBER = 'Thanks for riding, Pat\nNovember 28, 2026\nTotal $64.23\nTrip fare $52.10\nPickup 6:02 AM\nLittle Oak Ct, Springfield, VA\nDropoff 6:41 AM\nWashington Dulles International Airport (IAD), Dulles, VA';
let p = S.prParking_(UBER, '2026-12-01');
check('Uber receipt: the ride’s date, total and the airport', p.obj.rides.length === 1 && p.obj.rides[0].date === '2026-11-28' && p.obj.rides[0].total === 64.23 && /Dulles/.test(p.obj.rides[0].dropoff), J(p.obj));
vm.runInContext(extract(AR, 'arText_') + extract(AR, 'arNum_') + extract(AR, 'arAirportOf_') + extract(AR, 'arCleanRides_') + 'var AR_SINCE_DEFAULT_ = "2026-01-01";', S);
check('Uber receipt: what it reads passes the parking cleaner', S.arCleanRides_(p.obj.rides, '2026-06-01', 'Screenshot').length === 1 && S.arCleanRides_(p.obj.rides, '2026-06-01', 'Screenshot')[0].airport === 'IAD');
check('Uber: the app’s ride list gives one ride per date', S.prParking_('Nov 20\nReagan National Airport\n$31.10\nNov 22\nDulles Airport\n$58.40', '2026-12-01').obj.rides.length === 2);

const FLYER = 'FALL FESTIVAL\nSaturday, October 18\n2:00 PM - 5:00 PM\nLocation: Community Clubhouse\nFood trucks, games, and a pumpkin patch';
let f = S.prFlyer_(FLYER, '2026-10-01').obj;
check('flyer: title, date, time and place', f.title === 'FALL FESTIVAL' && f.date === '2026-10-18' && f.time === '14:00' && f.location === 'Community Clubhouse' && f.type === 'Event', J(f));
check('flyer: "every Saturday" is recurring', S.prFlyer_('Farmers Market\nEvery Saturday 8 AM', '2026-10-01').obj.recurring === true);
const SCHED = 'Spring Soccer Schedule\nSat 3/14 vs Tigers\nSat 3/21 at Lions\nRegistration closes 2/28';
let ev = S.prSchedule_(SCHED, '2026-12-01').obj;
check('schedule: each dated line is an all-day event, in date order', J(ev.map(e => [e.date, e.title])) === J([['2026-02-28', 'Registration closes'], ['2026-03-14', 'vs Tigers'], ['2026-03-21', 'at Lions']]), J(ev.map(e => [e.date, e.title])));
check('schedule: no dates → nothing', S.prSchedule_('No dates here', '2026-12-01') === null);
check('dates: "Market 12" isn’t a date; written dates are', S.prDates_('Whole Foods Market 12', '2026-12-01').length === 0 && S.prDates_('Dec 3, 2026 · 1 Mar 2027', '2026-12-01').map(d => d.ymd).join() === '2026-12-03,2027-03-01');

// ---- learning ------------------------------------------------------------------------------
const AI_TJ = J({ store: 'Trader Joe\'s', items: [{ name: 'bananas', price: 0.29, food: true, kind: 'grocery' }, { name: 'greek yogurt', price: 5.49, food: true, kind: 'grocery' }, { name: 'mandarins', price: 3.99, food: true, kind: 'grocery' }] });
let ups = S.prLearnReceipt_(TJ, S.prAiJson_(AI_TJ), S.prRulesIndex_([]));
check('learn: each AI item found by its price becomes a line rule', J(ups.filter(u => u.kind === 'line').map(u => [u.key, u.rule.name])) === J([['bananas organic', 'bananas'], ['greek yogurt plain', 'greek yogurt'], ['mandarins lb bag', 'mandarins']]), J(ups));
check('learn: the header already names the store, so no store rule', ups.filter(u => u.kind === 'store').length === 0);
ups = S.prLearnReceipt_('WHOLEFDS MKT 10245\n1/2 GAL MILK 4.29\n12/01/2026', { store: 'Whole Foods', items: [{ name: 'milk', price: 4.29 }] }, S.prRulesIndex_([]));
check('learn: a header that isn’t the store’s name → a store rule', ups.some(u => u.kind === 'store' && u.key === 'wholefds mkt' && u.rule.store === 'Whole Foods'), J(ups));
ups = S.prLearnReceipt_('CHIPS 2.99\nSALSA 2.99', { items: [{ name: 'tortilla chips', price: 2.99 }] }, S.prRulesIndex_([]));
check('learn: two lines at the same price → nothing learned (can’t tell which)', ups.length === 0);
ups = S.prLearnReceipt_('BANANAS 0.29\nBANANAS 0.58', { items: [{ name: 'bananas', price: 0.29 }, { name: 'organic bananas', price: 0.58 }] }, S.prRulesIndex_([]));
check('learn: the same line text named two ways → not learned (it wouldn’t read both back)', ups.length === 0, J(ups));
ups = S.prLearnReceipt_('BANANAS 0.29\nBANANAS 0.58', { items: [{ name: 'bananas', price: 0.29 }, { name: 'bananas', price: 0.58 }] }, S.prRulesIndex_([]));
check('learn: the same line text named the same way → one rule', ups.length === 1 && ups[0].rule.name === 'bananas');
ups = S.prLearnReceipt_('MILK 3.49', { items: [{ name: 'milk', price: 9.99 }] }, S.prRulesIndex_([]));
check('learn: a price not on the receipt → nothing learned', ups.length === 0);
ups = S.prLearnFields_(CARD, 'Target', { number: '0412 3456 7890 1234', pin: '98765432' }, { number: S.PR_CARDNUM_RE_, pin: S.PR_PIN_RE_ });
check('learn: gift card labels before the number and the PIN', J(ups.map(u => [u.key, u.rule.label])) === J([['target|number', 'card number'], ['target|pin', 'access number']]), J(ups));
check('learn: a label that doesn’t read the value back isn’t kept', S.prLearnFields_('Card 1111 2222 3333 4444\nCard 5555 6666 7777 8888', 'Shop', { number: '5555 6666 7777 8888' }, { number: S.PR_CARDNUM_RE_ }).length === 0);

// rules: merge, save, use, correct, review
let m = S.prRuleMerge_(null, { rule: { name: 'milk' }, source: 'claude', ev: 'learn' }, '2026-12-01');
check('rule: a new rule starts active with no counts', m.status === 'active' && m.used === 0 && m.right === 0 && m.corrected === 0);
m = S.prRuleMerge_(m, { rule: { name: 'milk' }, ev: 'learn' }, '2026-12-02');
check('rule: the same answer again counts as Right', m.right === 1 && m.status === 'active' && m.last === '2026-12-02');
m = S.prRuleMerge_(m, { ev: 'used' }, '2026-12-03');
check('rule: applied without AI counts as Used', m.used === 1 && m.rule.name === 'milk');
m = S.prRuleMerge_(m, { rule: { name: 'oat milk' }, source: 'you', ev: 'you' }, '2026-12-04');
check('rule: a different answer replaces it, counts Corrected, status check', m.rule.name === 'oat milk' && m.corrected === 1 && m.status === 'check' && m.source === 'you');
m = S.prRuleMerge_(m, { rule: { name: 'almond milk' }, ev: 'you' }, '2026-12-05');
check('rule: corrected twice in a row → review', m.status === 'review' && m.corrected === 2);
check('rule: a rule waiting for review isn’t applied', S.prRuleFor_({ line: { x: { rule: { name: 'a' }, status: 'review' } } }, 'line', 'x') === null && S.prRuleFor_({ line: { x: { rule: { name: 'a' }, status: 'check' } } }, 'line', 'x').name === 'a');
m = S.prRuleMerge_(m, { rule: { name: 'almond milk' }, ev: 'learn' }, '2026-12-06');
check('rule: agreeing again brings it back', m.status === 'active' && m.right === 2);
check('rule: "used" never creates a rule', S.prRuleMerge_(null, { ev: 'used' }, '2026-12-01') === null);

reset();
check('save: the Rules tab is made on first write, with its columns', S.prRulesSave_([{ kind: 'line', key: 'bananas organic', rule: { name: 'bananas', food: true, kind: 'grocery' }, source: 'claude', ev: 'learn' }]) === 1 && J(RULES[0]) === J(['Kind', 'Key', 'Rule', 'Source', 'Used', 'Right', 'Corrected', 'Last used', 'Status']) && RULES[1][0] === 'line' && RULES[1][8] === 'active');
check('save: rows hold the result and the fingerprint only (no receipt text, no prices)', !/0\.29|TRADER|VISA/.test(J(RULES)));
S.prRulesSave_([{ kind: 'line', key: 'bananas organic', rule: { name: 'bananas', food: true, kind: 'grocery' }, ev: 'learn' }, { kind: 'nope', key: 'x', rule: {}, ev: 'learn' }, { kind: 'line', key: '', rule: {}, ev: 'learn' }]);
check('save: an existing rule is updated in place; bad kinds and empty keys are ignored', RULES.length === 2 && RULES[1][5] === 1);
CACHE.PR_RULES_V1 = 'stale';
S.prRulesSave_([{ kind: 'store', key: 'wholefds mkt', rule: { store: 'Whole Foods' }, ev: 'learn' }]);
check('save: a write clears the 6-hour cache', !CACHE.PR_RULES_V1 && RULES.length === 3);
let idx = S.prRules_();
check('rules: read back by kind', idx.line['bananas organic'].rule.name === 'bananas' && idx.store['wholefds mkt'].rule.store === 'Whole Foods' && CACHE.PR_RULES_V1);
r = S.prReceipt_(TJ, idx, { stores: [], today: '2026-12-01' });
check('rules: a learned line gives the AI’s name and marks the read as learned', r.obj.items[0].name === 'bananas' && r.learned === true && r.used.some(u => u.key === 'bananas organic'));
r = S.prReceipt_('WHOLEFDS MKT 10245\n1/2 GAL MILK 4.29', idx, { stores: [] });
check('rules: a learned store header gives the store', r.obj.store === 'Whole Foods' && r.used.some(u => u.kind === 'store'));
check('counts: the AI page’s Learned numbers', J(S.prRulesCounts_(idx)) === J({ stores: 1, lines: 1, fields: 0, phrases: 0, emails: 0, senders: 0, active: 2, review: 0 }));
// your save teaches the lines read without AI
reset();
let saved = S.prSavedLines_([{ name: 'Bananas', rk: 'bananas organic', food: true, kind: 'grocery' }, { name: 'x', rk: 'NOT A KEY 12' }, { name: 'y' }]);
check('your save: only real fingerprints count; the name you saved becomes the rule', saved.length === 1 && saved[0].key === 'bananas organic' && saved[0].rule.name === 'bananas' && saved[0].source === 'you' && saved[0].ev === 'you');
check('your save: written to the Rules tab', S.prNoteSaved_([{ name: 'Bananas', rk: 'bananas organic' }]) === 1 && RULES[1][3] === 'you');

// ---- the one flow --------------------------------------------------------------------------
const readTJ = (ocr, rules) => { const x = S.prReceipt_(ocr, rules, { stores: ['Trader Joe\'s'], today: '2026-12-01' }); return x.obj.items.length ? x : null; };
const flow = () => S.prRead_('grocery_read', { files: [{ b64: B64, mime: 'image/jpeg' }], ai: () => S.veraAiFetch_('grocery_read', { payload: '{}' }), read: readTJ,
  learn: (ocr, text, rules) => S.prLearnReceipt_(ocr, S.prAiJson_(text), rules) });
reset(); OCR_TEXT = TJ; AI = () => [200, AI_TJ];
o = flow();
check('flow: AI answers → its text, source ai', o.ok && o.source === 'ai' && o.text === AI_TJ && AI_CALLS.length === 1);
check('flow: …and OCR ran first, its Doc deleted', CREATED.length === 1 && REMOVED.length === 1);
check('flow: …and the pair taught three line rules', RULES && RULES.length === 4 && RULES.slice(1).every(x => x[0] === 'line' && x[8] === 'active'));
vm.runInContext('_prRules_ = null;', S); CACHE = {};
AI = () => [503, ''];
o = flow();
check('flow: AI off → read from the OCR text with the learned rules', o.ok && o.source === 'learned' && o.obj.items.map(x => x.name).join() === 'bananas,greek yogurt,mandarins', J(o));
check('flow: …and each rule used is counted', RULES.slice(1).every(x => x[4] === 1));
reset(); OCR_TEXT = TJ; AI = () => [529, ''];
o = flow();
check('flow: AI failing, nothing learned yet → patterns only (source rules)', o.ok && o.source === 'rules' && o.obj.items.length === 3 && o.code === 529);
reset(); OCR_THROW = true; AI = () => [503, ''];
o = flow();
check('flow: AI off and OCR failed → a plain error, nothing made up', !o.ok && o.code === 503 && /AI is off/.test(o.error) && REMOVED.length === 1);
reset(); OCR_TEXT = 'nothing useful here'; AI = () => [500, ''];
o = flow();
check('flow: AI failing and the text reads as nothing → an error with the code', !o.ok && /HTTP 500/.test(o.error));
reset(); OCR_TEXT = TJ; AI = () => { throw new Error('boom'); };
try { o = flow(); } catch (err) { o = { ok: false, threw: err.message }; }
check('flow: an AI call that throws falls back to the rules', o.ok && o.source === 'rules');
check('labels: what each screen says', S.prSourceLabel_('ai') === 'Read by AI' && S.prSourceLabel_('learned') === 'Read without AI · learned' && S.prSourceLabel_('rules') === 'Read without AI · check each field');

// ---- each reader, wired to the flow ---------------------------------------------------------
vm.runInContext(varLine(PANTRY, 'RECEIPT_MAX_B64_') + varLine(PANTRY, 'RECEIPT_MIMES_') + extract(PANTRY, 'receiptClean_') + extract(PANTRY, 'readReceipt_'), S);
reset(); OCR_TEXT = COSTCO; AI = () => [503, ''];
let lines = S.readReceipt_(B64, 'image/jpeg', ['Bananas']);
check('Pantry receipt: AI off → items from the OCR text, each with its fingerprint and source', lines.length === 3 && lines.source === 'rules' && lines[0].rk === 'e ks org bananas' && lines[0].source === 'rules' && lines[0].match === 'Bananas', J(lines));
reset(); OCR_THROW = true; AI = () => [503, ''];
let threw = ''; try { S.readReceipt_(B64, 'image/jpeg', []); } catch (e) { threw = e.message; }
check('Pantry receipt: nothing readable → the plain message', /AI is off/.test(threw));
reset(); AI = () => [200, J([{ name: 'milk', price: 3.49, food: true, kind: 'grocery', match: '' }])];
lines = S.readReceipt_(B64, 'image/jpeg', []);
check('Pantry receipt: AI on → as before, source ai', lines.length === 1 && lines.source === 'ai' && !lines[0].rk);

vm.runInContext(varLine(EY, 'EY_FIELDS_') + varLine(EY, 'EY_MIMES_') + varLine(EY, 'EY_MAX_B64_') + ['eyText_', 'eyYmd_', 'eyPower_', 'eyRxClean_', 'eyBlock_', 'eyCheckFile_', 'webEyeRead_'].map(n => extract(EY, n)).join('\n'), S);
reset(); OCR_TEXT = GLASSES; AI = () => [503, ''];
let e = S.webEyeRead_({ imageBase64: B64, mime: 'image/jpeg', kind: 'glasses' });
check('Eyes: AI off → the numbers from the OCR text, source rules', e.ok && e.source === 'rules' && e.values.odSph === '-2.25' && e.values.osAxis === '175' && e.exam === '2026-11-15', J(e));
check('Eyes: read without AI, every number is marked to check', ['odSph', 'odCyl', 'odAxis', 'osSph', 'pd'].every(k => e.unsure.indexOf(k) !== -1));
reset(); AI = () => [200, J({ odSph: '-1.00', osSph: '-1.25', unsure: [] })];
e = S.webEyeRead_({ imageBase64: B64, mime: 'image/jpeg', kind: 'glasses' });
check('Eyes: AI on → only what AI marked is unsure, source ai', e.ok && e.source === 'ai' && e.unsure.length === 0);

vm.runInContext(varLine(GC, 'GC_FILE_MIMES_') + varLine(GC, 'GC_MAX_B64_') + varLine(GC, 'GC_KINDS_') + ['gcText_', 'gcNum_', 'gcFileBlock_', 'gcKnownStores_', 'webGcExtract_'].map(n => extract(GC, n)).join('\n') + '\nfunction gcRows_() { return [{ store: "Target" }]; }', S);
reset(); OCR_TEXT = CARD; AI = () => [503, ''];
c = S.webGcExtract_({ imageBase64: B64, imageMimeType: 'image/jpeg' });
check('Gift card: AI off → the card from the OCR text', c.ok && c.source === 'rules' && c.extracted.number === '0412 3456 7890 1234' && c.extracted.pin === '98765432' && c.extracted.balance === 50, J(c));
reset(); OCR_TEXT = CARD; AI = () => [200, J({ store: 'Target', kind: 'Gift card', number: '0412 3456 7890 1234', pin: '98765432', balance: 50, expires: '' })];
c = S.webGcExtract_({ imageBase64: B64, imageMimeType: 'image/jpeg', backBase64: B64, backMimeType: 'image/png' });
check('Gift card: AI on → OCRs front and back, learns the two labels', c.ok && c.source === 'ai' && CREATED.length === 2 && RULES && RULES.filter(x => x[0] === 'field').length === 2);
vm.runInContext('_prRules_ = null;', S); CACHE = {}; AI = () => [503, ''];
OCR_TEXT = 'Target\nCard Number\n9999 8888 7777 6666\nAccess Number 11112222\nPIN 5555';
c = S.webGcExtract_({ imageBase64: B64, imageMimeType: 'image/jpeg' });
check('Gift card: the learned label wins over the first PIN-looking word', c.source === 'learned' && c.extracted.pin === '11112222' && c.extracted.number === '9999 8888 7777 6666', J(c));
reset();
check('Gift card: file checks still come first (nothing is read)', S.webGcExtract_({ imageBase64: '', imageMimeType: 'image/jpeg' }).ok === false && CREATED.length === 0);

vm.runInContext(extract(WEB, 'webExtractCoupon_'), S);
reset(); OCR_TEXT = COUPON; AI = () => [503, ''];
c = S.webExtractCoupon_({ imageBase64: B64, imageMimeType: 'image/jpeg' });
check('Coupon: AI off → the coupon from the OCR text', c.ok && c.source === 'rules' && c.extracted.offerCode === 'SAVE75NOW' && c.extracted.discount === '$75 OFF', J(c));
reset();
check('Coupon: a missing or non-photo file is refused before any read', S.webExtractCoupon_({}).ok === false && S.webExtractCoupon_({ imageBase64: B64, imageMimeType: 'text/html' }).ok === false && CREATED.length === 0 && AI_CALLS.length === 0);
reset(); OCR_THROW = true; AI = () => [500, ''];
c = S.webExtractCoupon_({ imageBase64: B64, imageMimeType: 'image/jpeg' });
check('Coupon: AI failing and no text → a clean error, not a crash', c.ok === false && /500/.test(c.error));
reset(); AI = () => [200, 'not json at all'];
check('Coupon: AI text that isn’t JSON → a clean error', S.webExtractCoupon_({ imageBase64: B64, imageMimeType: 'image/jpeg' }).ok === false);

vm.runInContext(extract(NW, 'webExtractFlyer_'), S);
reset(); OCR_TEXT = FLYER; AI = () => [503, ''];
f = S.webExtractFlyer_({ imageBase64: B64, imageMimeType: 'image/jpeg' });
check('Flyer: AI off → the flyer from the OCR text', f.ok && f.source === 'rules' && f.flyer.title === 'FALL FESTIVAL');
reset();
check('Flyer: a missing file is refused; a failed read is a clean error', S.webExtractFlyer_({}).ok === false && (OCR_THROW = true, AI = () => [502, ''], S.webExtractFlyer_({ imageBase64: B64, imageMimeType: 'image/png' }).ok === false));

vm.runInContext(varLine(SCH, 'SCHEDULER_EXTRACTION_PROMPT') + extract(SCH, 'extractEventsFromImage_'), S);
reset(); OCR_TEXT = SCHED; AI = () => [503, ''];
ev = S.extractEventsFromImage_(B64, 'image/jpeg');
check('Schedule (Slack): AI off → events from the OCR text, marked read without AI', ev.length === 3 && ev.source === 'rules');
reset(); AI = () => [200, J([{ title: 'Game', date: '2026-03-14', allDay: true }])];
ev = S.extractEventsFromImage_(B64, 'image/jpeg');
check('Schedule (Slack): AI on → as before', ev.length === 1 && ev.source === 'ai');
check('Slack says when a schedule was read without AI', /read without AI, check the dates/.test(read('Slack.js')));

// ---- wiring the rest -------------------------------------------------------------------------
check('Grocery Run reads through the flow and returns the source and fingerprints', /prRead_\('grocery_read'/.test(GQ) && /r\.source = read\.source/.test(GQ) && /x\.rk = /.test(GQ));
check('Uber receipts read through the flow with the ride reader', /prRead_\('parking_read'/.test(AR) && /prParking_\(ocr/.test(AR) && /source: pr\.source/.test(AR));
check('your saves teach the rules (Pantry and Grocery Run)', /prNoteSaved_\(b\.items/.test(WEB) && /prNoteSaved_\(items\)/.test(GQ));
check('every photo task goes through prRead_', ['receipt_read', 'grocery_read', 'parking_read', 'eye_read', 'gift_card_read', 'coupon_read', 'schedule_read', 'flyer_read'].every(t => new RegExp("prRead_\\('" + t + "'").test([PANTRY, GQ, AR, EY, GC, WEB, NW, SCH].join('\n'))));
const GW = read('AiGateway.js'), SYS = read('System.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
check('photos are live (phase 2 or later), and the AI page gets the Learned counts', Number((GW.match(/var AI_PHASE_SHIPPED_ = (\d+);/) || [])[1]) >= 2 && /learned: aiLearned_\(\)/.test(GW) && /out\.photos = prRulesCounts_\(\{ store: r\.store, line: r\.line, field: r\.field \}\)/.test(GW));
check('API health knows drive:ocr (on demand)', /'drive:ocr':\s*\{ cad: 'demand'/.test(SYS));
check('VERA Rules is one of VERA’s own (hidden) tabs, skipped by the ID check', /'VERA State', 'VERA Rules'\]/.test(read('SheetStyle.js')) && /'VERA State', 'VERA Rules'\]/.test(read('IdCheck.js')));
check('dashboards: the label on receipt, grocery run, eyes, gift card, coupon, parking and flyer screens', ['full', 'lite'].every(k => { const t = k === 'full' ? APP : LITE; return /function photoSrcChip_\(/.test(t) && (t.match(/photoSrcChip_\(h,/g) || []).length >= 3 && (t.match(/photoSrcLabel_\((r|x|res|result|data)\.source\)/g) || []).length >= 3; }));
check('dashboards: saved receipt lines send their fingerprint back', ['full', 'lite'].every(k => ((k === 'full' ? APP : LITE).match(/rk:x\.rk\|\|''/g) || []).length === 2));
check('AI page: the Learned from AI column shows the photo counts', /className:"ai-learned-"\+f\.id/.test(APP) && /lr\.stores\+' store'/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
