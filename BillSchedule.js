// ============================================================
// VERA — BillSchedule.js
// Finances › Day to day › Bills & cashflow (issue #226, stage B): the tracker's shared lines as
// bills, in due-day order, with what the tracker doesn't hold kept in VERA's "Bill Schedule" tab
// (due day, account override, autopay, card link, kind, notes); Joint Checking through the month;
// and a quarterly reconcile of plan × 3 against the uploaded transactions.
// ============================================================
//
//   1. AMOUNTS COME FROM THE TRACKER (Budget.js reads it, by label, read only). Bill Schedule
//      never holds an amount, so nothing is typed twice.
//   2. Card payments are their own kind: listed, linked to Cards, NEVER counted as spending.
//   3. Budget lines (the Household category: groceries, cleaning, tips…) are not bills; they
//      stay in Budget, though Reconcile still checks them against what was spent.
//   4. The old Bills sheet is only read: the one-time migration, and its Income rows (the tracker has
//      no paydays). Every bill reader — the bills route, Cashflow, calendar bills, the bill nudge, the
//      morning email, Chat and Claude's context, the weekly snapshot — takes bsBillRows_ (the bills in
//      the old row layout, built from here), and falls back to the old sheet only when the tracker
//      can't be read. Paid this month is kept in Bill Schedule's Paid column.
// ============================================================

var BS_TAB_ = 'Bill Schedule';
var BS_HEADERS_ = ['Tracker Line', 'Due Day', 'Account Override', 'Autopay', 'Card Link', 'Kind', 'Notes', 'Paid', 'Cadence', 'Starts'];
// How often a bill is due. Cadence blank = monthly. Starts: the first due month (yyyy-MM) for
// quarterly, twice a year and yearly; one payment date (yyyy-MM-dd) for every 2 weeks. Paid holds
// the month paid, or for every 2 weeks the dates paid (comma-separated, the last 60 days).
var BS_CADENCES_ = ['monthly', 'biweekly', 'quarterly', 'semiannual', 'annual'];
var BS_CADENCE_LABEL_ = { monthly: 'Monthly', biweekly: 'Bi-weekly', quarterly: 'Quarterly', semiannual: 'Semi-annual', annual: 'Annual' };
var BS_CADENCE_MONTHS_ = { quarterly: 3, semiannual: 6, annual: 12 };
var BS_PER_MONTH_ = { monthly: 1, biweekly: 26 / 12, quarterly: 1 / 3, semiannual: 1 / 6, annual: 1 / 12 };
// Words too common in line names to match a transaction on their own.
var BS_STOP_ = { utilities: 1, utility: 1, health: 1, insurance: 1, subscription: 1, plan: 1, payment: 1, family: 1, membership: 1, home: 1, monthly: 1, basic: 1, bill: 1 };

