// ============================================================
// VERA — Tax.js
// Finances › Tax: when each document arrived (a Received On column after Notes, stamped the
// first time a document leaves Not received), so next year's copy can say "Usually arrives late
// Jan" and get a Medium flag when it's two weeks later than that. The filing deadline is Apr 15
// of the year after the tax year. Once every document for the year is Verified (or Uploaded) and
// some aren't uploaded yet, the full Home's Needs you says "Send the documents to <preparer>".
// ============================================================

var TX_RECEIVED_COL_ = 11;          // after Notes (TAX_DOCUMENT_HEADERS has 10)
var TX_LATE_DAYS_ = 14;
var TX_FLAG_PREFIX_ = 'tax_late_';
var TX_DONE_ = { verified: true, uploaded: true };

function txYmd_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

/** Pure: a document's match key across years: form, issuer, owner (case and spaces ignored). */
function txKey_(formType, issuer, owner) {
  return [formType, issuer, owner || 'Ahmed'].map(function(x) { return String(x || '').trim().toLowerCase().replace(/\s+/g, ' '); }).join('|');
}

/** Pure: an ISO date a year later (Feb 29 → Feb 28). */
function txNextYear_(iso) {
  var y = Number(iso.slice(0, 4)) + 1, m = iso.slice(5, 7), d = iso.slice(8, 10);
  if (m === '02' && d === '29') d = '28';
  return y + '-' + m + '-' + d;
}

/**
 * Pure: per document, when it usually arrives (last year's copy's Received On, a year on) and
 * how late it is. docs: [{id, taxYear, formType, issuer, owner, status, receivedOn}].
 * → { id: { expected, daysLate } } (daysLate null unless it's still not received and expected has passed)
 */
function txUsual_(docs, todayIso) {
  var last = {};
  (docs || []).forEach(function(d) { if (d.receivedOn) last[String(d.taxYear) + '|' + txKey_(d.formType, d.issuer, d.owner)] = d.receivedOn; });
  var at = function(x) { var p = x.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
  var out = {};
  (docs || []).forEach(function(d) {
    var prev = last[String(Number(d.taxYear) - 1) + '|' + txKey_(d.formType, d.issuer, d.owner)];
    if (!prev) return;
    var expected = txNextYear_(prev), late = Math.round((at(todayIso) - at(expected)) / 86400000);
    out[d.id] = { expected: expected, daysLate: (d.status || 'not_received') === 'not_received' && late > 0 ? late : null };
  });
  return out;
}

/** Pure: "early Jan" / "mid Feb" / "late Jan" for an ISO date. */
function txWhen_(iso) {
  var m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1], d = Number(iso.slice(8, 10));
  return (d <= 10 ? 'early ' : d <= 20 ? 'mid ' : 'late ') + m;
}

/** Pure: the Needs you row for a tax year, or null. prep: the preparer record (may be null). */
function txNeeds_(docs, prep) {
  if (!docs || !docs.length) return null;
  var all = docs.every(function(d) { return TX_DONE_[d.status]; }), left = docs.filter(function(d) { return d.status !== 'uploaded'; }).length;
  if (!all || !left) return null;
  if (prep && /^(filed|complete)$/i.test(String(prep.filingStatus || ''))) return null;
  var who = prep ? (prep.type === 'Accountant' ? (prep.name || prep.firm || 'the preparer') : (prep.software || 'the tax software')) : 'the preparer';
  return { title: 'Send the documents to ' + who, sub: 'All ' + docs.length + ' tax documents are verified · ' + left + ' not uploaded yet' };
}

/** Adds and names Received On on a tab made before it. */
function txEnsureCol_(sh) {
  if (sh.getMaxColumns() < TX_RECEIVED_COL_) sh.insertColumnsAfter(sh.getMaxColumns(), TX_RECEIVED_COL_ - sh.getMaxColumns());
  if (!String(sh.getRange(1, TX_RECEIVED_COL_).getValue() || '').trim()) sh.getRange(1, TX_RECEIVED_COL_).setValue('Received On');
}

/** Stamps Received On (today) the first time a document leaves Not received; clears it when it goes back. */
function txStampReceived_(sh, row, oldStatus, newStatus) {
  if (newStatus === undefined || newStatus === oldStatus) return '';
  txEnsureCol_(sh);
  var cell = sh.getRange(row, TX_RECEIVED_COL_), today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (newStatus === 'not_received') { cell.setValue(''); return ''; }
  if ((oldStatus || 'not_received') === 'not_received' && !txYmd_(cell.getValue(), Session.getScriptTimeZone())) { cell.setValue(today); return today; }
  return '';
}

