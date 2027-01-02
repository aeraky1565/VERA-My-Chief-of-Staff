// ============================================================
// VERA — Subscriptions.js
// Home Front › Subscriptions: streaming, software, news and memberships: what each costs, what it
// includes, who uses it, how it's paid, and when it ends. For you and Victoria.
//
//   Subscriptions   one row per subscription (this file owns it).
//
//   HOW IT'S PAID ("Paid Through")
//     Card            a credit card. If a card credit (Card Perks) pays for it, the page shows the cost
//                     after the credit. One credit shared by several subscriptions (the $25 Platinum
//                     streaming credit) is split cheapest first.
//     Verizon perk    part of the phone bill: shown at its own price, but $0 to the Budget and to
//                     "You pay" (the phone bill already counts it, as one total), never a Bills row,
//                     and no charge or renewal reminders. Only an end date you set still reminds you.
//     Included        comes with another subscription (Prime Video with Amazon Prime): $0.
//     Someone else    "Paid By" says who (your brother). Kept for reference only: never in a total,
//                     Bills, the Budget, card credits or reminders, except "Tell if ends".
//
//   BILLS stay the money record: a subscription can point at its Bills row (the "Bill" column), and
//   adding one can add that row. CARD PERKS stay the credit record: each night, a credit that a
//   subscription paid for this period is marked used there (webMarkCardPerkUsed_), which closes its
//   "use it or lose it" and "expiring" flags. "Stop reminding me" on a credit nothing uses quiets it
//   for checkCardPerksExpiring_ too (SUB_STATE.SUB_QUIET).
//
//   END DATES (End Kind + End Date + Then Price)
//     Trial    $0 until the date, then the Then Price. Flag 3 days before.
//     Intro    the intro price until the date, then the Then Price. Flag 7 days before.
//     Cancel   runs until the date, then leaves every total (Status → Ended). Never flagged, unless
//              someone else pays and "Tell If Ends" is on.
//   Card credit ends: 30 days before a card's annual fee month, if subscriptions rely on its credits.
//
// Two layers: pure (subMonthly_ … subCompute_, subFlags_) and the sheet reads and routes around them.
// ============================================================

var SUB_TAB_ = 'Subscriptions';
var SUB_HEADERS_ = ['ID', 'Service', 'Category', 'Plan', 'Includes', 'Price', 'Billing', 'Next Charge', 'Paid Through', 'Card', 'Perk',
  'Bill', 'Paid By', 'Account', 'Users', 'Login', 'End Kind', 'End Date', 'Then Price', 'Manage URL', 'Notes', 'Status', 'Tell If Ends', 'Updated', 'On Calendar'];
var SUB_FLAG_PREFIX_ = 'SUB|';
var SUB_CATEGORIES_ = ['Streaming', 'Software', 'News', 'Memberships', 'Other'];
var SUB_PAID_ = ['Card', 'Verizon perk', 'Included', 'Someone else'];
var SUB_TRIAL_DAYS_ = 3, SUB_INTRO_DAYS_ = 7, SUB_RENEW_DAYS_ = 14, SUB_CARD_DAYS_ = 30, SUB_SOON_DAYS_ = 60;

/** Well-known services: what VERA fills in when you type the name. `gives`: what it also includes. */
var SUB_KNOWN_ = [
  { name: 'Netflix', re: /^netflix$/i, category: 'Streaming', includes: 'Series and films; plan sets ads, screens and 4K', url: 'https://www.netflix.com/account' },
  { name: 'Netflix & HBO Max', re: /netflix.*(hbo|max)/i, category: 'Streaming', includes: 'Netflix and HBO Max', url: '' },
  { name: 'Disney+, Hulu, ESPN+', re: /disney.*(hulu|bundle|espn)|disney bundle/i, category: 'Streaming', includes: 'Disney+, Hulu and ESPN+', url: 'https://www.disneyplus.com/account' },
  { name: 'Disney+', re: /^disney\+?$/i, category: 'Streaming', includes: 'Disney, Pixar, Marvel, Star Wars, National Geographic', url: 'https://www.disneyplus.com/account' },
  { name: 'Hulu', re: /^hulu$/i, category: 'Streaming', includes: 'TV series, next-day network shows, films', url: 'https://secure.hulu.com/account' },
  { name: 'HBO Max', re: /^(hbo )?max$|^hbo max$/i, category: 'Streaming', includes: 'HBO, Warner Bros., DC, Discovery', url: 'https://auth.max.com/account' },
  { name: 'Peacock', re: /peacock/i, category: 'Streaming', includes: 'NBC shows next day, live sports, Bravo', url: 'https://www.peacocktv.com/account' },
  { name: 'Paramount+', re: /paramount/i, category: 'Streaming', includes: 'CBS, Paramount films, live sports', url: 'https://www.paramountplus.com/account/' },
  { name: 'Apple TV+', re: /apple tv/i, category: 'Streaming', includes: 'Apple Originals', url: 'https://tv.apple.com/settings' },
  { name: 'ESPN+', re: /^espn/i, category: 'Streaming', includes: 'Live sports, ESPN originals', url: 'https://plus.espn.com/account' },
  { name: 'Starz', re: /starz/i, category: 'Streaming', includes: 'Starz series and films', url: 'https://www.starz.com/account' },
  { name: 'YouTube Premium', re: /youtube/i, category: 'Streaming', includes: 'Ad-free YouTube, downloads, YouTube Music', url: 'https://www.youtube.com/paid_memberships' },
  { name: 'Spotify', re: /spotify/i, category: 'Streaming', includes: 'Ad-free music, offline downloads', url: 'https://www.spotify.com/account/' },
  { name: 'Apple Music', re: /apple music/i, category: 'Streaming', includes: 'Ad-free music, offline downloads', url: 'https://music.apple.com/account' },
  { name: 'Amazon Prime', re: /prime/i, category: 'Memberships', includes: 'Free shipping, Prime Video, Prime Music', url: 'https://www.amazon.com/mc' },
  { name: 'Walmart+', re: /walmart/i, category: 'Memberships', includes: 'Free delivery, fuel savings, Paramount+ Essential or Peacock Premium', url: 'https://www.walmart.com/plus/account',
    gives: [/paramount/i, /peacock/i], givesText: 'Paramount+ Essential or Peacock Premium' },
  { name: 'DashPass', re: /dashpass|doordash/i, category: 'Memberships', includes: 'Free delivery on eligible orders', url: 'https://www.doordash.com/consumer/membership/' },
  { name: 'Costco', re: /costco/i, category: 'Memberships', includes: 'Warehouse membership', url: 'https://www.costco.com/my-account' },
  { name: 'iCloud+', re: /icloud/i, category: 'Software', includes: 'Cloud storage, Private Relay, Hide My Email', url: 'https://www.icloud.com/settings/' },
  { name: 'Google One', re: /google one/i, category: 'Software', includes: 'Cloud storage across Google', url: 'https://one.google.com/settings' },
  { name: 'Microsoft 365', re: /microsoft|office 365|m365/i, category: 'Software', includes: 'Word, Excel, Outlook, 1 TB OneDrive', url: 'https://account.microsoft.com/services' },
  { name: '1Password', re: /1password/i, category: 'Software', includes: 'Password manager', url: 'https://my.1password.com/billing' },
  { name: 'New York Times', re: /new york times|nyt/i, category: 'News', includes: 'News, plus Games, Cooking, The Athletic on All Access', url: 'https://myaccount.nytimes.com/seg/subscription' },
  { name: 'Wall Street Journal', re: /wall street journal|wsj/i, category: 'News', includes: 'WSJ digital', url: 'https://customercenter.wsj.com/' },
  { name: 'Washington Post', re: /washington post|wapo/i, category: 'News', includes: 'Washington Post digital', url: 'https://subscribe.washingtonpost.com/myaccount/' },
];

