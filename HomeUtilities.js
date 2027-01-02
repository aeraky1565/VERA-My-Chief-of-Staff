// ============================================================
// VERA — HomeUtilities.js
// Utilities per home, utility companies in People, and payment days on the Bills calendar.
//
// Home Utilities (a tab): one row per utility a home has: Electric, Internet, Water, Gas, Phone…
//   ID | Home | Type | Company | Tracker Line | Account | Pay Link | Due Day | Pay Day | Autopay |
//   Paid From | Cadence | First Bill | Starts | Ends | Notes | Updated
// Company is a People entry (a household whose Relationship is "Company", with one person of
// Member Type "Company": the phone in Phone, any other numbers and the website as "Label: value"
// lines in Notes). One company can serve several homes, at once or one after another; each home
// keeps its own row (account, days, autopay, dates). A move ends the old row and starts a new one;
// ended rows stay, as history.
// Amounts stay in the tracker: Tracker Line names the line, and saving writes the due day,
// account and autopay through to that Bill Schedule line, so the Bills list and this agree.
// The main residence's Household cheat sheet (HouseholdInfo › Utilities) is written through
// on save: provider, phone and other numbers, account, website.
//
// Payment days: each card (Finances › Cards: Due Day, Pay Day, Autopay) and each utility puts
// its PAYMENT day on the Bills calendar, only that day:
//   autopay on  → an all-day event: "✦ 💳 AMEX Gold payment", "✦ ⚡ Electric · Bright Power Co"
//   autopay off → no event; a Task on the pay date (made in the week before it).
// Events are single all-day events kept six months ahead (nightly tops them up), so a 30th falls
// on Feb 28 and quarterly bills land in their months. VERA State UT_PAY_EVENTS keeps what VERA
// made (item → date → event id), so only VERA's own events are ever changed. A change rebuilds the
// days from today on; past days stay. The calendar-bills reader skips these (utIsOwnTitle_).
// ============================================================

var UT_TAB_ = 'Home Utilities';
var UT_HEADERS_ = ['ID', 'Home', 'Type', 'Company', 'Tracker Line', 'Account', 'Pay Link', 'Due Day', 'Pay Day', 'Autopay',
  'Paid From', 'Cadence', 'First Bill', 'Starts', 'Ends', 'Notes', 'Updated'];
var UT_TYPES_ = ['Electric', 'Internet', 'Water', 'Gas', 'Phone', 'Trash', 'Sewer', 'Other'];
var UT_ICONS_ = { Electric: '⚡', Internet: '🌐', Water: '💧', Gas: '🔥', Phone: '📱', Trash: '🗑', Sewer: '🚰', Other: '🧾' };
var UT_MUST_ = ['Electric', 'Internet'];   // a home without one of these is flagged
var UT_STORE_KEY_ = 'UT_PAY_EVENTS';
var UT_MONTHS_AHEAD_ = 6;
var UT_TASK_DAYS_ = 7;
var UT_TASK_TAG_ = '[pay:';
var UT_MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function utText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function utDay_(v) { var n = Number(utText_(v).replace(/(st|nd|rd|th)$/i, '')); return n >= 1 && n <= 31 && Math.floor(n) === n ? n : 0; }
function utYes_(v) { return v === true || /^(true|yes|y|1|on)$/i.test(utText_(v)); }
function utType_(v) { var t = utText_(v); var hit = UT_TYPES_.filter(function(x) { return x.toLowerCase() === t.toLowerCase(); })[0]; return hit || (t ? 'Other' : ''); }
function utOrd_(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function utNice_(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? UT_MON_[+p[1] - 1] + ' ' + (+p[2]) : String(ymd || ''); }
/** Pure: a date cell or text as yyyy-MM-dd (or yyyy-MM when that's all it is), else ''. */
function utYmd_(v, tz) {
  if (v instanceof Date && !isNaN(v.getTime())) return typeof Utilities !== 'undefined' ? Utilities.formatDate(v, tz || Session.getScriptTimeZone(), 'yyyy-MM-dd') : v.toISOString().slice(0, 10);
  var t = utText_(v), m;
  if ((m = /^(\d{4}-\d{2}-\d{2})/.exec(t))) return m[1];
  if ((m = /^(\d{4}-\d{2})$/.exec(t))) return m[1];
  return '';
}
/** Pure: the last 4 of an account ("…0151"), '' when blank. */
function utLast4_(acct) { var d = utText_(acct).replace(/[^0-9A-Za-z]/g, ''); return d ? '…' + d.slice(-4) : ''; }

// ---- reading --------------------------------------------------------------------------------------

/** Pure: a Home Utilities row → the utility. */
function utRow_(r, tz) {
  return { id: utText_(r[0]), home: utText_(r[1]), type: utType_(r[2]), companyId: utText_(r[3]), trackerLine: utText_(r[4]),
    account: utText_(r[5]), payLink: utText_(r[6]), dueDay: utDay_(r[7]), payDay: utDay_(r[8]), autopay: utYes_(r[9]),
    paidFrom: utText_(r[10]), cadence: utText_(r[11]) || 'Monthly', firstBill: utYmd_(r[12], tz), starts: utYmd_(r[13], tz), ends: utYmd_(r[14], tz),
    notes: utText_(r[15]), updated: utText_(r[16]) };
}

function utSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), UT_TAB_, UT_HEADERS_), UT_HEADERS_); }
function utRead_() {
  var sh = getSpreadsheet().getSheetByName(UT_TAB_);
  if (!sh) return [];
  var tz = ''; try { tz = Session.getScriptTimeZone(); } catch (e) {}
  return tiRows_(sh, UT_HEADERS_.length).map(function(r) { return utRow_(r, tz); }).filter(function(u) { return u.id; });   // a blank Home: not tied to a home (a phone plan)
}

