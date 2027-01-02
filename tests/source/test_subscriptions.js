// Home Front › Subscriptions (Subscriptions.js): the money (per month, what card credits cover, what
// you pay), a shared credit split cheapest first, Verizon perks and "paid by someone else" kept out of
// the right totals, end dates (trial, intro, set to cancel), the "Needs you" list, the credit meters,
// the first fill from Bills, saving, the nightly run (next charges rolled on, ended ones closed, the
// credits a subscription used marked in Card Perks, the flags), "stop reminding me" reaching the Card
// Perks reminders, chat, and the wiring. Card Perks rows follow the live sheet; everything else is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const SUB = read('Subscriptions.js'), CODE = read('Code.js'), TI = read('TripIdeas.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'),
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
const constOf = (src, name) => { const m = src.match(new RegExp('const ' + name + '\\s*=\\s*(\\[[^\\]]*\\]);')); if (!m) throw new Error('no const ' + name); return 'var ' + name + ' = ' + m[1] + ';'; };

const TODAY = '2026-11-28';
const CARD_ROW = (name, active, feeMonth) => { const r = Array(19).fill(''); r[0] = 'CC-' + name.length; r[1] = name; r[9] = active; r[14] = feeMonth; return r; };
let STORE, STATE, BILLS_ADDED, MARKED, FLAGS, OWNER;
function reset() {
  STORE = {
    Flags: [['Key']],
    'Card Perks': [['ID', 'Card Name', 'Perk', 'Amount', 'Frequency', 'Category', 'Last Used', 'Needs Review', 'Autopay'],
      ['CP-7', 'AMEX Platinum', 'Streaming Credit (Disney+, Hulu, Peacock, etc.)', '$25.00', 'Monthly', 'Streaming', '2026-09', '', 'Yes'],
      ['CP-8', 'AMEX Platinum', 'Walmart+ Credit', '$13.00', 'Monthly', 'Other', '2026-09', '', 'Yes'],
      ['CP-19', 'AMEX Blue Cash Everyday', 'Disney Bundle Credit', '$7.00', 'Monthly', 'Streaming', '', 'Yes'],
      ['CP-1', 'AMEX Gold', 'Dining Credit', '$10.00', 'Monthly', 'Dining', '', ''],
      ['CP-14', 'AMEX Platinum', 'Global Entry / TSA PreCheck', '$120.00', 'Every 4 Years', 'Travel', '2026-11-16', '']],
    'Credit Cards': [Array(19).fill('h'), CARD_ROW('AMEX Platinum', 'Yes', 'Dec'), CARD_ROW('AMEX Gold', 'Yes', ''), CARD_ROW('AMEX Blue Cash Everyday', 'Yes', ''), CARD_ROW('Old Card', 'No', '')],
    Bills: [['Bill', 'Amount', 'Due Day', 'Frequency', 'Category', 'Account', 'Paid', 'Notes', 'Type', 'Budget Entry'],
      ['Peacock Subscription', '$10.99', '7', 'Recurring', 'Subscriptions', 'Ahmed', '', '', 'Expense', ''],
      ['Subscription - Paramount (Plat.)', '$5.50', '', 'Recurring', 'Subscriptions', 'Ahmed', '', '', 'Expense', ''],
      ['Rent', '$3,500.00', '1', 'Recurring', 'Housing', 'Joint Checking', '', '', 'Expense', '']],
  };
  STATE = {}; BILLS_ADDED = []; MARKED = []; FLAGS = []; OWNER = true;
}
function fakeSheet(name) {
  const grid = STORE[name];
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr || 1 }, (_, i) => Array.from({ length: nc || 1 }, (_, j) => ((grid[r - 1 + i] || [])[c - 1 + j]) ?? '')),
    setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { while (grid.length < r + i) grid.push([]); grid[r - 1 + i][c - 1 + j] = x; })); },
    setValue: x => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = x; },
    getValue: () => ((grid[r - 1] || [])[c - 1]) ?? '',
    setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setFontColor() { return this; }, setHorizontalAlignment() { return this; } });
  return { getName: () => name, getLastRow: () => grid.length, getLastColumn: () => Math.max(0, ...grid.map(r => r.length)), getMaxRows: () => grid.length + 50,
    getDataRange: () => ({ getValues: () => grid.map(r => r.slice()) }),
    getRange: (r, c, nr, nc) => { const x = range(r, c, nr, nc); x.setNumberFormat = function() { return x; }; return x; },
    appendRow: row => { grid.push(row.slice()); }, deleteRow: r => { grid.splice(r - 1, 1); }, setFrozenRows() {} };
}
const ss = { getSheetByName: n => STORE[n] ? fakeSheet(n) : null, insertSheet: n => { STORE[n] = []; return fakeSheet(n); } };
let idn = 0;
const S = {
  getSpreadsheet: () => ss, TABS: { FLAGS: 'Flags', CARD_PERKS: 'Card Perks', CREDIT_CARDS: 'Credit Cards', BILLS: 'Bills' },
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: { formatDate: () => TODAY, getUuid: () => 'abcdef12-0000-4000-8000-000000000000' },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, Logger: { log() {} },
  veraNewId_: p => p + '-20261128-' + String(++idn).padStart(8, '0'),
  veraStateGet_: b => { if (b !== 'SUBSCRIPTIONS') throw new Error('bundle ' + b); return Object.assign({}, STATE); },
  veraStateSet_: (b, patch) => { if (b !== 'SUBSCRIPTIONS') throw new Error('bundle ' + b); Object.keys(patch).forEach(k => { if (['SUB_DISMISSED', 'SUB_QUIET', 'SUB_SEEDED'].indexOf(k) === -1) throw new Error('not in bundle: ' + k); STATE[k] = patch[k]; }); },
  webAddBill_: e => { BILLS_ADDED.push(e.parameter); STORE.Bills.push([e.parameter.bill, e.parameter.amount, e.parameter.dueDay, e.parameter.frequency, e.parameter.category, e.parameter.account, '', e.parameter.notes, 'Expense', '']); return { ok: true }; },
  webMarkCardPerkUsed_: e => { MARKED.push(e.parameter.id); return { ok: true, marked: true, alreadyMarked: false }; },
  upsertKeyedFlags_: (sheet, prefix, source, wanted, day) => { FLAGS.push({ prefix, source, wanted: JSON.parse(J(wanted)), day }); },
  peopleOwnerOnly_: () => OWNER ? null : { ok: false },
};
vm.createContext(S);
vm.runInContext(extractFn(CODE, 'ensureSheet'), S);
vm.runInContext(constOf(CODE, 'BILL_HEADERS') + constOf(CODE, 'CREDIT_CARD_HEADERS'), S);
['tiSchema_', 'tiRows_', 'tiRowOf_', 'tiLocked_'].forEach(n => vm.runInContext(extractFn(TI, n), S));
vm.runInContext(SUB, S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };
const near = (a, b) => Math.abs(a - b) < 0.005;