// ---- pure ----------------------------------------------------------------------------------

function subText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function subNum_(v) { if (typeof v === 'number') return isFinite(v) ? v : null; var s = subText_(v).replace(/[$,\s]/g, ''); if (!s) return null; var n = parseFloat(s); return isNaN(n) ? null : n; }
function subRound_(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function subYmd_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
  var s = subText_(v); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function subUtc_(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function subDays_(fromIso, toIso) { return Math.round((subUtc_(toIso) - subUtc_(fromIso)) / 86400000); }
/** Pure: iso + n months, the day kept (or the month's last day). */
function subAddMonths_(iso, n) {
  var p = iso.split('-').map(Number), y = p[0], m = p[1] - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(Math.min(p[2], last)).padStart(2, '0');
}

/** Pure: how many months one charge covers. "Monthly" 1, "Yearly" 12, "Every 3 months" 3. */
function subPeriodMonths_(billing) {
  var b = subText_(billing).toLowerCase();
  if (/year|annual/.test(b)) return 12;
  var m = b.match(/every\s+(\d+)\s+month/); if (m) return Math.max(1, +m[1]);
  if (/quarter/.test(b)) return 3;
  return 1;
}
/** Pure: a price per charge → per month. */
function subMonthly_(price, billing) { var p = subNum_(price); return p == null ? 0 : subRound_(p / subPeriodMonths_(billing)); }
/** Pure: a card credit's amount → per month; null for a credit with no monthly worth (standing, every 4 years). */
function subPerkMonthly_(amount, freq) {
  var a = subNum_(amount), f = subText_(freq).toLowerCase();
  if (a == null || a <= 0) return null;
  if (f === 'monthly' || !f) return a;
  if (/quarter/.test(f)) return subRound_(a / 3);
  if (/semi/.test(f)) return subRound_(a / 6);
  if (/annual|year/.test(f) && !/every/.test(f)) return subRound_(a / 12);
  return null;
}
/** Pure: the next charge on or after today, rolled on from a past one. */
function subRollNext_(next, billing, today) {
  if (!next) return '';
  var n = subPeriodMonths_(billing), out = next, guard = 0;
  while (out < today && guard++ < 400) out = subAddMonths_(out, n);
  return out;
}
/** Pure: the service as VERA knows it, or null. */
function subKnown_(name) {
  var n = subText_(name); if (!n) return null;
  for (var i = 0; i < SUB_KNOWN_.length; i++) if (SUB_KNOWN_[i].re.test(n)) return SUB_KNOWN_[i];
  return null;
}
/** Pure: what a subscription costs now, and its state: trial | intro | ending | ended | active. */
function subNow_(s, today) {
  var price = subNum_(s.price) || 0, then = subNum_(s.thenPrice), kind = subText_(s.endKind).toLowerCase(), end = s.endDate;
  if (kind === 'trial' && end) return today < end ? { price: 0, state: 'trial', after: then != null ? then : price } : { price: then != null ? then : price, state: 'active' };
  if (kind === 'intro' && end) return today < end ? { price: price, state: 'intro', after: then != null ? then : price } : { price: then != null ? then : price, state: 'active' };
  if (kind === 'cancel' && end) return today <= end ? { price: price, state: 'ending' } : { price: price, state: 'ended' };
  return { price: price, state: 'active' };
}
/** Pure: is this card the perk's card? Loose: "Platinum" matches "AMEX Platinum". */
function subSameCard_(a, b) {
  a = subText_(a).toLowerCase(); b = subText_(b).toLowerCase();
  return !!a && !!b && (a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1);
}
/** Pure: the card credit that fits a subscription on a card: its own name first ("Walmart+ Credit"), then the card's streaming credit. */
function subPickPerk_(sub, perks) {
  if (subText_(sub.paidThrough) !== 'Card' || !sub.card) return '';
  var onCard = (perks || []).filter(function(p) { return subSameCard_(p.card, sub.card) && subPerkMonthly_(p.amount, p.freq) != null; });
  var word = subText_(sub.service).toLowerCase().replace(/[^a-z0-9+ ]/g, '').split(' ')[0];
  var named = onCard.filter(function(p) { return word && word.length >= 3 && p.perk.toLowerCase().indexOf(word) !== -1; })[0];
  if (named) return named.id;
  if (subText_(sub.category) === 'Streaming') { var st = onCard.filter(function(p) { return /stream|entertainment|digital/i.test(p.perk) || /stream/i.test(p.category); })[0]; if (st) return st.id; }
  return '';
}

/**
 * Pure: the page. subs: rows; perks: Card Perks [{id, card, perk, amount, freq, category, autopay}];
 * cards: [{name, feeMonth}]; dismissed: keys hidden by "dismiss"; quiet: perk ids told to stop.
 * → { rows, totals, meters, needs, coming, others }
 */
function subCompute_(subs, perks, cards, today, dismissed, quiet) {
  dismissed = dismissed || []; quiet = quiet || [];
  var perkById = {}; (perks || []).forEach(function(p) { perkById[p.id] = p; });
  var rows = (subs || []).filter(function(s) { return subText_(s.status) !== 'Archived'; }).map(function(s) {
    var now = subNow_(s, today), r = Object.assign({}, s);
    r.state = now.state; r.priceNow = subRound_(now.price); r.after = now.after;
    r.monthly = subMonthly_(now.price, s.billing);
    r.other = s.paidThrough === 'Someone else';
    r.included = s.paidThrough === 'Included';
    r.phone = s.paidThrough === 'Verizon perk';
    r.counted = !r.other && !r.included && !r.phone && now.state !== 'ended';
    r.covered = 0; r.warn = '';
    var p = perkById[s.perk];
    r.perkName = p ? p.perk : ''; r.perkCard = p ? p.card : '';
    if (r.counted && s.paidThrough === 'Card' && s.perk && !p) r.warn = 'The card credit ' + s.perk + ' isn’t in Card Perks any more';
    else if (r.counted && s.paidThrough === 'Card' && p && !subSameCard_(p.card, s.card)) r.warn = 'Billed to ' + (s.card || 'no card') + '; the ' + p.perk + ' is on ' + p.card;
    r.creditOk = r.counted && s.paidThrough === 'Card' && p && !r.warn && subPerkMonthly_(p.amount, p.freq) != null;
    r.next = r.counted ? subRollNext_(s.nextCharge, s.billing, today) : '';
    return r;
  });
  // Shared credits: cheapest first.
  var byPerk = {};
  rows.filter(function(r) { return r.creditOk; }).forEach(function(r) { (byPerk[r.perk] = byPerk[r.perk] || []).push(r); });
  Object.keys(byPerk).forEach(function(id) {
    var left = subPerkMonthly_(perkById[id].amount, perkById[id].freq);
    byPerk[id].sort(function(a, b) { return a.monthly - b.monthly; }).forEach(function(r) { var c = Math.min(left, r.monthly); r.covered = subRound_(c); left = subRound_(left - c); });
  });
  rows.forEach(function(r) { r.net = subRound_(r.monthly - r.covered); });
  var counted = rows.filter(function(r) { return r.counted; });
  var sum = function(list, f) { return subRound_(list.reduce(function(n, r) { return n + (r[f] || 0); }, 0)); };
  var totals = { list: sum(counted, 'monthly'), covered: sum(counted, 'covered'), count: counted.length,
    others: rows.filter(function(r) { return r.other && r.state !== 'ended'; }).length };
  var phone = rows.filter(function(r) { return r.phone && r.state !== 'ended'; });
  totals.phone = sum(phone, 'monthly'); totals.phoneCount = phone.length;
  totals.pay = subRound_(totals.list - totals.covered); totals.yearly = Math.round(totals.pay * 12);
  totals.creditCount = Object.keys(byPerk).length;

  // Credit meters: every credit a subscription uses, and every streaming credit nothing uses.
  var meterIds = Object.keys(byPerk);
  (perks || []).forEach(function(p) {
    if (meterIds.indexOf(p.id) === -1 && /stream|entertainment|digital/i.test(p.category + ' ' + p.perk) && subPerkMonthly_(p.amount, p.freq) != null) meterIds.push(p.id);
  });
  var meters = meterIds.map(function(id) {
    var p = perkById[id], credit = subPerkMonthly_(p.amount, p.freq), users = byPerk[id] || [];
    var used = sum(users, 'covered');
    return { id: id, perk: p.perk, card: p.card, credit: credit, used: used, left: subRound_(credit - used),
      subs: users.map(function(r) { return { service: r.service, covered: r.covered }; }), quiet: quiet.indexOf(id) !== -1 };
  });

  // Needs you.
  var needs = [], add = function(n) { if (dismissed.indexOf(n.key) === -1) needs.push(n); };
  rows.forEach(function(r) {
    if (r.other) {
      if (r.state === 'ended' && r.tellIfEnds) add({ key: 'ended|' + r.id, sev: 'blue', icon: '🤝', subId: r.id, title: r.service + ' has ended', detail: (r.paidBy || 'Someone else') + ' paid for it; it ended ' + r.endDate + '.' });
      return;
    }
    if (r.state === 'trial') { var d = subDays_(today, r.endDate); if (d <= 7) add({ key: 'trial|' + r.id + '|' + r.endDate, sev: 'amber', icon: '⏳', subId: r.id, title: r.service + ' trial ends ' + (d <= 0 ? 'today' : 'in ' + d + ' day' + (d === 1 ? '' : 's')),
      detail: 'Then ' + subMoney_(r.after) + ' ' + subPer_(r.billing) + (r.card ? ' on ' + r.card : '') + '.', actions: ['keep', 'cancel'] }); }
    if (r.state === 'intro') { var di = subDays_(today, r.endDate); if (di <= 14) add({ key: 'intro|' + r.id + '|' + r.endDate, sev: 'amber', icon: '📈', subId: r.id, title: r.service + ' intro price ends ' + r.endDate,
      detail: subMoney_(r.priceNow) + ' → ' + subMoney_(r.after) + ' ' + subPer_(r.billing) + '.', actions: ['cancel'] }); }
    if (r.counted && r.warn) add({ key: 'card|' + r.id + '|' + r.card, sev: 'red', icon: '⚠', subId: r.id, title: r.service + ': the card credit doesn’t apply', detail: r.warn + '.', actions: ['edit'] });
    if (r.counted && r.next && subPeriodMonths_(r.billing) >= 12) { var dr = subDays_(today, r.next); if (dr <= SUB_RENEW_DAYS_) add({ key: 'renew|' + r.id + '|' + r.next, sev: 'amber', icon: '🔁', subId: r.id, title: r.service + ' renews ' + r.next, detail: subMoney_(r.priceNow) + ' for the year.', actions: ['cancel'] }); }
  });
  // One line for every subscription with no card yet (a bulk import leaves many).
  var noCard = rows.filter(function(r) { return r.counted && r.paidThrough === 'Card' && !r.card; });
  if (noCard.length === 1) add({ key: 'nocard|' + noCard[0].id, sev: 'blue', icon: '💳', subId: noCard[0].id, title: 'Which card pays for ' + noCard[0].service + '?', detail: 'Add the card so VERA can match its card credit.', actions: ['edit'] });
  else if (noCard.length > 1) add({ key: 'nocard|' + noCard.length, sev: 'blue', icon: '💳', title: noCard.length + ' subscriptions have no card yet',
    detail: noCard.map(function(r) { return r.service; }).join(', ') + '. Open each and tap Edit to pick its card, so VERA can match card credits.' });
  meters.forEach(function(m) {
    if (m.subs.length && m.left >= 0.5) add({ key: 'left|' + m.id, sev: 'green', icon: '💡', perkId: m.id, title: subMoney_(m.left) + ' a month of the ' + m.card + ' ' + m.perk + ' goes unused',
      detail: m.subs.map(function(x) { return x.service; }).join(' and ') + ' use ' + subMoney_(m.used) + ' of ' + subMoney_(m.credit) + ', so ' + subMoney_(m.left * 12) + ' a year goes unused.' });
    if (!m.subs.length && !m.quiet) add({ key: 'unused|' + m.id, sev: 'green', icon: '💡', perkId: m.id, title: 'The ' + m.card + ' ' + m.perk + ' (' + subMoney_(m.credit) + ' a month) goes unused',
      detail: 'No subscription here is billed to that card for it, so it’s worth ' + subMoney_(m.credit * 12) + ' a year to you only if you use it.', actions: ['quiet'] });
  });
  // Something that already includes another you pay for (Walmart+ → Paramount+ or Peacock).
  rows.filter(function(r) { return !r.other && r.state !== 'ended'; }).forEach(function(r) {
    var k = subKnown_(r.service); if (!k || !k.gives) return;
    // Already claimed: one of what it gives is here as "Included" (it gives only one).
    if (rows.some(function(o) { return o !== r && o.included && k.gives.some(function(re) { return re.test(o.service); }); })) return;
    var dup = rows.filter(function(o) { return o !== r && o.counted && k.gives.some(function(re) { return re.test(o.service); }); });
    if (dup.length) add({ key: 'overlap|' + r.id, sev: 'blue', icon: '🔁', subId: r.id, title: r.service + ' may already include ' + dup.map(function(o) { return o.service; }).join(' or '),
      detail: r.service + ' comes with ' + k.givesText + '. You pay for ' + dup.map(function(o) { return o.service; }).join(' and ') + ' separately; claiming one through ' + r.service + ' frees that money or credit.' });
  });
  // A card renewing in 30 days that subscriptions lean on.
  (cards || []).forEach(function(c) {
    var due = subFeeDate_(c.feeMonth, today); if (!due) return;
    var dc = subDays_(today, due); if (dc < 0 || dc > SUB_CARD_DAYS_) return;
    var leaning = rows.filter(function(r) { return r.covered > 0 && subSameCard_(r.perkCard, c.name); });
    if (!leaning.length) return;
    add({ key: 'fee|' + c.name + '|' + due, sev: 'amber', icon: '💳', title: c.name + '’s annual fee comes up around ' + due,
      detail: leaning.map(function(r) { return r.service; }).join(', ') + ' rely on its credits (' + subMoney_(sum(leaning, 'covered')) + ' a month). Cancel or downgrade the card and they cost that much more.' });
  });

  // Coming up: charges and end dates in the next 60 days.
  var coming = [];
  rows.forEach(function(r) {
    if (r.other) return;
    if (r.counted && r.next && subDays_(today, r.next) <= SUB_SOON_DAYS_ && r.state !== 'trial') coming.push({ date: r.next, kind: 'charge', service: r.service, amount: r.priceNow, covered: r.covered > 0 });
    if (r.endDate && (r.state === 'trial' || r.state === 'intro' || r.state === 'ending') && subDays_(today, r.endDate) <= SUB_SOON_DAYS_)
      coming.push({ date: r.endDate, kind: r.state, service: r.service, amount: r.state === 'ending' ? r.monthly : r.after });
  });
  coming.sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return { rows: rows, totals: totals, meters: meters, needs: needs, coming: coming };
}
function subMoney_(n) { var v = subRound_(n); return '$' + (Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)); }
function subPer_(billing) { var n = subPeriodMonths_(billing); return n === 1 ? 'a month' : n === 12 ? 'a year' : 'every ' + n + ' months'; }
/** Pure: a card's annual fee month ("3", "Mar", "March") → the next 1st of that month, on or after today's month. */
function subFeeDate_(feeMonth, today) {
  var t = subText_(feeMonth).toLowerCase(); if (!t) return '';
  var names = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var m = /^\d{1,2}$/.test(t) ? +t : names.indexOf(t.slice(0, 3)) + 1;
  if (!(m >= 1 && m <= 12)) return '';
  var y = +today.slice(0, 4), cur = +today.slice(5, 7);
  if (m < cur) y++;
  return y + '-' + String(m).padStart(2, '0') + '-01';
}

/** Pure: the flags to raise (prefix SUB|). Trials 3 days, intros 7, yearly renewals 14, a card's fee 30, a credit billed to the wrong card. */
function subFlags_(c, today) {
  var wanted = {};
  c.rows.forEach(function(r) {
    if (r.other) {
      if (r.state === 'ended' && r.tellIfEnds && subDays_(r.endDate, today) <= 7) wanted[SUB_FLAG_PREFIX_ + 'ended|' + r.id] = { flag: '🤝 ' + r.service + ' has ended', reason: (r.paidBy || 'Someone else') + ' paid for it; it ended ' + r.endDate + '. Home Front › Subscriptions.', urgency: 'Low' };
      return;
    }
    if (r.state === 'trial' && subDays_(today, r.endDate) <= SUB_TRIAL_DAYS_)
      wanted[SUB_FLAG_PREFIX_ + 'trial|' + r.id] = { flag: '⏳ ' + r.service + ' trial ends ' + r.endDate, reason: 'Then ' + subMoney_(r.after) + ' ' + subPer_(r.billing) + (r.card ? ' on ' + r.card : '') + '. Keep it or cancel at ' + (r.manageUrl || 'the provider') + '.', urgency: 'High' };
    if (r.state === 'intro' && subDays_(today, r.endDate) <= SUB_INTRO_DAYS_)
      wanted[SUB_FLAG_PREFIX_ + 'intro|' + r.id] = { flag: '📈 ' + r.service + ' goes from ' + subMoney_(r.priceNow) + ' to ' + subMoney_(r.after) + ' on ' + r.endDate, reason: 'The intro price ends. Keep it, or set it to cancel in Home Front › Subscriptions.', urgency: 'Medium' };
    if (r.counted && r.next && subPeriodMonths_(r.billing) >= 12 && subDays_(today, r.next) <= SUB_RENEW_DAYS_)
      wanted[SUB_FLAG_PREFIX_ + 'renew|' + r.id] = { flag: '🔁 ' + r.service + ' renews ' + r.next + ' for ' + subMoney_(r.priceNow), reason: 'A yearly plan. Cancel before then if you don’t want another year.', urgency: 'Medium' };
    if (r.counted && r.warn)
      wanted[SUB_FLAG_PREFIX_ + 'card|' + r.id] = { flag: '⚠ ' + r.service + ': the card credit doesn’t apply', reason: r.warn + '. Change the card at the provider, or fix it in Home Front › Subscriptions.', urgency: 'Medium' };
  });
  c.needs.filter(function(n) { return n.key.indexOf('fee|') === 0; }).forEach(function(n) {
    wanted[SUB_FLAG_PREFIX_ + n.key.split('|').slice(0, 2).join('|')] = { flag: '💳 ' + n.title, reason: n.detail, urgency: 'Medium' };
  });
  return wanted;
}

/** Pure: the credit periods a charge falls in: does a charge on `charged` count for this period of a perk? */
function subPeriodStart_(freq, today) {
  var f = subText_(freq).toLowerCase(), y = +today.slice(0, 4), m = +today.slice(5, 7);
  var start = /quarter/.test(f) ? m - ((m - 1) % 3) : /semi/.test(f) ? (m <= 6 ? 1 : 7) : /annual|year/.test(f) ? 1 : m;
  return y + '-' + String(start).padStart(2, '0') + '-01';
}
/** Pure: the credits to mark used tonight: each credit that covered a charge in its current period. */
function subPerksToMark_(c, perks, today) {
  var byId = {}; (perks || []).forEach(function(p) { byId[p.id] = p; });
  var out = [];
  c.rows.forEach(function(r) {
    if (!(r.covered > 0) || out.indexOf(r.perk) !== -1) return;
    var p = byId[r.perk]; if (!p) return;
    var n = subPeriodMonths_(r.billing);
    // The charge that fell due most recently: a monthly plan charges every month; others on their date.
    var last = n === 1 ? today : (r.next ? subAddMonths_(r.next, -n) : '');
    if (r.next && r.next <= today) last = r.next;
    if (last && last >= subPeriodStart_(p.freq, today) && last <= today) out.push(r.perk);
  });
  return out;
}

/** Pure: a Bills row's name → the service ("Peacock Subscription" → "Peacock"). */
function subFromBillName_(name) {
  return subText_(subText_(name).replace(/\(.*?\)/g, '').replace(/\bsubscriptions?\b/ig, '').replace(/^[\s\-–:]+|[\s\-–:]+$/g, ''));
}

// ---- sheets ----------------------------------------------------------------------------------

function subToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function subSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), SUB_TAB_, SUB_HEADERS_), SUB_HEADERS_); }
function subRow_(r) {
  return { id: subText_(r[0]), service: subText_(r[1]), category: subText_(r[2]) || 'Other', plan: subText_(r[3]), includes: subText_(r[4]),
    price: subNum_(r[5]), billing: subText_(r[6]) || 'Monthly', nextCharge: subYmd_(r[7]), paidThrough: SUB_PAID_.indexOf(subText_(r[8])) !== -1 ? subText_(r[8]) : 'Card',
    card: subText_(r[9]), perk: subText_(r[10]), bill: subText_(r[11]), paidBy: subText_(r[12]), account: subText_(r[13]), users: subText_(r[14]), login: subText_(r[15]),
    endKind: subText_(r[16]), endDate: subYmd_(r[17]), thenPrice: subNum_(r[18]), manageUrl: subText_(r[19]), notes: subText_(r[20]), status: subText_(r[21]) || 'Active',
    tellIfEnds: /^(yes|true)$/i.test(subText_(r[22])), updated: subText_(r[23]),
    // Put on the Bills calendar (HomeUtilities.js): only a separate card subscription with a Renews on date gets events.
    onCalendar: /^(yes|true)$/i.test(subText_(r[24])) };
}
function subRows_() { return tiRows_(subSheet_(), SUB_HEADERS_.length).filter(function(r) { return subText_(r[0]); }).map(subRow_); }

