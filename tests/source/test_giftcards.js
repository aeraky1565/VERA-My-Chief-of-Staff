// Home Front › Savings › Gift cards (GiftCards.js): numbers kept out of the page list, Chat and flags
// (last 4 only; gc_reveal for one card), cards hidden from the person they're for, the balance set by
// hand or "used $X" in Chat, $0 → Used up, To give added to Gift Ideas and marked given there, expiry
// flags 30 and 7 days before, the stale-balance nudge, Gmail e-gift finds waiting for a yes, the store
// nudges (no numbers), Chat, and the wiring. Everything here is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const GC = read('GiftCards.js'), CODE = read('Code.js'), TI = read('TripIdeas.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'),
  CHAT = read('Chat.js'), SET = read('Settings.js'), FT = read('FlagsTasks.js');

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

const TODAY = '2026-11-29';
const H = ['ID', 'Store', 'Kind', 'Number', 'PIN', 'Balance', 'Original', 'Expires', 'Holder', 'For', 'Occasion', 'Hide From', 'Gift ID', 'Status', 'Checked', 'Balance URL', 'Source', 'Notes', 'Updated', 'Done On'];
const card = o => H.map(h => o[h] == null ? '' : o[h]);
let STORE, STATE, FLAGS, WHO, GIFTS, GIVEN, CLAUDE, MAIL;
function reset() {
  STORE = {
    Flags: [['Key']],
    'Gift Cards': [H,
      card({ ID: 'GC-1', Store: 'Target', Kind: 'Gift card', Number: '0412 7789 3301 4417', PIN: '8820', Balance: 26.6, Original: 50, Holder: 'Ahmed', Status: 'Active', Checked: '2026-11-29' }),
      card({ ID: 'GC-2', Store: 'Starbucks', Kind: 'Bonus card', Number: '6159 0021 7734 2290', PIN: '31907812', Balance: 10, Original: 10, Expires: '2026-12-04', Holder: 'Victoria', Status: 'Active', Checked: '2026-11-28' }),
      card({ ID: 'GC-3', Store: "Macy's", Kind: 'Gift card', Number: '2204 8812 0045 7731', PIN: '219', Balance: 40, Original: 50, Holder: 'Ahmed', Status: 'Active', Checked: '2026-04-30' }),
      card({ ID: 'GC-4', Store: 'Sephora', Kind: 'Gift card', Number: '7777 1111 2222 3333', PIN: '1234', Balance: 50, Original: 50, Holder: 'To give', For: 'Victoria', Occasion: 'Birthday', 'Hide From': 'Victoria', 'Gift ID': 'gi_9', Status: 'Active', Checked: '2026-11-20' }),
      card({ ID: 'GC-5', Store: 'Visa prepaid', Kind: 'Prepaid', Number: '4031 6622 0918 5540', PIN: '417', Balance: 62.15, Original: 100, Holder: 'Ahmed', Status: 'Active', Checked: '2026-11-20', Expires: '2029-08-31' }),
      card({ ID: 'GC-6', Store: 'Chipotle', Kind: 'Gift card', Number: '1', Balance: 0, Original: 25, Holder: 'Ahmed', Status: 'Used up', Checked: '2026-10-30', 'Done On': '2026-10-30' }),
      card({ ID: 'GC-7', Store: 'Costco', Kind: 'Gift card', Number: '7015 2234 9981 0063', PIN: '4471', Balance: 85, Original: 100, Holder: 'Ahmed', Status: 'Active', Checked: '2026-11-22', Expires: '2026-12-20' }),
      card({ ID: 'GC-8', Store: 'Old Navy', Kind: 'Gift card', Number: '9', Balance: 5, Original: 5, Holder: 'Ahmed', Status: 'Archived', Checked: '2026-01-01' })],
  };
  STATE = {}; FLAGS = []; WHO = null; GIFTS = []; GIVEN = []; CLAUDE = []; MAIL = [];
}
function fakeSheet(name) {
  const grid = STORE[name];
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); return range(r, c, nr, nc); },
    setValue: x => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = x; },
    getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
    setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; } });
  return { getName: () => name, getLastRow: () => grid.length, getLastColumn: () => Math.max(0, ...grid.map(r => r.length)), getMaxRows: () => grid.length + 50,
    getDataRange: () => ({ getValues: () => grid.map(r => r.slice()) }),
    getRange: (r, c, nr, nc) => { const x = range(r, c, nr, nc); x.setNumberFormat = function() { return x; }; return x; },
    appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); }, setFrozenRows() {} };
}
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
let idn = 0;
const msg = (id, subject, body, from) => ({ getId: () => id, getSubject: () => subject, getPlainBody: () => body, getFrom: () => from || 'Mom <mom@example.com>', getDate: () => new Date('2026-11-27T12:00:00Z') });
const S = {
  getSpreadsheet: () => ss, TABS: { FLAGS: 'Flags' },
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: (d, tz, f) => f === 'MMM d' ? 'Nov 27' : TODAY, getUuid: () => 'abcdef12-0000-4000-8000-000000000000' },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraNewId_: p => p + '-20261129-' + String(++idn).padStart(8, '0'),
  veraStateGet_: b => { if (b !== 'GIFTCARDS') throw new Error('bundle ' + b); return Object.assign({}, STATE); },
  veraStateSet_: (b, patch) => { if (b !== 'GIFTCARDS') throw new Error('bundle ' + b); Object.keys(patch).forEach(k => { if (['GC_DISMISSED', 'GC_FOUND', 'GC_SEEN'].indexOf(k) === -1) throw new Error('not in bundle: ' + k); STATE[k] = patch[k]; }); },
  upsertKeyedFlags_: (sheet, prefix, source, wanted, day) => { FLAGS.push({ prefix, source, wanted: JSON.parse(J(wanted)), day }); },
  peopleRead_: () => ({ people: [{ name: 'Ahmed', owner: true }, { name: 'Victoria' }] }),
  peopleOwnerOnly_: () => (!WHO || WHO.owner) ? null : { ok: false, error: 'Only the owner can do that' },
  webAddGiftIdea_: e => { GIFTS.push(e.parameter); return { ok: true, entry: { ID: 'gi_' + GIFTS.length } }; },
  webGiftGiven_: e => { GIVEN.push(e.parameter); return { ok: true }; },
  callClaudeJson_: (prompt) => { CLAUDE.push(prompt); return /Amazon/.test(prompt) ? { isCard: true, store: 'Amazon', kind: 'Gift card', amount: 50, number: 'XK4P-9QWT2R-7MZ3', pin: '', from: 'Mom', expires: '' }
    : /Target/.test(prompt) ? { isCard: true, store: 'Target', amount: 26.6, number: '0412 7789 3301 4417' } : { isCard: false }; },
  GmailApp: { search: () => [{ getMessages: () => MAIL }] },
};
Object.defineProperty(S, '_veraWho_', { get: () => WHO, configurable: true });
vm.createContext(S);
S.veraAiFetch_ = (task, o) => S.fetchTracked_('anthropic', 'https://api.anthropic.com/v1/messages', o);   // the AI gateway (AiGateway.js), forwarded to this test's fake
S.prRead_ = (task, o) => { const r = o.ai(), c = r.getResponseCode(); let t = ''; try { t = JSON.parse(r.getContentText()).content[0].text || ''; } catch (e) {} return c === 200 ? { ok: true, source: 'ai', text: t, code: 200 } : { ok: false, code: c, error: 'AI is off' }; };   // PhotoRead.js with no OCR text: the AI path, as before
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(GC, S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };
const row = id => run('gcRows_()').find(r => r.id === id);