function bsText_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
function bsBool_(v) { return v === true || /^(true|yes|y|1|on)$/i.test(bsText_(v)); }
function bsDay_(v) { var n = Number(v); return n >= 1 && n <= 31 && Math.floor(n) === n ? n : null; }
/** Pure: any way of saying how often → 'monthly' | 'biweekly' | 'quarterly' | 'semiannual' | 'annual'. */
function bsCadence_(v) {
  var t = bsText_(v).toLowerCase().replace(/[\s_]+/g, ' ');
  if (!t) return 'monthly';
  if (/^(bi-?weekly|fortnightly|every (2|two|other) weeks?)$/.test(t)) return 'biweekly';
  if (/^(quarterly|every (3|three) months)$/.test(t)) return 'quarterly';
  if (/^(semi-?annual(ly)?|twice a year|every (6|six) months)$/.test(t)) return 'semiannual';
  if (/^(annual(ly)?|yearly|once a year|every year)$/.test(t)) return 'annual';
  return 'monthly';
}
function bsIso_(y, m, d) { return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2); }
function bsLastDay_(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/**
 * Pure: the dates (yyyy-MM-dd) a bill is due in a month (yyyy-MM). entry: {cadence, starts, dueDay}.
 * Monthly: the due day (clamped to the month's end). Quarterly / twice a year / yearly: the due day,
 * only in months a whole cycle from Starts. Every 2 weeks: each 14th day from Starts in the month.
 */
function bsDueDates_(entry, month) {
  entry = entry || {};
  var m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
  if (!m) return [];
  var y = +m[1], mo = +m[2], last = bsLastDay_(y, mo), c = bsCadence_(entry.cadence), starts = bsText_(entry.starts);
  if (c === 'biweekly') {
    var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(starts);
    if (!a) return [];
    var anchor = Date.UTC(+a[1], +a[2] - 1, +a[3]), first = Date.UTC(y, mo - 1, 1), DAY = 86400000;
    var k = Math.ceil((first - anchor) / (14 * DAY)), out = [];
    for (var t = anchor + k * 14 * DAY; t < Date.UTC(y, mo - 1, last) + DAY; t += 14 * DAY) {
      var d = new Date(t); out.push(bsIso_(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
    }
    return out;
  }
  var day = bsDay_(entry.dueDay);
  if (!day) return [];
  if (BS_CADENCE_MONTHS_[c]) {
    var s = /^(\d{4})-(\d{2})/.exec(starts);
    if (!s) return [];
    var diff = (y - +s[1]) * 12 + (mo - +s[2]);
    if (diff < 0 || diff % BS_CADENCE_MONTHS_[c]) return [];
  }
  return [bsIso_(y, mo, Math.min(day, last))];
}

/** Pure: the next due date on or after today (yyyy-MM-dd), within two years, or ''. */
function bsNextDue_(entry, today) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(today || ''));
  if (!m) return '';
  var y = +m[1], mo = +m[2];
  for (var i = 0; i < 25; i++) {
    var mm = bsIso_(y, mo, 1).slice(0, 7);
    var hit = bsDueDates_(entry, mm).filter(function(d) { return d >= String(today).slice(0, 10); })[0];
    if (hit) return hit;
    if (++mo > 12) { mo = 1; y++; }
  }
  return '';
}

/** Pure: a payment's monthly share for its cadence. */
function bsMonthlyShare_(amount, cadence) {
  var n = Number(amount);
  return isFinite(n) ? Math.round(n * BS_PER_MONTH_[bsCadence_(cadence)] * 100) / 100 : null;
}

/** Pure: a bill's dates paid (every 2 weeks) from the Paid cell. */
function bsPaidDates_(v) { return bsText_(v).split(',').map(bsText_).filter(function(x) { return /^\d{4}-\d{2}-\d{2}$/.test(x); }); }

/** Pure: paid this month? Every 2 weeks: every due date this month is ticked. Others: Paid = month. */
function bsPaidFor_(entry, month) {
  if (bsCadence_(entry && entry.cadence) !== 'biweekly') return bsText_(entry && entry.paid) === month;
  var due = bsDueDates_(entry, month), got = bsPaidDates_(entry.paid);
  return due.length > 0 && due.every(function(d) { return got.indexOf(d) !== -1; });
}

function bsMoney_(n) { return '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

/** Pure: Bill Schedule rows → { '<line, lower case>': entry }. */
/**
 * Pure: a Paid or Starts cell as text. Google Sheets turns a typed "2026-08" into a date, so a cell
 * can come back as a Date; it reads as yyyy-MM (or yyyy-MM-dd when `day`). "2026-8" pads to "2026-08".
 * A leading apostrophe (text forced in the sheet) is dropped.
 */
function bsCellText_(v, day) {
  if (v && Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    var ym = v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0');
    return day ? ym + '-' + String(v.getDate()).padStart(2, '0') : ym;
  }
  return bsText_(v).replace(/^'/, '').split(',').map(function(s) {
    s = bsText_(s); var m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
    return m ? m[1] + '-' + m[2].padStart(2, '0') + (m[3] ? '-' + m[3].padStart(2, '0') : '') : s;
  }).join(',');
}

function bsScheduleMap_(rows) {
  var out = {};
  (rows || []).forEach(function(r) {
    var line = bsText_(r[0]);
    if (!line) return;
    var k = bsText_(r[5]), cad = bsCadence_(r[8]);
    out[line.toLowerCase()] = { line: line, dueDay: bsDay_(r[1]), account: bsText_(r[2]), autopay: bsBool_(r[3]),
      cardLink: bsText_(r[4]), kind: /card/i.test(k) ? 'card payment' : /calendar/i.test(k) ? 'calendar' : 'bill', notes: bsText_(r[6]), paid: bsCellText_(r[7], cad === 'biweekly'),
      cadence: cad, starts: bsCellText_(r[9], cad === 'biweekly').slice(0, 10) };
  });
  return out;
}

/**
 * Pure: Bill Schedule rows saved under a name the budget tracker no longer uses → the current name.
 * A row with no bill of its name matches a current bill when the words of one hold the other's
 * ("Utilities - Water" → "Water") or they share two words ("Family Plan Payment" → "Phone family
 * plan"), and only when that's the only match both ways and the current bill has no row of its own.
 * → [{ index, from, to }]
 */
var BS_NAME_SKIP_ = { utilities: 1, utility: 1, the: 1, and: 1, bill: 1, bills: 1 };
function bsRenamePlan_(rowNames, lines) {
  var words = function(s) { return bsText_(s).toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(function(w) { return w.length >= 3 && !BS_NAME_SKIP_[w]; }); };
  var low = {}; lines.forEach(function(l) { low[bsText_(l).toLowerCase()] = 1; });
  var had = {}; rowNames.forEach(function(n) { had[bsText_(n).toLowerCase()] = 1; });
  var fits = function(a, b) { var A = words(a), B = words(b); if (!A.length || !B.length) return false;
    var inB = A.filter(function(w) { return B.indexOf(w) !== -1; }).length;
    return inB === A.length || inB === B.length || inB >= 2; };
  var plan = [];
  rowNames.forEach(function(n, i) {
    var k = bsText_(n).toLowerCase(); if (!k || low[k]) return;
    var hits = lines.filter(function(l) { return !had[bsText_(l).toLowerCase()] && fits(n, l); });
    if (hits.length !== 1) return;
    var back = rowNames.filter(function(m) { var mk = bsText_(m).toLowerCase(); return mk && !low[mk] && fits(m, hits[0]); });
    if (back.length !== 1) return;
    plan.push({ index: i, from: bsText_(n), to: hits[0] });
  });
  return plan;
}

/** Pure: a name's words for matching a credit to its bill (credit, refund, discount, plan words like "the" left out). */
function bsCreditWords_(name) { return bsText_(name).toLowerCase().split(/[^a-z0-9]+/).filter(function(w) { return w.length >= 3 && !/^(credit|credits|refund|discount|rebate|the|and|bill|bills)$/.test(w); }); }

/** Pure: the first two words of a name, for folding a credit into the bill it belongs to. */
function bsStem_(name) { return bsText_(name).toLowerCase().split(/[\s\-–:]+/).filter(Boolean).slice(0, 2).join(' '); }

/**
 * Pure: the bills list. Every shared tracker line with an amount, except budget lines (Household);
 * a credit (a negative line) folds into the bill that shares its first two words. Card payments
 * come from Bill Schedule rows of that kind (they are not tracker lines).
 * → { bills:[{line, amount, credit, account, dueDay, dueFrom, autopay, notes, category}], cards:[…], budgetLines:[names] }
 */
function bsBills_(computed, schedule, when) {
  schedule = schedule || {};
  var lines = computed.shared.lines, bills = [], credits = [], budgetLines = [], fromPay = [];
  lines.forEach(function(x) {
    if (x.spend || x.category === 'Household') { budgetLines.push(x.name); return; }
    // Taken from a paycheck (Household Split › Paychecks, Shared cost? Yes): payroll pays it, so it isn't a bill.
    if (x.fromPay) { fromPay.push(x.name); return; }
    if (!x.amount) return;
    if (x.amount < 0) { credits.push(x); return; }
    var s = schedule[x.name.toLowerCase()] || {};
    if (s.kind === 'card payment') return;
    var due = s.dueDay || x.dueDay || null;
    bills.push({ line: x.name, amount: x.amount, gross: x.amount, credit: 0, account: s.account || x.account, trackerAccount: x.account,
      dueDay: due, dueFrom: s.dueDay ? 'set' : (x.dueDay ? 'name' : ''), autopay: !!s.autopay, notes: s.notes || '', category: x.category, kind: x.kind, fromMonthly: true });
  });
  credits.forEach(function(c) {
    var into = bills.filter(function(b) { return bsStem_(b.line) === bsStem_(c.name); })[0];
    // "Phone plan credit" → "Phone family plan": every word of the credit's name (less credit, refund…) is in one bill's name.
    if (!into) { var cw = bsCreditWords_(c.name), fit = cw.length ? bills.filter(function(b) { var bw = bsCreditWords_(b.line); return cw.every(function(w) { return bw.indexOf(w) !== -1; }); }) : [];
      if (fit.length === 1) into = fit[0]; }
    if (into) { into.credit = Math.round((into.credit - c.amount) * 100) / 100; into.amount = Math.round((into.amount + c.amount) * 100) / 100; }
    else { var cs = schedule[c.name.toLowerCase()] || {}; bills.push({ line: c.name, amount: c.amount, gross: c.amount, credit: 0, account: cs.account || c.account, trackerAccount: c.account, dueDay: cs.dueDay || c.dueDay, dueFrom: cs.dueDay ? 'set' : c.dueDay ? 'name' : '', autopay: false, notes: '', category: c.category, kind: c.kind, fromMonthly: true }); }
  });
  var trackerNames = {};
  lines.forEach(function(x) { trackerNames[x.name.toLowerCase()] = 1; });
  Object.keys(schedule).forEach(function(k) { var s = schedule[k];
    if (s.kind !== 'bill' || trackerNames[k]) return;
    bills.push({ line: s.line, amount: null, gross: null, credit: 0, account: s.account, trackerAccount: '', dueDay: s.dueDay, dueFrom: s.dueDay ? 'set' : '',
      autopay: !!s.autopay, notes: s.notes || '', category: '', kind: 'fixed', notInTracker: true }); });
  bills.sort(function(a, b) { return (a.dueDay || 99) - (b.dueDay || 99) || a.line.localeCompare(b.line); });
  // How often each is due, and when this month (when = {month: 'yyyy-MM', today: 'yyyy-MM-dd'}).
  bills.forEach(function(b) { bsWithCadence_(b, schedule[b.line.toLowerCase()] || {}, when); });
  var cards = Object.keys(schedule).map(function(k) { return schedule[k]; }).filter(function(s) { return s.kind === 'card payment'; })
    .map(function(s) { return { line: s.line, dueDay: s.dueDay, account: s.account, autopay: s.autopay, cardLink: s.cardLink, notes: s.notes }; })
    .sort(function(a, b) { return (a.dueDay || 99) - (b.dueDay || 99) || a.line.localeCompare(b.line); });
  var r2 = function(n) { return Math.round(n * 100) / 100; };
  return { bills: bills, cards: cards, budgetLines: budgetLines, fromPay: fromPay,
    total: r2(bills.reduce(function(s, b) { return s + (b.dueThisMonth ? (b.amount || 0) * Math.max(1, b.dueDates.length) : 0); }, 0)),
    monthlyShare: r2(bills.reduce(function(s, b) { return s + (b.monthlyShare || 0); }, 0)) };
}

/** Pure: adds cadence, starts, dueDates (this month), dueThisMonth, next, monthlyShare and paidDates to a bill. */
function bsWithCadence_(b, s, when) {
  when = when || {};
  b.cadence = bsCadence_(s.cadence); b.starts = s.starts || ''; b.cadenceLabel = BS_CADENCE_LABEL_[b.cadence];
  var month = when.month || '', entry = { cadence: b.cadence, starts: b.starts, dueDay: b.dueDay };
  b.dueDates = month ? bsDueDates_(entry, month) : [];
  b.dueThisMonth = !month || b.dueDates.length > 0;
  b.next = when.today ? bsNextDue_(entry, when.today) : '';
  // Household Split's Monthly column is a month's worth: a yearly bill's payment is 12 of them, a
  // quarterly one 3, every 2 weeks 12/26 of one. Bills not in the sheet keep their typed payment.
  if (b.fromMonthly && b.amount != null) {
    var per = BS_PER_MONTH_[b.cadence], r2 = function(n) { return Math.round(n / per * 100) / 100; };
    b.monthly = b.amount; b.amount = r2(b.amount); b.gross = b.gross == null ? null : r2(b.gross); b.credit = b.credit ? r2(b.credit) : b.credit;
    b.monthlyShare = b.monthly;
  } else b.monthlyShare = b.amount == null ? null : bsMonthlyShare_(b.amount, b.cadence);
  b.paidDates = b.cadence === 'biweekly' ? bsPaidDates_(s.paid) : [];
  return b;
}

/** Pure: the checkpoint window a due day falls in (the joint-balance checkpoints: days 1–7, 8–20, 21+). */
function bsWindow_(day) { return !day ? '' : day <= 7 ? '1–7' : day <= 20 ? '8–20' : '21+'; }

/**
 * Pure: Joint Checking through the month. Both transfers in on the transfer day, the Joint bills
 * out on their due days, a running balance from the opening balance, and each checkpoint window's
 * need (the Joint bills due in it and after). Bills with no due day are listed apart.
 */
function bsTimeline_(list, computed, opts) {
  opts = opts || {};
  var tday = bsDay_(opts.transferDay) || 1, open = Number(opts.opening) || 0, ev = [];
  computed.people.forEach(function(p) { if (p.checking) ev.push({ day: tday, what: p.name + ' → Joint Checking', amount: p.checking, kind: 'in' }); });
  // Only bills due this month; a bill every 2 weeks is out on each of its dates.
  var joint = list.bills.filter(function(b) { return /joint/i.test(b.account) && b.amount != null && b.dueThisMonth !== false; });
  var daysOf = function(b) { return (b.dueDates || []).length ? b.dueDates.map(function(d) { return +d.slice(8, 10); }) : (b.dueDay ? [b.dueDay] : []); };
  joint.forEach(function(b) { daysOf(b).forEach(function(day) {
    if (b.credit) ev.push({ day: day, what: b.line + ': money back, before it’s due', amount: b.credit, kind: 'in' });
    ev.push({ day: day, what: b.line, amount: -(b.credit ? b.gross : b.amount), kind: 'out', autopay: b.autopay });
  }); });
  ev.forEach(function(e, i) { e._i = i; });
  ev.sort(function(a, b) { return a.day - b.day || (a.kind === b.kind ? a._i - b._i : (a.kind === 'in' ? -1 : 1)); });
  ev.forEach(function(e) { delete e._i; });
  var bal = open, low = null;
  ev.forEach(function(e) { bal = Math.round((bal + e.amount) * 100) / 100; e.balance = bal; e.window = bsWindow_(e.day); if (low == null || bal < low.balance) low = { day: e.day, balance: bal }; });
  var windows = ['1–7', '8–20', '21+'].map(function(w) {
    var from = { '1–7': 1, '8–20': 8, '21+': 21 }[w];
    var hits = [], need = 0, items = [];
    joint.forEach(function(b) { daysOf(b).forEach(function(day) {
      if (bsWindow_(day) === w) { hits.push(b); items.push({ line: b.line, day: day, amount: b.amount, cadence: b.cadence || 'monthly', cadenceLabel: b.cadenceLabel || 'Monthly' }); }
      if (day >= from) need += b.amount;
    }); });
    var names = []; hits.forEach(function(b) { if (names.indexOf(b.line) === -1) names.push(b.line); });
    items.sort(function(a, b) { return a.day - b.day || a.line.localeCompare(b.line); });
    return { window: w, bills: names, items: items, due: Math.round(hits.reduce(function(s, b) { return s + b.amount; }, 0) * 100) / 100, need: Math.round(need * 100) / 100 };
  });
  return { events: ev, opening: open, transferDay: tday, low: low, windows: windows,
    undated: joint.filter(function(b) { return !daysOf(b).length; }).map(function(b) { return b.line; }) };
}

/** Pure: the words of a line name worth matching a transaction description on. */
function bsWords_(name) {
  return bsText_(name).toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9+]+/).filter(function(w) { return w.length > 3 && !BS_STOP_[w]; });
}

