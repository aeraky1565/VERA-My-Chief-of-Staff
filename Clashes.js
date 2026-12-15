// ============================================================
// Clashes.js — dates that need you, falling during a trip you're on (#269, step 1)
// ============================================================
//
// Nightly, every dated thing VERA already reads in the next 30 days is lined up against your
// trips. A date that needs you while you're away is a clash, raised as a flag (Key CLASH-…):
//   💊 a refill due · 💳 a bill due (never one on autopay) · 🚗 a vehicle registration,
//   inspection or insurance expiring · 📄 a contract's decide-by date · ✉️ a card run's post-by.
//
// Each clash is ONE flag with both sides, the 🙋 You part (what only you can do, outside VERA) and
// a Task VERA can make: due the day before you leave. Flags handles the rest as it is: Resolve,
// Snooze, ＋ Task, "Don't raise this again" (= not a problem for that pair). The morning email
// puts it in "⚡ Clashes & decisions" (MorningEmail.js). A clash that goes away (the refill
// moved, the bill paid, the trip changed) closes itself on the next run.
//
// Not a clash: a Victoria-only trip, one from the family calendar, a date before the trip.
// WILLA's tight months and TESS job deadlines are Ahead decisions (Ahead.js). HOA deadlines are
// left out: renting, the landlord deals with the HOA.

var CL_FLAG_PREFIX_ = 'CLASH-';
var CL_AHEAD_DAYS_ = 30;
var CL_KINDS_ = {
  refill:   { icon: '💊', area: 'Refills' },
  bill:     { icon: '💳', area: 'Bills' },
  vehicle:  { icon: '🚗', area: 'Vehicles' },
  contract: { icon: '📄', area: 'Contracts' },
  card:     { icon: '✉️', area: 'People' },
};

/** Pure: 'yyyy-MM-dd' + n days. */
function clAddDays_(iso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
/** Pure: whole days from a to b. */
function clDays_(a, b) {
  var p = function(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
  var x = p(a), y = p(b);
  return x === null || y === null ? null : Math.round((y - x) / 86400000);
}
/** Pure: "Dec 24" and "Thu Dec 24". */
function clShort_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) : '';
}
function clNice_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ' ' + clShort_(iso);
}
/** Pure: a trip's name as people say it ("Vacation: Island Cruise" → "Island Cruise"). */
function clTripName_(label) { return String(label || 'your trip').replace(/^(vacation|trip|holiday|travel)\s*[:\-]\s*/i, '').trim(); }
/** Pure: a piece of a flag key. */
function clKeyPart_(s) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40); }

/** Pure: what one dated item says, and what fixes it. */
function clWords_(kind, it) {
  if (kind === 'refill') return { what: it.name + ' refill due ' + clNice_(it.date), task: 'Refill ' + it.name + ' before the trip',
    you: 'Request the refill' + (it.pharmacy ? ' at ' + it.pharmacy : '') };
  if (kind === 'bill') return { what: it.name + ' bill' + (it.amount ? ' (' + it.amount + ')' : '') + ' due ' + clNice_(it.date), task: 'Pay the ' + it.name + ' bill before the trip',
    you: 'Pay it online before you go, or set up autopay' };
  if (kind === 'vehicle') return { what: it.name + ' ' + String(it.label || '').toLowerCase() + ' expires ' + clNice_(it.date), task: 'Renew the ' + it.name + ' ' + String(it.label || '').toLowerCase(),
    you: 'Renew it online or in person' };
  if (kind === 'contract') return { what: it.name + ': decide by ' + clNice_(it.date), task: 'Decide on ' + it.name + ' and send notice if needed',
    you: 'Send the notice, if you’re not renewing' };
  return { what: it.name + ' cards: post by ' + clNice_(it.date), task: 'Post the ' + it.name + ' cards', you: 'Post them' };
}

/**
 * Pure: every clash in the next 30 days. src: {refill:[], bill:[], vehicle:[], contract:[], card:[]},
 * each item {id, name, date, …}; trips: [{id, label, start, end}] — only trips you're on.
 * → [{key, kind, date, fixBy, urgency, flag, reason, due, a:{icon,text,area}, b:{icon,text,area}, you, task:{title, due}}]
 */