console.log('\nPure rules');
check('mask shows the last 4 only', run('gcMask_("0412 7789 3301 4417")') === '••••4417' && run('gcMask_("")') === '' && run('gcMask_("xk4p-9qwt2r-7mz3")') === '••••7MZ3');
check('stores match by name ("Macy’s" ~ "macys", "Costco Wholesale" ~ "Costco", "The Home Depot" ~ "Home Depot")',
  run('gcSameStore_("Macy\'s","macys")') && run('gcSameStore_("Costco Wholesale","Costco")') && run('gcSameStore_("The Home Depot","Home Depot")') && run('gcSameStore_("Whole Foods Market","Whole Foods")'));
check('…but not short or different names ("Target" ≠ "Tar", "Gap" ≠ "Gap Kids"... no: 3 letters too short)', !run('gcSameStore_("Target","Tar")') && !run('gcSameStore_("Gap","Gap Kids")') && !run('gcSameStore_("Target","Walmart")'));
check('a card hidden from Victoria is hidden only from her', !run('gcVisible_({hideFrom:"Victoria"},"victoria")') && run('gcVisible_({hideFrom:"Victoria"},"Ahmed")') && run('gcVisible_({hideFrom:"Victoria"},"")') && run('gcVisible_({hideFrom:""},"Victoria")'));
check('the Gmail pre-check takes received e-gifts, not ads', run('gcLooksLikeGift_("You\'ve received a $50 Amazon gift card","Here is your claim code")') && !run('gcLooksLikeGift_("Holiday sale","Give the gift of style: buy a gift card today")') && !run('gcLooksLikeGift_("Your order","shipped")'));