/** Pure: '2026-Q4' → ['2026-10', '2026-11', '2026-12'], or null. */
function bsQuarterMonths_(q) {
  var m = String(q || '').match(/^(\d{4})-Q([1-4])$/);
  if (!m) return null;
  var y = Number(m[1]), s = (Number(m[2]) - 1) * 3 + 1;
  return [0, 1, 2].map(function(i) { return y + '-' + String(s + i).padStart(2, '0'); });
}

/** Pure: is this transaction a card payment (never spending)? */
function bsIsCardPayment_(t, cardNames) {
  var d = String(t.description || '').toLowerCase();
  return (cardNames || []).some(function(c) { return c && d.indexOf(c) !== -1; }) || /payment\s*(thank|received)|autopay pmt|card payment/.test(d);
}

/**
 * Pure: lines against transactions. Each line: { id, line, plan (monthly), kind, owner? } — a line with an
 * owner only takes that person's transactions. A transaction counts toward a line when its description
 * has one of the line's words, or a Config alias names the line; it counts once, toward the first line
 * it matches in list order. → [{ id, line, kind, plan (× months), actual|null, diff, count, flag }]
 */
function bsMatchLines_(lines, tx, aliasMap, months) {
  aliasMap = aliasMap || {}; months = months || 3;
  var used = {};
  return lines.map(function(L) {
    var words = bsWords_(L.line), low = L.line.toLowerCase();
    var aliases = Object.keys(aliasMap).filter(function(k) { return String(aliasMap[k]).toLowerCase() === low; }).map(function(k) { return k.toLowerCase(); });
    var hits = tx.filter(function(t) { if (used[t._i]) return false; if (L.owner && t.owner !== L.owner) return false; var d = String(t.description || '').toLowerCase();
      return words.some(function(w) { return d.indexOf(w) !== -1; }) || aliases.some(function(a) { return d.indexOf(a) !== -1; }); });
    hits.forEach(function(t) { used[t._i] = true; });
    var plan = Math.round(L.plan * months * 100) / 100;
    if (!hits.length) return { id: L.id || L.line, line: L.line, kind: L.kind, plan: plan, actual: null, diff: null, flag: 'not in uploads', count: 0 };
    var actual = Math.round(hits.reduce(function(s, t) { return s - t.amount; }, 0) * 100) / 100, diff = Math.round((actual - plan) * 100) / 100;
    return { id: L.id || L.line, line: L.line, kind: L.kind, plan: plan, actual: actual, diff: diff, count: hits.length,
      flag: Math.abs(diff) <= Math.max(1, plan * 0.02) ? 'ok' : (diff > 0 ? L.line + ' +' + bsMoney_(diff) : L.line + ' −' + bsMoney_(diff)) };
  });
}