function clCollect_(src, trips, todayIso) {
  var out = [], horizon = clAddDays_(todayIso, CL_AHEAD_DAYS_);
  Object.keys(CL_KINDS_).forEach(function(kind) {
    ((src || {})[kind] || []).forEach(function(it) {
      var d = String((it && it.date) || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < todayIso || d > horizon) return;
      (trips || []).forEach(function(t) {
        if (!t || !t.start || !t.end || d < t.start || d > t.end) return;
        var w = clWords_(kind, it), k = CL_KINDS_[kind];
        var fixBy = clAddDays_(t.start, -1) < todayIso ? todayIso : clAddDays_(t.start, -1);
        var span = clShort_(t.start) + ' – ' + clShort_(t.end), name = clTripName_(t.label);
        var left = clDays_(todayIso, fixBy);
        out.push({
          key: CL_FLAG_PREFIX_ + kind + '-' + clKeyPart_(it.id || it.name) + '-' + clKeyPart_(t.id || t.label),
          kind: kind, date: d, fixBy: fixBy, due: fixBy, urgency: left < 3 ? 'High' : 'Medium',
          flag: k.icon + ' ' + w.what + ', during ' + name + ' (' + span + ')',
          reason: '🙋 You: ' + w.you + '. Fix it by ' + clNice_(fixBy) + (fixBy === todayIso ? ' (today)' : '') + '.',
          a: { icon: k.icon, text: w.what, area: k.area },
          b: { icon: '✈️', text: name + ', ' + span, area: 'Trips' },
          you: w.you, task: { title: w.task, due: fixBy },
        });
      });
    });
  });
  return out.sort(function(x, y) { return x.fixBy < y.fixBy ? -1 : x.fixBy > y.fixBy ? 1 : x.date < y.date ? -1 : 1; });
}

/** Pure: the bills in one month's bsBillRows_ rows that still need paying: [{id, name, amount, date}]. Autopay counts as paid there. */
function clBillItems_(rows, month, money) {
  var out = [];
  (rows || []).forEach(function(r) {
    var name = String(r[0] || '').trim();
    if (!name || /income/i.test(String(r[8] || '')) || String(r[6] || '').trim() === month || /autopay/i.test(String(r[13] || ''))) return;
    String(r[10] || '').split(',').filter(Boolean).forEach(function(d) {
      out.push({ id: name + '_' + d, name: name, amount: money ? money(r[1]) : '', date: String(d).slice(0, 10) });
    });
  });
  return out;
}