console.log('\nThe page');
reset();
let d = run('webGetGiftCards_()');
const allText = J(d);
check('the list carries no card number or PIN anywhere', ['0412 7789 3301 4417', '7789', '8820', '31907812', '6622', '0918'].every(s => allText.indexOf(s) === -1), allText.slice(0, 200));
check('…only the last 4', d.cards.find(c => c.id === 'GC-1').last4 === '••••4417' && d.cards.find(c => c.id === 'GC-1').hasPin === true);
check('a prepaid card calls its code CVV, the rest PIN', d.cards.find(c => c.id === 'GC-5').pinLabel === 'CVV' && d.cards.find(c => c.id === 'GC-1').pinLabel === 'PIN');
check('spendable total: Target + Starbucks + Macy’s + Visa + Costco (not To give, used up or archived)', Math.abs(d.totals.balance - (26.6 + 10 + 40 + 62.15 + 85)) < 0.005 && d.totals.count === 5, d.totals.balance);
check('5 cards at 5 stores, 1 prepaid', d.totals.stores === 5 && d.totals.prepaid === 1);
check('To give: Sephora $50, apart', d.toGive.length === 1 && d.toGive[0].store === 'Sephora' && d.totals.toGive === 50 && d.totals.toGiveCount === 1);
check('used up goes to done; archived is gone', d.done.map(c => c.id).join() === 'GC-6' && !allText.includes('Old Navy'));
check('ending in 30 days: Starbucks ($10, Dec 4) and Costco ($85, Dec 20)', d.totals.expiringCount === 2 && Math.abs(d.totals.expiring - 95) < 0.005 && d.totals.soonest.store === 'Starbucks');
const exp = d.needs.filter(n => n.key.indexOf('exp|') === 0);
check('Needs you: a red line for 5 days left, amber for 21', exp.find(n => n.cardId === 'GC-2').sev === 'red' && exp.find(n => n.cardId === 'GC-7').sev === 'amber' && /ends in 5 days/.test(exp.find(n => n.cardId === 'GC-2').title));
check('…the far-off prepaid expiry isn’t in Needs you', !d.needs.some(n => n.cardId === 'GC-5' && n.key.indexOf('exp|') === 0));
check('Needs you: Macy’s balance last checked 7 months ago', d.needs.some(n => n.key === 'stale|GC-3|2026-04-30' && /7 months ago/.test(n.title)));
check('well-known stores get a balance-check link', d.cards.find(c => c.id === 'GC-1').balanceUrl.indexOf('target.com') !== -1);
check('people: Ahmed and Victoria', J(d.people) === J(['Ahmed', 'Victoria']));
run('webGcDismiss_({key:"stale|GC-3|2026-04-30"})');
check('a dismissed line stays gone', !run('webGetGiftCards_()').needs.some(n => n.key === 'stale|GC-3|2026-04-30'));
WHO = { name: 'Victoria', owner: false };
d = run('webGetGiftCards_()');
check('Victoria doesn’t see her own present', !d.toGive.length && d.totals.toGive === 0 && !J({ c: d.cards, g: d.toGive, n: d.needs, x: d.done }).includes('Sephora'));
check('…but sees everything else, including Ahmed’s cards', d.cards.length === 5);
check('…and can’t reveal the present by id', run('webGcReveal_({id:"GC-4"})').ok === false);
WHO = { name: 'Ahmed', owner: true };
check('Ahmed sees it', run('webGetGiftCards_()').toGive.length === 1);

