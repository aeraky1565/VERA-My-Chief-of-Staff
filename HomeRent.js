// ============================================================
// VERA — HomeRent.js
// Rent days on the Bills calendar, from each home's lease (Household › Homes, Contracts).
//
// Any lease linked to a home, with a Monthly Cost and an End Date, becomes one monthly all-day
// series on the Bills calendar (the Config bill_calendars entry named for bills, else its first),
// from the lease start to its end:
//   - a home you rent (How says rent, not own)  → "✦ 🏠 Rent due · <home>"  (color: rent_due)
//   - a home you rent out (Kind: rental)          → "✦ 🏠 Rent in · <home>"   (color: rent_in)
// Due day: the lease's own Rent Due Day (a pick on the Contracts form), else the Bill Schedule
// "Rent" line's Due Day for rent you pay, else the lease start's day.
// The description: Amount (the lease's Monthly Cost; the Bills list reads it), Paid to (the
// home's Landlord in People, else the lease's counterparty) or, for rent in, Paid by (the home's
// Tenant, else the counterparty), Paid through (the lease's own Paid Through: TurboRent, Zelle,
// Check…, a column on Contracts made on first use), the account and autopay, and the lease. A renewal (a new end date, amount or due day, or a new lease linked) rebuilds the
// series from the lease start, so past months stay. A lease that ends keeps its series (it stops by
// itself); one that's unlinked, deleted, or no longer rented has its series removed.
// What VERA made is kept in VERA State (HOME_RENT_SERIES: lease id → series id + what it was made
// from), so only VERA's own series are ever changed. Event only: no Task, no late-rent alerts.
// Where: each lease's Rent On (a pick on the Contracts form): Bills (the default), Joint Chaos,
// or Both. Switching a calendar off takes its rent days off it.
// Runs nightly (hmCheckHomes_) and right after a contract is saved or linked to a home.
// ============================================================

var HR_STORE_KEY_ = 'HOME_RENT_SERIES';
var HR_PAID_COL_ = 'Paid Through';
var HR_ON_COL_ = 'Rent On';
var HR_DAY_COL_ = 'Rent Due Day';   // the day of the month rent is due (1–28), on the lease   // Bills (default), Joint Chaos, or Both
var HR_MONTHS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function hrText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: which way the rent goes for a home: 'in' (you rent it out), 'out' (you rent it), or ''. */
function hrDir_(home) {
  if (!home || home.kind === 'past') return '';
  if (home.kind === 'rental') return 'in';
  var how = hrText_(home.how);
  return /rent|lease/i.test(how) && !/\bown/i.test(how) ? 'out' : '';
}

/** Pure: "Mar 31, 2027". */
function hrNice_(ymd) { var p = String(ymd || '').split('-'); return p.length === 3 ? HR_MONTHS_[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0] : String(ymd || ''); }
/** Pure: "1st", "2nd", "22nd". */
function hrOrd_(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
/** Pure: "$3,500". */
function hrUsd_(n) { var x = Math.round(Number(n) * 100) / 100; return '$' + x.toLocaleString('en-US', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }); }