/** Card Perks, read by header. */
function subPerks_() {
  var sh = getSpreadsheet().getSheetByName(TABS.CARD_PERKS);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), h = v[0].map(function(x) { return subText_(x).toLowerCase(); }), col = function(n) { return h.indexOf(n); };
  var cA = col('autopay');
  return v.slice(1).filter(function(r) { return subText_(r[0]); }).map(function(r) {
    return { id: subText_(r[0]), card: subText_(r[1]), perk: subText_(r[2]), amount: subNum_(r[3]), freq: subText_(r[4]) || 'Monthly', category: subText_(r[5]),
      autopay: cA !== -1 && /^yes$/i.test(subText_(r[cA])) };
  });
}
/** Credit Cards: names, active ones only, with their fee month. */
function subCards_() {
  var sh = getSpreadsheet().getSheetByName(TABS.CREDIT_CARDS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CREDIT_CARD_HEADERS.length).getValues()
    .filter(function(r) { var a = subText_(r[9]).toLowerCase(); return subText_(r[1]) && a !== 'no' && a !== 'false'; })
    .map(function(r) { return { name: subText_(r[1]), feeMonth: subText_(r[14]) }; });
}
/** Bills rows in the Subscriptions category: names and amounts, for linking and the first fill. */
function subBills_() {
  var sh = getSpreadsheet().getSheetByName(TABS.BILLS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, BILL_HEADERS.length).getValues()
    .filter(function(r) { return subText_(r[0]) && /subscri/i.test(subText_(r[4]) + ' ' + subText_(r[0])); })
    .map(function(r) { return { name: subText_(r[0]), amount: subNum_(r[1]), dueDay: subNum_(r[2]), frequency: subText_(r[3]), account: subText_(r[5]) }; });
}
function subState_() {
  var s = veraStateGet_('SUBSCRIPTIONS'), parse = function(k) { try { return JSON.parse(s[k] || '[]') || []; } catch (e) { return []; } };
  return { dismissed: parse('SUB_DISMISSED'), quiet: parse('SUB_QUIET'), seeded: s.SUB_SEEDED === '1' };
}
/** Card Perks ids told "stop reminding me" (checkCardPerksExpiring_ skips them). */
function subQuietPerks_() { try { return subState_().quiet; } catch (e) { return []; } }