console.log('\nShow and Copy');
reset();
let r = run('webGcReveal_({id:"GC-1"})');
check('gc_reveal gives one card’s number and PIN', r.ok && r.number === '0412 7789 3301 4417' && r.pin === '8820');
check('gc_reveal on a missing card says so', run('webGcReveal_({id:"nope"})').ok === false && run('webGcReveal_({})').ok === false);

console.log('\nSaving');
reset(); WHO = { name: 'Ahmed', owner: true };
r = run('webGcSave_({store:"REI",balance:"75",number:"6006 4929 1111 2222",pin:"555",expires:"",holder:"",notes:""})');
check('a new card saves, held by the person adding it', r.ok && row(r.id).store === 'REI' && row(r.id).balance === 75 && row(r.id).original === 75 && row(r.id).holder === 'Ahmed' && row(r.id).checked === TODAY && r.last4 === '••••2222');
check('the balance link fills in for a known store', run('webGetGiftCards_()').cards.find(c => c.id === r.id).balanceUrl.indexOf('rei.com') !== -1);
const id = r.id;
r = run('webGcSave_({id:"' + id + '",store:"REI",balance:"60",holder:"Ahmed"})');
check('an edit without number or PIN keeps them', r.ok && row(id).number === '6006 4929 1111 2222' && row(id).pin === '555' && row(id).original === 75);
check('a missing store or balance is refused', run('webGcSave_({balance:"5"})').ok === false && run('webGcSave_({store:"X"})').ok === false && run('webGcSave_({store:"X",balance:"-1"})').ok === false);
check('a formula in a field is refused', run('webGcSave_({store:"=IMPORTXML(1)",balance:"5"})').ok === false);
check('a bad date or link is refused', run('webGcSave_({store:"X",balance:"5",expires:"Dec 4"})').ok === false && run('webGcSave_({store:"X",balance:"5",balanceUrl:"javascript:x"})').ok === false);
check('To give needs a person', run('webGcSave_({store:"Lego",balance:"40",holder:"To give"})').ok === false);
r = run('webGcSave_({store:"Lego",balance:"40",holder:"To give",forPerson:"Victoria",occasion:"Christmas"})');
check('To give for Victoria: hidden from her by default, added to her Gift Ideas', r.ok && row(r.id).hideFrom === 'Victoria' && row(r.id).giftId === 'gi_1' && GIFTS[0].person === 'Victoria' && GIFTS[0].idea === 'Lego gift card' && GIFTS[0].price === '40');
r = run('webGcSave_({store:"Lego",balance:"40",holder:"To give",forPerson:"Victoria",hideFrom:""})');
check('…unless you untick it', r.ok && row(r.id).hideFrom === '');
r = run('webGcSave_({store:"Book shop",balance:"25",holder:"To give",forPerson:"Yasmin"})');
check('a present for someone who doesn’t sign in hides from no one', r.ok && row(r.id).hideFrom === '');
r = run('webGcSave_({store:"Gap",balance:"0",holder:"Ahmed"})');
check('saved at $0 → Used up', row(r.id).status === 'Used up' && row(r.id).doneOn === TODAY);

console.log('\nThe balance');
reset();
r = run('webGcBalance_({id:"GC-1",used:"6.60"})');
check('used $6.60 takes it off and stamps today', r.ok && row('GC-1').balance === 20 && row('GC-1').checked === TODAY);
r = run('webGcBalance_({id:"GC-3",balance:"32"})');
check('set the balance', r.ok && row('GC-3').balance === 32 && row('GC-3').checked === TODAY && row('GC-3').status === 'Active');
r = run('webGcBalance_({id:"GC-1",used:"100"})');
check('using more than is left stops at $0, says so, and moves it to Used up', r.ok && r.over && row('GC-1').balance === 0 && row('GC-1').status === 'Used up' && row('GC-1').doneOn === TODAY);
r = run('webGcBalance_({id:"GC-1",balance:"5"})');
check('a used-up card given a balance comes back', row('GC-1').status === 'Active' && row('GC-1').doneOn === '');
check('nothing to set, or a negative, is refused', run('webGcBalance_({id:"GC-1"})').ok === false && run('webGcBalance_({id:"GC-1",balance:"-3"})').ok === false && run('webGcBalance_({id:"GC-1",used:"0"})').ok === false);