/** Pure: the first day on or after `from` that falls on `day` of its month (day ≤ 28). */
function hrFirst_(from, day) {
  var p = from.split('-'), y = +p[0], m = +p[1];
  if (+p[2] > day) { m++; if (m > 12) { m = 1; y++; } }
  return y + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

/**
 * Pure: what a home's lease should put on the calendar.
 * rentLine: the Bill Schedule Rent line {day, account, autopay} or null. party: who rent is paid to
 * (rent due) or by (rent in), from the home's People; the lease's counterparty when blank. → {want, why?, dir, feature,
 * title, description, day, first, until, cost, sig}
 */
function hrPlan_(home, lease, rentLine, today, party) {
  var dir = hrDir_(home);
  if (!dir) return { want: false, why: 'this home isn’t rented, in or out' };
  if (!lease) return { want: false, why: 'no lease is linked to this home' };
  var cost = Number(String(lease.cost == null ? '' : lease.cost).replace(/[$,\s]/g, ''));
  if (!(cost > 0)) return { want: false, why: 'the lease has no monthly cost' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lease.start || '')) return { want: false, why: 'the lease has no start date' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lease.end || '')) return { want: false, why: 'the lease has no end date' };
  if (lease.end < lease.start) return { want: false, why: 'the lease ends before it starts' };
  var line = dir === 'out' ? rentLine : null;
  var day = Math.min(28, hrDayValue_(lease.rentDay) || (line && line.day) || +lease.start.slice(8, 10));
  var first = hrFirst_(lease.start, day);
  if (first > lease.end) return { want: false, why: 'no rent day falls inside the lease' };
  var name = hrText_(home.nickname) && hrText_(home.name).length > 24 ? hrText_(home.nickname) : (hrText_(home.name) || 'Home');
  var title = (dir === 'out' ? '🏠 Rent due · ' : '🏠 Rent in · ') + name;
  var who = hrText_(party) || hrText_(lease.counterparty), via = hrText_(lease.paidThrough);
  var from = [];
  if (line && hrText_(line.account)) from.push(hrText_(line.account));
  if (line && line.autopay) from.push('autopay');
  var desc = ['Amount: ' + hrUsd_(cost)]
    .concat(who ? [(dir === 'out' ? 'Paid to: ' : 'Paid by: ') + who] : [])
    .concat(via ? ['Paid through: ' + via] : [])
    .concat(from.length ? ['From: ' + from.join(' · ')] : [])
    .concat(['Lease: ' + (hrText_(lease.name) || 'lease') + ' (' + hrNice_(lease.start) + ' – ' + hrNice_(lease.end) + ')',
      'From Household › Homes. Change the lease in Contracts and this follows.']).join('\n');
  return { want: true, dir: dir, feature: dir === 'out' ? 'rent_due' : 'rent_in', title: title, description: desc,
    day: day, first: first, until: lease.end, cost: cost, ended: lease.end < today,
    sig: [dir, day, first, lease.end, cost, title, desc].join('|') };
}

/** Pure: what a result says, for a save message ('' when nothing happened). */
function hrWords_(r) {
  if (!r) return '';
  var what = r.dir === 'in' ? 'Rent in' : 'Rent due';
  if (r.did === 'added' || r.did === 'updated') return what + (r.did === 'added' ? ' added to ' : ' updated on ') + r.calendar + ' through ' + hrNice_(r.until) + ': ' + hrUsd_(r.cost) + ' on the ' + hrOrd_(r.day) + '.';
  if (r.did === 'removed') return 'Rent days taken off ' + r.calendar + '.';
  if (r.did === 'skipped' && r.why) return 'Rent isn’t on the calendar: ' + r.why + '.';
  return '';
}

/** The Bill Schedule "Rent" line → {day, account, autopay}, or null. */
function hrRentLine_() {
  try {
    var sh = getSpreadsheet().getSheetByName(typeof BS_TAB_ !== 'undefined' ? BS_TAB_ : 'Bill Schedule');
    if (!sh || sh.getLastRow() < 2) return null;
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (!/^rent$/i.test(hrText_(rows[i][0]))) continue;
      var d = Number(rows[i][1]);
      return { day: d >= 1 && d <= 31 && Math.floor(d) === d ? d : null, account: hrText_(rows[i][2]), autopay: rows[i][3] === true || /^(true|yes|y|1|on)$/i.test(hrText_(rows[i][3])) };
    }
  } catch (e) { Logger.log('hrRentLine_: ' + e.message); }
  return null;
}

/** Pure: which bill_calendars entry is the Bills calendar: the one named for bills, else the first. */
function hrBillsName_(list) {
  var names = String(list || '').split(',').map(hrText_).filter(Boolean);
  return names.filter(function(n) { return /\bbills?\b/i.test(n); })[0] || names[0] || '';
}