console.log('Money: per month, periods, dates');
{
  check('per month: monthly as is, yearly ÷ 12, every 3 months ÷ 3', run('subMonthly_(10.99,"Monthly")') === 10.99 && run('subMonthly_(71.88,"Yearly")') === 5.99 && run('subMonthly_(30,"Every 3 months")') === 10);
  check('a credit per month: monthly, quarterly ÷ 3, semiannual ÷ 6; none for "Every 4 Years" or Standing',
    run('subPerkMonthly_("$25.00","Monthly")') === 25 && run('subPerkMonthly_(300,"Quarterly")') === 100 && run('subPerkMonthly_(60,"Semiannual")') === 10
    && run('subPerkMonthly_(120,"Every 4 Years")') === null && run('subPerkMonthly_(0,"Standing")') === null);
  check('a month on keeps the day, or the month’s last day', run('subAddMonths_("2026-01-31",1)') === '2026-02-28' && run('subAddMonths_("2026-12-07",1)') === '2027-01-07' && run('subAddMonths_("2026-03-15",-12)') === '2025-03-15');
  check('the next charge is rolled on past today', run('subRollNext_("2026-10-07","Monthly","2026-11-28")') === '2026-12-07' && run('subRollNext_("2025-12-05","Yearly","2026-11-28")') === '2026-12-05' && run('subRollNext_("2026-11-28","Monthly","2026-11-28")') === '2026-11-28');
  const t = run('[subNow_({price:12.99,endKind:"Trial",endDate:"2026-12-01",thenPrice:12.99},"2026-11-28"), subNow_({price:12.99,endKind:"Trial",endDate:"2026-12-01",thenPrice:12.99},"2026-12-01"),' +
    'subNow_({price:4,endKind:"Intro",endDate:"2026-12-10",thenPrice:25},"2026-11-28"), subNow_({price:4,endKind:"Intro",endDate:"2026-12-10",thenPrice:25},"2026-12-11"),' +
    'subNow_({price:9.99,endKind:"Cancel",endDate:"2027-01-12"},"2027-01-12"), subNow_({price:9.99,endKind:"Cancel",endDate:"2027-01-12"},"2027-01-13")]');
  check('a trial costs $0 until it ends, then its Then Price', t[0].price === 0 && t[0].state === 'trial' && t[0].after === 12.99 && t[1].price === 12.99 && t[1].state === 'active', J(t.slice(0, 2)));
  check('an intro price until it ends, then the Then Price', t[2].price === 4 && t[2].state === 'intro' && t[2].after === 25 && t[3].price === 25 && t[3].state === 'active');
  check('set to cancel: runs through its end date, then Ended', t[4].state === 'ending' && t[5].state === 'ended');
  check('a card’s fee month → the next 1st of it', run('subFeeDate_("Dec","2026-11-28")') === '2026-12-01' && run('subFeeDate_("3","2026-11-28")') === '2027-03-01' && run('subFeeDate_("November","2026-11-28")') === '2026-11-01' && run('subFeeDate_("","2026-11-28")') === '');
}