/** Pure: the quarter's spending transactions (money out, not card payments), numbered for matching. */
function bsQuarterTx_(tx, months, cardNames) {
  return (tx || []).map(function(t, i) { var c = Object.assign({}, t); c._i = i; return c; })
    .filter(function(t) { return months.indexOf(String(t.month)) !== -1 && t.amount < 0 && !bsIsCardPayment_(t, cardNames); });
}

/**
 * Pure: plan × 3 against the quarter's uploaded transactions, line by line (bills and budget lines;
 * never card payments). → { quarter, rows:[{line, plan, actual|null, diff, flag}], totals }
 */
function bsReconcile_(computed, list, tx, quarter, aliasMap) {
  var months = bsQuarterMonths_(quarter) || [];
  var inQ = bsQuarterTx_(tx, months, list.cards.map(function(c) { return c.line.toLowerCase(); }));
  // A bill's plan is its monthly share (× 3 for the quarter), so a quarterly or yearly one isn't counted 3×.
  var lines = list.bills.filter(function(b) { return b.amount != null; }).map(function(b) { return { line: b.line, plan: b.monthlyShare != null ? b.monthlyShare : b.amount, kind: 'bill' }; })
    .concat(computed.shared.lines.filter(function(x) { return (x.spend || x.category === 'Household') && x.amount; }).map(function(x) { return { line: x.name, plan: x.amount, kind: 'budget line' }; }));
  var rows = bsMatchLines_(lines, inQ, aliasMap, 3);
  var covered = rows.filter(function(r) { return r.actual != null; });
  return { quarter: quarter, months: months, rows: rows, uploads: inQ.length,
    totals: { plan: Math.round(covered.reduce(function(s, r) { return s + r.plan; }, 0) * 100) / 100,
              actual: Math.round(covered.reduce(function(s, r) { return s + r.actual; }, 0) * 100) / 100,
              notInUploads: rows.length - covered.length, flagged: rows.filter(function(r) { return r.flag !== 'ok' && r.flag !== 'not in uploads'; }).length } };
}

/**
 * Pure: plan vs actual for every Budget line in a quarter, as monthly averages. Shared lines take
 * anyone's transactions; a person's own lines take only theirs (from their own Transactions tab).
 * → { quarter, uploads, lines: { '<line key>': { plan, actual|null } } } (both per month)
 */
function bsBudgetActuals_(computed, list, tx, quarter, aliasMap) {
  var months = bsQuarterMonths_(quarter) || [];
  var inQ = bsQuarterTx_(tx, months, list.cards.map(function(c) { return c.line.toLowerCase(); }));
  var lines = computed.shared.lines.filter(function(x) { return x.amount > 0; }).map(function(x) { return { id: x.key, line: x.name, plan: x.amount, kind: 'shared' }; });
  computed.people.forEach(function(p) { p.fixed.concat(p.nice).filter(function(x) { return x.amount > 0; })
    .forEach(function(x) { lines.push({ id: x.key, line: x.name, plan: x.amount, kind: 'personal', owner: p.key }); }); });
  var out = {};
  bsMatchLines_(lines, inQ, aliasMap, 1).forEach(function(r) {
    out[r.id] = { plan: r.plan, actual: r.actual == null ? null : Math.round(r.actual / Math.max(1, months.length) * 100) / 100 };
  });
  return { quarter: quarter, uploads: inQ.length, lines: out,
    owners: computed.people.map(function(p) { return { key: p.key, uploads: inQ.filter(function(t) { return t.owner === p.key; }).length }; }) };
}

/**
 * Pure: the one-time migration. Each old Bills row (Bill | Amount | Due Day | Frequency | Category |
 * Account | Paid | Notes | Type | Budget Entry) is matched to a tracker line by Budget Entry, then by
 * name (either way round). Income rows are skipped (the tracker holds income); a row that reads as a
 * card payment becomes a card payment; anything else unmatched is listed for a decision.
 * → { rows:[[…BS_HEADERS_]], matched:[{bill, line}], cards:[bill], unmatched:[{bill, amount, why}], skipped:[bill] }
 */