/** Once: the Bills rows in the Subscriptions category become subscriptions, linked to their row. */
function subSeed_() {
  var st = subState_(); if (st.seeded) return 0;
  var sh = subSheet_(), have = subRows_(), cards = subCards_(), n = 0, perks = subPerks_();
  subBills_().forEach(function(b) {
    if (have.some(function(s) { return s.bill === b.name; })) return;
    var service = subFromBillName_(b.name), k = subKnown_(service);
    // "(Plat.)" in the name points at a card: the first card with a word starting with it.
    var hint = (b.name.match(/\(([^)]+)\)/) || [])[1] || '', card = '';
    if (hint) { var w = hint.replace(/[^a-z]/ig, '').toLowerCase(); if (w.length >= 3) card = (cards.filter(function(c) { return c.name.toLowerCase().split(/\s+/).some(function(x) { return x.indexOf(w) === 0; }); })[0] || {}).name || ''; }
    var s = { service: k ? k.name : service, category: k ? k.category : 'Other', paidThrough: 'Card', card: card };
    var row = [veraNewId_('SUB'), s.service, s.category, '', k ? k.includes : '', b.amount == null ? '' : b.amount, /year|annual/i.test(b.frequency) ? 'Yearly' : 'Monthly', '', 'Card', card,
      subPickPerk_(s, perks), b.name, '', /^(ahmed|victoria)$/i.test(b.account) ? b.account : '', '', '', '', '', '', k ? k.url : '', 'Added from Bills', 'Active', '', new Date().toISOString()];
    sh.appendRow(row); n++;
  });
  veraStateSet_('SUBSCRIPTIONS', { SUB_SEEDED: '1' });
  return n;
}