/** The Bills calendar from Config bill_calendars (hrBillsName_), by name or id. → {cal} or {why}. */
function hrBillsCal_() {
  var want = '';
  try { want = hrBillsName_((getConfigValues() || {}).bill_calendars); } catch (e) {}
  if (!want) return { why: 'no Bills calendar is set (Settings › Calendars › Bills)' };
  var cal = null;
  try { cal = CalendarApp.getCalendarsByName(want)[0] || null; } catch (e) {}
  if (!cal) { try { cal = CalendarApp.getCalendarById(want); } catch (e) { cal = null; } }
  return cal ? { cal: cal } : { why: 'the Bills calendar “' + want + '” wasn’t found' };
}

function hrStore_() { try { return JSON.parse(veraStoreGet_(HR_STORE_KEY_) || '{}') || {}; } catch (e) { return {}; } }

/**
 * Who rent goes to or comes from, per home, from People › People cards linked to it (Homes ›
 * People): { home: { out: landlord, in: tenant } }. Never throws.
 */
function hrParties_(homes) {
  var out = {};
  try {
    if (!(homes || []).some(function(h) { return hrDir_(h); })) return out;
    var links = hmPeopleLinks_(), book = hmPeopleBook_();
    links.forEach(function(l) {
      var p = book[l.personId], o = out[l.home] = out[l.home] || {};
      if (!p || !hrText_(p.name)) return;
      if (/landlord|owner|property manager/i.test(l.role) && !o.out) o.out = hrText_(p.name);
      if (/tenant|renter|lessee/i.test(l.role) && !o['in']) o['in'] = hrText_(p.name);
    });
  } catch (e) { Logger.log('hrParties_: ' + e.message); }
  return out;
}

/** The Contracts tab's column named `name` (1-based), made when `make` and missing; 0 when there's none. */
function hrCol_(sheet, name, make) {
  if (!sheet) return 0;
  var w = Math.max(sheet.getLastColumn(), CONTRACT_HEADERS.length), head = sheet.getRange(1, 1, 1, w).getValues()[0];
  for (var i = 0; i < head.length; i++) if (hrText_(head[i]) === name) return i + 1;
  if (!make) return 0;
  sheet.getRange(1, w + 1).setValue(name);
  return w + 1;
}
function hrPaidCol_(sheet, make) { return hrCol_(sheet, HR_PAID_COL_, make); }
function hrOnCol_(sheet, make) { return hrCol_(sheet, HR_ON_COL_, make); }
function hrDayCol_(sheet, make) { return hrCol_(sheet, HR_DAY_COL_, make); }

/** Pure: a Rent Due Day as saved: 1–28, or 0 when not set (the default day applies). */
function hrDayValue_(v) { var n = Number(hrText_(v).replace(/(st|nd|rd|th)$/i, '')); return n >= 1 && n <= 28 && Math.floor(n) === n ? n : 0; }

/** Saves a contract's Rent Due Day ('' or 'Not set' clears it; the column is made on first use). */
function hrSetDay_(sheet, row, value) {
  var v = hrDayValue_(value), col = hrDayCol_(sheet, !!v);
  if (col) sheet.getRange(row, col).setValue(v || '');
}

/** Pure: a Paid Through choice as saved ('Not set' and blank clear it; anything else kept as typed). */
function hrPaidValue_(v) { var t = hrText_(v); return /^(not set|none|-|—)$/i.test(t) ? '' : t.slice(0, 40); }

/** Pure: a Rent On choice as saved: 'Joint Chaos', 'Both', or '' (Bills, the default). */
function hrOnValue_(v) { var t = hrText_(v); return /both/i.test(t) ? 'Both' : /joint|chaos/i.test(t) ? 'Joint Chaos' : ''; }

/** Pure: the calendars a lease's rent days go on: ['bills'], ['joint'] or both. */
function hrTargets_(v) { var t = hrOnValue_(v); return t === 'Both' ? ['bills', 'joint'] : t === 'Joint Chaos' ? ['joint'] : ['bills']; }

/** Saves a contract's Paid Through on its row (the column is made on first use). */
function hrSetPaid_(sheet, row, value) {
  var v = hrPaidValue_(value), col = hrPaidCol_(sheet, !!v);
  if (col) sheet.getRange(row, col).setValue(v);
}

