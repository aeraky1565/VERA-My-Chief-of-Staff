// Is each card worth its fee? (Dec 29): AMEX credits in the bank → Perk Uses, Uber months, guesses for
// plain "American Express" credits, no double counting, and each card's year against its fee. Invented rows.
const fs = require('fs'), vm = require('vm'), path = require('path');
const PTS_DATES_ = (() => { const P = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'PTOStrategy.js'), 'utf8'); const f = n => { const s = P.indexOf('function ' + n + '('); return P.slice(s, P.indexOf('\n', s)); }; return 'var _ptsAddMemo_ = {}, _ptsDowMemo_ = {};\n' + f('ptsAdd_') + '\n' + f('ptsDays_'); })();   // the shared date helpers (PTOStrategy.js)
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const CW = fs.readFileSync(path.join(ROOT, 'CardWorth.js'), 'utf8'), WA = fs.readFileSync(path.join(ROOT, 'WebApp.js'), 'utf8');
const NR = fs.readFileSync(path.join(ROOT, 'NightlyRunner.js'), 'utf8'), FE = fs.readFileSync(path.join(ROOT, 'Features.js'), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const c = { String, Number, Math, Object, Array, RegExp }; vm.createContext(c);
vm.runInContext(PTS_DATES_, c);
vm.runInContext(CW.replace(/^function (cwCol_|cwPerks_|cwUses_|cwBankLines_|importCardCredits_|webCardWorth_|webCardWorthImport_|webCardWorthAssign_|webCardPerkSkip_)\b/gm, 'function _unused_$1'), c);
const run = (e, v) => { Object.assign(c, v || {}); return vm.runInContext(e, c); };
const PERKS = [
  { id: 'P1', cardName: 'AMEX Platinum Card', perk: 'Streaming Credit', amount: 20, frequency: 'Monthly' },
  { id: 'P2', cardName: 'AMEX Platinum Card', perk: 'Fine Hotels + Resorts Credit', amount: 250, frequency: 'Semiannual' },
  { id: 'P3', cardName: 'AMEX Platinum Card', perk: 'Airline Fee Credit', amount: 150, frequency: 'Annual' },
  { id: 'P4', cardName: 'AMEX Platinum Card', perk: 'Uber Cash', amount: 15, frequency: 'Monthly' },
  { id: 'P5', cardName: 'AMEX Platinum Card', perk: 'Gym Credit', amount: 200, frequency: 'Annual', skip: true },
  { id: 'P6', cardName: 'AMEX Platinum Card', perk: 'Resy Dining Credit', amount: 75, frequency: 'Quarterly' },
  { id: 'G1', cardName: 'AMEX Gold Card', perk: 'Uber Cash', amount: 10, frequency: 'Monthly' },
  { id: 'G2', cardName: 'AMEX Gold Card', perk: "Dunkin' Credit", amount: 7, frequency: 'Monthly' },
  { id: 'S1', cardName: 'Sapphire Pref', perk: 'Hotel Credit', amount: 50, frequency: 'Annual' }];
const T = (date, account, desc, amount, category) => ({ date, account, desc, amount, category: category || '' });
const TX = [
  T('2026-03-05', 'AMEX Platinum Card - X9', 'Platinum Digital Entertainment Credit', 20, 'Refunds & Reimbursements'),
  T('2026-04-10', 'AMEX Platinum Card - X9', 'Platinum Hotel Credit', 250),
  T('2026-08-04', 'AMEX Platinum Card - X9', 'American Express', 150),
  T('2026-09-01', 'AMEX Platinum Card - X9', 'American Express', 61),
  T('2026-05-02', 'AMEX Platinum Card - X9', 'Big Box Store', 40, 'Refunds & Reimbursements'),
  T('2026-05-03', 'AMEX Platinum Card - X9', 'Payment Thank You', 900),
  T('2026-02-11', 'AMEX Gold Card - X1', "Dunkin' Donuts", 7),
  T('2026-06-12', 'Sapphire Chase - X2', 'Hotel Credit', 50),
  T('2026-07-01', 'Rewards Gold Visa - X3', "Dunkin' Donuts", 7),
  T('2024-12-31', 'AMEX Platinum Card - X9', 'Platinum Digital Entertainment Credit', 20),
  T('2026-06-03', 'AMEX Platinum Card - X9', 'Uber Trip', -23), T('2026-06-20', 'Sapphire Chase - X2', 'Uber Eats', -31), T('2026-07-07', 'AMEX Platinum Card - X9', 'Uber Trip', -12)];
console.log('\nreading the bank');
const P = run('cwProposals_(tx, perks)', { tx: TX, perks: PERKS });
const by = d => P.filter(p => p.desc === d);
check('a named credit goes to its perk on that card', by('Platinum Digital Entertainment Credit').length === 1 && by('Platinum Digital Entertainment Credit')[0].perkId === 'P1' && by('Platinum Hotel Credit')[0].perkId === 'P2');
check('a plain "American Express" credit → the perk with the same amount, as a guess', (() => { const g = P.filter(p => p.desc === 'American Express' && p.amount === 150)[0]; return g && g.perkId === 'P3' && g.how === 'guess'; })());
check('…no perk with that amount → unassigned', (() => { const g = P.filter(p => p.desc === 'American Express' && p.amount === 61)[0]; return g && g.perkId === '' && g.how === 'none'; })());
check('a shop return (no perk named) is left out', !P.some(p => p.desc === 'Big Box Store'));
check('card payments are left out', !P.some(p => /payment/i.test(p.desc)));
check('only AMEX cards for now (a non-AMEX "Gold" card is not the AMEX Gold)', !P.some(p => p.cardName === 'Sapphire Pref') && P.filter(p => p.desc === "Dunkin' Donuts").length === 1);
check('nothing before 2025', !P.some(p => p.date < '2025-01-01'));
check('Gold credits land on the Gold card', by("Dunkin' Donuts")[0].perkId === 'G2' && by("Dunkin' Donuts")[0].cardName === 'AMEX Gold Card');
const U = P.filter(p => p.how === 'uber');
check('an Uber ride in a month = that month\'s Uber Cash on every AMEX card that has it', U.map(u => u.key).sort().join() === 'UBER|2026-06|G1,UBER|2026-06|P4,UBER|2026-07|G1,UBER|2026-07|P4', U.map(u => u.key).join());
check('…two rides in June count once, at the perk\'s amount, whichever card paid', U.filter(u => u.key.indexOf('2026-06') > 0).length === 2 && U.find(u => u.perkId === 'P4').amount === 15);
console.log('\npartner charges (Gold Dining Credit)');
{
  const dperks = [{ id: 'D1', cardName: 'AMEX Gold Card', perk: 'Dining Credit (Grubhub, Five Guys…)', amount: 10, frequency: 'Monthly' }, { id: 'D2', cardName: 'AMEX Gold Card', perk: 'Coffee Credit', amount: 10, frequency: 'Monthly' }];
  const G = 'AMEX Gold Card - X1', AE = (date, amount, account) => ({ date, account: account || G, desc: 'American Express', amount, category: 'Online Services' });
  const tx = [
    { date: '2026-12-04', account: G, desc: 'Grubhub.com', amount: -29.13, category: 'Restaurants' }, AE('2026-12-04', 10),
    { date: '2026-06-01', account: G, desc: 'Five Guys', amount: -40, category: 'Restaurants' }, AE('2026-07-20', 10),
    { date: '2026-01-01', account: G, desc: 'Five Guys', amount: -40, category: 'Restaurants' }, AE('2026-03-15', 10),
    AE('2026-10-10', 10),
    { date: '2026-11-01', account: 'Sapphire Pref - 9', desc: 'Grubhub.com', amount: -20, category: 'Restaurants' }, AE('2026-11-02', 10),
    { date: '2026-05-01', account: G, desc: 'Grubhub.com', amount: -80, category: 'Restaurants' }, AE('2026-05-02', 50) ];
  const out = run('cwProposals_(dtx, dperks)', { dtx: tx, dperks }), at = d => out.find(x => x.date === d);
  check('a credit the same day as a Grubhub order on that card → the Dining Credit, not a guess', at('2026-12-04').perkId === 'D1' && at('2026-12-04').how === 'named');
  check('…a partner charge up to 8 weeks before counts', at('2026-07-20').perkId === 'D1' && at('2026-07-20').how === 'named');
  check('…older than 8 weeks does not', at('2026-03-15').how === 'guess', at('2026-03-15').how);
  check('…no partner charge stays a guess', at('2026-10-10').how === 'guess');
  check('…a partner charge on another card does not count', at('2026-11-02').how === 'guess');
  check('…a credit bigger than the perk is not it', at('2026-05-02').perkId !== 'D1');
  const ups = run('cwUpgrades_(dout, duses, dperks)', { dout: out, duses: [{ row: 5, key: out.find(x => x.date === '2026-12-04').key, source: 'guess', perkId: 'D2' }, { row: 6, key: at('2026-10-10').key, source: 'guess', perkId: 'D1' }, { row: 7, key: at('2026-07-20').key, source: 'confirmed', perkId: 'D2' }] });
  check('an earlier guess the bank now names is upgraded to that perk', ups.length === 1 && ups[0].row === 5 && ups[0].perkId === 'D1' && ups[0].period === '2026-12', JSON.stringify(ups));
  check('…your own confirmed choice is never changed', !ups.some(u => u.row === 7));
  run('0', { p: P });
}
check('Platinum Uber Cash: $35 in December, $15 other months; Gold stays $10', (() => { const up = [{ id: 'U1', cardName: 'AMEX Platinum Card', perk: 'Uber Cash', amount: 15, frequency: 'Monthly' }, { id: 'U2', cardName: 'AMEX Gold Card', perk: 'Uber Cash', amount: 10, frequency: 'Monthly' }];
  const o = run('cwProposals_(ut, up)', { up, ut: [{ date: '2026-12-05', account: 'X', desc: 'Uber Trip', amount: -20 }, { date: '2026-11-05', account: 'X', desc: 'Uber Trip', amount: -20 }] }); const a = (k) => (o.find(x => x.key === k) || {}).amount;
  return a('UBER|2026-12|U1') === 35 && a('UBER|2026-11|U1') === 15 && a('UBER|2026-12|U2') === 10; })());
check('…so a year of Platinum Uber Cash is worth $200 on the table', run('cwUberDec_({perk:"Uber Cash",cardName:"AMEX Platinum"}, "-12")') === 20 && /\* cwPerYear_\(p\.frequency\) \+ cwUberDec_\(p, '-12'\)/.test(CW));
check('the Uber One membership credit is not Uber Cash (no ride months, no December bonus) and its own credit names it', (() => { const up = [{ id: 'U1', cardName: 'AMEX Platinum Card', perk: 'Uber Cash', amount: 15, frequency: 'Monthly' }, { id: 'U3', cardName: 'AMEX Platinum Card', perk: 'Uber One Membership Credit', amount: 120, frequency: 'Annual' }];
  const o = run('cwProposals_(ut, up)', { up, ut: [{ date: '2026-12-05', account: 'AMEX Platinum Card - X', desc: 'Uber Trip', amount: -20 }, { date: '2026-03-02', account: 'AMEX Platinum Card - X', desc: 'Uber One Credit', amount: 9.99 }] });
  return !o.some(x => x.key.indexOf('U3') !== -1 && x.how === 'uber') && o.find(x => x.desc === 'Uber One Credit').perkId === 'U3' && run('cwUberDec_({perk:"Uber One Membership Credit",cardName:"AMEX Platinum"}, "-12")') === 0; })());
console.log('\nwriting Perk Uses');
const ticked = [{ row: 7, perkId: 'P3', period: '2026', key: '' }, { row: 9, perkId: 'P4', period: '2026-07', key: '' }];
let R = run('cwNewRows_(p, u, perks)', { p: P, u: ticked });
check('a bank credit for a perk you ticked by hand takes the tick\'s row (one use, the real amount)', R.filter(r => r.perkId === 'P3').length === 1 && R.find(r => r.perkId === 'P3').replaces === 7 && R.find(r => r.key === 'UBER|2026-07|P4').replaces === 9);
check('…only one credit takes a tick; the rest are new rows', R.filter(r => r.replaces).length === 2, R.filter(r => r.replaces).length);
check('…two credits for one ticked perk: only the first takes the tick', (() => { const two = [{ key: 'a', date: '2026-05-02', perkId: 'P1', cardName: 'AMEX Platinum Card', amount: 10, how: 'named' }, { key: 'b', date: '2026-05-20', perkId: 'P1', cardName: 'AMEX Platinum Card', amount: 10, how: 'named' }];
  const out = run('cwNewRows_(p, u, perks)', { p: two, u: [{ row: 4, perkId: 'P1', period: '2026-05', key: '' }] }); const ok = out.length === 2 && out.filter(r => r.replaces === 4).length === 1; run('0', { p: P }); return ok; })());
check('two identical credits on one day are both kept (the second key gets |2)', (() => { const tw = [{ date: '2026-01-03', account: 'AMEX Platinum Card - X1', desc: 'American Express', amount: 100, category: 'Online Services' }, { date: '2026-01-03', account: 'AMEX Platinum Card - X1', desc: 'American Express', amount: 100, category: 'Online Services' }];
  const ks = run('cwProposals_(tw, perks)', { tw }).map(x => x.key); return ks.length === 2 && ks[0] === '2026-01-03|American Express|100.00' && ks[1] === '2026-01-03|American Express|100.00|2'; })());
check('…credits with no tick are new rows', R.find(r => r.perkId === 'P1').replaces === undefined);
check('periods follow the perk: monthly, half-year', R.find(r => r.perkId === 'P1').period === '2026-03' && R.find(r => r.perkId === 'P2').period === '2026-H1');
check('sources: bank, uber, unassigned', R.find(r => r.perkId === 'P1').source === 'bank' && R.find(r => r.key === 'UBER|2026-06|P4').source === 'uber' && R.find(r => r.amount === 61).source === 'unassigned');
const again = run('cwNewRows_(p, u, perks)', { u: ticked.concat(R.map(r => ({ perkId: r.perkId, period: r.period, key: r.key }))) });
check('running it again adds nothing (the bank key is remembered)', again.length === 0, again.length);
check('a guess keeps its guessed perk until confirmed', run('cwNewRows_(p, [], perks)').find(r => r.amount === 150 && r.source === 'guess').perkId === 'P3');
check('periods: quarterly, every 4 years, standing', run('cwPeriod_("Quarterly","2026-08-04")') === '2026-Q3' && run('cwPeriod_("Every 4 Years","2026-11-16")') === '2026-11-16' && run('cwPeriod_("Semi-Annual","2026-09-01")') === '2026-H2' && run('cwPeriod_("Standing","2026-01-01")') === 'standing');
console.log('\neach card\'s year');
const uses = [
  { date: '2026-03-05', perkId: 'P1', cardName: 'AMEX Platinum Card', amount: 20, source: 'bank' }, { date: '2026-04-10', perkId: 'P2', cardName: 'AMEX Platinum Card', amount: 250, source: 'bank' },
  { date: '2026-08-04', perkId: 'P3', cardName: 'AMEX Platinum Card', amount: 150, source: 'guess' }, { date: '2026-06-03', perkId: 'P4', cardName: 'AMEX Platinum Card', amount: 15, source: 'uber' },
  { date: '2026-09-01', perkId: '', cardName: 'AMEX Platinum Card', amount: 61, source: 'unassigned' }, { date: '2025-05-01', perkId: 'P2', cardName: 'AMEX Platinum Card', amount: 250, source: 'bank' },
  { date: '2026-02-11', perkId: 'G2', cardName: 'AMEX Gold Card', amount: 7, source: 'bank' }];
const CARDS = [{ cardName: 'AMEX Platinum Card', annualFee: 500, feeMonth: 'July' }, { cardName: 'AMEX Gold Card', annualFee: 250, feeMonth: 'November' }, { cardName: 'Sapphire Pref', annualFee: 95 }];
const W = run('cwWorth_(cards, perks, uses, "2026", "2026-12-29")', { cards: CARDS, uses });
const plat = W.find(w => w.cardName === 'AMEX Platinum Card'), gold = W.find(w => w.cardName === 'AMEX Gold Card');
check('only AMEX cards with a fee', W.length === 2 && !W.some(w => w.cardName === 'Sapphire Pref'));
check('back = this year\'s uses with a perk (unassigned and last year left out)', plat.back === 435, plat.back);
check('the reading: within 75–125% of the fee is break-even', plat.reading === 'even' && run('cwReading_(700,500)') === 'ahead' && run('cwReading_(300,500)') === 'behind');
check('Gold: $7 back on a $250 fee is behind', gold.back === 7 && gold.reading === 'behind');
check('lines by perk, a guess marked as one', plat.lines.find(l => l.perk === 'Airline Fee Credit').guessed === true && plat.lines.find(l => l.perk === 'Streaming Credit').count === 1);
check('on the table: yearly value minus what came back', plat.onTable.find(t => t.perk === 'Streaming Credit').amount === 220 && plat.onTable.find(t => t.perk === 'Fine Hotels + Resorts Credit').amount === 250 && plat.onTable.find(t => t.perk === 'Resy Dining Credit').amount === 300);
check('a perk marked "don\'t use" is not on the table', !plat.onTable.some(t => t.perk === 'Gym Credit'));
check('a fully used perk is not on the table', !plat.onTable.some(t => t.perk === 'Airline Fee Credit'));
check('Uber months with no ride seen, up to this month', plat.uberNotSeen === 11, plat.uberNotSeen);
check('a past year counts all 12 months', run('cwWorth_(cards, perks, uses, "2025", "2026-12-29")').find(w => w.cardName === 'AMEX Platinum Card').uberNotSeen === 12);
console.log('\nwired in');
check('the four routes', ['card_worth', 'card_worth_import', 'card_worth_assign', 'card_perk_skip'].every(a => new RegExp("case '" + a + "':").test(WA)));
check('the nightly import runs before the fee check (which reads Perk Uses)', NR.indexOf("S('importCardCredits_'") !== -1 && NR.indexOf("S('importCardCredits_'") < NR.indexOf("S('checkCardHub_'") && /'importCardCredits_', 'checkCardHub_'/.test(FE));
check('the fee heads-up still counts Perk Uses with a perk, by card, this year', /c\.perksUsedValue = perkUses\.filter\(function\(u\) \{ return u\.cardName === c\.cardName; \}\)/.test(WA) && /String\(r\[1\] \|\| ''\)\.trim\(\) && cardDay_\(r\[0\]\)\.slice\(0, 4\) === yearNow/.test(WA));
check('"not a perk" clears the perk so it never counts', /if \(p\.perkId === 'notperk'\) \{\n    U\.sheet\.getRange\(u\.row, 2\)\.setValue\(''\);/.test(CW));
check('a date cell is its own day whatever zone it was read in (GMT, New York, Tokyo midnights)', run('cwDay_(new Date(Date.UTC(2026,7,15)))') === '2026-08-15' && run('cwDay_(new Date(Date.UTC(2026,7,15,4)))') === '2026-08-15' && run('cwDay_(new Date(Date.UTC(2026,7,14,15)))') === '2026-08-15' && run('cwDay_(new Date(Date.UTC(2026,0,1,5)))') === '2026-01-01');
check('bank dates go through that (not formatted in a time zone)', /r\[0\] instanceof Date \? cwDay_\(r\[0\]\)/.test(CW));
check('the import writes a replacing credit over the tick\'s row', /U\.sheet\.getRange\(r\.replaces, 1, 1, w\)\.setValues\(\[line\(r\)\]\)/.test(CW));
check('picking a perk for a credit drops your own tick of it for that period', /!x\.key && x\.perkId === perk\.id && x\.period === period/.test(CW) && /if \(tick\) U\.sheet\.deleteRow\(tick\.row\);/.test(CW));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