// ---- routes ------------------------------------------------------------------------------------

/** GET subscriptions → { ok, today, rows, totals, meters, needs, coming, cards, perks, bills, known, categories, paid }. */
function webGetSubscriptions_() {
  try { subSeed_(); } catch (e) { Logger.log('subSeed_ (non-fatal): ' + e.message); }
  var today = subToday_(), st = subState_(), perks = subPerks_(), cards = subCards_();
  var c = subCompute_(subRows_(), perks, cards, today, st.dismissed, st.quiet);
  var owner = typeof peopleOwnerOnly_ !== 'function' || !peopleOwnerOnly_();
  if (!owner) c.rows.forEach(function(r) { r.login = r.login ? '(only the owner sees this)' : ''; });
  return { ok: true, today: today, rows: c.rows, totals: c.totals, meters: c.meters, needs: c.needs, coming: c.coming,
    cards: cards.map(function(x) { return x.name; }), perks: perks.map(function(p) { return { id: p.id, card: p.card, perk: p.perk, monthly: subPerkMonthly_(p.amount, p.freq) }; }),
    bills: subBills_().map(function(b) { return b.name; }), known: SUB_KNOWN_.map(function(k) { return { name: k.name, category: k.category, includes: k.includes, url: k.url }; }),
    categories: SUB_CATEGORIES_, paid: SUB_PAID_, owner: owner };
}