function bsMigrate_(billRows, computed, existing) {
  existing = existing || {};
  var lines = computed.shared.lines.map(function(x) { return x.name; });
  var find = function(t) { t = bsText_(t).toLowerCase().replace(/\s*\(\d{1,2}(st|nd|rd|th)\)/, ''); if (!t) return '';
    var exact = lines.filter(function(l) { return l.toLowerCase() === t; })[0]; if (exact) return exact;
    return lines.filter(function(l) { var L = l.toLowerCase(); return (L.length >= 4 && t.indexOf(L) !== -1) || (t.length >= 4 && L.indexOf(t) !== -1); })[0] || ''; };
  var out = { rows: [], matched: [], cards: [], unmatched: [], skipped: [] }, seen = {};
  (billRows || []).forEach(function(r) {
    var bill = bsText_(r[0]); if (!bill) return;
    var type = bsText_(r[8]) || 'Expense';
    if (/income/i.test(type)) { out.skipped.push(bill); return; }
    var isCard = /credit card|card payment/i.test(bsText_(r[4])) || /\b(amex|visa|mastercard|discover|sapphire|venture|bilt|card)\b/i.test(bill);
    var line = isCard ? '' : (find(r[9]) || find(bill));
    var key = (line || bill).toLowerCase();
    if (seen[key] || existing[key]) return;
    if (!line && !isCard) { out.unmatched.push({ bill: bill, amount: r[1] === '' ? null : Number(r[1]), why: 'no tracker line by that name' }); return; }
    seen[key] = 1;
    out.rows.push([line || bill, bsDay_(r[2]) || '', bsText_(r[5]), false, isCard ? bill : '', isCard ? 'card payment' : 'bill', bsText_(r[7]), bsText_(r[6])]);
    if (isCard) out.cards.push(bill); else out.matched.push({ bill: bill, line: line });
  });
  return out;
}

/**
 * Pure: the Joint balance checkpoints for each of the next `n` months from `month` (yyyy-MM): for each
 * marker (days 1–7, 8–20, 21+) the Joint bills due in it that month — a yearly or quarterly bill only in
 * its month, at its full payment; every 2 weeks on each date — and what Joint must still hold from that
 * marker to the month's end. → [{ month, windows: [{ window, items, due, need }], total, renewals: [lines] }]
 */
function bsCheckpoints_(computed, schedule, month, n, today) {
  var out = [], y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  for (var i = 0; i < (n || 12); i++) {
    var mm = y + '-' + String(m).padStart(2, '0');
    var list = bsBills_(computed, schedule, { month: mm, today: today || mm + '-01' });
    var tl = bsTimeline_(list, computed, {});
    var renewals = [];
    tl.windows.forEach(function(w) { w.items.forEach(function(it) { if (BS_CADENCE_MONTHS_[it.cadence] && renewals.indexOf(it.line) === -1) renewals.push(it.line); }); });
    out.push({ month: mm, windows: tl.windows.map(function(w) { return { window: w.window, items: w.items, due: w.due, need: w.need }; }),
      total: Math.round(tl.windows.reduce(function(s, w) { return s + w.due; }, 0) * 100) / 100, renewals: renewals,
      undated: list.bills.filter(function(b) { return /joint/i.test(b.account) && b.amount != null && !b.dueDay && b.cadence !== 'biweekly'; }).map(function(b) { return b.line; }) });
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

// ---- reading and writing ---------------------------------------------------------------------

function bsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), BS_TAB_, BS_HEADERS_), BS_HEADERS_); }

/** Paid, Cadence and Starts of a row are plain text, so the sheet never turns "2026-08" into a date. */
function bsTextCells_(sheet, row) { var r = sheet.getRange(row, 8, 1, 3); if (r.setNumberFormat) r.setNumberFormat('@'); return r; }

/** Bill Schedule rows saved under an old tracker name take the current name (bsRenamePlan_), once per run. */
var BS_RENAMED_ = false;
function bsMigrateNames_(computed) {
  if (BS_RENAMED_) return [];
  BS_RENAMED_ = true;
  try {
    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length);
    var plan = bsRenamePlan_(rows.map(function(r) { return r[0]; }), computed.shared.lines.map(function(x) { return x.name; }));
    plan.forEach(function(x) { sheet.getRange(x.index + 2, 1).setValue(x.to); });
    if (plan.length && typeof veraLog_ === 'function') veraLog_('bsMigrateNames_', 'Bills', 'Success', 'Bill Schedule names now match Household Split: ' + plan.map(function(x) { return x.from + ' → ' + x.to; }).join('; '));
    return plan;
  } catch (e) { Logger.log('bsMigrateNames_: ' + e.message); return []; }
}
function bsReadSchedule_() { return bsScheduleMap_(tiRows_(bsSheet_(), BS_HEADERS_.length)); }

/** The tracker model and its plan, or { error }. */
function bsPlan_() {
  var t = bgReadTracker_();
  if (t.error) return { error: t.error, configured: false };
  var model = bgModel_(t.grid);
  if (!model.ok) return { error: model.error, configured: true };
  var computed = budgetCompute_(model, {}, bgCategoryMap_());
  bsMigrateNames_(computed);
  return { model: model, computed: computed };
}

/** The uploaded transactions for some months: [{ month:'YYYY-MM', description, amount, account }]. */
function bsReadTransactions_(months) {
  var id = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (!id) return null;
  var ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) { return null; }
  var tz = Session.getScriptTimeZone(), out = [];
  // Every transactions tab, old ("Transactions - Ahmed") or new ("Ahmed 2026") layout (txReadRows_ in Finance.js).
  txReadRows_(ss).forEach(function(r) {
    // The month the cell means, whatever the time zone (cwDay_, CardWorth.js): a charge on the 1st stays in its month.
    var d = r[0], ym = d && typeof d.getFullYear === 'function' ? cwDay_(d).slice(0, 7) : String(d || '').slice(0, 7);
    if (months.indexOf(ym) === -1) return;
    var amt = parseFloat(String(r[5]).replace(/[$,]/g, ''));
    var desc = bsText_(r[2]);
    if (!desc || isNaN(amt)) return;
    out.push({ month: ym, description: desc, amount: amt, account: bsText_(r[1]), category: bsText_(r[3]), owner: String(r[6] || '').trim().toLowerCase() });
  });
  return out;
}

/** GET bills_schedule → { ok, bills, cards, budgetLines, timeline, migrated, quarter } */
/** This month and today, in the script's time zone: {month: 'yyyy-MM', today: 'yyyy-MM-dd'} (or for a given month). */
function bsWhen_(month) {
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return { month: month || today.slice(0, 7), today: today };
}

function webGetBillsSchedule_() {
  var plan = bsPlan_();
  if (plan.error) return { ok: true, configured: plan.configured, unavailable: true, error: plan.error };
  var schedule = bsReadSchedule_();
  var when = bsWhen_();
  var list = bsBills_(plan.computed, schedule, when);
  var cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  var timeline = bsTimeline_(list, plan.computed, { transferDay: cfg['bills_transfer_day'], opening: cfg['joint_opening_balance'] });
  var preview = null;
  if (!Object.keys(schedule).length) {
    var old = getSpreadsheet().getSheetByName(TABS.BILLS);
    var rows = old && old.getLastRow() >= 2 ? old.getRange(2, 1, old.getLastRow() - 1, Math.min(old.getLastColumn(), BILL_HEADERS.length)).getValues() : [];
    if (rows.length) { var m = bsMigrate_(rows, plan.computed, schedule); preview = { matched: m.matched, cards: m.cards, unmatched: m.unmatched, skipped: m.skipped }; }
  }
  return { ok: true, configured: true, bills: list.bills, cards: list.cards, budgetLines: list.budgetLines, fromPay: list.fromPay, total: list.total, monthlyShare: list.monthlyShare,
    month: when.month, today: when.today, cadences: BS_CADENCES_.map(function(c) { return { value: c, label: BS_CADENCE_LABEL_[c] }; }),
    timeline: timeline, migration: preview, quarter: bgQuarter_() };
}