/** Pure: a card run's post-by — its receive-by less the mail days (more in December). */
function clPostBy_(receiveBy, days) {
  var d = String(receiveBy || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  var n = (days && days.domestic || 5) + (d.slice(5, 7) === '12' ? (days && days.december || 2) : 0);
  return clAddDays_(d, -n);
}

// ---- reading the sheets ---------------------------------------------------------------------

function clToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** The dated items, from each area's own reader. Each source fails on its own. */
function clSources_(todayIso) {
  var src = { refill: [], bill: [], vehicle: [], contract: [], card: [] };
  try {
    (webGetPrescriptions_().prescriptions || []).forEach(function(r) {
      if (String(r.active || 'Yes') !== 'Yes' || !r.refillDate) return;
      src.refill.push({ id: r.id, name: String(r.medication || '').trim() + (r.person ? ' (' + r.person + ')' : ''), date: String(r.refillDate).slice(0, 10), pharmacy: String(r.pharmacy || '').trim() });
    });
  } catch (e) { Logger.log('clSources_ refills: ' + e.message); }
  try {
    if (typeof bsBillRows_ === 'function') {
      var m1 = todayIso.slice(0, 7), m2 = clAddDays_(m1 + '-28', 7).slice(0, 7);
      [m1, m2].forEach(function(m) {
        var rows = bsBillRows_(m);
        if (rows) src.bill = src.bill.concat(clBillItems_(rows, m, typeof fmtMoney_ === 'function' ? fmtMoney_ : null));
      });
    }
  } catch (e) { Logger.log('clSources_ bills: ' + e.message); }
  try {
    ((webGetVehicles_() || {}).vehicles || []).forEach(function(v) {
      var name = renewalVehicleName_(v), vid = String(v['ID'] || name);
      renewalItems_(v, todayIso).coming.forEach(function(it) {
        if (it.kind !== 'renew' || !it.date) return;
        src.vehicle.push({ id: vid + '_' + it.key, name: name, label: it.label, date: it.date });
      });
    });
  } catch (e) { Logger.log('clSources_ vehicles: ' + e.message); }
  try {
    getContracts_().forEach(function(c) {
      if (!c.endDate || !/active/i.test(c.status || 'Active')) return;
      src.contract.push({ id: c.id, name: c.name, date: clAddDays_(c.endDate, -(c.noticeDays === '' || c.noticeDays == null || isNaN(Number(c.noticeDays)) ? 60 : Number(c.noticeDays))) });
    });
  } catch (e) { Logger.log('clSources_ contracts: ' + e.message); }
  try {
    var book = getAddressBookSheet_();
    if (book && book.ok) {
      var rs = book.ss.getSheetByName(ADDRESS_BOOK_RUNS_);
      if (rs) readAddressBookTab_(rs, CARD_RUN_HEADERS).forEach(function(r) {
        var post = clPostBy_(r['Receive By'] instanceof Date ? Utilities.formatDate(r['Receive By'], Session.getScriptTimeZone(), 'yyyy-MM-dd') : r['Receive By'], CARD_DAYS_);
        if (post) src.card.push({ id: r['ID'] || r['Event'], name: String(r['Event'] || 'the').trim(), date: post });
      });
    }
  } catch (e) { Logger.log('clSources_ cards: ' + e.message); }
  return src;
}

/** The trips you're on in the next 30 days: [{id, key, label, start, end}]. Not Victoria-only, not the family calendar. */
function clTrips_(todayIso) {
  var horizon = clAddDays_(todayIso, CL_AHEAD_DAYS_);
  return (getUpcomingTravel_(readPTOConfig_()) || []).filter(function(t) {
    return t && !t.isExtendedFamily && t.startDate && t.endDate && t.endDate >= todayIso && t.startDate <= horizon;
  }).map(function(t) {
    var key = t.startDate + '|' + t.label, who = '';
    try { who = typeof tripDetails_ === 'function' ? tripDetails_(key).traveler : ''; } catch (e) {}
    return { id: typeof tdIdFor_ === 'function' ? tdIdFor_(key) : key, key: key, label: t.label, start: t.startDate, end: t.endDate, who: who };
  }).filter(function(t) { return !/^victoria$/i.test(t.who); });
}

/** Nightly: one flag per clash; each closes itself when the clash goes away. opts.dryRun: report only. */
function checkClashes_(opts) {
  var today = clToday_();
  var clashes = clCollect_(clSources_(today), clTrips_(today), today);
  if (opts && opts.dryRun) return { clashes: clashes.map(function(c) { return c.flag + ' — ' + c.reason; }) };
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flagSheet) return { skipped: 'no flags tab' };
  var wanted = {};
  clashes.forEach(function(c) {
    wanted[c.key] = { flag: c.flag, reason: c.reason, urgency: c.urgency, due: c.due };
    try { veraNoteSet_('CLASH|' + c.key, JSON.stringify({ a: c.a, b: c.b, you: c.you, task: c.task })); } catch (e) {}
  });
  upsertKeyedFlags_(flagSheet, CL_FLAG_PREFIX_, 'Clashes', wanted, today);
  return { clashes: clashes.length };
}

/** For the Flags screen: both sides, the You line and the Task to make. → object or null. */
function clFlagInfo_(key) {
  var k = String(key || '');
  if (k.indexOf(CL_FLAG_PREFIX_) !== 0) return null;
  try { var x = JSON.parse(veraNoteGet_('CLASH|' + k) || 'null'); return x && x.a && x.b ? x : null; } catch (e) { return null; }
}
