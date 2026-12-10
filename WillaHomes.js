// ============================================================
// VERA — WillaHomes.js  (#272)
// Rentals and your own homes: the money lives in WILLA (the planner sheet), and VERA
// only READS it, the same way NetWorth.js does — getSheetByName and getValues, never a
// write. Every block is found by its column labels, never by cell position, and a block
// it can't find is "unavailable" rather than a guess.
//
// WILLA · Rentals tab (blocks stacked down the tab, each with a header row):
//   Properties   Property (VERA home ID) | Name | Bought | Price | Value now | Monthly rent | Management % | Rented since
//   Expenses     Date | Property | Type | Amount | Notes | Receipt link
//                Type: Repair · Renovation · HOA · Insurance · Tax · Utility · Other
//   Renovations  Property | Project | Budget | Spent | Status | Started | Done
//   Mortgage     Property | Lender | Balance | Rate | Payment | Escrow | Fixed until | As of
//   (WILLA's own Summary block is formulas for people; VERA works the same figures out
//   from the rows above, so it never depends on where a formula sits.)
//
// WILLA · Our Homes tab:
//   Mortgages      Home | Lender | Balance | Rate | Payment | Escrow | Fixed until | As of [| Value now]
//   Upkeep ledger  Date | Home | What | Category | Amount | Who did it | Receipt link
//
// The Property and Home columns hold the VERA home ID: that is how a row finds its home.
//
// Rent isn't tracked: it's assumed paid on time, from Monthly rent × months rented this
// year. The mortgage payment, escrow and management fee are worked out the same way, so
// only expenses that change are ever typed. No rent alerts.
//
// Victoria sees none of this, for now (the route is owner-only).
// ============================================================

var WH_HEALTH_SOURCE_ = 'sheet:Planner';
var WH_RENTALS_TAB_ = 'Rentals';
var WH_OURS_TAB_ = 'Our Homes';
var WH_RENO_WARN_ = 0.9;   // a renovation still going past 90% of its budget → morning email line

// Each block: the labels that pick out its header row (all must be there), then the
// columns read from it (optional ones may be missing).
var WH_BLOCKS_ = {
  properties: { need: ['Property', 'Name', 'Monthly rent'], opt: ['Bought', 'Price', 'Value now', 'Management', 'Rented since'] },
  expenses:   { need: ['Date', 'Property', 'Type', 'Amount'], opt: ['Notes', 'Receipt link'] },
  renos:      { need: ['Property', 'Project', 'Budget'], opt: ['Spent', 'Status', 'Started', 'Done'] },
  loans:      { need: ['Property', 'Lender', 'Balance'], opt: ['Rate', 'Payment', 'Escrow', 'Fixed until', 'As of'] },
  homeLoans:  { need: ['Home', 'Lender', 'Balance'], opt: ['Rate', 'Payment', 'Escrow', 'Fixed until', 'As of', 'Value now'] },
  upkeep:     { need: ['Date', 'Home', 'What', 'Amount'], opt: ['Category', 'Who did it', 'Receipt link'] },
};

function whText_(v) { return String(v == null ? '' : v).trim(); }
function whKey_(label) { return label.toLowerCase().replace(/[^a-z]+/g, ''); }

/** A cost as a positive number, whichever sign it was typed with; null when not a number. */
function whCost_(v) { var n = nwNumber_(v); return n === null ? null : Math.abs(n); }

/** "8", "8%" or 0.08 → 0.08. */
function whPct_(v) {
  var s = whText_(v).replace('%', '');
  var n = typeof v === 'number' ? v : nwNumber_(s);
  if (n === null || !isFinite(n)) return 0;
  return n > 1 ? n / 100 : n;
}

/** A month cell (date, "2025-09", "Sep 2025") as 'YYYY-MM'; '' when it isn't one. */
function whMonth_(v) {
  var m = nwIsoMonth_(v);
  if (m) return m;
  var s = whText_(v), d = s ? new Date(s.length <= 8 ? '1 ' + s : s) : null;
  if (d && !isNaN(d.getTime())) return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  return '';
}