/**
 * POST bills_schedule_save { line, dueDay, account, autopay, cardLink, kind, notes, cadence, starts } → { ok }.
 * Upserts by line. cadence: monthly | biweekly | quarterly | semiannual | annual; starts: the first due
 * month (yyyy-MM) for the three longer ones, or one payment date (yyyy-MM-dd) for every 2 weeks.
 */
/** Pure: a bills_schedule_save body → { line, row } (Bill Schedule's columns), or { error }. */
function bsScheduleRow_(body) {
  var line = bsText_(body.line).slice(0, 120);
  if (!line) return { error: 'Which bill?' };
  var due = body.dueDay === '' || body.dueDay == null ? '' : bsDay_(body.dueDay);
  if (due === null) return { error: 'A due day is 1 to 31.' };
  var cadence = bsCadence_(body.cadence), starts = bsText_(body.starts);
  if (cadence === 'biweekly') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(starts)) return { error: 'Pick a date you paid it.' };
  } else if (BS_CADENCE_MONTHS_[cadence]) {
    if (!/^\d{4}-\d{2}/.test(starts)) return { error: 'Pick when it’s next due.' };
    starts = starts.slice(0, 7);
  } else starts = '';
  var autopay = !(body.autopay === false || /^(false|0|no|off)?$/i.test(String(body.autopay == null ? '' : body.autopay)));
  return { line: line, row: [line, due, bsText_(body.account).slice(0, 60), autopay, bsText_(body.cardLink).slice(0, 80), /card/i.test(bsText_(body.kind)) ? 'card payment' : 'bill', bsText_(body.notes).slice(0, 300), '',
    cadence === 'monthly' ? '' : BS_CADENCE_LABEL_[cadence], starts] };
}

/**
 * Pure (#316): what a bill's new schedule changes, in words. before/after: the bill as bsBills_ makes
 * it (before may be null); tlBefore/tlAfter: bsTimeline_ this month; trips: [{label, start, end}] Ahmed
 * is on; today: yyyy-MM-dd. → lines ({t, warn} for a due date during a trip).
 */
function bsEditLines_(before, after, tlBefore, tlAfter, trips, today) {
  if (!after) return [];
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var nice = function(iso) { var p = String(iso).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); return D[d.getUTCDay()] + ' ' + M[+p[1] - 1] + ' ' + (+p[2]); };
  var short = function(iso) { var p = String(iso).split('-'); return M[+p[1] - 1] + ' ' + (+p[2]); };
  var add = function(iso, n) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); };
  var money = function(n) { return (n < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US'); };
  var ord = function(n) { return n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'); };
  var entry = { cadence: after.cadence, starts: after.starts, dueDay: after.dueDay }, out = [];
  var n1 = bsNextDue_(entry, today), n2 = n1 ? bsNextDue_(entry, add(n1, 1)) : '';
  if (!n1) out.push('No due day yet: it isn’t in the nudges or Joint Checking');
  else out.push('Next due: ' + nice(n1) + (n2 ? ', then ' + nice(n2) : ''));
  if (n1) out.push(after.autopay ? 'On autopay: no reminder, and it counts as paid when it’s due' : 'VERA’s “due tomorrow” nudge comes ' + nice(add(n1, -1)));
  if (before && bsText_(before.account) !== bsText_(after.account)) out.push('Comes out of ' + (after.account || 'the tracker’s account') + ' from now on (was ' + (before.account || 'the tracker’s account') + ')');
  var lb = tlBefore && tlBefore.low, la = tlAfter && tlAfter.low;
  if (la && (!lb || lb.balance !== la.balance || lb.day !== la.day)) out.push('Joint Checking’s lowest point this month: ' + money(la.balance) + ' on the ' + ord(la.day) + (lb ? ' (was ' + money(lb.balance) + ' on the ' + ord(lb.day) + ')' : ''));
  if (n1 && !after.autopay) (trips || []).forEach(function(t) {
    if (t && t.start <= n1 && n1 <= t.end) out.push({ t: short(n1) + ' is during “' + t.label + '” (' + short(t.start) + ' – ' + short(t.end) + '): pay it before you go, or turn on autopay', warn: true });
  });
  return out;
}

/** The lines for saving `row` (bsScheduleRow_) for `line`, from the tracker, Bill Schedule and the calendars. */
function bsEditPreview_(line, row) {
  var plan = bsPlan_();
  if (plan.error) return [];
  var sched = bsReadSchedule_(), key = line.toLowerCase(), after = {};
  Object.keys(sched).forEach(function(k) { after[k] = sched[k]; });
  var was = sched[key] || {}, next = bsScheduleMap_([row])[key] || {};
  next.paid = was.paid || '';
  after[key] = next;
  var when = bsWhen_(), cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  var o = { transferDay: cfg['bills_transfer_day'], opening: cfg['joint_opening_balance'] };
  var lb = bsBills_(plan.computed, sched, when), la = bsBills_(plan.computed, after, when);
  var find = function(list) { return list.bills.concat(list.cards).filter(function(b) { return bsText_(b.line).toLowerCase() === key; })[0] || null; };
  var b = find(lb), a = find(la);
  if (a && a.cadence === undefined) bsWithCadence_(a, next, when);
  var trips = [];
  try { trips = (getUpcomingTravel_(readPTOConfig_()) || []).filter(function(t) { return t && !t.isExtendedFamily && (typeof tdAhmedIn_ !== 'function' || tdAhmedIn_(typeof tripDetails_ === 'function' ? tripDetails_(t.startDate + '|' + t.label).traveler : '')); })
    .map(function(t) { return { label: t.label, start: t.startDate, end: t.endDate || t.startDate }; }); } catch (e) { Logger.log('bill lines trips: ' + e.message); }
  return bsEditLines_(b, a, bsTimeline_(lb, plan.computed, o), bsTimeline_(la, plan.computed, o), trips, when.today);
}

function webSaveBillSchedule_(body) {
  body = body || {};
  var built = bsScheduleRow_(body);
  if (built.error) return { ok: false, error: built.error };
  var line = built.line, row = built.row, cadence = bsCadence_(body.cadence);
  // #316: what saving would change (the next dates, the nudge, Joint Checking, a trip), written nowhere.
  var lines = [];
  try { lines = bsEditPreview_(line, row); } catch (e) { Logger.log('bills_schedule_save lines: ' + e.message); }
  if (body.preview) return { ok: true, preview: true, lines: lines };
  return tiLocked_(function() {
    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), at = -1;
    for (var i = 0; i < rows.length; i++) if (bsText_(rows[i][0]).toLowerCase() === line.toLowerCase()) {
      at = i + 2;
      // Paid is kept, unless the cadence changed between a month and a list of dates.
      var was = bsCadence_(rows[i][8]);
      row[7] = (was === 'biweekly') === (cadence === 'biweekly') ? bsCellText_(rows[i][7], was === 'biweekly') : '';
      break;
    }
    if (at === -1) { sheet.appendRow(row.slice(0, 7).concat(['', '', ''])); at = sheet.getLastRow(); }
    else sheet.getRange(at, 1, 1, 7).setValues([row.slice(0, 7)]);
    bsTextCells_(sheet, at).setValues([[row[7], row[8], row[9]]]);
    return { ok: true, entry: bsScheduleMap_([row])[line.toLowerCase()], lines: lines };
  });
}

/**
 * Pure: the Bill Schedule rows after setting one line's account — { at, row } where `at` is the
 * 0-based index of the row to change (its other columns kept) or -1 for a new row (a 'bill' with
 * only the line and account). A blank account clears the override, so the tracker's account shows.
 */
function bsWithAccount_(rows, line, account) {
  var low = bsText_(line).toLowerCase();
  for (var i = 0; i < (rows || []).length; i++) {
    if (bsText_(rows[i][0]).toLowerCase() !== low) continue;
    var row = rows[i].slice(0, BS_HEADERS_.length);
    while (row.length < BS_HEADERS_.length) row.push('');
    row[2] = account;
    return { at: i, row: row };
  }
  return { at: -1, row: [bsText_(line), '', account, false, '', 'bill', '', ''] };
}

/**
 * POST bills_schedule_account { line, account } → { ok, entry }. Finances › Accounts moves a
 * tracker bill (which has no row VERA may write) to an account: only the Bill Schedule's Account
 * Override changes; the due day, autopay, card link, kind, notes and paid stay as they were.
 */
function webSaveBillAccount_(body) {
  body = body || {};
  var line = bsText_(body.line).slice(0, 120);
  if (!line) return { ok: false, error: 'Which bill?' };
  var account = bsText_(body.account).slice(0, 60);
  // #316: the same lines as a bill's edit (which account, Joint Checking's lowest point), before and after.
  var lines = [];
  try { lines = bsEditPreview_(line, bsWithAccount_(tiRows_(bsSheet_(), BS_HEADERS_.length), line, account).row); } catch (e) { Logger.log('bills_schedule_account lines: ' + e.message); }
  if (body.preview) return { ok: true, preview: true, lines: lines };
  return tiLocked_(function() {
    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length), w = bsWithAccount_(rows, line, account);
    if (w.at === -1) sheet.appendRow(w.row); else sheet.getRange(w.at + 2, 1, 1, BS_HEADERS_.length).setValues([w.row]);
    return { ok: true, entry: bsScheduleMap_([w.row])[line.toLowerCase()], lines: lines };
  });
}