console.log('\nStatus');
reset();
run('webGcStatus_({id:"GC-3",status:"Used up"})');
check('Mark used up: $0 and the day', row('GC-3').status === 'Used up' && row('GC-3').balance === 0 && row('GC-3').doneOn === TODAY);
run('webGcStatus_({id:"GC-4",status:"Given"})');
check('Given marks the Gift Ideas entry given, with its occasion', row('GC-4').status === 'Given' && GIVEN.length === 1 && GIVEN[0].id === 'gi_9' && GIVEN[0].occasion === 'Birthday');
run('webGcStatus_({id:"GC-3",status:"Active"})');
check('Put back', row('GC-3').status === 'Active' && row('GC-3').doneOn === '');
check('an unknown status is refused', run('webGcStatus_({id:"GC-3",status:"Lost"})').ok === false);

console.log('\nFlags');
reset();
let w = run('gcFlags_(gcRows_(), "' + TODAY + '")');
check('Starbucks (5 days): the 7-day flag, High', w['GC|7|GC-2'] && w['GC|7|GC-2'].urgency === 'High' && /Starbucks bonus card/.test(w['GC|7|GC-2'].flag));
check('Costco (21 days): the 30-day flag, Medium', w['GC|30|GC-7'] && w['GC|30|GC-7'].urgency === 'Medium');
check('flags show the last 4 only', /••••2290/.test(w['GC|7|GC-2'].reason) && !J(w).includes('7734'));
check('no flag for a far date, a used-up card or a $0 balance', !Object.keys(w).some(k => /GC-5|GC-6|GC-1$/.test(k)));
check('the 7-day flag replaces the 30-day one (one per card)', Object.keys(w).filter(k => /GC-2$/.test(k)).length === 1);
run('webGcStatus_({id:"GC-7",status:"Used up"})');
check('used up clears its flag', !run('gcFlags_(gcRows_(), "' + TODAY + '")')['GC|30|GC-7']);
run('checkGiftCards_()');
check('the nightly run raises them through upsertKeyedFlags_ under GC|', FLAGS.length === 1 && FLAGS[0].prefix === 'GC|' && FLAGS[0].source === 'Gift cards' && FLAGS[0].wanted['GC|7|GC-2']);

console.log('\nGmail');
reset();
MAIL = [msg('m1', "You've received a $50 Amazon gift card", 'Mom sent you an Amazon e-gift. Claim code: XK4P-9QWT2R-7MZ3'),
  msg('m2', 'Holiday deals', 'Give the gift of choice: buy a gift card today'),
  msg('m3', 'Your Target GiftCard', "Here's your gift card 0412 7789 3301 4417 for $26.60")];
let n = run('gcScanGmail_()');
let st = run('gcState_()');
check('a received e-gift waits in Needs you; the ad isn’t sent to Claude', n === 1 && st.found.length === 1 && st.found[0].store === 'Amazon' && st.found[0].amount === 50 && CLAUDE.length === 2, J(st.found));
check('a card already on the list isn’t found again', !st.found.some(f => f.store === 'Target'));
check('every email read is remembered, so it’s read once', J(st.seen) === J(['m1', 'm2', 'm3']));
n = run('gcScanGmail_()');
check('…the next night reads nothing new', n === 0 && CLAUDE.length === 2);
d = run('webGetGiftCards_()');
const fn = d.needs.find(x => x.key === 'found|m1');
check('Needs you: "Found in Gmail: $50.00 Amazon e-gift card", from Mom, with no code', fn && /Found in Gmail: \$50\.00 Amazon e-gift card/.test(fn.title) && /From Mom/.test(fn.detail) && !J(d).includes('9QWT2R'));
WHO = { name: 'Victoria', owner: false };
check('Victoria doesn’t see Ahmed’s Gmail finds, and can’t add them', !run('webGetGiftCards_()').needs.some(x => x.foundKey) && run('webGcFound_({key:"m1",add:true})').ok === false);
WHO = { name: 'Ahmed', owner: true };
r = run('webGcFound_({key:"m1",add:true})');
const am = run('gcRows_()').find(x => x.store === 'Amazon');
check('Add it saves the card with its code, from Gmail, and clears the line', r.ok && am && am.number === 'XK4P-9QWT2R-7MZ3' && am.balance === 50 && am.source === 'Gmail' && run('gcState_()').found.length === 0);
STATE.GC_FOUND = J([{ key: 'm9', store: 'Uber', amount: 15 }]);
run('webGcFound_({key:"m9",add:false})');
check('Not a gift card drops it without saving', run('gcState_()').found.length === 0 && !run('gcRows_()').some(x => x.store === 'Uber'));
let threw = false; try { S.GmailApp = { search: () => { throw new Error('quota'); } }; reset(); r = run('checkGiftCards_()'); } catch (e) { threw = true; }
check('a Gmail failure doesn’t stop the flags', !threw && r.scanError === 'quota' && FLAGS.length === 1);
S.GmailApp = { search: () => [{ getMessages: () => MAIL }] };