console.log('\nWhich card credit fits');
{
  reset();
  const perks = run('subPerks_()');
  check('Card Perks read by header: amounts as numbers, Autopay read', perks.length === 5 && perks[0].amount === 25 && perks[0].autopay === true && perks[2].autopay === false, J(perks[0]));
  S.P = perks;
  check('a credit named after the service wins (Walmart+ → the Walmart+ credit)', run('subPickPerk_({service:"Walmart+",category:"Memberships",paidThrough:"Card",card:"AMEX Platinum"},P)') === 'CP-8');
  check('streaming on a card with a streaming credit → that credit', run('subPickPerk_({service:"Peacock",category:"Streaming",paidThrough:"Card",card:"Platinum"},P)') === 'CP-7');
  check('…no credit on the card that fits → none; not a card → none', run('subPickPerk_({service:"Spotify",category:"Streaming",paidThrough:"Card",card:"AMEX Gold"},P)') === ''
    && run('subPickPerk_({service:"Peacock",category:"Streaming",paidThrough:"Verizon perk",card:""},P)') === '');
  check('a credit with no monthly worth (Global Entry, every 4 years) is never picked', run('subPickPerk_({service:"Global",category:"Other",paidThrough:"Card",card:"AMEX Platinum"},P)') === '');
}

console.log('\nThe first fill from Bills');
{
  reset();
  const d = run('webGetSubscriptions_()');
  const peacock = d.rows.find(r => r.service === 'Peacock'), para = d.rows.find(r => r.service === 'Paramount+');
  check('the Bills rows in Subscriptions become subscriptions, rent doesn’t', d.rows.length === 2 && !!peacock && !!para, J(d.rows.map(r => r.service)));
  check('…linked to their Bills row, price from Bills, known services filled in', peacock.bill === 'Peacock Subscription' && peacock.price === 10.99 && /NBC/.test(peacock.includes) && /peacocktv/.test(peacock.manageUrl) && para.bill === 'Subscription - Paramount (Plat.)');
  check('“(Plat.)” points at the Platinum card, and its streaming credit is picked', para.card === 'AMEX Platinum' && para.perk === 'CP-7' && para.covered === 5.5, J(para));
  check('no card hint → asks which card', peacock.card === '' && d.needs.some(n => n.key === 'nocard|' + peacock.id));
  check('several with no card: one line naming them all', run('subCompute_(X, [], [], "2026-11-28", [], [])', { X: [{ id: 'a', service: 'Claude', price: 20, billing: 'Monthly', paidThrough: 'Card', card: '', status: 'Active' }, { id: 'b', service: 'ChatGPT', price: 21, billing: 'Monthly', paidThrough: 'Card', card: '', status: 'Active' }] }).needs.filter(n => n.key.indexOf('nocard') === 0).map(n => n.title + ' / ' + n.detail).join() === '2 subscriptions have no card yet / Claude, ChatGPT. Open each and tap Edit to pick its card, so VERA can match card credits.');
  run('webGetSubscriptions_()');
  check('only once: a second visit adds nothing', STORE.Subscriptions.length === 3 && STATE.SUB_SEEDED === '1');
}