/** Pure: "Label: value" lines → [{label, value}] and the website (a "Website" line). */
function utParseContacts_(notes) {
  var out = { contacts: [], website: '' };
  String(notes || '').split(/\n|\s·\s/).forEach(function(line) {
    var m = /^\s*([^:]{1,40}):\s*(.+?)\s*$/.exec(line);
    if (!m) return;
    if (/^(website|web|site|url)$/i.test(m[1].trim())) out.website = m[2];
    else out.contacts.push({ label: m[1].trim(), value: m[2] });
  });
  return out;
}
/** Pure: the reverse: contacts and website as Notes lines. */
function utContactsText_(contacts, website) {
  return (contacts || []).filter(function(c) { return utText_(c.label) && utText_(c.value); })
    .map(function(c) { return utText_(c.label).replace(/:/g, '') + ': ' + utText_(c.value); })
    .concat(utText_(website) ? ['Website: ' + utText_(website)] : []).join('\n');
}

/** Pure: the address book's companies → [{id (person), householdId, name, phone, contacts, website}]. */
function utCompanies_(book) {
  book = book || {};
  var hh = {};
  (book.households || []).forEach(function(h) { if (/^company$/i.test(utText_(h.relationship))) hh[h.id] = h; });
  var out = [], seen = {};
  (book.people || []).forEach(function(p) {
    var h = hh[p.householdId];
    if (!h || seen[p.householdId]) return;
    if (!/^company$/i.test(utText_(p.memberType)) && (book.people || []).some(function(q) { return q.householdId === p.householdId && /^company$/i.test(utText_(q.memberType)); })) return;
    seen[p.householdId] = true;
    var c = utParseContacts_(p.notes);
    out.push({ id: utText_(p.id), householdId: utText_(p.householdId), name: utText_(p.name) || utText_(h.household), phone: utText_(p.phone), contacts: c.contacts, website: c.website });
  });
  return out.sort(function(a, b) { return a.name.localeCompare(b.name); });
}
function utBook_() { try { return webGetAddressBook_() || {}; } catch (e) { Logger.log('utBook_: ' + e.message); return {}; } }

// ---- the plan: what goes on the calendar ----------------------------------------------------------

/** Pure: is a utility running on a day? */
function utOn_(u, day) { return (!u.starts || u.starts.slice(0, 10) <= day) && (!u.ends || u.ends >= day); }

/** Pure: an event title for a utility. */
function utTitle_(type, company) { var t = utType_(type) || 'Other'; return (UT_ICONS_[t] || '🧾') + ' ' + t + (utText_(company) ? ' · ' + utText_(company) : ''); }
/** Pure: an event title for a card payment. */
function utCardTitle_(name) { return '💳 ' + (utText_(name) || 'Card') + ' payment'; }

/** Pure: is a calendar title one of VERA's payment days (so the calendar-bills reader skips it)? */
function utIsOwnTitle_(title) {
  var t = String(title || '').replace(/^\s+/, '');
  if (t.indexOf('✦') !== 0) return false;
  t = t.slice(1).replace(/^\s+/, '');
  if (/^💳 .+ payment$/.test(t) || /^🔁 /.test(t)) return true;
  return Object.keys(UT_ICONS_).some(function(k) { return t.indexOf(UT_ICONS_[k] + ' ' + k) === 0; });
}

/**
 * Pure: every item that pays on a day: open cards with a due day, and running (or future)
 * utilities with a pay or due day. companies: [{id, name}], homes: [{id, name, nickname}].
 * → [{key, kind, name, title, description, payDay, dueDay, autopay, cadence, firstBill, starts, ends, sig}]
 */