/** POST bills_schedule_migrate { apply } → the preview, or the rows written. The old Bills sheet is only read. */
function webMigrateBillSchedule_(body) {
  var plan = bsPlan_();
  if (plan.error) return { ok: false, error: plan.error };
  var old = getSpreadsheet().getSheetByName(TABS.BILLS);
  var rows = old && old.getLastRow() >= 2 ? old.getRange(2, 1, old.getLastRow() - 1, Math.min(old.getLastColumn(), BILL_HEADERS.length)).getValues() : [];
  return tiLocked_(function() {
    var sheet = bsSheet_();
    var m = bsMigrate_(rows, plan.computed, bsScheduleMap_(tiRows_(sheet, BS_HEADERS_.length)));
    if (body && body.apply) m.rows.forEach(function(r) { sheet.appendRow(r); });
    return { ok: true, applied: !!(body && body.apply), written: body && body.apply ? m.rows.length : 0, matched: m.matched, cards: m.cards, unmatched: m.unmatched, skipped: m.skipped };
  });
}

/** GET bills_reconcile &quarter=YYYY-Qn (default: the last full quarter) */
function webGetBillsReconcile_(e) {
  var q = bsText_(e && e.parameter && e.parameter.quarter);
  if (!bsQuarterMonths_(q)) { var d = new Date(); d.setMonth(d.getMonth() - 3); q = bgQuarter_(d); }
  var plan = bsPlan_();
  if (plan.error) return { ok: true, unavailable: true, error: plan.error };
  var list = bsBills_(plan.computed, bsReadSchedule_());
  var tx = bsReadTransactions_(bsQuarterMonths_(q));
  if (tx === null) return { ok: true, quarter: q, noUploads: true, error: 'The transactions sheet isn’t connected (Script Property TRANSACTIONS_SHEET_ID).' };
  var aliases = {};
  try { aliases = getConfigAliases_() || {}; } catch (err) {}
  return Object.assign({ ok: true }, bsReconcile_(plan.computed, list, tx, q, aliases));
}

/** GET budget_actuals &quarter=YYYY-Qn (default: the last full quarter) → plan vs actual per Budget line, per month. */
function webGetBudgetActuals_(e) {
  var q = bsText_(e && e.parameter && e.parameter.quarter);
  if (!bsQuarterMonths_(q)) { var d = new Date(); d.setMonth(d.getMonth() - 3); q = bgQuarter_(d); }
  var plan = bsPlan_();
  if (plan.error) return { ok: true, unavailable: true, error: plan.error };
  var tx = bsReadTransactions_(bsQuarterMonths_(q));
  if (tx === null) return { ok: true, quarter: q, noUploads: true };
  var aliases = {};
  try { aliases = getConfigAliases_() || {}; } catch (err) {}
  return Object.assign({ ok: true }, bsBudgetActuals_(plan.computed, bsBills_(plan.computed, bsReadSchedule_()), tx, q, aliases));
}

// ---- the bills every reader takes ------------------------------------------------------------

/**
 * The bills this month in the old Bills row layout (Bill | Amount | Due Day | Frequency | Category |
 * Account | Paid | Notes | Type | Budget Entry), built from the tracker and Bill Schedule; Paid holds
 * the month when it's paid. Card payments come with no amount; the old sheet's Income rows are added
 * as they are. null when the tracker can't be read — the caller then reads the old sheet itself.
 */