// A household like the mockup's.
function fill() {
  reset(); STATE.SUB_SEEDED = '1';
  const add = b => { const r = run('webSubSave_(B)', { B: b }); if (!r.ok) throw new Error(J(b) + ' → ' + r.error); return r.id; };
  const ids = {
    peacock: add({ service: 'Peacock', price: 10.99, paidThrough: 'Card', card: 'AMEX Platinum', nextCharge: '2026-10-07', bill: 'Peacock Subscription' }),
    para: add({ service: 'Paramount+', price: 5.5, paidThrough: 'Card', card: 'AMEX Platinum' }),
    walmart: add({ service: 'Walmart+', price: 12.95, paidThrough: 'Card', card: 'AMEX Platinum' }),
    netflix: add({ service: 'Netflix & HBO Max', price: 10, paidThrough: 'Verizon perk', nextCharge: '2026-12-01' }),
    prime: add({ service: 'Amazon Prime', price: 14.99, paidThrough: 'Someone else', paidBy: 'my brother', card: 'AMEX Gold', tellIfEnds: true }),
    apple: add({ service: 'Apple TV+', price: 12.99, paidThrough: 'Card', card: 'AMEX Gold', endKind: 'Trial', endDate: '2026-12-01', thenPrice: 12.99 }),
    nyt: add({ service: 'New York Times', price: 4, paidThrough: 'Card', card: 'AMEX Gold', endKind: 'Intro', endDate: '2026-12-10', thenPrice: 25 }),
    starz: add({ service: 'Starz', price: 9.99, paidThrough: 'Card', card: 'AMEX Gold', endKind: 'Cancel', endDate: '2027-01-12' }),
    onep: add({ service: '1Password', price: 71.88, billing: 'Yearly', paidThrough: 'Card', card: 'AMEX Gold', nextCharge: '2026-12-05' }),
  };
  return ids;
}