/** POST sub_save { id?, service, category, plan, includes, price, billing, nextCharge, paidThrough, card, perk?, bill?, addBill?, paidBy, account, users, login, endKind, endDate, thenPrice, manageUrl, notes, tellIfEnds } */
function webSubSave_(body) {
  var b = body || {}, service = subText_(b.service).slice(0, 60);
  if (!service) return { ok: false, error: 'What’s the subscription called?' };
  var paid = SUB_PAID_.indexOf(subText_(b.paidThrough)) !== -1 ? subText_(b.paidThrough) : 'Card';
  var price = subNum_(b.price);
  if (paid !== 'Included' && (price == null || price < 0)) return { ok: false, error: 'What does it cost? Type the price, like 10.99.' };
  if (paid === 'Someone else' && !subText_(b.paidBy)) return { ok: false, error: 'Who pays for it?' };
  var endKind = /^(trial|intro|cancel)$/i.test(subText_(b.endKind)) ? subText_(b.endKind).charAt(0).toUpperCase() + subText_(b.endKind).slice(1).toLowerCase() : '';
  var endDate = subText_(b.endDate), next = subText_(b.nextCharge);
  if (endKind && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return { ok: false, error: 'Pick the date the ' + endKind.toLowerCase() + ' ends.' };
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) return { ok: false, error: 'The next charge isn’t a date.' };
  var url = subText_(b.manageUrl); if (url && !/^https?:\/\//i.test(url)) return { ok: false, error: 'The manage link should start with https://' };
  var texts = [service, b.plan, b.includes, b.card, b.paidBy, b.account, b.users, b.login, b.notes];
  if (texts.some(function(x) { return /^[=+@-]/.test(subText_(x)) && !/^-?\d/.test(subText_(x)); })) return { ok: false, error: 'A field can’t start with =, +, @ or -.' };
  var k = subKnown_(service), category = SUB_CATEGORIES_.indexOf(subText_(b.category)) !== -1 ? subText_(b.category) : (k ? k.category : 'Other');
  var billing = /year|annual/i.test(b.billing) ? 'Yearly' : /every\s+\d+/i.test(b.billing) ? subText_(b.billing) : 'Monthly';
  var card = paid === 'Card' ? subText_(b.card).slice(0, 60) : '';
  var perks = subPerks_(), s = { service: service, category: category, paidThrough: paid, card: card };
  var perk = paid !== 'Card' ? '' : (b.perk === 'none' ? '' : subText_(b.perk) || subPickPerk_(s, perks));
  var bill = paid === 'Card' || paid === 'Verizon perk' ? subText_(b.bill).slice(0, 80) : '';
  var saved = tiLocked_(function() {
    var sh = subSheet_(), id = subText_(b.id) || veraNewId_('SUB'), at = tiRowOf_(sh, SUB_HEADERS_.length, id);
    var old = at === -1 ? null : subRow_(sh.getRange(at, 1, 1, SUB_HEADERS_.length).getValues()[0]);
    // "Also add it to Bills" (paid by card only: a Verizon perk is already in the phone bill).
    if (!bill && b.addBill && paid === 'Card' && price != null) {
      var billName = service + ' Subscription';
      webAddBill_({ parameter: { bill: billName, amount: String(price), dueDay: next ? String(+next.slice(8, 10)) : '', frequency: billing === 'Yearly' ? 'Yearly' : 'Monthly',
        category: 'Subscriptions', account: subText_(b.account), notes: 'From Home Front › Subscriptions', type: 'Expense' } });
      bill = billName;
    }
    var row = [id, service, category, subText_(b.plan).slice(0, 80), subText_(b.includes).slice(0, 300) || (k ? k.includes : ''), price == null ? '' : price, billing, next, paid, card, perk, bill,
      paid === 'Someone else' ? subText_(b.paidBy).slice(0, 60) : '', subText_(b.account).slice(0, 40), subText_(b.users).slice(0, 60),
      b.login === undefined && old ? old.login : subText_(b.login).slice(0, 120), endKind, endKind ? endDate : '', endKind && endKind !== 'Cancel' && subNum_(b.thenPrice) != null ? subNum_(b.thenPrice) : '',
      url || (k ? k.url : ''), subText_(b.notes).slice(0, 300), old && old.status === 'Ended' && endKind !== 'Cancel' ? 'Active' : (old ? old.status : 'Active'),
      paid === 'Someone else' && b.tellIfEnds ? 'Yes' : '', new Date().toISOString(),
      b.onCalendar === undefined ? (old && old.onCalendar ? 'Yes' : '') : (b.onCalendar && paid === 'Card' && !perk ? 'Yes' : '')];
    sh.getRange(at === -1 ? sh.getLastRow() + 1 : at, 1, 1, row.length).setNumberFormat('@').setValues([row.map(function(v) { return v === '' || v == null ? '' : String(v); })]);
    // Its days on the Bills calendar follow (HomeUtilities.js): its own events, or a line in its card's or the phone's event.
    return { ok: true, id: id, perk: perk, bill: bill };
  });
  // The Bills calendar sync runs after the save lock is let go, so other saves don't wait on the calendar.
  if (saved && saved.ok) { var cal = ''; try { if (typeof utSyncSub_ === 'function') cal = utSyncSub_(saved.id); } catch (e) { Logger.log('webSubSave_ calendar: ' + e.message); } saved.calendar = cal; }
  return saved;
}

/** POST sub_end { id, kind: Trial|Intro|Cancel|'' , date, thenPrice } — set or clear an end date. */
function webSubEnd_(body) {
  var b = body || {}, id = subText_(b.id), kind = subText_(b.kind);
  var row = subRows_().filter(function(s) { return s.id === id; })[0];
  if (!row) return { ok: false, error: 'That subscription isn’t there any more.' };
  return webSubSave_(Object.assign({}, row, { endKind: kind, endDate: b.date, thenPrice: b.thenPrice != null ? b.thenPrice : row.thenPrice, perk: row.perk || 'none', addBill: false }));
}

/** POST sub_archive { id, restore? } — hide it (kept in the sheet). */
function webSubArchive_(body) {
  var id = subText_(body && body.id); if (!id) return { ok: false, error: 'id required' };
  return tiLocked_(function() {
    var sh = subSheet_(), at = tiRowOf_(sh, SUB_HEADERS_.length, id);
    if (at === -1) return { ok: false, error: 'That subscription isn’t there any more.' };
    sh.getRange(at, 22).setValue(body.restore ? 'Active' : 'Archived');
    return { ok: true };
  });
}

/** POST sub_dismiss { key, quietPerk? } — hide a "Needs you" item; quietPerk also stops Card Perks' reminders for that credit. */
function webSubDismiss_(body) {
  var key = subText_(body && body.key), st = subState_();
  if (!key) return { ok: false, error: 'key required' };
  var patch = {};
  if (body.undo) { st.dismissed = st.dismissed.filter(function(k) { return k !== key; }); st.quiet = st.quiet.filter(function(k) { return k !== subText_(body.quietPerk); }); patch.SUB_QUIET = JSON.stringify(st.quiet); }
  else if (st.dismissed.indexOf(key) === -1) st.dismissed.push(key);
  if (body.quietPerk && !body.undo && st.quiet.indexOf(subText_(body.quietPerk)) === -1) { st.quiet.push(subText_(body.quietPerk)); patch.SUB_QUIET = JSON.stringify(st.quiet); }
  patch.SUB_DISMISSED = JSON.stringify(st.dismissed.slice(-200));
  veraStateSet_('SUBSCRIPTIONS', patch);
  return { ok: true };
}

// ---- nightly -----------------------------------------------------------------------------------

/** Nightly: roll next charges on, end cancelled ones, mark the card credits they used, raise the flags. */
function checkSubscriptions_() {
  var ss = getSpreadsheet();
  if (!ss.getSheetByName(SUB_TAB_)) return { skipped: 'no subscriptions yet' };
  var today = subToday_(), st = subState_(), perks = subPerks_(), rows = subRows_();
  var c = subCompute_(rows, perks, subCards_(), today, [], st.quiet);
  // Write back rolled next charges and ended status.
  var sh = subSheet_(), changed = 0;
  tiLocked_(function() {
    var grid = tiRows_(sh, SUB_HEADERS_.length);
    c.rows.forEach(function(r) {
      var i = grid.findIndex(function(g) { return subText_(g[0]) === r.id; }); if (i === -1) return;
      if (r.next && r.next !== subYmd_(grid[i][7])) { sh.getRange(i + 2, 8).setNumberFormat('@').setValue(r.next); changed++; }
      if (r.state === 'ended' && subText_(grid[i][21]) === 'Active') { sh.getRange(i + 2, 22).setValue('Ended'); changed++; }
    });
  });
  var marked = 0;
  subPerksToMark_(c, perks, today).forEach(function(id) {
    try { var m = webMarkCardPerkUsed_({ parameter: { id: id } }); if (m && m.marked && !m.alreadyMarked) marked++; }
    catch (e) { Logger.log('checkSubscriptions_: ' + id + ' not marked (non-fatal) — ' + e.message); }
  });
  var flagSheet = ss.getSheetByName(TABS.FLAGS), wanted = subFlags_(c, today);
  if (flagSheet) upsertKeyedFlags_(flagSheet, SUB_FLAG_PREFIX_, 'Subscriptions', wanted, today);
  return { updated: changed, perksMarked: marked, flags: Object.keys(wanted).length };
}

// ---- chat --------------------------------------------------------------------------------------

/** Chat: every subscription as text (optionally one category), with the totals. */
function subChatText_(category) {
  var d = webGetSubscriptions_(), cat = subText_(category).toLowerCase();
  var rows = d.rows.filter(function(r) { return r.state !== 'ended' && (!cat || r.category.toLowerCase().indexOf(cat) === 0 || (cat.indexOf('verizon') !== -1 && r.paidThrough === 'Verizon perk')); });
  if (!rows.length) return 'No subscriptions' + (cat ? ' in ' + category : '') + ' yet (Home Front › Subscriptions).';
  var lines = rows.map(function(r) {
    var how = r.other ? 'paid by ' + (r.paidBy || 'someone else') + ', not counted' : r.included ? 'included' : r.paidThrough === 'Verizon perk' ? 'Verizon perk' : (r.card || 'card not set');
    return '- ' + r.service + (r.plan ? ' (' + r.plan + ')' : '') + ': ' + subMoney_(r.priceNow) + ' ' + subPer_(r.billing) + ' · ' + how +
      (r.covered ? ' · ' + subMoney_(r.covered) + '/mo covered by ' + r.perkName + ', pays ' + subMoney_(r.net) : '') +
      (r.state === 'trial' ? ' · trial ends ' + r.endDate + ', then ' + subMoney_(r.after) : r.state === 'intro' ? ' · intro ends ' + r.endDate + ', then ' + subMoney_(r.after) : r.state === 'ending' ? ' · set to cancel, ends ' + r.endDate : '');
  });
  var t = d.totals, ids = rows.map(function(r) { return r.id; });
  var needs = cat ? d.needs.filter(function(n) { return n.subId && ids.indexOf(n.subId) !== -1; }) : d.needs;
  return lines.join('\n') + '\nTotal: ' + subMoney_(t.list) + '/mo list, ' + subMoney_(t.covered) + ' covered by card credits, you pay ' + subMoney_(t.pay) + '/mo (' + subMoney_(t.yearly) + '/yr)' + (t.phoneCount ? ', plus ' + (t.phone ? subMoney_(t.phone) + '/mo of ' : '') + t.phoneCount + ' Verizon perk' + (t.phoneCount === 1 ? '' : 's') + ' already in the phone bill' : '') + '.' +
    (needs.length ? '\nNeeds attention: ' + needs.map(function(n) { return n.title; }).join('; ') + '.' : '');
}

/** Chat: add one. paidThrough: a card's name, "Verizon", "included", or "someone else: <who>". */
function subChatAdd_(service, price, billing, paidThrough, endKind, endDate, thenPrice) {
  var p = subText_(paidThrough), body = { service: service, price: price, billing: billing || 'Monthly', endKind: endKind, endDate: endDate, thenPrice: thenPrice };
  if (/verizon/i.test(p)) body.paidThrough = 'Verizon perk';
  else if (/^includ/i.test(p)) body.paidThrough = 'Included';
  else if (/^(someone|paid by|by)\b/i.test(p) || /brother|sister|mom|dad|parents/i.test(p)) { body.paidThrough = 'Someone else'; body.paidBy = p.replace(/^(someone else|paid by|by)\s*:?\s*/i, '') || 'someone else'; }
  else { body.paidThrough = 'Card'; var cards = subCards_(); body.card = (cards.filter(function(c) { return subSameCard_(c.name, p); })[0] || {}).name || p; }
  var r = webSubSave_(body);
  if (!r.ok) return 'Couldn’t add ' + service + ': ' + r.error;
  var perk = r.perk ? (subPerks_().filter(function(x) { return x.id === r.perk; })[0] || {}).perk : '';
  return 'Added ' + service + ': ' + subMoney_(price) + ' ' + subPer_(body.billing) + ' · ' + (body.card || body.paidThrough + (body.paidBy ? ' (' + body.paidBy + ')' : '')) + (perk ? ' · covered by ' + perk : '') +
    (endKind ? ' · ' + endKind.toLowerCase() + ' ends ' + endDate : '') + '.';
}

/** Chat: set one to cancel on a date (default: its next charge, the end of the paid period). */
function subChatCancel_(service, date) {
  var name = subText_(service).toLowerCase(), rows = subRows_().filter(function(s) { return s.status !== 'Archived' && s.service.toLowerCase().indexOf(name) !== -1; });
  if (!rows.length) return 'No subscription called ' + service + ' (Home Front › Subscriptions).';
  var s = rows[0], end = /^\d{4}-\d{2}-\d{2}$/.test(subText_(date)) ? subText_(date) : (subRollNext_(s.nextCharge, s.billing, subToday_()) || subToday_());
  var r = webSubEnd_({ id: s.id, kind: 'Cancel', date: end });
  return r.ok ? s.service + ' is set to cancel, ending ' + end + '. Remember to cancel it with the provider too' + (s.manageUrl ? ' (' + s.manageUrl + ')' : '') + '.' : 'Couldn’t: ' + r.error;
}