/** Every document with receivedOn, as webGetTaxDocuments_ reads them. */
function txAllDocs_() {
  var sh = SpreadsheetApp.openById(CONFIG.SHEET_ID).getSheetByName(TABS.TAX_DOCUMENTS);
  if (!sh || sh.getLastRow() < 2) return [];
  var tz = Session.getScriptTimeZone(), n = Math.min(TX_RECEIVED_COL_, sh.getMaxColumns());
  return sh.getRange(2, 1, sh.getLastRow() - 1, n).getValues().filter(function(r) { return r[0]; }).map(function(r) {
    return { id: r[0], taxYear: r[1], formType: r[2], issuer: r[3], account: r[4], category: r[5], status: r[6] || 'not_received', docLink: r[7], owner: r[8] || 'Ahmed', notes: r[9], receivedOn: n >= TX_RECEIVED_COL_ ? txYmd_(r[TX_RECEIVED_COL_ - 1], tz) : '' };
  });
}

/** Nightly: a Medium flag for each document two weeks later than it arrived last year; it closes once received. */
function checkTaxLate_() {
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flagSheet) return { skipped: 'no flags tab' };
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), docs = txAllDocs_(), usual = txUsual_(docs, today), wanted = {};
  docs.forEach(function(d) {
    var u = usual[d.id];
    if (!u || u.daysLate == null || u.daysLate < TX_LATE_DAYS_) return;
    wanted[TX_FLAG_PREFIX_ + d.id] = { flag: '🧾 ' + d.formType + (d.issuer ? ' from ' + d.issuer : '') + ' is ' + u.daysLate + ' days later than last year',
      reason: 'Last year it arrived around ' + u.expected.slice(5) + ' (tax year ' + d.taxYear + ', ' + (d.owner || 'Ahmed') + '). Check the issuer’s site or ask for a copy.', urgency: 'Medium' };
  });
  upsertKeyedFlags_(flagSheet, TX_FLAG_PREFIX_, 'Tax', wanted, today);
  return { late: Object.keys(wanted).length };
}

/** GET tax_needs — the Needs you row for last tax year, or null. */
function webTaxNeeds_() {
  var year = new Date().getFullYear() - 1;
  var docs = txAllDocs_().filter(function(d) { return String(d.taxYear) === String(year); });
  var prep = null; try { prep = webGetTaxPreparer_({ parameter: { year: String(year) } }).preparer; } catch (e) { prep = null; }
  return { ok: true, year: year, row: txNeeds_(docs, prep) };
}

// ============================================================
// Tax returns (Money › Tax, Dec 29): what the CPA said each return pays or costs, against what lands.
// You type one row per return (Federal / a state, whose, refund or due, amount, filed on). VERA reads
// the bank transactions (txReadRows_, Finance.js) and suggests a line with that exact amount — money in
// for a refund, out for an amount due — on or after the filing date. The bank hides who paid, so a
// suggestion is only that: Yes makes it Matched (or Different if the amount isn't the CPA's), Not it
// remembers the line so it isn't suggested again. Stored in the VERA sheet's Tax Returns tab.
// ============================================================

var TR_TAB_ = 'Tax Returns';
var TR_HEADERS_ = ['ID', 'Tax Year', 'Return', 'Whose', 'Kind', 'Amount', 'Filed On', 'Matched Key', 'Matched Amount', 'Matched On', 'Matched Account', 'Not It', 'Updated'];
var TR_CLOSE_ = 0.05;        // a "close" suggestion: within 5% of the CPA's amount
var TR_WINDOW_DAYS_ = 400;   // how long after filing a refund or payment can land

function trSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), TR_TAB_, TR_HEADERS_), TR_HEADERS_); }

/** Pure: one bank line's key: date|description|amount. */
function trKey_(date, desc, amount) { return String(date) + '|' + String(desc || '').trim() + '|' + Number(amount).toFixed(2); }

/** Pure: whole days from a to b (ISO dates). */
function trDays_(a, b) { var p = function(x) { var s = String(x).split('-'); return Date.UTC(+s[0], +s[1] - 1, +s[2]); }; return Math.round((p(b) - p(a)) / 86400000); }

/**
 * Pure: bank lines that could be this return. ret: {taxYear, kind:'refund'|'due', amount, filedOn, notIt:[keys]}.
 * tx: [{date, desc, account, amount}] (amount signed). taken: {key: true} confirmed for other returns.
 * → [{key, date, desc, account, amount, exact}] exact ones first, then by date; at most 3.
 */