/**
 * One block's rows from a tab's grid. The header row is the first row carrying every
 * `need` label; rows below it belong to the block until a blank row. A block it can't
 * find is unavailable — the other blocks on the tab still read.
 */
function whBlock_(grid, name) {
  var spec = WH_BLOCKS_[name];
  if (!grid || !grid.length) return nwUnavailable_('the tab is empty');
  for (var r = 0; r < grid.length; r++) {
    var cols = {}, ok = true;
    spec.need.forEach(function(lbl) { var c = nwCol_(grid[r], lbl); if (c === -1) ok = false; cols[whKey_(lbl)] = c; });
    if (!ok) continue;
    spec.opt.forEach(function(lbl) { cols[whKey_(lbl)] = nwCol_(grid[r], lbl); });
    var rows = [];
    for (var i = r + 1; i < grid.length; i++) {
      var row = grid[i];
      if (!row.some(function(x) { return whText_(x) !== ''; })) break;
      var o = {};
      Object.keys(cols).forEach(function(k) { o[k] = cols[k] === -1 ? '' : row[cols[k]]; });
      rows.push(o);
    }
    return { status: 'ok', rows: rows };
  }
  return nwUnavailable_('couldn’t find a block with ' + spec.need.join(', ') + ' columns');
}

/** Months from `from` ('YYYY-MM', or '' for January) through `to` within `year`, inclusive. */
function whMonthsIn_(year, from, to) {
  var start = (!from || from < year + '-01') ? 1 : (from.slice(0, 4) === String(year) ? +from.slice(5, 7) : 13);
  var end = +to.slice(5, 7);
  return Math.max(0, end - start + 1);
}

/**
 * Each rental's money for the year so far, as of `todayIso`. Pure: takes the parsed blocks.
 * Rent and mortgage count every month from January (or Rented since / Bought, if later)
 * through this month, since rent is due on the 1st.
 */