function utItems_(cards, utils, companies, homes, today, subs, perks) {
  var co = {}, hm = {}, live = utSubsLive_(subs);
  (companies || []).forEach(function(c) { co[c.id] = c; });
  (homes || []).forEach(function(h) { hm[h.id] = h; });
  var out = [];
  (cards || []).forEach(function(c) {
    var due = utDay_(c.dueDay);
    if (!utText_(c.id) || !due || !cfOpen_(c)) return;
    var pay = utDay_(c.payDay) || due, auto = utYes_(c.autopay), name = utText_(c.cardName), last4 = utText_(c.last4);
    var desc = ['Card: ' + name + (last4 ? ' ••' + last4 : ''), 'Due: the ' + utOrd_(due) + ' · paid: the ' + utOrd_(pay), auto ? 'Autopay: on' : 'Autopay: off']
      .concat(utCardPerkLines_(name, live, perks))
      .concat(['From Finances › Cards' + (utCardPerkLines_(name, live, perks).length ? ' and Subscriptions' : '') + '. Change them there and this follows.']).join('\n');
    out.push(utSig_({ key: 'card:' + utText_(c.id), kind: 'card', name: name, title: utCardTitle_(name), description: desc, payDay: pay, dueDay: due, autopay: auto,
      cadence: 'Monthly', firstBill: '', starts: '', ends: '' }));
  });
  (utils || []).forEach(function(u) {
    var pay = u.payDay || u.dueDay;
    if (!u.id || !pay || (u.ends && u.ends < today)) return;
    var c = co[u.companyId] || {}, h = hm[u.home] || {}, cname = utText_(c.name);
    var home = !u.home ? '' : utText_(h.nickname) && utText_(h.name).length > 24 ? utText_(h.nickname) : (utText_(h.name) || 'Home');
    var desc = [u.type + (cname ? ' · ' + cname : '') + (home ? ' · ' + home : ' · not tied to a home')]
      .concat(u.account ? ['Account: ' + utLast4_(u.account)] : [])
      .concat([(u.dueDay ? 'Due: the ' + utOrd_(u.dueDay) + ' · ' : '') + 'paid: the ' + utOrd_(pay) + (/^monthly$/i.test(u.cadence) ? '' : ' (' + u.cadence.toLowerCase() + ')')])
      .concat([u.autopay ? 'Autopay: on' + (u.paidFrom ? ' · from ' + u.paidFrom : '') : 'Autopay: off' + (u.paidFrom ? ' · pay from ' + u.paidFrom : '')])
      .concat(u.payLink || c.website ? ['Pay / log in: ' + (u.payLink || c.website)] : [])
      .concat(c.phone ? ['Phone: ' + c.phone] : [])
      .concat(u.type === 'Phone' && /verizon/i.test(cname) ? utVerizonLines_(live) : [])
      .concat(['From Household › Homes. Change it there and this follows.']).join('\n');
    out.push(utSig_({ key: 'util:' + u.id, kind: 'utility', name: u.type + (cname ? ' · ' + cname : ''), title: utTitle_(u.type, cname), description: desc,
      payDay: pay, dueDay: u.dueDay, autopay: u.autopay, cadence: u.cadence, firstBill: u.firstBill || (u.starts || '').slice(0, 7), starts: u.starts, ends: u.ends }));
  });
  // Subscriptions paid separately on a card, ticked for the calendar, with a Renews on date: their own events.
  live.forEach(function(s) {
    if (s.paidThrough !== 'Card' || s.perk || !s.onCalendar || !/^\d{4}-\d{2}-\d{2}$/.test(s.nextCharge || '') || s.price == null) return;
    var months = /year|annual/i.test(s.billing) ? 12 : /every\s+(\d+)/i.test(s.billing) ? +/every\s+(\d+)/i.exec(s.billing)[1] : 1;
    var cad = months === 1 ? 'Monthly' : months === 3 ? 'Quarterly' : months === 6 ? 'Semi-annual' : months === 12 ? 'Annual' : '';
    if (!cad) return;
    var price = utMoney_(s.price), every = months === 1 ? 'the ' + utOrd_(+s.nextCharge.slice(8, 10)) + ' of every month' : months === 12 ? 'every ' + utNice_(s.nextCharge) : 'every ' + months + ' months';
    var desc = ['Subscription · ' + (s.category || 'Other') + (s.plan ? ' · ' + s.plan : ''), price + (months === 12 ? ' a year' : months === 1 ? ' a month' : ' every ' + months + ' months') + (s.card ? ' · on ' + s.card : ''),
      'Renews ' + every].concat(s.manageUrl ? ['Manage: ' + s.manageUrl] : [])
      .concat(['From Subscriptions. Untick “Put on the Bills calendar” or delete it and its upcoming days come off.']).join('\n');
    out.push(utSig_({ key: 'sub:' + s.id, kind: 'subscription', name: s.service, title: '🔁 ' + s.service + ' · ' + price, description: desc,
      payDay: +s.nextCharge.slice(8, 10), dueDay: 0, autopay: true, cadence: cad, firstBill: s.nextCharge.slice(0, 7), starts: s.nextCharge, ends: /^cancel$/i.test(s.endKind || '') ? s.endDate || '' : '' }));
  });
  return out;
}
/** Pure: the subscriptions still running (not archived or ended). */
function utSubsLive_(subs) { return (subs || []).filter(function(s) { return s && s.id && !/^(archived|ended)$/i.test(s.status || ''); }); }
/** Pure: "$20" / "$12.99". */
function utMoney_(n) { var x = Math.round(Number(n) * 100) / 100; return '$' + x.toLocaleString('en-US', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
/** Pure: a card's payment event lines for the subscriptions its credits pay for, grouped by credit, with what's left. */
function utCardPerkLines_(cardName, subs, perks) {
  var mine = (subs || []).filter(function(s) { return s.paidThrough === 'Card' && s.perk && utText_(s.card).toLowerCase() === utText_(cardName).toLowerCase(); });
  if (!mine.length) return [];
  var byPerk = {}, order = [];
  mine.forEach(function(s) { if (!byPerk[s.perk]) { byPerk[s.perk] = []; order.push(s.perk); } byPerk[s.perk].push(s); });
  return ['Subscriptions its credits pay for:'].concat(order.map(function(id) {
    var p = (perks || []).filter(function(x) { return x.id === id; })[0] || {}, list = byPerk[id];
    var names = list.map(function(s) { return s.service + ' ' + utMoney_(s.price || 0); }).join(' + ');
    var total = list.reduce(function(a, s) { return a + (Number(s.price) || 0); }, 0), amt = Number(p.amount) || 0;
    var monthly = /month/i.test(p.freq || 'Monthly'), left = monthly && amt ? amt - total : null;
    return '• ' + names + (p.perk ? ' · ' + p.perk.replace(/\s*\(.*\)\s*$/, '') + (amt ? ' ' + utMoney_(amt) + (monthly ? '/mo' : /annual|year/i.test(p.freq || '') ? '/yr' : '') : '') : '')
      + (left != null && left > 0.004 ? ' (' + utMoney_(left) + ' left)' : '');
  }));
}
/** Pure: the phone event's lines for the Verizon perks. */
function utVerizonLines_(subs) {
  var v = (subs || []).filter(function(s) { return s.paidThrough === 'Verizon perk'; });
  return v.length ? ['Verizon perks on this bill:'].concat(v.map(function(s) { return '• ' + s.service + (s.plan ? ' (' + s.plan.toLowerCase() + ')' : '') + (s.price ? ' ' + utMoney_(s.price) : ''); })) : [];
}
function utSig_(it) { it.sig = [it.title, it.description, it.payDay, it.cadence, it.firstBill, it.starts, it.ends, it.autopay ? 1 : 0].join('|'); return it; }

/** Pure: an item's pay dates from today, `months` months ahead (the 30th lands on Feb 28; quarterly in its months). */
function utPayDates_(it, today, months) {
  var y = +today.slice(0, 4), m = +today.slice(5, 7), out = [];
  var cad = /^monthly$/i.test(it.cadence || 'Monthly') ? 'monthly' : it.cadence;
  for (var i = 0; i <= months; i++) {
    var mm = y + '-' + String(m).padStart(2, '0');
    bsDueDates_({ cadence: cad, starts: it.firstBill || '', dueDay: it.payDay }, mm).forEach(function(d) {
      if (d < today || (it.starts && d < it.starts.slice(0, 10) && it.starts.length === 10) || (it.ends && d > it.ends)) return;
      out.push(d);
    });
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

// ---- flags -----------------------------------------------------------------------------------------

/**
 * Pure: what to warn about: a home (the main residence, or any home with utilities) with no
 * electric or internet from the day it's lived in, and two providers of one type in one home at
 * once. The same company in two homes is normal. → [{home, type, kind: 'gap'|'overlap', text, day}]
 */
function utFlags_(homes, utils, today) {
  var out = [];
  (homes || []).forEach(function(h) {
    if (!h || h.kind === 'past' || (h.until && h.until < today)) return;
    var mine = (utils || []).filter(function(u) { return u.home === h.id; });
    if (!mine.length && h.kind !== 'main') return;
    var name = utText_(h.name) || 'This home', from = h.since && h.since > today ? h.since : today;
    UT_MUST_.forEach(function(t) {
      var ofType = mine.filter(function(u) { return u.type === t; });
      if (!ofType.some(function(u) { return utOn_(u, from); })) {
        var next = ofType.filter(function(u) { return u.starts && u.starts > from; }).map(function(u) { return u.starts; }).sort()[0];
        out.push({ home: h.id, type: t, kind: 'gap', day: from, text: name + ' has no ' + t.toLowerCase() + (from > today ? ' from ' + utNice_(from) : '') + (next ? ' until ' + utNice_(next) : '') + '.' });
      }
    });
    UT_TYPES_.forEach(function(t) {
      var ofType = mine.filter(function(u) { return u.type === t && (!u.ends || u.ends >= today); });
      for (var i = 0; i < ofType.length; i++) for (var j = i + 1; j < ofType.length; j++) {
        var a = ofType[i], b = ofType[j], s = [a.starts || '', b.starts || ''].sort()[1], e = [a.ends || '9999', b.ends || '9999'].sort()[0];
        if (!s || s <= e) { out.push({ home: h.id, type: t, kind: 'overlap', day: s || today, text: 'Two ' + t.toLowerCase() + ' providers at ' + name + (s && s > today ? ' from ' + utNice_(s) : ' at once') + '.' }); return; }
      }
    });
  });
  return out;
}

// ---- the homes route ------------------------------------------------------------------------------

/** Adds utilities (per home), companies and flags to the homes route's result. Never throws. */
function utForHomes_(res) {
  try {
    var utils = utRead_(), companies = utCompanies_(utBook_()), co = {};
    companies.forEach(function(c) { co[c.id] = c; });
    var store = utStore_(), today = res.today || hmToday_();
    (res.homes || []).forEach(function(h) {
      h.utilities = utils.filter(function(u) { return u.home === h.id; }).map(function(u) {
        var rec = store['util:' + u.id], next = rec ? Object.keys(rec.ev || {}).filter(function(d) { return d >= today; }).sort()[0] || '' : '';
        return Object.assign({}, u, { company: co[u.companyId] || null, ended: !!(u.ends && u.ends < today), nextPay: next });
      }).sort(function(a, b) { return (a.ended ? 1 : 0) - (b.ended ? 1 : 0) || UT_TYPES_.indexOf(a.type) - UT_TYPES_.indexOf(b.type); });
    });
    res.companies = companies.map(function(c) {
      return Object.assign({}, c, { usedBy: utils.filter(function(u) { return u.companyId === c.id; }).map(function(u) {
        var h = (res.homes || []).filter(function(x) { return x.id === u.home; })[0] || {};
        return { id: u.id, home: u.home, homeName: u.home ? h.name || '' : 'Not tied to a home', type: u.type, account: utLast4_(u.account), starts: u.starts, ends: u.ends, ended: !!(u.ends && u.ends < today) };
      }) });
    });
    // Not tied to a home (a phone plan): listed on its own, never flagged, never on a cheat sheet.
    res.otherUtilities = utils.filter(function(u) { return !u.home; }).map(function(u) {
      var rec = store['util:' + u.id], next = rec ? Object.keys(rec.ev || {}).filter(function(d) { return d >= today; }).sort()[0] || '' : '';
      return Object.assign({}, u, { company: co[u.companyId] || null, ended: !!(u.ends && u.ends < today), nextPay: next });
    });
    res.utilityFlags = utFlags_(res.homes, utils, today);
    res.utilityTypes = UT_TYPES_;
  } catch (e) { Logger.log('utForHomes_: ' + e.message); }
  return res;
}

// ---- saving ----------------------------------------------------------------------------------------

/** Pure: a utility form → the row's values, or {error}. */
function utFromBody_(b, id, now) {
  b = b || {};
  var type = utType_(b.type), home = utText_(b.home);
  if (!home && !b.noHome) return { error: 'Pick the home this utility is for, or Not tied to a home.' };
  if (!type) return { error: 'Pick a type (Electric, Internet…).' };
  var due = utDay_(b.dueDay), pay = utDay_(b.payDay);
  if (utText_(b.dueDay) && !due) return { error: 'The due day is a day of the month, 1 to 31.' };
  if (utText_(b.payDay) && !pay) return { error: 'The payment day is a day of the month, 1 to 31.' };
  var starts = utYmd_(b.starts), ends = utYmd_(b.ends);
  if (starts && ends && ends < starts) return { error: 'It ends before it starts.' };
  var cad = utText_(b.cadence) || 'Monthly';
  if (!/^(monthly|quarterly|semi-annual|semiannual|annual)$/i.test(cad)) cad = 'Monthly';
  return { row: [id, home, type, utText_(b.companyId), utText_(b.trackerLine), utText_(b.account), utText_(b.payLink), due || '', pay || '',
    utYes_(b.autopay) ? 'Yes' : 'No', utText_(b.paidFrom), cad, utYmd_(b.firstBill), starts, ends, utText_(b.notes), now] };
}

/** Saves a company to People (a Company household with one Company person). → person id. */
function utSaveCompany_(c, companies) {
  var name = utText_(c && c.name);
  if (!name) return '';
  var have = (companies || []).filter(function(x) { return (c.id && x.id === c.id) || x.name.toLowerCase() === name.toLowerCase(); })[0];
  var notes = utContactsText_(c.contacts, c.website);
  if (have) {
    var same = have.name === name && have.phone === utText_(c.phone) && utContactsText_(have.contacts, have.website) === notes;
    if (!same) {
      webSaveContact_({ id: have.id, householdId: have.householdId, name: name, phone: utText_(c.phone), memberType: 'Company', notes: notes });
      if (have.name !== name) webSaveHousehold_({ id: have.householdId, household: name, relationship: 'Company' });
    }
    return have.id;
  }
  var hh = webSaveHousehold_({ household: name, relationship: 'Company' });
  return webSaveContact_({ householdId: hh.id, name: name, phone: utText_(c.phone), memberType: 'Company', notes: notes }).id;
}

/** Writes a utility's due day, account and autopay through to its Bill Schedule line (made when missing). */
function utWriteSchedule_(u) {
  if (!u.trackerLine || typeof bsSheet_ !== 'function') return '';
  var sh = bsSheet_(), rows = tiRows_(sh, BS_HEADERS_.length), at = -1;
  for (var i = 0; i < rows.length; i++) if (utText_(rows[i][0]).toLowerCase() === u.trackerLine.toLowerCase()) { at = i; break; }
  var cad = /^monthly$/i.test(u.cadence) ? '' : u.cadence;
  if (at === -1) {
    sh.appendRow([u.trackerLine, u.dueDay || '', u.paidFrom, u.autopay ? true : false, '', 'bill', '', '', cad, u.firstBill || '']);
    return 'added';
  }
  var r = rows[at], row = at + 2, changed = false;
  var put = function(col, v) { if (String(r[col - 1]) !== String(v)) { sh.getRange(row, col).setValue(v); changed = true; } };
  if (u.dueDay) put(2, u.dueDay);
  if (u.paidFrom) put(3, u.paidFrom);
  put(4, !!u.autopay);
  if (cad) { put(9, cad); if (u.firstBill) { var c10 = sh.getRange(row, 10); if (c10.setNumberFormat) c10.setNumberFormat('@'); put(10, u.firstBill); } }
  return changed ? 'updated' : '';
}

/** Pure: the cheat sheet lines a utility gives (HouseholdInfo › Utilities › <type>). */
function utCheatLines_(u, c) {
  c = c || {};
  var out = [];
  if (c.name) out.push({ label: 'Provider', alt: /^(provider|company|.* co)$/i, value: c.name });
  if (c.phone) out.push({ label: 'Phone', value: c.phone });
  (c.contacts || []).forEach(function(x) { out.push({ label: x.label, value: x.value }); });
  if (u.account) out.push({ label: 'Account Number', alt: /^account( number| #|)$/i, value: u.account });
  if (c.website) out.push({ label: 'Website', value: c.website });
  return out;
}

/** Upserts a main-residence utility's lines into the Household cheat sheet (never deletes a line). → count changed. */
function utWriteCheat_(u, c) {
  var sh = getSpreadsheet().getSheetByName(TABS.HOUSEHOLD_INFO);
  if (!sh) return 0;
  var lines = utCheatLines_(u, c), n = 0, today = hmToday_();
  var last = sh.getLastRow(), rows = last >= 2 ? sh.getRange(2, 1, last - 1, 6).getValues() : [];
  lines.forEach(function(l) {
    var at = -1;
    for (var i = 0; i < rows.length; i++) {
      if (utText_(rows[i][0]) !== 'Utilities' || utText_(rows[i][1]).toLowerCase() !== u.type.toLowerCase()) continue;
      var lab = utText_(rows[i][2]);
      if (lab.toLowerCase() === l.label.toLowerCase() || (l.alt && l.alt.test(lab))) { at = i; break; }
    }
    if (at === -1) { sh.appendRow(['Utilities', u.type, l.label, l.value, '', today]); rows.push(['Utilities', u.type, l.label, l.value, '', today]); n++; return; }
    if (utText_(rows[at][3]) === l.value) return;
    sh.getRange(at + 2, 4).setValue(l.value); sh.getRange(at + 2, 6).setValue(today); rows[at][3] = l.value; n++;
  });
  return n;
}

/**
 * POST home_utility_save {id?, home, type, companyId?, company: {name, phone, contacts, website}?, trackerLine,
 * account, payLink, dueDay, payDay, autopay, paidFrom, cadence, firstBill, starts, ends, notes, endOther: {id, date}?}
 * → {ok, id, message}. The message says everything that changed (#293).
 */
function webHomeUtilitySave_(body) {
  var b = body || {}, now = new Date().toISOString(), said = [];
  var noHome = !!b.noHome || !utText_(b.home), homes = hmHomes_(), home = noHome ? null : homes.filter(function(h) { return h.id === utText_(b.home); })[0];
  if (!noHome && !home) return { ok: false, error: 'That home isn’t in Household › Homes any more.' };
  var companies = utCompanies_(utBook_());
  var companyId = utText_(b.companyId);
  if (b.company && utText_(b.company.name)) {
    var had = companies.some(function(c) { return c.name.toLowerCase() === utText_(b.company.name).toLowerCase() || c.id === utText_(b.company.id || companyId); });
    companyId = utSaveCompany_(Object.assign({ id: companyId }, b.company), companies);
    said.push((had ? 'Updated ' : 'Added ') + utText_(b.company.name) + ' in People.');
    companies = utCompanies_(utBook_());
  }
  var sh = utSheet_(), id = utText_(b.id) || 'UT-' + Date.now() + (typeof veraIdTail_ === 'function' ? veraIdTail_('-') : '');
  var made = utFromBody_(Object.assign({}, b, { companyId: companyId, noHome: noHome, home: noHome ? '' : b.home }), id, now);
  if (made.error) return { ok: false, error: made.error };
  var rowAt = utText_(b.id) ? tiRowOf_(sh, UT_HEADERS_.length, id) : -1;
  if (utText_(b.id) && rowAt === -1) return { ok: false, error: 'That utility is gone; reload.' };
  if (rowAt === -1) sh.appendRow(made.row); else sh.getRange(rowAt, 1, 1, UT_HEADERS_.length).setValues([made.row]);
  var u = utRow_(made.row), co = companies.filter(function(c) { return c.id === u.companyId; })[0] || null;
  said.unshift((rowAt === -1 ? 'Added ' : 'Saved ') + u.type + (co ? ' · ' + co.name : '') + (home ? ' at ' + home.name : ' (not tied to a home)') + '.');
  // A move: end the same type at another home the day before this one starts.
  if (b.endOther && utText_(b.endOther.id)) {
    var r2 = tiRowOf_(sh, UT_HEADERS_.length, utText_(b.endOther.id)), day = utYmd_(b.endOther.date);
    if (r2 !== -1 && day) { sh.getRange(r2, 15).setValue(day); sh.getRange(r2, 17).setValue(now); said.push('Ended the old one on ' + utNice_(day) + '.'); try { said.push(utSyncFor_('util:' + utText_(b.endOther.id))); } catch (e) {} }
  }
  try { var w = utWriteSchedule_(u); if (w) said.push('Bill Schedule “' + u.trackerLine + '” ' + w + '.'); } catch (e) { Logger.log('utWriteSchedule_: ' + e.message); }
  try { if (home && home.kind === 'main' && utOn_(u, hmToday_())) { var n = utWriteCheat_(u, co); if (n) said.push('Cheat sheet: ' + n + ' line' + (n === 1 ? '' : 's') + ' updated.'); } } catch (e) { Logger.log('utWriteCheat_: ' + e.message); }
  try { said.push(utSyncFor_('util:' + id)); } catch (e) { said.push('Payment days not updated: ' + e.message); }
  return { ok: true, id: id, companyId: companyId, message: said.filter(Boolean).join(' ') };
}

/** POST home_utility_delete {id} → {ok, message}. Its future payment days come off the calendar; past ones stay. */
function webHomeUtilityDelete_(body) {
  var id = utText_((body || {}).id), sh = utSheet_(), at = tiRowOf_(sh, UT_HEADERS_.length, id);
  if (at === -1) return { ok: false, error: 'That utility is gone; reload.' };
  var u = utRow_(sh.getRange(at, 1, 1, UT_HEADERS_.length).getValues()[0]);
  sh.deleteRow(at);
  var w = ''; try { w = utSyncFor_('util:' + id); } catch (e) {}
  return { ok: true, message: ('Deleted ' + u.type + '. ' + (w || '')).trim() };
}

/** POST company_save {id?, name, phone, contacts, website} → {ok, id, message}. */
function webCompanySave_(body) {
  var b = body || {};
  if (!utText_(b.name)) return { ok: false, error: 'A company needs a name.' };
  var companies = utCompanies_(utBook_()), had = companies.some(function(c) { return c.id === utText_(b.id) || c.name.toLowerCase() === utText_(b.name).toLowerCase(); });
  var id = utSaveCompany_(b, companies);
  // Its numbers on the main residence's cheat sheet follow.
  var n = 0;
  try {
    var main = (hmHomes_() || []).filter(function(h) { return h.kind === 'main'; })[0], co = utCompanies_(utBook_()).filter(function(c) { return c.id === id; })[0];
    if (main && co) utRead_().filter(function(u) { return u.home === main.id && u.companyId === id && utOn_(u, hmToday_()); }).forEach(function(u) { n += utWriteCheat_(u, co); });
  } catch (e) { Logger.log('webCompanySave_ cheat: ' + e.message); }
  return { ok: true, id: id, message: (had ? 'Saved ' : 'Added ') + utText_(b.name) + ' in People.' + (n ? ' Cheat sheet: ' + n + ' line' + (n === 1 ? '' : 's') + ' updated.' : '') };
}

// ---- the calendar ----------------------------------------------------------------------------------

function utStore_() { try { return JSON.parse(veraStoreGet_(UT_STORE_KEY_) || '{}') || {}; } catch (e) { return {}; } }

/** Removes one event VERA made (never anything else). */
function utDrop_(cal, id) { if (!id) return; try { var e = cal.getEventById(id); if (e) e.deleteEvent(); } catch (err) { Logger.log('utDrop_: ' + err.message); } }

/** Keeps one Task per unpaid date for an item not on autopay (made in the week before it). → 'made' | 'kept' | '' */
/** The Tasks tab's Notes column, read once per sync (utTask_ checks it for each bill not on autopay). */
function utTaskNotes_() {
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS), last = sheet ? sheet.getLastRow() : 0;
  return { sheet: sheet, notes: last >= 2 ? sheet.getRange(2, 7, last - 1, 1).getValues().map(function(r) { return String(r[0] || ''); }) : [] };
}

function utTask_(it, date, today, seen) {
  seen = seen || utTaskNotes_();
  var sheet = seen.sheet;
  if (!sheet || !date) return '';
  var tag = UT_TASK_TAG_ + it.key + '|' + date + ']';
  if (seen.notes.some(function(n) { return n.indexOf(tag) !== -1; })) return 'kept';
  seen.notes.push(tag);
  return veraLocked_(function() {
    var tid = taskNextId_(sheet, today.replace(/-/g, ''));
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[tid, 'Pay ' + it.name + (it.kind === 'card' ? ' card' : ''), today, date, 'Open', '',
      tag + ' Not on autopay: a Task instead of a calendar event. ' + (it.kind === 'card' ? 'Finances › Cards' : 'Household › Homes') + ' turns autopay on.', '', '']]);
    return 'made';
  });
}

/**
 * Brings payment days in line: every item (or only `onlyKey`). Never throws.
 * → {ok, results: [{key, name, did: added|updated|kept|removed|task|skipped, why?, day, next, calendar}]}
 */
function utSync_(onlyKey) {
  try {
    var today = hmToday_(), utils = utRead_(), companies = utCompanies_(utBook_()), homes = hmHomes_();
    // A kind whose read failed keeps its payment days: a failed read is not "everything deleted".
    var subs = [], perks = [], cards = cfCards_(), failed = { card: !cards };
    try { subs = typeof subRows_ === 'function' ? subRows_() : []; perks = typeof subPerks_ === 'function' ? subPerks_() : []; } catch (e) { failed.sub = true; Logger.log('utSync_ subscriptions: ' + e.message); }
    var items = utItems_(cards || [], utils, companies, homes, today, subs, perks);
    var store = utStore_(), before = JSON.stringify(store), results = [], wanted = {}, taskSeen = null;
    var got = hrBillsCal_(), cal = got.cal, calName = cal ? cal.getName() : 'Bills';   // HomeRent.js
    // The color is part of what an event was made from: a new color (Settings › Event colors) rebuilds the days.
    var color = ''; try { color = typeof veraEventColor_ === 'function' ? veraEventColor_('bill_pay') : ''; } catch (e) {}
    items.forEach(function(it) { it.sig += '|c' + color; });
    items.forEach(function(it) {
      wanted[it.key] = true;
      if (onlyKey && it.key !== onlyKey) return;
      var base = { key: it.key, name: it.name, day: it.payDay, calendar: calName, autopay: it.autopay };
      if (!cal) { results.push(Object.assign(base, { did: 'skipped', why: got.why })); return; }
      // One item's calendar error doesn't lose what was already made: each event id goes into the store as
      // it's made, the store is saved at the end whatever happens, and the next item carries on.
      try {
      var rec = store[it.key] || { sig: '', ev: {} }, fresh = !store[it.key], changed = rec.sig !== it.sig;
      store[it.key] = rec;
      var dates = utPayDates_(it, today, UT_MONTHS_AHEAD_), want = it.autopay ? dates : [], wantSet = {};
      want.forEach(function(d) { wantSet[d] = true; });
      var touched = false;
      Object.keys(rec.ev).forEach(function(d) {
        if (d < today) return;   // past days stay
        if (changed || !wantSet[d]) { utDrop_(cal, rec.ev[d]); delete rec.ev[d]; touched = true; }
      });
      want.forEach(function(d) {
        if (rec.ev[d]) return;
        var made = veraCreateEvent_('bill_pay', { cal: cal, title: it.title, day: new Date(d + 'T12:00:00'), description: it.description });
        rec.ev[d] = made.id; touched = true;
      });
      // Forget days long past (the events stay on the calendar).
      Object.keys(rec.ev).forEach(function(d) { if (d < ptsAdd_(today, -62)) delete rec.ev[d]; });
      rec.sig = it.sig; rec.name = it.name;
      store[it.key] = rec;
      var next = dates[0] || '';
      if (!it.autopay) {
        var soon = dates.filter(function(d) { return d <= ptsAdd_(today, UT_TASK_DAYS_); })[0];
        if (soon && !taskSeen) taskSeen = utTaskNotes_();
        var t = soon ? utTask_(it, soon, today, taskSeen) : '';
        results.push(Object.assign(base, { did: 'task', next: next, made: t === 'made' }));
        return;
      }
      results.push(Object.assign(base, { did: fresh ? 'added' : touched ? 'updated' : 'kept', next: next }));
      } catch (itemErr) {
        Logger.log('utSync_ ' + it.key + ': ' + itemErr.message);
        results.push(Object.assign(base, { did: 'skipped', why: 'the calendar stopped partway (' + itemErr.message + '); what was made is kept and the rest is tried next time' }));
      }
    });
    Object.keys(store).forEach(function(key) {
      if (wanted[key] || (onlyKey && key !== onlyKey) || !cal || failed[key.split(':')[0]]) return;
      Object.keys(store[key].ev || {}).forEach(function(d) { if (d >= today) utDrop_(cal, store[key].ev[d]); });
      results.push({ key: key, name: store[key].name || '', did: 'removed', calendar: calName });
      delete store[key];
    });
    if (JSON.stringify(store) !== before) veraStoreSet_(UT_STORE_KEY_, JSON.stringify(store));
    Logger.log('utSync_: ' + results.filter(function(r) { return r.did !== 'kept'; }).map(function(r) { return r.key + ' ' + r.did + (r.why ? ' (' + r.why + ')' : ''); }).join('; '));
    return { ok: true, results: results };
  } catch (err) {
    Logger.log('utSync_: ' + err.message);
    return { ok: false, error: err.message, results: [] };
  }
}

/** Pure: yyyy-MM-dd plus n days. */
// utAddDays_ → ptsAdd_ (PTOStrategy.js), the one shared date helper.

/** Pure: one result as words ('' when nothing changed). */
function utWords_(r) {
  if (!r || r.did === 'kept') return '';
  if (r.did === 'added' || r.did === 'updated') return 'Payment ' + (r.did === 'added' ? 'on ' : 'moved on ') + r.calendar + ' on the ' + utOrd_(r.day) + (r.next ? ' (next: ' + utNice_(r.next) + ')' : '') + '.';
  if (r.did === 'task') return 'Not on autopay, so no calendar event: a Task reminds you' + (r.next ? ' (next: ' + utNice_(r.next) + ')' : '') + '.';
  if (r.did === 'removed') return 'Its payment days came off ' + r.calendar + '.';
  if (r.did === 'skipped' && r.why) return 'Payment days aren’t on the calendar: ' + r.why + '.';
  return '';
}

/** Syncs one item, then says what happened ('' when nothing changed). */
function utSyncFor_(key) {
  var r = utSync_(key);
  if (!r.ok) return 'Payment days not updated: ' + r.error;
  return r.results.filter(function(x) { return x.key === key; }).map(utWords_).filter(Boolean).join(' ');
}

/**
 * After a subscription is saved: its own days, and the card or phone event it's listed in. → words ('' when nothing changed).
 * A perk one changes its card's text; a Verizon perk the phone's; so those are synced too.
 */
function utSyncSub_(id) {
  var r = utSync_();
  if (!r.ok) return 'Bills calendar not updated: ' + r.error;
  var own = r.results.filter(function(x) { return x.key === 'sub:' + id; })[0];
  if (own && own.did !== 'kept') return utWords_(own).replace(/^Payment/, 'Renewal');
  var moved = r.results.filter(function(x) { return x.did === 'updated' && x.key !== 'sub:' + id; }).map(function(x) { return x.name; });
  return moved.length ? 'Updated on the Bills calendar: ' + moved.join(', ') + '.' : '';
}

/** Nightly step (from hmCheckHomes_): tops the six months up, catches card and utility edits made by hand. */
function utNightly_() { return utSync_(); }

/** Run by hand from the Apps Script editor to put everything on the calendar now. */
function runUtilityPayments() { var r = utSync_(); Logger.log(JSON.stringify(r.results.map(function(x) { return x.name + ': ' + x.did; }))); return r; }