function trCandidates_(ret, tx, taken) {
  var want = Math.abs(Number(ret.amount) || 0); if (!want) return [];
  var from = ret.filedOn || (Number(ret.taxYear) + 1) + '-01-01', no = {};
  (ret.notIt || []).forEach(function(k) { no[k] = true; });
  var out = [];
  (tx || []).forEach(function(t) {
    var a = Number(t.amount); if (!isFinite(a) || !t.date) return;
    if (ret.kind === 'due' ? a >= 0 : a <= 0) return;
    var d = trDays_(from, t.date); if (d < 0 || d > TR_WINDOW_DAYS_) return;
    var off = Math.abs(Math.abs(a) - want), exact = off < 0.005;
    if (!exact && off > want * TR_CLOSE_) return;
    var key = trKey_(t.date, t.desc, a);
    if (no[key] || (taken && taken[key])) return;
    out.push({ key: key, date: t.date, desc: t.desc, account: t.account, amount: a, exact: exact });
  });
  return out.sort(function(x, y) { return (y.exact - x.exact) || (x.date < y.date ? -1 : x.date > y.date ? 1 : 0); }).slice(0, 3);
}

/** Pure: a return's state. matched: confirmed at the CPA's amount; different: confirmed at another; possible; waiting. */
function trStatus_(ret, cands) {
  if (ret.matchedKey) return Math.abs(Math.abs(Number(ret.matchedAmount)) - Math.abs(Number(ret.amount))) < 0.005 ? 'matched' : 'different';
  return cands && cands.length ? 'possible' : 'waiting';
}

/** Pure: the year's tiles. → {back, owed, settled, total} */
function trTotals_(rets) {
  var back = 0, owed = 0, settled = 0;
  (rets || []).forEach(function(r) { if (r.kind === 'due') owed += Number(r.amount) || 0; else back += Number(r.amount) || 0; if (r.status === 'matched' || r.status === 'different') settled++; });
  return { back: Math.round(back * 100) / 100, owed: Math.round(owed * 100) / 100, settled: settled, total: (rets || []).length };
}

/** Pure: the empty rows a new tax year starts with (shown, not saved, until filled in). */
function trDrafts_(year) {
  return [{ draft: true, taxYear: String(year), ret: 'Federal', whose: 'Joint', kind: 'refund' }, { draft: true, taxYear: String(year), ret: 'Virginia', whose: 'Joint', kind: 'refund' }];
}

/** Pure: the save message. "Saved: Federal refund $393 for 2025". */
function trSavedText_(r) {
  return 'Saved: ' + r.ret + ' ' + (r.kind === 'due' ? 'amount due' : 'refund') + ' $' + Number(r.amount).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' for ' + r.taxYear;
}

function trRows_() {
  var sh = trSheet_(), tz = Session.getScriptTimeZone();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, TR_HEADERS_.length).getValues().map(function(r, i) {
    if (!r[0]) return null;
    return { id: String(r[0]), row: i + 2, taxYear: String(r[1]), ret: String(r[2] || ''), whose: String(r[3] || ''), kind: String(r[4] || 'refund'), amount: Number(r[5]) || 0,
      filedOn: txYmd_(r[6], tz), matchedKey: String(r[7] || ''), matchedAmount: r[8] === '' ? null : Number(r[8]), matchedOn: txYmd_(r[9], tz), matchedAccount: String(r[10] || ''),
      notIt: String(r[11] || '').split('\n').filter(Boolean) };
  }).filter(Boolean);
}

/** The bank lines VERA can see: [{date, desc, account, amount}], or null when the sheet isn't linked or can't be read. */
function trBankLines_() {
  var id = veraSettingId_('TRANSACTIONS_SHEET_ID');
  if (!id) return null;
  try {
    var tz = Session.getScriptTimeZone();
    return txReadRows_(SpreadsheetApp.openById(id)).map(function(r) {
      // The day the cell means, whatever the time zone (cwDay_, CardWorth.js): the script's zone read a day early.
      var d = r[0] instanceof Date ? cwDay_(r[0]) : String(r[0] || '').slice(0, 10);
      return { date: d, desc: String(r[2] || '').trim(), account: String(r[1] || '').trim(), amount: parseFloat(String(r[5]).replace(/[$,]/g, '')) };
    });
  } catch (e) { Logger.log('Tax returns: transactions read failed — ' + e.message); return null; }
}