console.log('\nStore nudges');
reset();
let nd = run('webGcNudges_()').stores;
check('one line per store with money left; prepaid as "any store"', nd.find(s => s.store === 'Costco').balance === 85 && nd.find(s => s.anyStore).balance === 62.15 && !nd.some(s => s.store === 'Chipotle' || s.store === 'Sephora' || s.store === 'Old Navy'));
check('the nudges carry no numbers', !J(nd).includes('7015') && !J(nd).includes('4471'));
STORE['Gift Cards'].push(card({ ID: 'GC-9', Store: 'Target', Number: '5', Balance: 10, Original: 10, Holder: 'Victoria', Status: 'Active', Checked: TODAY, Expires: '2026-12-10' }));
nd = run('webGcNudges_()').stores;
check('two cards at one store add up, with the soonest date', nd.find(s => s.store === 'Target').balance === 36.6 && nd.find(s => s.store === 'Target').count === 2 && nd.find(s => s.store === 'Target').soonest === '2026-12-10');
STORE['Gift Cards'].push(card({ ID: 'GC-10', Store: 'Wegmans', Number: '5', Balance: 10, Holder: 'Ahmed', Status: 'Active', Expires: '2026-11-01' }));
check('an expired card isn’t suggested', !run('webGcNudges_()').stores.some(s => s.store === 'Wegmans'));

console.log('\nChat');
reset(); WHO = { name: 'Ahmed', owner: true };
let t = run('gcChatText_("")');
check('the list: masked numbers, holders, dates, total, and no full number', /Target: \$26\.60 ••••4417 · Ahmed/.test(t) && /Total on your cards: \$223\.75/.test(t) && /\$50\.00 set aside to give/.test(t) && !/7789|8820/.test(t), t);
check('one store', /Costco: \$85\.00/.test(run('gcChatText_("Costco")')) && !/Target/.test(run('gcChatText_("Costco")')));
check('"prepaid" finds the Visa card', /Visa prepaid/.test(run('gcChatText_("prepaid")')));
check('none for a store says so', /No gift card for Zara/.test(run('gcChatText_("Zara")')));
t = run('gcChatAdd_("Target","50","0412 0000 0000 9999","1111","","2026-12-31","me")');
check('gc_add: saved, masked in the reply, with the reminder note', /Added Target \$50\.00 \(••••9999\)/.test(t) && /30 and 7 days before/.test(t) && run('gcRows_()').some(x => x.number === '0412 0000 0000 9999' && x.source === 'Chat'), t);
t = run('gcChatAdd_("Lego","30","","","","","to give: Yasmin")');
check('gc_add "to give: Yasmin"', /to give to Yasmin/.test(t) && run('gcRows_()').some(x => x.store === 'Lego' && x.holder === 'To give' && x.forPerson === 'Yasmin'), t);
t = run('gcChatUsed_("Target","5","")');
check('gc_used with two Target cards asks which (last 4 digits)', /There are 2 Target cards/.test(t) && /last 4/.test(t), t);
t = run('gcChatUsed_("Target","6.60","4417")');
check('gc_used with the last 4 takes it off', /Target now shows \$20\.00/.test(t) && row('GC-1').balance === 20, t);
t = run('gcChatSet_("macys","32","")');
check('gc_set by a loose store name', /set to \$32\.00/.test(t) && row('GC-3').balance === 32, t);
check('gc_used on no card says so', /No active gift card for Zara/.test(run('gcChatUsed_("Zara","5","")')));
WHO = { name: 'Victoria', owner: false };
check('Chat respects hidden cards too', !/Sephora/.test(run('gcChatText_("")')));