console.log('\nThe page: totals, credits, needs');
{
  const ids = fill();
  const d = run('webGetSubscriptions_()'), row = id => d.rows.find(r => r.id === id);
  check('list price: every subscription you pay, per month (the trial is $0 for now; 1Password $71.88 a year = $5.99; not the Verizon perk)', near(d.totals.list, 10.99 + 5.5 + 12.95 + 0 + 4 + 9.99 + 5.99), d.totals.list);
  check('card credits cover Peacock, Paramount+ and Walmart+ in full', near(d.totals.covered, 29.44) && row(ids.peacock).net === 0 && row(ids.walmart).net === 0, d.totals.covered);
  check('you pay = list − credits; a year = × 12', near(d.totals.pay, d.totals.list - 29.44) && d.totals.yearly === Math.round(d.totals.pay * 12));
  check('your brother’s Prime is listed but in no total and takes no credit', row(ids.prime).other && !row(ids.prime).counted && row(ids.prime).covered === 0 && d.totals.others === 1 && d.totals.count === 7);
  check('a Verizon perk shows its own price but is $0 to "You pay": it’s already in the phone bill', !row(ids.netflix).counted && row(ids.netflix).phone && row(ids.netflix).monthly === 10 && row(ids.netflix).covered === 0 && row(ids.netflix).card === '' && d.totals.phone === 10 && d.totals.phoneCount === 1);
  check('…and no charge or renewal reminders for it', row(ids.netflix).next === '' && !d.coming.some(c => c.service === 'Netflix & HBO Max') && !d.needs.some(n => n.subId === ids.netflix));
  const m7 = d.meters.find(m => m.id === 'CP-7'), m8 = d.meters.find(m => m.id === 'CP-8'), m19 = d.meters.find(m => m.id === 'CP-19');
  check('meter: the $25 streaming credit has $16.49 used, $8.51 left', m7 && near(m7.used, 16.49) && near(m7.left, 8.51) && m7.subs.length === 2, J(m7));
  check('meter: Walmart+ $12.95 of $13', m8 && near(m8.used, 12.95));
  check('meter: the Blue Cash Disney credit nothing uses still shows, at $0', m19 && m19.used === 0 && m19.subs.length === 0);
  check('no meter for a non-streaming credit nothing uses (Gold dining)', !d.meters.some(m => m.id === 'CP-1'));
  const keys = d.needs.map(n => n.key.split('|')[0]);
  check('needs you: the trial ending in 3 days', d.needs.some(n => n.key === 'trial|' + ids.apple + '|2026-12-01' && /in 3 days/.test(n.title) && /\$12\.99/.test(n.detail)));
  check('…the intro ending in 12 days, with the jump', d.needs.some(n => n.key.indexOf('intro|' + ids.nyt) === 0 && /\$4 → \$25/.test(n.detail)));
  check('…$8.51 of the streaming credit unused, $102 a year', d.needs.some(n => n.key === 'left|CP-7' && /\$8\.51/.test(n.title) && /\$102/.test(n.detail)));
  check('…the Disney credit nothing uses, with "stop reminding me"', d.needs.some(n => n.key === 'unused|CP-19' && (n.actions || []).indexOf('quiet') !== -1));
  check('…Walmart+ may already include Peacock or Paramount+', d.needs.some(n => n.key === 'overlap|' + ids.walmart && /Peacock/.test(n.title) && /Paramount/.test(n.title)));
  const claimed = run('subCompute_(X, [], [], "2026-11-28", [], [])', { X: [{ id: 'w', service: 'Walmart+', price: 12.95, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', status: 'Active' },
    { id: 'p', service: 'Paramount+', price: 0, paidThrough: 'Included', status: 'Active' }, { id: 'u', service: 'Paramount+ no-ads upgrade', price: 5.5, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', status: 'Active' },
    { id: 'k', service: 'Peacock', price: 25, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', status: 'Active' }] });
  check('…but not once its benefit is claimed (Paramount+ marked Included)', !claimed.needs.some(n => n.key.indexOf('overlap|') === 0), J(claimed.needs.map(n => n.key)));
  check('…1Password renews in 7 days', d.needs.some(n => n.key.indexOf('renew|' + ids.onep) === 0));
  check('…the Platinum fee comes up Dec 1 and three subscriptions rely on its credits', d.needs.some(n => n.key.indexOf('fee|AMEX Platinum') === 0 && /Peacock/.test(n.detail) && /\$29\.44/.test(n.detail)));
  check('no "ended" note for your brother’s Prime while it runs; no need for set-to-cancel Starz', !keys.includes('ended') && !d.needs.some(n => n.subId === ids.starz));
  check('coming up: charges and end dates, by date', d.coming.length >= 4 && d.coming.every((c, i) => !i || d.coming[i - 1].date <= c.date) && d.coming.some(c => c.kind === 'trial' && c.service === 'Apple TV+') && d.coming.some(c => c.kind === 'ending' && c.service === 'Starz'), J(d.coming));
  check('the next charge shown is rolled on (Peacock Oct 7 → Dec 7)', row(ids.peacock).next === '2026-12-07');
}

console.log('\nA shared credit, cheapest first; the wrong card');
{
  reset();
  const perks = [{ id: 'P', card: 'AMEX Platinum', perk: 'Streaming', amount: 25, freq: 'Monthly', category: 'Streaming' }];
  const subs = [{ id: 'a', service: 'A', price: 15, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', perk: 'P', status: 'Active' },
    { id: 'b', service: 'B', price: 5.5, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', perk: 'P', status: 'Active' },
    { id: 'c', service: 'C', price: 10.99, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', perk: 'P', status: 'Active' },
    { id: 'd', service: 'D', price: 7, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Gold', perk: 'P', status: 'Active' },
    { id: 'e', service: 'E', price: 3, billing: 'Monthly', paidThrough: 'Card', card: 'AMEX Platinum', perk: 'P', status: 'Archived' }];
  const c = run('subCompute_(X, Y, [], "2026-11-28", [], [])', { X: subs, Y: perks }), r = id => c.rows.find(x => x.id === id);
  check('$25 split cheapest first: B $5.50, C $10.99, A gets the last $8.51', r('b').covered === 5.5 && r('c').covered === 10.99 && near(r('a').covered, 8.51) && near(r('a').net, 6.49), J(c.rows.map(x => [x.id, x.covered])));
  check('billed to a card without the credit: no credit, and a warning', r('d').covered === 0 && /Billed to AMEX Gold/.test(r('d').warn) && c.needs.some(n => n.key.indexOf('card|d') === 0));
  check('an archived one is gone from everything', !r('e'));
}

console.log('\nFlags (SUB|)');
{
  const ids = fill();
  const c = run('subCompute_(subRows_(), subPerks_(), subCards_(), "2026-11-28", [], [])');
  const f = run('subFlags_(C, "2026-11-28")', { C: c }), keys = Object.keys(f);
  check('the trial in 3 days is flagged High', f['SUB|trial|' + ids.apple] && f['SUB|trial|' + ids.apple].urgency === 'High', J(keys));
  check('the intro in 12 days isn’t flagged yet (7 days)', !f['SUB|intro|' + ids.nyt]);
  check('…at 7 days it is', !!run('subFlags_(subCompute_(subRows_(), subPerks_(), subCards_(), "2026-12-03", [], []), "2026-12-03")')['SUB|intro|' + ids.nyt]);
  check('1Password’s yearly renewal in 7 days is flagged', !!f['SUB|renew|' + ids.onep]);
  check('the Platinum fee is flagged once, keyed by card', !!f['SUB|fee|AMEX Platinum']);
  check('a set-to-cancel subscription is never flagged', !keys.some(k => k.indexOf(ids.starz) !== -1));
  check('nothing for your brother’s Prime while it runs', !keys.some(k => k.indexOf(ids.prime) !== -1));
  const ended = run('subFlags_(subCompute_(subRows_().map(function(s){ return s.service === "Amazon Prime" ? Object.assign({}, s, {endKind:"Cancel", endDate:"2026-11-27"}) : s; }), subPerks_(), subCards_(), "2026-11-28", [], []), "2026-11-28")');
  check('…but when it ends and "Tell if ends" is on, you hear about it', !!ended['SUB|ended|' + ids.prime]);
}

console.log('\nDismiss and "stop reminding me"');
{
  fill();
  run('webSubDismiss_({key:"left|CP-7"})');
  run('webSubDismiss_({key:"unused|CP-19", quietPerk:"CP-19"})');
  const d = run('webGetSubscriptions_()');
  check('a dismissed item is gone from Needs you', !d.needs.some(n => n.key === 'left|CP-7'));
  check('"stop reminding me" hides it and quiets the credit for Card Perks’ reminders', !d.needs.some(n => n.key === 'unused|CP-19') && J(run('subQuietPerks_()')) === J(['CP-19']) && d.meters.find(m => m.id === 'CP-19').quiet === true);
  run('webSubDismiss_({key:"unused|CP-19", quietPerk:"CP-19", undo:true})');
  STATE.SUB_QUIET = '["CP-19"]';
  check('a quieted credit alone (not dismissed) leaves Needs you', !run('webGetSubscriptions_()').needs.some(n => n.key === 'unused|CP-19'));
  STATE.SUB_QUIET = '[]';
  check('undo brings both back', run('webGetSubscriptions_()').needs.some(n => n.key === 'unused|CP-19') && J(run('subQuietPerks_()')) === '[]');
  check('Card Perks’ expiry reminder skips a quieted credit', /var quietPerks = typeof subQuietPerks_ === 'function' \? subQuietPerks_\(\) : \[\];/.test(CODE) && /if \(quietPerks\.indexOf\(id\) !== -1\) return;/.test(CODE));
}

console.log('\nSaving');
{
  reset(); STATE.SUB_SEEDED = '1';
  const save = b => run('webSubSave_(B)', { B: b });
  check('a name is needed', save({ price: 5 }).ok === false);
  check('a price is needed (unless it’s included)', save({ service: 'X' }).ok === false && save({ service: 'Prime Video', paidThrough: 'Included' }).ok === true);
  check('"someone else" asks who', /Who pays/.test(save({ service: 'Max', price: 9, paidThrough: 'Someone else' }).error || ''));
  check('an end kind needs its date', /date/.test(save({ service: 'Y', price: 1, endKind: 'Trial' }).error || ''));
  check('no formulas in a field', save({ service: '=IMPORTXML("x")', price: 1 }).ok === false && save({ service: 'Z', price: 1, notes: '+cmd' }).ok === false);
  check('the manage link must be a web link', save({ service: 'Z', price: 1, manageUrl: 'javascript:alert(1)' }).ok === false);
  const r = save({ service: 'Spotify', price: 16.99, paidThrough: 'Card', card: 'AMEX Gold', nextCharge: '2026-12-04', account: 'Victoria', addBill: true });
  check('"Also add it to Bills": a Subscriptions row with the price, day and card, and the link', r.ok && r.bill === 'Spotify Subscription' && BILLS_ADDED.length === 1 && BILLS_ADDED[0].category === 'Subscriptions' && BILLS_ADDED[0].dueDay === '4' && BILLS_ADDED[0].amount === '16.99', J(BILLS_ADDED));
  const v = save({ service: 'YouTube Premium', price: 10, paidThrough: 'Verizon perk', addBill: true, card: 'AMEX Gold' });
  check('a Verizon perk never gets a Bills row, a card or a credit', v.ok && v.bill === '' && v.perk === '' && BILLS_ADDED.length === 1 && run('subRows_()').find(s => s.id === v.id).card === '');
  const k = run('subRows_()').find(s => s.service === 'Spotify');
  check('a known service fills its category, what’s included and the manage link', k.category === 'Streaming' && /offline/.test(k.includes) && /spotify\.com/.test(k.manageUrl));
  save({ id: k.id, service: 'Spotify', price: 16.99, paidThrough: 'Card', card: 'AMEX Gold', login: 'pat@example.test' });
  save({ id: k.id, service: 'Spotify', price: 17.99, paidThrough: 'Card', card: 'AMEX Gold' });
  const k2 = run('subRows_()').find(s => s.id === k.id);
  check('an edit keeps the row; the login stays when the form doesn’t send it', k2.price === 17.99 && k2.login === 'pat@example.test' && run('subRows_()').filter(s => s.service === 'Spotify').length === 1);
  const oc = save({ service: 'Chatbot', price: 20, paidThrough: 'Card', card: 'AMEX Gold', perk: 'none', nextCharge: '2027-01-22', onCalendar: true });
  const ocRow = () => run('subRows_()').find(x => x.id === oc.id);
  check('Put on the Bills calendar is saved for a separate card subscription', oc.ok && ocRow().onCalendar === true);
  save({ id: oc.id, service: 'Chatbot', price: 21, paidThrough: 'Card', card: 'AMEX Gold', perk: 'none', nextCharge: '2027-01-22' });
  check('…an edit that doesn’t send it keeps it', ocRow().onCalendar === true && ocRow().price === 21);
  save({ id: oc.id, service: 'Chatbot', price: 21, paidThrough: 'Card', card: 'AMEX Gold', perk: 'none', nextCharge: '2027-01-22', onCalendar: false });
  check('…unticked clears it', ocRow().onCalendar === false);
  const pv = save({ service: 'Perked', price: 5, paidThrough: 'Verizon perk', onCalendar: true });
  check('a Verizon perk is never put on its own (it’s in the phone event)', run('subRows_()').find(x => x.id === pv.id).onCalendar === false);
  OWNER = false;
  check('only the owner sees a login', run('webGetSubscriptions_()').rows.find(r => r.id === k.id).login === '(only the owner sees this)');
  OWNER = true;
  check('archive hides it; restore brings it back', run('webSubArchive_({id:K})', { K: k.id }).ok && !run('webGetSubscriptions_()').rows.some(r => r.id === k.id)
    && run('webSubArchive_({id:K, restore:true})', { K: k.id }).ok && run('webGetSubscriptions_()').rows.some(r => r.id === k.id));
  const e = run('webSubEnd_({id:K, kind:"Cancel", date:"2027-01-04"})', { K: k.id });
  check('set to cancel keeps everything else', e.ok && run('subRows_()').find(s => s.id === k.id).endKind === 'Cancel' && run('subRows_()').find(s => s.id === k.id).price === 17.99);
}

console.log('\nNightly');
{
  const ids = fill();
  run('subRows_()');
  // Starz already past its end; Peacock's charge date in the past.
  const g = STORE.Subscriptions, starz = g.findIndex(r => r[0] === ids.starz); g[starz][17] = '2026-11-20';
  const out = run('checkSubscriptions_()');
  const rows = run('subRows_()'), get = id => rows.find(s => s.id === id);
  check('the next charge is rolled on and written back (Peacock → Dec 7)', get(ids.peacock).nextCharge === '2026-12-07');
  check('a cancelled one past its date becomes Ended and leaves the totals', get(ids.starz).status === 'Ended' && !run('webGetSubscriptions_()').rows.find(r => r.id === ids.starz).counted);
  check('the credits monthly subscriptions used are marked in Card Perks (streaming, Walmart+), once each', J(MARKED.slice().sort()) === J(['CP-7', 'CP-8']) && out.perksMarked === 2, J(MARKED));
  check('the flags go through upsertKeyedFlags_ with SUB| from "Subscriptions"', FLAGS.length === 1 && FLAGS[0].prefix === 'SUB|' && FLAGS[0].source === 'Subscriptions' && !!FLAGS[0].wanted['SUB|trial|' + ids.apple]);
  // A yearly plan whose last charge was last year doesn't mark a monthly credit this month.
  const perks = [{ id: 'Y', card: 'AMEX Gold', perk: 'Software credit', amount: 10, freq: 'Monthly', category: 'Other' }];
  const c = run('subCompute_(X, Y, [], "2026-11-28", [], [])', { X: [{ id: 'y', service: 'Y', price: 120, billing: 'Yearly', nextCharge: '2027-03-01', paidThrough: 'Card', card: 'AMEX Gold', perk: 'Y', status: 'Active' }], Y: perks });
  check('a yearly plan charged in March isn’t marked used in November', run('subPerksToMark_(C, Y, "2026-11-28")', { C: c, Y: perks }).length === 0);
  const c2 = run('subCompute_(X, Y, [], "2026-11-28", [], [])', { X: [{ id: 'y', service: 'Y', price: 120, billing: 'Yearly', nextCharge: '2026-11-10', paidThrough: 'Card', card: 'AMEX Gold', perk: 'Y', status: 'Active' }], Y: perks });
  check('…but one that charged this month is', J(run('subPerksToMark_(C, Y, "2026-11-28")', { C: c2, Y: perks })) === J(['Y']));
  reset(); delete STORE.Subscriptions;
  check('no Subscriptions tab yet: nothing to do', /no subscriptions/.test(run('checkSubscriptions_()').skipped));
}

console.log('\nChat');
{
  fill();
  const t = run('subChatText_("")');
  check('sub_list: each one, how it’s paid, credits, end dates, and the totals', /Peacock: \$10\.99 a month · AMEX Platinum · \$10\.99\/mo covered by Streaming Credit/.test(t) && /paid by my brother, not counted/.test(t) && /trial ends 2026-12-01, then \$12\.99/.test(t) && /Total: /.test(t) && /plus \$10\/mo of 1 Verizon perk already in the phone bill/.test(t), t);
  check('sub_list by category', run('subChatText_("news")').split('\n')[0].indexOf('New York Times') !== -1 && !/Peacock/.test(run('subChatText_("news")')));
  const a = run('subChatAdd_("Max","9.99","Monthly","someone else: my brother","","","")');
  check('sub_add "someone else: my brother" → paid by him, out of your money', /Added Max/.test(a) && run('subRows_()').find(s => s.service === 'Max').paidBy === 'my brother' && run('subRows_()').find(s => s.service === 'Max').paidThrough === 'Someone else', a);
  const b = run('subChatAdd_("Starz Two","8","Monthly","Gold","","","")');
  check('sub_add on "Gold" finds AMEX Gold', run('subRows_()').find(s => s.service === 'Starz Two').card === 'AMEX Gold', b);
  const v = run('subChatAdd_("YouTube Premium","10","Monthly","Verizon","","","")');
  check('sub_add "Verizon" → a Verizon perk', run('subRows_()').find(s => s.service === 'YouTube Premium').paidThrough === 'Verizon perk', v);
  const c = run('subChatCancel_("peacock","")');
  check('sub_cancel with no date ends it at the next charge, and says to cancel with the provider', /ending 2026-12-07/.test(c) && /cancel it with the provider/.test(c) && run('subRows_()').find(s => s.service === 'Peacock').endKind === 'Cancel', c);
  check('sub_cancel on an unknown name says so', /No subscription called/.test(run('subChatCancel_("zzz","")')));
}

console.log('\nWiring');
check('routes: GET subscriptions; POST sub_save, sub_end, sub_archive, sub_dismiss', /case 'subscriptions':\s+return jsonOut_\(webGetSubscriptions_\(\)\)/.test(WEB) && /case 'sub_save':\s+return jsonOut_\(webSubSave_\(body\)\)/.test(WEB)
  && /case 'sub_end':\s+return jsonOut_\(webSubEnd_\(body\)\)/.test(WEB) && /case 'sub_archive':\s+return jsonOut_\(webSubArchive_\(body\)\)/.test(WEB) && /case 'sub_dismiss':\s+return jsonOut_\(webSubDismiss_\(body\)\)/.test(WEB));
check('nightly: checkSubscriptions_ runs before checkCardPerksExpiring_', NR.indexOf("S('checkSubscriptions_'") !== -1 && NR.indexOf("S('checkSubscriptions_'") < NR.indexOf("S('checkCardPerksExpiring_'"));
check('its state is one bundle', /SUBSCRIPTIONS:\s+\['SUB_DISMISSED', 'SUB_QUIET', 'SUB_SEEDED'\]/.test(SET));
check('SUB| is a known automatic flag prefix', /prefix: 'SUB\|'/.test(FT));
check('chat: sub_list (a second pass with the data), sub_add, sub_cancel', /ACTION:sub_list\|/.test(CHAT) && /ACTION:sub_add\|/.test(CHAT) && /ACTION:sub_cancel\|/.test(CHAT)
  && /type === 'sub_list'\) \{\s+executed\.push\('SUBS:' \+ subChatText_/.test(CHAT) && /x\.indexOf\('SUBS:'\) === 0/.test(CHAT) && /type === 'sub_add'/.test(CHAT) && /type === 'sub_cancel'/.test(CHAT));

console.log('\nthe save lock');
{
  const SB = fs.readFileSync(path.join(process.env.VERA_ROOT || path.join(__dirname, '..', '..'), 'Subscriptions.js'), 'utf8');
  const at = SB.indexOf('function webSubSave_('), body = SB.slice(at, SB.indexOf('\n}\n', at));
  const lockEnd = body.indexOf('\n  });\n', body.indexOf('var saved = tiLocked_(function() {'));
  check('the Bills calendar sync runs after the save lock is let go', lockEnd > 0 && body.indexOf('utSyncSub_(') > lockEnd && body.indexOf('var saved = tiLocked_(function() {') !== -1, String(lockEnd));
  check('…and the reply still says what happened on the calendar', /saved\.calendar = cal;/.test(body) && /return saved;/.test(body));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