/** Saves where a contract's rent days go (Bills, Joint Chaos or Both; the column is made on first use). */
function hrSetOn_(sheet, row, value) {
  var v = hrOnValue_(value), col = hrOnCol_(sheet, !!v);
  if (col) sheet.getRange(row, col).setValue(v || 'Bills');
}

/** Removes a series VERA made (never anything else). */
function hrDropSeries_(cal, id) {
  if (!id) return;
  try { var s = cal.getEventSeriesById(id); if (s) s.deleteEventSeries(); } catch (e) { Logger.log('hrDropSeries_: ' + e.message); }
}

/**
 * Stops a series VERA made after today, keeping the months already past (a lease ended early, or
 * a home no longer rented). One that hasn't started yet goes entirely.
 */
function hrEndSeries_(cal, rec, today) {
  if (!rec || !rec.id) return;
  if (!rec.first || rec.first > today) { hrDropSeries_(cal, rec.id); return; }
  try {
    var s = cal.getEventSeriesById(rec.id);
    if (s) s.setRecurrence(CalendarApp.newRecurrence().addMonthlyRule().onlyOnMonthDay(rec.day).until(new Date(today + 'T00:00:00')), new Date(rec.first + 'T12:00:00'));
  } catch (e) { Logger.log('hrEndSeries_: ' + e.message); }
}

/** The calendar for a target: 'bills' (hrBillsCal_) or 'joint' (Joint Chaos). → {cal} or {why}. */
function hrCalFor_(target) {
  if (target === 'bills') return hrBillsCal_();
  var cal = null;
  try { cal = typeof nbJointCal_ === 'function' ? nbJointCal_() : null; } catch (e) { cal = null; }
  return cal ? { cal: cal } : { why: 'the Joint Chaos calendar wasn’t found' };
}

/**
 * Brings every lease's rent days in line, on each calendar its Rent On names. Never throws.
 * VERA State keeps one record per lease and calendar ("<lease>|bills", "<lease>|joint").
 * → {ok, results: [{lease, home, dir, target, did: added|updated|kept|removed|skipped, why?, day, until, cost, calendar}]}
 */