function whRentals_(blocks, todayIso) {
  var year = +todayIso.slice(0, 4), thisMonth = todayIso.slice(0, 7), mNow = +todayIso.slice(5, 7);
  var props = blocks.properties.status === 'ok' ? blocks.properties.rows : [];
  var exps = blocks.expenses.status === 'ok' ? blocks.expenses.rows : [];
  var renos = blocks.renos.status === 'ok' ? blocks.renos.rows : [];
  var loans = blocks.loans.status === 'ok' ? blocks.loans.rows : [];
  var out = props.filter(function(p) { return whText_(p.property); }).map(function(p) {
    var id = whText_(p.property), rent = nwNumber_(p.monthlyrent) || 0, mg = whPct_(p.management);
    var loan = loans.filter(function(l) { return whText_(l.property) === id; })[0] || null;
    var pay = loan ? (nwNumber_(loan.payment) || 0) : 0, esc = loan ? (nwNumber_(loan.escrow) || 0) : 0;
    var rentedSince = whMonth_(p.rentedsince), bought = whMonth_(p.bought);
    var rentMonths = whMonthsIn_(year, rentedSince, thisMonth), ownMonths = whMonthsIn_(year, bought, thisMonth);
    var byMonth = []; for (var m = 0; m < 12; m++) byMonth.push(0);
    var firstRent = mNow - rentMonths + 1, firstOwn = mNow - ownMonths + 1;
    for (m = 1; m <= mNow; m++) {
      if (m >= firstRent) byMonth[m - 1] += rent - Math.round(rent * mg);
      if (m >= firstOwn) byMonth[m - 1] -= pay + esc;
    }
    var byType = {}, exp = 0, reno = 0, recent = [];
    exps.forEach(function(e) {
      if (whText_(e.property) !== id) return;
      var d = nwIsoDate_(e.date), amt = whCost_(e.amount);
      if (!d || amt === null) return;
      recent.push({ date: d, type: whText_(e.type) || 'Other', amount: amt, notes: whText_(e.notes), receipt: whText_(e.receiptlink) });
      if (+d.slice(0, 4) !== year) return;
      var t = whText_(e.type) || 'Other';
      byType[t] = (byType[t] || 0) + amt;
      if (/^renovation$/i.test(t)) reno += amt; else exp += amt;
      byMonth[+d.slice(5, 7) - 1] -= amt;
    });
    recent.sort(function(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var rentTotal = rent * rentMonths, fixed = (pay + esc) * ownMonths, mgmt = Math.round(rent * mg) * rentMonths;
    var ops = rentTotal - fixed - mgmt - exp;
    var value = nwNumber_(p.valuenow), bal = loan ? nwNumber_(loan.balance) : 0;
    return {
      id: id, name: whText_(p.name) || id, bought: nwIsoDate_(p.bought) || bought, price: nwNumber_(p.price), value: value,
      rent: rent, mgmtPct: mg, rentedSince: rentedSince,
      year: { months: rentMonths, rent: rentTotal, mortgage: fixed, mgmt: mgmt, expenses: exp, renovations: reno, cashFlow: ops, afterRenovations: ops - reno, byType: byType, byMonth: byMonth },
      equity: value === null || value === 0 ? null : value - (bal || 0),
      mortgage: loan ? whLoan_(loan) : null,
      renovations: renos.filter(function(x) { return whText_(x.property) === id && whText_(x.project); }).map(whReno_),
      recent: recent.slice(0, 6),
    };
  });
  var totals = { rent: 0, cashFlow: 0, renovations: 0, equity: 0, count: out.length };
  out.forEach(function(p) { totals.rent += p.year.rent; totals.cashFlow += p.year.cashFlow; totals.renovations += p.year.renovations; totals.equity += p.equity || 0; });
  return { properties: out, totals: totals };
}

function whLoan_(l) {
  return { lender: whText_(l.lender), balance: nwNumber_(l.balance), rate: nwNumber_(whText_(l.rate).replace('%', '')), payment: nwNumber_(l.payment),
    escrow: nwNumber_(l.escrow), fixedUntil: nwIsoDate_(l.fixeduntil) || whText_(l.fixeduntil), asOf: nwIsoDate_(l.asof) };
}

function whReno_(x) {
  var budget = nwNumber_(x.budget), spent = whCost_(x.spent), status = whText_(x.status);
  var used = budget && spent !== null ? spent / budget : null;
  var going = !/^(done|finished|complete|completed|cancel)/i.test(status) && !nwIsoDate_(x.done);
  return { project: whText_(x.project), budget: budget, spent: spent, used: used, status: status || (going ? 'Going' : 'Done'),
    started: nwIsoDate_(x.started) || whText_(x.started), done: nwIsoDate_(x.done), going: going, warn: going && used !== null && used >= WH_RENO_WARN_ };
}

/** Our Homes: each owned home's mortgage, and upkeep spending since moving in. Pure. */
function whOurs_(blocks, sinceById) {
  var loans = blocks.homeLoans.status === 'ok' ? blocks.homeLoans.rows : [];
  var up = blocks.upkeep.status === 'ok' ? blocks.upkeep.rows : [];
  var mortgages = loans.filter(function(l) { return whText_(l.home); }).map(function(l) {
    var o = whLoan_(l), v = nwNumber_(l.valuenow);
    o.home = whText_(l.home); o.value = v || null; o.equity = v ? v - (o.balance || 0) : null;
    return o;
  });
  var upkeep = {};
  up.forEach(function(u) {
    var id = whText_(u.home), d = nwIsoDate_(u.date), amt = whCost_(u.amount);
    if (!id || !d || amt === null) return;
    var since = (sinceById && sinceById[id]) || '';
    if (since && d < since) return;   // before you moved in: not this home's upkeep
    var x = upkeep[id] || (upkeep[id] = { total: 0, byCategory: {}, items: [], since: since });
    var cat = whText_(u.category) || 'Other';
    x.total += amt; x.byCategory[cat] = (x.byCategory[cat] || 0) + amt;
    x.items.push({ date: d, what: whText_(u.what), category: cat, amount: amt, who: whText_(u.whodidit), receipt: whText_(u.receiptlink) });
  });
  Object.keys(upkeep).forEach(function(id) {
    var x = upkeep[id];
    x.items.sort(function(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    x.biggest = x.items.slice().sort(function(a, b) { return b.amount - a.amount; })[0] || null;
    x.first = x.items.length ? x.items[x.items.length - 1].date : '';
  });
  return { mortgages: mortgages, upkeep: upkeep };
}

/** Read both tabs. READ-ONLY: getSheetByName, getSheetId and getDataRange().getValues(). */
function whRead_(sheetId) {
  var ss = SpreadsheetApp.openById(sheetId), out = {};
  [WH_RENTALS_TAB_, WH_OURS_TAB_].forEach(function(name) {
    var sh = ss.getSheetByName(name);
    out[name] = sh ? { grid: sh.getDataRange().getValues(), gid: sh.getSheetId() } : null;
  });
  return out;
}

/** The parsed blocks from the two grids (either may be null). Pure. */
function whParse_(rentalsGrid, oursGrid) {
  function tab(grid, tabName, names) {
    var o = {};
    names.forEach(function(n) { o[n] = grid ? whBlock_(grid, n) : nwUnavailable_('WILLA has no "' + tabName + '" tab yet'); });
    return o;
  }
  var a = tab(rentalsGrid, WH_RENTALS_TAB_, ['properties', 'expenses', 'renos', 'loans']);
  var b = tab(oursGrid, WH_OURS_TAB_, ['homeLoans', 'upkeep']);
  return Object.assign(a, b);
}

/** Homes' "Since" by ID, so upkeep counts only from moving in. */
function whSinceById_() {
  var out = {};
  try {
    var d = webGetHomes_();
    (d.homes || []).forEach(function(h) { if (h.since) out[h.id] = h.since; });
  } catch (e) {}
  return out;
}

/** The willa_homes payload: rentals, your own homes' mortgages, upkeep, links back to WILLA. */
function webGetWillaHomes_() {
  var deny = peopleOwnerOnly_(); if (deny) return deny;
  var cfg = getConfigValues();
  var sheetId = whText_(cfg['planner_sheet_id']);
  if (!sheetId) return { ok: true, configured: false };
  var tabs;
  try { tabs = whRead_(sheetId); } catch (e) {
    recordApiHealth_(WH_HEALTH_SOURCE_, false, e.message, 0);
    return { ok: false, error: 'Couldn’t open WILLA: ' + e.message };
  }
  var R = tabs[WH_RENTALS_TAB_], O = tabs[WH_OURS_TAB_];
  var blocks = whParse_(R ? R.grid : null, O ? O.grid : null);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var base = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit';
  var status = {};
  Object.keys(blocks).forEach(function(k) { status[k] = blocks[k].status === 'ok' ? 'ok' : blocks[k].reason; });
  return {
    ok: true, configured: true, today: today, year: +today.slice(0, 4), status: status,
    hasRentals: !!R, hasOurs: !!O,
    rentals: whRentals_(blocks, today),
    ours: whOurs_(blocks, whSinceById_()),
    links: { rentals: R ? base + '#gid=' + R.gid : base, ours: O ? base + '#gid=' + O.gid : base },
  };
}

/** Rental and home equity for the Net worth tab; null when WILLA has neither tab. */
function whEquity_(sheetId) {
  var tabs = whRead_(sheetId), R = tabs[WH_RENTALS_TAB_], O = tabs[WH_OURS_TAB_];
  if (!R && !O) return null;
  var blocks = whParse_(R ? R.grid : null, O ? O.grid : null);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var rent = whRentals_(blocks, today), ours = whOurs_(blocks, {});
  var homeEq = 0, homeKnown = 0;
  ours.mortgages.forEach(function(m) { if (m.equity !== null) { homeEq += m.equity; homeKnown++; } });
  return {
    rental: R ? { value: rent.totals.equity, count: rent.properties.length } : null,
    home: O ? { value: homeKnown ? homeEq : null, count: ours.mortgages.length, needValue: ours.mortgages.length > homeKnown } : null,
  };
}

// ============================================================
// Part 3: alerts
//   - a renovation still going past 90% of its budget → a flag (so a line in the morning email),
//     closing once it's done or back under;
//   - an adjustable rate about to reset (Fixed until within 90 days) → a flag, Rentals or Our Homes;
//   - a tenant lease's notice date coming up → an act-now post (WILLA Money Decision), read from the
//     lease linked to the rental in Contracts;
//   - each January, a "Schedule E" row per rental in Finance › Tax Documents for last year.
// ============================================================

var WH_PREFIX_ = 'WILLAHOME|';
var WH_RATE_DAYS_ = 90;
var WH_NOTICE_DAYS_ = 14;

function whDays_(fromIso, toIso) { return Math.round((hmUtc_(toIso) - hmUtc_(fromIso)) / 86400000); }
function whMoney_(n) { return n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'); }

/** Pure: the flags wanted tonight, keyed WILLAHOME|<kind>|<home>|<thing>. */
function whFlagsWanted_(rentals, ours, todayIso, names) {
  var wanted = {}, nm = function(id) { return (names && names[id]) || id; };
  (rentals.properties || []).forEach(function(p) {
    p.renovations.forEach(function(r) {
      if (!r.warn) return;
      wanted[WH_PREFIX_ + 'reno|' + p.id + '|' + r.project] = { text: '🔨 ' + p.name + ': ' + r.project + ' is at ' + Math.round(r.used * 100) + '% of its budget (' + whMoney_(r.spent) + ' of ' + whMoney_(r.budget) + '), still ' + (r.status || 'going').toLowerCase() + '.',
        reason: 'From WILLA’s Rentals tab. Clears once it’s done or back under 90%.', urgency: 'Medium' };
    });
  });
  var loans = (rentals.properties || []).filter(function(p) { return p.mortgage; }).map(function(p) { return { home: p.id, name: p.name, loan: p.mortgage }; })
    .concat((ours.mortgages || []).map(function(m) { return { home: m.home, name: nm(m.home), loan: m }; }));
  loans.forEach(function(x) {
    var until = x.loan.fixedUntil;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until || '')) return;
    var d = whDays_(todayIso, until);
    if (d < 0 || d > WH_RATE_DAYS_) return;
    wanted[WH_PREFIX_ + 'rate|' + x.home + '|' + until] = { text: '🏦 ' + x.name + ': the mortgage rate' + (x.loan.rate != null ? ' (' + x.loan.rate + '% now)' : '') + ' can reset on ' + hmDay_(until) + '. Compare refinancing before then.',
      reason: 'From WILLA (' + (x.loan.lender || 'the mortgage') + ', Fixed until). Clears after the reset date.', urgency: d <= 30 ? 'High' : 'Medium' };
  });
  return wanted;
}

/** "90 days", "60 days' notice", "2 months" → days; 0 when it doesn't say. */
function whNoticeDays_(text) {
  var s = String(text || ''), m = s.match(/(\d+)\s*day/i);
  if (m) return +m[1];
  m = s.match(/(\d+)\s*month/i);
  return m ? +m[1] * 30 : 0;
}

/** Pure: act-now picks for tenant leases on rentals whose notice date is within 14 days. */
function whLeasePicks_(homes, contracts, todayIso, posted, url) {
  var out = [];
  (homes || []).filter(function(h) { return h.kind === 'rental'; }).forEach(function(h) {
    (contracts || []).filter(function(c) { return c.home === h.id && /lease|rent|tenant/i.test(c.name + ' ' + c.category) && !/^(terminated|expired)$/i.test(c.status) && /^\d{4}-\d{2}-\d{2}$/.test(c.end || ''); }).forEach(function(c) {
      var days = whNoticeDays_(c.notice);
      var noticeOn = new Date(hmUtc_(c.end) - days * 86400000).toISOString().slice(0, 10);
      var d = whDays_(todayIso, noticeOn);
      if (d < 0 || d > WH_NOTICE_DAYS_) return;
      out.push({ key: 'willa|lease|' + h.id + '|' + c.end, kind: 'Tenant lease notice ' + (d === 0 ? 'today' : 'in ' + d + ' day' + (d === 1 ? '' : 's')),
        title: '🏘️ ' + (h.nickname || h.name) + '’s tenant lease ends ' + hmDay_(c.end),
        reason: (days ? days + ' days’ notice is ' + hmDay_(noticeOn) + '. ' : '') + 'Renew or re-list?' + (c.counterparty ? ' ' + c.counterparty + ' needs to know.' : ''), url: url || '' });
    });
  });
  return out.filter(function(p) { return !actNowWas_(posted, p.key); });
}

/** Pure: the Tax Documents rows to add this January — one Schedule E per rental not already listed. */
function whScheduleE_(rentals, docs, todayIso) {
  if (todayIso.slice(5, 7) !== '01') return [];
  var year = +todayIso.slice(0, 4) - 1;
  return (rentals.properties || []).filter(function(p) {
    return !(docs || []).some(function(d) { return String(d.taxYear) === String(year) && /schedule e/i.test(d.formType) && String(d.account).indexOf(p.name) !== -1; });
  }).map(function(p) { return { taxYear: year, formType: 'Schedule E', issuer: 'WILLA (Rentals tab)', account: p.name, category: 'Rental' }; });
}

/** Nightly: the renovation and rate-reset flags, and the January Schedule E rows. */
function whCheckHomes_() {
  var cfg = getConfigValues(), sheetId = whText_(cfg['planner_sheet_id']);
  if (!sheetId) return { skipped: 'WILLA not connected' };
  var tabs = whRead_(sheetId), R = tabs[WH_RENTALS_TAB_], O = tabs[WH_OURS_TAB_];
  if (!R && !O) return { skipped: 'no Rentals or Our Homes tab yet' };
  var blocks = whParse_(R ? R.grid : null, O ? O.grid : null);
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var rentals = whRentals_(blocks, today), ours = whOurs_(blocks, {}), names = {};
  try { hmHomes_().forEach(function(h) { names[h.id] = h.nickname || h.name; }); } catch (e) {}
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS), wanted = whFlagsWanted_(rentals, ours, today, names);
  if (flagSheet) upsertKeyedFlags_(flagSheet, WH_PREFIX_, 'Finance', wanted, today);
  var added = 0, link = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit' + (R ? '#gid=' + R.gid : '');
  try {
    var adds = whScheduleE_(rentals, txAllDocs_(), today), sh = adds.length ? getSpreadsheet().getSheetByName(TABS.TAX_DOCUMENTS) : null;
    if (sh) adds.forEach(function(a) {
      var notes = 'From WILLA: rent, expenses, mortgage interest and depreciation for ' + a.taxYear + '.';
      sh.appendRow([Utilities.getUuid(), a.taxYear, a.formType, a.issuer, a.account, a.category, 'not_received', link, '', notes]);
      added++;
    });
  } catch (e) { Logger.log('whCheckHomes_ Schedule E: ' + e.message); }
  return { flags: Object.keys(wanted).length, scheduleE: added };
}