/** GET get_tax_returns&year= → {ok, year, returns:[…, status, candidates], drafts, totals, bank:'linked'|'not linked'} */
function webGetTaxReturns_(e) {
  var year = String((e && e.parameter && e.parameter.year) || (new Date().getFullYear() - 1));
  var all = trRows_(), bank = trBankLines_(), taken = {};
  all.forEach(function(r) { if (r.matchedKey) taken[r.matchedKey] = r.id; });
  var rets = all.filter(function(r) { return r.taxYear === year; }).map(function(r) {
    var mine = {}; Object.keys(taken).forEach(function(k) { if (taken[k] !== r.id) mine[k] = true; });
    var cands = r.matchedKey || !bank ? [] : trCandidates_(r, bank, mine);
    var o = Object.assign({}, r, { status: trStatus_(r, cands), candidates: cands }); delete o.row; return o;
  });
  return { ok: true, year: year, returns: rets, drafts: rets.length ? [] : trDrafts_(year), totals: trTotals_(rets), bank: bank ? 'linked' : 'not linked' };
}

/** POST save_tax_return {id?, taxYear, ret, whose, kind, amount, filedOn} */
function webSaveTaxReturn_(e) {
  var p = (e && e.parameter) || {};
  var r = { taxYear: String(p.taxYear || '').trim(), ret: String(p.ret || '').trim(), whose: String(p.whose || 'Joint').trim(), kind: p.kind === 'due' ? 'due' : 'refund',
    amount: Math.abs(parseFloat(String(p.amount || '').replace(/[$,]/g, ''))), filedOn: String(p.filedOn || '').trim() };
  if (!/^\d{4}$/.test(r.taxYear)) return { ok: false, error: 'Pick the tax year.' };
  if (!r.ret) return { ok: false, error: 'Say which return (Federal or the state).' };
  if (!isFinite(r.amount) || r.amount <= 0) return { ok: false, error: 'Type the amount the CPA gave.' };
  if (r.filedOn && !/^\d{4}-\d{2}-\d{2}$/.test(r.filedOn)) return { ok: false, error: 'The filing date should look like 2026-04-24.' };
  var sh = trSheet_(), now = new Date(), rows = trRows_(), id = String(p.id || '');
  var at = id ? rows.filter(function(x) { return x.id === id; })[0] : null;
  if (id && !at) return { ok: false, error: 'That return isn’t there any more.' };
  if (at) sh.getRange(at.row, 2, 1, 6).setValues([[r.taxYear, r.ret, r.whose, r.kind, r.amount, r.filedOn]]), sh.getRange(at.row, 13).setValue(now);
  else { id = Utilities.getUuid(); sh.appendRow([id, r.taxYear, r.ret, r.whose, r.kind, r.amount, r.filedOn, '', '', '', '', '', now]); }
  return { ok: true, id: id, saved: trSavedText_(r) };
}

/** POST delete_tax_return {id} */
function webDeleteTaxReturn_(e) {
  var id = String(((e && e.parameter) || {}).id || ''), at = trRows_().filter(function(x) { return x.id === id; })[0];
  if (!at) return { ok: false, error: 'That return isn’t there any more.' };
  trSheet_().deleteRow(at.row);
  return { ok: true, saved: 'Removed: ' + at.ret + ' for ' + at.taxYear };
}

/** POST tax_return_match {id, op:'confirm'|'notit'|'clear', key, amount, date, account} */
function webTaxReturnMatch_(e) {
  var p = (e && e.parameter) || {}, at = trRows_().filter(function(x) { return x.id === String(p.id || ''); })[0];
  if (!at) return { ok: false, error: 'That return isn’t there any more.' };
  var sh = trSheet_();
  if (p.op === 'confirm') {
    if (!p.key) return { ok: false, error: 'Missing the bank line.' };
    sh.getRange(at.row, 8, 1, 4).setValues([[p.key, Number(p.amount), p.date || '', p.account || '']]);
    var same = Math.abs(Math.abs(Number(p.amount)) - at.amount) < 0.005;
    return { ok: true, saved: same ? 'Matched: ' + at.ret + ' landed ' + (p.date || '') : 'Saved as different: ' + at.ret + ' landed $' + Math.abs(Number(p.amount)).toFixed(2) + ', not $' + at.amount.toFixed(2) };
  }
  if (p.op === 'notit') {
    if (!p.key) return { ok: false, error: 'Missing the bank line.' };
    sh.getRange(at.row, 12).setValue(at.notIt.concat([p.key]).join('\n'));
    return { ok: true, saved: 'Noted: that line isn’t the ' + at.ret + ' ' + (at.kind === 'due' ? 'payment' : 'refund') };
  }
  if (p.op === 'clear') { sh.getRange(at.row, 8, 1, 4).setValues([['', '', '', '']]); return { ok: true, saved: 'Unmatched: ' + at.ret + ' is waiting again' }; }
  return { ok: false, error: 'Unknown action.' };
}