function hrSync_() {
  try {
    var homes = hmHomes_(), contracts = hmContracts_(), today = hmToday_(), line = hrRentLine_();
    var store = hrStore_(), before = JSON.stringify(store), results = [], wanted = {}, exists = {}, cals = {};
    contracts.forEach(function(c) { exists[c.id] = true; });
    var calOf = function(t) { if (!cals[t]) cals[t] = hrCalFor_(t); return cals[t]; };
    var nameOf = function(t) { var c = cals[t] && cals[t].cal; return c ? c.getName() : (t === 'joint' ? 'Joint Chaos' : 'Bills'); };
    var party = hrParties_(homes);
    homes.forEach(function(h) {
      var lease = hmLease_(h.id, contracts);
      var plan = hrPlan_(h, lease, line, today, party[h.id] && party[h.id][hrDir_(h)]);
      if (!lease) return;
      var targets = hrTargets_(lease.rentOn);
      ['bills', 'joint'].forEach(function(t) {
        var key = lease.id + '|' + t, rec = store[key], on = targets.indexOf(t) !== -1;
        var base = { lease: lease.id, home: h.id, dir: plan.dir || (rec && rec.dir) || '', target: t, day: plan.day, until: plan.until, cost: plan.cost };
        if (!plan.want || !on) {
          if (rec) {
            var c0 = calOf(t).cal;
            if (c0) {
              // Switched to the other calendar: gone from this one. No longer rented: stops after today.
              if (plan.want) hrDropSeries_(c0, rec.id); else hrEndSeries_(c0, rec, today);
              delete store[key];
              results.push(Object.assign(base, { did: 'removed', calendar: nameOf(t) }));
            }
          } else if (on) results.push(Object.assign(base, { did: 'skipped', why: plan.why, calendar: nameOf(t) }));
          return;
        }
        wanted[key] = true;
        var got = calOf(t), cal = got.cal;
        if (!cal) { results.push(Object.assign(base, { did: 'skipped', why: got.why, calendar: nameOf(t) })); return; }
        var alive = false;
        if (rec && rec.id) { try { alive = !!cal.getEventSeriesById(rec.id); } catch (e) { alive = false; } }
        if (rec && alive && rec.sig === plan.sig) { results.push(Object.assign(base, { did: 'kept', calendar: nameOf(t) })); return; }
        if (rec && alive) hrDropSeries_(cal, rec.id);
        var rule = CalendarApp.newRecurrence().addMonthlyRule().onlyOnMonthDay(plan.day).until(new Date(plan.until + 'T23:59:59'));
        var made = veraCreateSeries_(plan.feature, { cal: cal, title: plan.title, day: new Date(plan.first + 'T12:00:00'), recurrence: rule, description: plan.description });
        store[key] = { id: made.id, sig: plan.sig, home: h.id, dir: plan.dir, day: plan.day, first: plan.first, until: plan.until, cost: plan.cost, calendar: nameOf(t) };
        results.push(Object.assign(base, { did: rec ? 'updated' : 'added', calendar: nameOf(t) }));
      });
    });
    // Rent days VERA made for a lease no home uses any more: deleted from Contracts → they go;
    // unlinked, ended or terminated → they stop after today and the past months stay.
    Object.keys(store).forEach(function(key) {
      if (wanted[key] || results.some(function(r) { return r.lease + '|' + r.target === key && r.did === 'removed'; })) return;
      var id = key.split('|')[0], t = key.split('|')[1] || 'bills';
      if (homes.some(function(h) { var l = hmLease_(h.id, contracts); return l && l.id === id; })) return;   // handled above
      var cal = calOf(t).cal;
      if (!cal) return;
      if (exists[id]) hrEndSeries_(cal, store[key], today); else hrDropSeries_(cal, store[key].id);
      results.push({ lease: id, home: store[key].home, dir: store[key].dir, target: t, did: 'removed', calendar: nameOf(t) });
      delete store[key];
    });
    if (JSON.stringify(store) !== before) veraStoreSet_(HR_STORE_KEY_, JSON.stringify(store));
    Logger.log('hrSync_: ' + results.map(function(r) { return r.lease + '/' + r.target + ' ' + r.did + (r.why ? ' (' + r.why + ')' : ''); }).join('; '));
    return { ok: true, results: results };
  } catch (err) {
    Logger.log('hrSync_: ' + err.message);
    return { ok: false, error: err.message, results: [] };
  }
}

/** Pure: one contract's results as one message: the same change on two calendars reads once ("Bills and Joint Chaos"). */
function hrWordsAll_(results) {
  var groups = [];
  (results || []).forEach(function(r) {
    if (r.did === 'kept') return;
    var g = groups.filter(function(x) { return x.did === r.did && x.why === r.why; })[0];
    if (g) g.calendar += ' and ' + r.calendar; else groups.push(Object.assign({}, r));
  });
  return groups.map(hrWords_).filter(Boolean).join(' ');
}

/** Syncs, then says what happened to one contract's rent days ('' when nothing changed). */
function hrSyncFor_(contractId) {
  var r = hrSync_();
  if (!r.ok) return 'Rent days not updated: ' + r.error;
  return hrWordsAll_(r.results.filter(function(x) { return x.lease === contractId; }));
}

/** For the homes route: home id → {dir, day, until, cost, calendar} for the rent days VERA keeps ("Bills and Joint Chaos"). */
function hrByHome_() {
  var out = {}, store = hrStore_();
  Object.keys(store).sort().forEach(function(key) {
    var s = store[key]; if (!s || !s.home) return;
    var cur = out[s.home];
    if (cur) { if (cur.calendar.indexOf(s.calendar) === -1) cur.calendar += ' and ' + (s.calendar || 'Bills'); }
    else out[s.home] = { dir: s.dir, day: s.day, until: s.until, cost: s.cost, calendar: s.calendar || 'Bills' };
  });
  return out;
}