console.log('\nReading a photo or a file');
let SENT = null;
S.CLAUDE_API_URL = 'x'; S.CLAUDE_MODEL = 'm'; S.getApiKey = () => 'k';
S.fetchTracked_ = (k, u, o) => { SENT = JSON.parse(o.payload); return { getResponseCode: () => 200, getContentText: () => J({ content: [{ text: J({ store: 'Amazon', kind: 'Gift card', number: 'AB12-CD34', pin: '', balance: '25', expires: '' }) }] }) }; };
r = run('webGcExtract_({imageBase64:"JVBERi0x",imageMimeType:"application/pdf"})');
check('a PDF goes to Claude as a document, and the card comes back', r.ok && SENT.messages[0].content[0].type === 'document' && SENT.messages[0].content[0].source.media_type === 'application/pdf' && r.extracted.store === 'Amazon' && r.extracted.balance === 25, J(r));
r = run('webGcExtract_({imageBase64:"data:image/png;base64,iVBOR",imageMimeType:"image/png"})');
check('a screenshot goes as an image, with the data: prefix stripped', r.ok && SENT.messages[0].content[0].type === 'image' && SENT.messages[0].content[0].source.data === 'iVBOR');
r = run('webGcExtract_({imageBase64:"AAAA",imageMimeType:"image/jpeg",backBase64:"BBBB",backMimeType:"image/jpeg"})');
check('front and back photos both go', r.ok && SENT.messages[0].content.length === 3 && SENT.messages[0].content[1].source.data === 'BBBB');
SENT = null;
check('a Word file is refused, and nothing is sent', run('webGcExtract_({imageBase64:"AAAA",imageMimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"})').error === 'That isn’t a picture or a PDF.' && SENT === null);
check('a file over 10 MB is refused', /over 10 MB/.test(run('webGcExtract_({imageBase64:"' + 'A'.repeat(14000001) + '",imageMimeType:"image/png"})').error) && SENT === null);
check('no file is refused', run('webGcExtract_({})').ok === false);
check('nothing is saved to Drive or the sheet', !/veraDriveSave_|appendRow|setValues/.test(GC.slice(GC.indexOf('function webGcExtract_('), GC.indexOf('// ---- nightly'))));

console.log('\nWiring');
check('routes: GET gift_cards, gc_nudges; POST gc_save, gc_reveal, gc_balance, gc_status, gc_dismiss, gc_found, gc_extract',
  /case 'gift_cards':\s+return jsonOut_\(webGetGiftCards_\(\)\)/.test(WEB) && /case 'gc_nudges':\s+return jsonOut_\(webGcNudges_\(\)\)/.test(WEB)
  && ['gc_save:webGcSave_', 'gc_reveal:webGcReveal_', 'gc_balance:webGcBalance_', 'gc_status:webGcStatus_', 'gc_dismiss:webGcDismiss_', 'gc_found:webGcFound_', 'gc_extract:webGcExtract_']
    .every(x => new RegExp("case '" + x.split(':')[0] + "':\\s+return jsonOut_\\(" + x.split(':')[1] + '\\(body\\)\\)').test(WEB)));
check('gc_reveal is a POST (never in a URL)', !/case 'gc_reveal':[^\n]*\(e\b/.test(WEB) && WEB.indexOf("case 'gc_reveal'") > WEB.indexOf("case 'sub_save'"));
check('nightly: checkGiftCards_ runs', /S\('checkGiftCards_', 3, function\(\) \{ checkGiftCards_\(\); \}\)/.test(NR));
check('its state is one bundle', /GIFTCARDS:\s+\['GC_DISMISSED', 'GC_FOUND', 'GC_SEEN'\]/.test(SET));
check('GC| is a known automatic flag prefix', /prefix: 'GC\|'/.test(FT));
check('chat: gc_list (a second pass with the data), gc_add, gc_used, gc_set', /ACTION:gc_list\|/.test(CHAT) && /ACTION:gc_add\|/.test(CHAT) && /ACTION:gc_used\|/.test(CHAT) && /ACTION:gc_set\|/.test(CHAT)
  && /type === 'gc_list'\) \{\s+executed\.push\('GIFTCARDS:' \+ gcChatText_/.test(CHAT) && /x\.indexOf\('GIFTCARDS:'\) === 0/.test(CHAT) && /type === 'gc_used'/.test(CHAT) && /type === 'gc_set'/.test(CHAT));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