function bsBillRows_(month) {
  try {
    var plan = bsPlan_();
    if (plan.error) return null;
    var sched = bsReadSchedule_(), list = bsBills_(plan.computed, sched, bsWhen_(month));
    // A bill on autopay counts as paid whenever it's due: there's nothing to tick.
    var auto = function(n) { var x = sched[String(n).toLowerCase()]; return !!(x && x.autopay); };
    var paid = function(n) { var x = sched[String(n).toLowerCase()]; return x && (x.autopay || bsPaidFor_(x, month)) ? month : ''; };
    // Columns 11–14 beyond the old layout: this month's due dates, the dates paid (every 2 weeks), the next due date, and Autopay.
    // A bill with no due dates this month isn't due; readers that mean "due this month" skip it.
    var rows = list.bills.map(function(b) { return [b.line, b.amount == null ? '' : b.amount, b.dueDay || '', b.cadenceLabel, b.category || '', b.account || '', paid(b.line), b.notes || '', 'Expense', b.notInTracker ? '' : b.line,
      b.dueDates.join(','), (auto(b.line) ? b.dueDates : b.paidDates).join(','), b.next || '', auto(b.line) ? 'Autopay' : '']; });
    list.cards.forEach(function(c) { var dd = bsDueDates_({ dueDay: c.dueDay }, month);
      rows.push([c.line, '', c.dueDay || '', 'Monthly', 'Credit Card', c.account || '', paid(c.line), c.notes || '', 'Expense', '', dd.join(','), '', '', auto(c.line) ? 'Autopay' : '']); });
    var old = getSpreadsheet().getSheetByName(TABS.BILLS);
    if (old && old.getLastRow() >= 2) {
      old.getRange(2, 1, old.getLastRow() - 1, Math.min(old.getLastColumn(), BILL_HEADERS.length)).getValues().forEach(function(r) {
        if (!bsText_(r[0]) || !/income/i.test(bsText_(r[8]))) return;
        var x = r.slice(); while (x.length < 10) x.push(''); x.push(bsDueDates_({ dueDay: x[2] }, month).join(','), '', '', ''); rows.push(x);
      });
    }
    return rows;
  } catch (e) { Logger.log('bsBillRows_: ' + e.message); return null; }
}

/**
 * Pure: one bsBillRows_ row (or an old Bills sheet row) for a reader that means "due this month".
 * → { due, day (the next due day on/after `day`, else the last one), days: [every due day], paid (for that day) }.
 * An old sheet row (10 columns) is due on its due day, as before.
 */
function bsRowDue_(row, month, day) {
  row = row || [];
  var paidMonth = bsText_(row[6]) === month;
  if (row.length <= 10) { var d0 = bsDay_(row[2]); return { due: !!d0, day: d0, days: d0 ? [d0] : [], paid: paidMonth }; }
  var days = bsText_(row[10]).split(',').filter(Boolean).map(function(x) { return +x.slice(8, 10); });
  if (!days.length) return { due: false, day: null, days: [], paid: paidMonth };
  var pick = days.filter(function(x) { return x >= (day || 0); })[0] || days[days.length - 1];
  var bi = bsCadence_(row[3]) === 'biweekly';
  var paid = bi ? bsPaidDates_(row[11]).indexOf(month + '-' + ('0' + pick).slice(-2)) !== -1 : paidMonth;
  return { due: true, day: pick, days: days, paid: paid, biweekly: bi, paidDates: bi ? bsPaidDates_(row[11]) : [] };
}

/**
 * Pure: nothing to warn about for this bill this month (bsBillRows_ row; day: today's day of the month).
 * Ahmed's rule (Dec 24): a bill whose due date has passed counts as paid, whether or not it was ticked;
 * so does one with no due day, or none this month. Only a bill still to come and not ticked is unpaid.
 */
function bsCountsPaid_(row, month, day) {
  var rd = bsRowDue_(row, month, day);
  if (rd.paid || !rd.due || !rd.day) return true;
  return !rd.days.some(function(d) { return d >= day; });
}

/** Pure: a bill-every-2-weeks Paid cell with one date ticked or unticked, keeping the last 60 days. */
function bsTogglePaidDate_(cell, date, paid, today) {
  var got = bsPaidDates_(cell), has = got.indexOf(date) !== -1, on = paid == null ? !has : !!paid;
  if (on && !has) got.push(date);
  if (!on) got = got.filter(function(d) { return d !== date; });
  var cutoff = new Date(Date.parse(String(today || date).slice(0, 10) + 'T00:00:00Z') - 60 * 86400000).toISOString().slice(0, 10);
  got = got.filter(function(d) { return d >= cutoff; }).sort();
  return { cell: got.join(','), paid: on };
}

/**
 * Marks a bill paid (or not) for a month in Bill Schedule, adding a row for it when there's none.
 * date (yyyy-MM-dd): one payment of a bill every 2 weeks. → paid now?
 */
function bsSetPaid_(line, month, paid, kind, date) {
  line = bsText_(line);
  return tiLocked_(function() {
    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length);
    for (var i = 0; i < rows.length; i++) {
      if (bsText_(rows[i][0]).toLowerCase() !== line.toLowerCase()) continue;
      if (bsCadence_(rows[i][8]) === 'biweekly') {
        var e = { cadence: 'biweekly', starts: bsCellText_(rows[i][9], true), paid: bsCellText_(rows[i][7], true) };
        var dates = date ? [String(date).slice(0, 10)] : bsDueDates_(e, month);
        var all = paid == null && !date ? !bsPaidFor_(e, month) : paid;
        var cell = e.paid, res = null;
        dates.forEach(function(d) { res = bsTogglePaidDate_(cell, d, all, bsWhen_().today); cell = res.cell; });
        bsTextCells_(sheet, i + 2); sheet.getRange(i + 2, 8).setValue(cell);
        return res ? res.paid : false;
      }
      var now = paid == null ? bsCellText_(rows[i][7]) !== month : !!paid;
      bsTextCells_(sheet, i + 2); sheet.getRange(i + 2, 8).setValue(now ? month : '');
      return now;
    }
    var on = paid == null ? true : !!paid;
    sheet.appendRow([line, '', '', false, '', kind || 'bill', '', '']);
    var last = sheet.getLastRow(); bsTextCells_(sheet, last); sheet.getRange(last, 8).setValue(on ? month : '');
    return on;
  });
}

/** The bill whose name best fits some text (exact, then contained either way), from rows. */
function bsFindBill_(rows, text) {
  var t = bsText_(text).toLowerCase();
  if (!t) return null;
  var names = (rows || []).map(function(r) { return bsText_(r[0]); }).filter(Boolean);
  return names.filter(function(n) { return n.toLowerCase() === t; })[0]
    || names.filter(function(n) { var l = n.toLowerCase(); return (l.length >= 4 && t.indexOf(l) !== -1) || (t.length >= 4 && l.indexOf(t) !== -1); })[0] || null;
}

/** Removes a bill VERA holds itself (a Bill Schedule row that isn't a tracker line). Tracker lines stay. */
function bsDeleteScheduleBill_(line) {
  var plan = bsPlan_();
  if (plan.error) return { ok: false, error: plan.error };
  var low = bsText_(line).toLowerCase();
  if (plan.computed.shared.lines.some(function(x) { return x.name.toLowerCase() === low; })) return { ok: false, error: line + ' comes from the budget tracker; remove the line there.' };
  return tiLocked_(function() {
    var sheet = bsSheet_(), rows = tiRows_(sheet, BS_HEADERS_.length);
    for (var i = rows.length - 1; i >= 0; i--) if (bsText_(rows[i][0]).toLowerCase() === low) { sheet.deleteRow(i + 2); return { ok: true }; }
    return { ok: false, error: 'Bill not found: ' + line };
  });
}

