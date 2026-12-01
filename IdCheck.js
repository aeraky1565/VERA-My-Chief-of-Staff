/**
 * IdCheck.js: no duplicate IDs, and the ones that slip through are raised (Nov 28).
 *
 * WHY. A flag's ID was FLAG-<date>-<2 random digits>: 90 IDs a day, so a night that raises
 * 15–20 flags shares one about 70–90% of the time. Packing items were numbered by counting
 * the day's rows (delete one and the next reuses a number); meal plan rows, important dates,
 * goals and career rows used the time plus a short random number. Two rows with one ID means
 * an Acknowledge, a delete or an edit can land on the wrong one.
 *
 * 1. PREVENT: veraNewId_(prefix) is <prefix>-<yyyyMMdd>-<8 hex from a UUID>: 4 billion a day.
 * 2. RAISE: every night, each tab whose first column is its ID ('ID', or the tab's own
 *    'Trip ID', 'Idea ID', 'Option ID', 'Request ID') is checked. A duplicate raises one flag per
 *    tab, and System › Checks › ID check lists each one: the ID, the rows, and whether
 *    anything else in the sheet points at it.
 * 3. FIX (only when you tap it): the later rows get new IDs, but only when nothing else in the
 *    spreadsheet holds that ID. When something does (a task pointing at a flag, a trip's
 *    rows), VERA shows where and leaves it to you: it never guesses which one is meant.
 */

var IDC_PRIMARY_ = ['id', 'trip id', 'idea id', 'option id', 'request id'];
var IDC_SKIP_ = ['Projects', 'SignalLearning', 'System Log', 'Memory Log', 'Processed Emails', 'CONFIG', 'VERA State', 'VERA Rules'];   // a repeated first column by design, or not a record
var IDC_FLAG_PREFIX_ = 'IDCHECK|', IDC_FLAG_SOURCE_ = 'ID check';

/** A fresh ID: <prefix>-<yyyyMMdd>-<8 hex>. */
function veraNewId_(prefix) {
  var d = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  var hex = typeof Utilities.getUuid === 'function' ? Utilities.getUuid()
    : ('00000000' + Math.floor(Math.random() * 0xffffffff).toString(16)).slice(-8);   // only a test's stand-in Utilities lacks getUuid
  return String(prefix || 'ID') + '-' + d + '-' + hex.replace(/-/g, '').slice(0, 8).toUpperCase();
}

/** A random tail for IDs that start with the time ('LP-' + Date.now()): two saved in the same millisecond no longer match. */
function veraIdTail_(sep) {
  var hex = typeof Utilities.getUuid === 'function' ? Utilities.getUuid().replace(/-/g, '')
    : ('000000' + Math.floor(Math.random() * 0xffffff).toString(16)).slice(-6);   // only a test's stand-in Utilities lacks getUuid
  return (sep || '-') + hex.slice(0, 6);
}
/** Pure: duplicate IDs in one column. ids: the column's values (row 2 first). → [{id, rows: [sheet rows]}] */
function idcDuplicates_(ids) {
  var at = {};
  (ids || []).forEach(function(v, i) { var id = String(v == null ? '' : v).trim(); if (id) (at[id] = at[id] || []).push(i + 2); });
  return Object.keys(at).filter(function(id) { return at[id].length > 1; }).map(function(id) { return { id: id, rows: at[id] }; });
}
/** Pure: is this tab's first column its ID? header: the first cell. */
function idcIsIdColumn_(tab, header) {
  return IDC_SKIP_.indexOf(String(tab)) === -1 && IDC_PRIMARY_.indexOf(String(header || '').trim().toLowerCase()) !== -1;
}
/** Pure: the flags to raise: one per tab with duplicates. */
function idcFlags_(found) {
  var wanted = {};
  (found || []).forEach(function(t) {
    var n = t.dups.length, eg = t.dups[0];
    wanted[IDC_FLAG_PREFIX_ + t.tab] = {
      flag: n + ' duplicate ID' + (n === 1 ? '' : 's') + ' in ' + t.tab,
      reason: eg.id + ' is on rows ' + eg.rows.join(', ') + (n > 1 ? ' (and ' + (n - 1) + ' more)' : '') + '. An edit or delete can land on the wrong row. Fix it in System › Checks › ID check.',
      urgency: 'Medium' };
  });
  return wanted;
}

/** Every tab's duplicate IDs. → [{tab, header, dups: [{id, rows}]}] */
function idcScan_() {
  var out = [];
  getSpreadsheet().getSheets().forEach(function(sh) {
    try {
      var n = sh.getLastRow(), tab = sh.getName();
      if (n < 3) return;
      var header = sh.getRange(1, 1).getValue();
      if (!idcIsIdColumn_(tab, header)) return;
      var dups = idcDuplicates_(sh.getRange(2, 1, n - 1, 1).getValues().map(function(r) { return r[0]; }));
      if (dups.length) out.push({ tab: tab, header: String(header), dups: dups });
    } catch (e) { Logger.log('idcScan_ ' + sh.getName() + ' (non-fatal): ' + e.message); }
  });
  return out;
}

/** Nightly: raise (or settle) one flag per tab with duplicate IDs. */
function checkDuplicateIds_() {
  var found = idcScan_(), flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (flagSheet) upsertKeyedFlags_(flagSheet, IDC_FLAG_PREFIX_, IDC_FLAG_SOURCE_, idcFlags_(found), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
  return { tabs: found.length, ids: found.reduce(function(n, t) { return n + t.dups.length; }, 0) };
}

/** Where else an ID appears: [{tab, row}] outside the duplicated rows of its own column. */
function idcLinksOf_(ss, tab, dup) {
  var out = [];
  try {
    ss.createTextFinder(dup.id).matchEntireCell(true).findAll().forEach(function(r) {
      var t = r.getSheet().getName(), row = r.getRow(), col = r.getColumn();
      if (t === tab && col === 1 && dup.rows.indexOf(row) !== -1) return;
      out.push({ tab: t, row: row });
    });
  } catch (e) { out.push({ tab: '?', row: 0, error: e.message }); }
  return out;
}

/** GET id_check: every duplicate, with where else it's used and whether Fix can do it. */
function webIdCheck_() {
  var ss = getSpreadsheet();
  var tabs = idcScan_().map(function(t) {
    return { tab: t.tab, header: t.header, dups: t.dups.slice(0, 50).map(function(d) {
      var links = idcLinksOf_(ss, t.tab, d);
      return { id: d.id, rows: d.rows, links: links.slice(0, 10), fixable: !links.length };
    }) };
  });
  return { ok: true, tabs: tabs, count: tabs.reduce(function(n, t) { return n + t.dups.length; }, 0) };
}

/** GET id_fix — tab, id: the later rows with that ID get new ones. Refused when anything else uses the ID. */
function webIdFix_(e) {
  var p = (e && e.parameter) || e || {}, tab = String(p.tab || ''), id = String(p.id || '').trim();
  if (!tab || !id) return { ok: false, error: 'Which tab and ID?' };
  return veraLocked_(function() {
    var ss = getSpreadsheet(), sh = ss.getSheetByName(tab);
    if (!sh || !idcIsIdColumn_(tab, sh.getRange(1, 1).getValue())) return { ok: false, error: 'That tab has no ID column VERA checks' };
    var n = sh.getLastRow();
    var dup = idcDuplicates_(sh.getRange(2, 1, Math.max(0, n - 1), 1).getValues().map(function(r) { return r[0]; })).filter(function(d) { return d.id === id; })[0];
    if (!dup) return { ok: true, fixed: 0, note: 'Already unique' };
    var links = idcLinksOf_(ss, tab, dup);
    if (links.length) return { ok: false, error: 'Something else points at ' + id + ' (' + links.slice(0, 3).map(function(l) { return l.tab + ' row ' + l.row; }).join(', ') + '), so VERA won’t guess which row it means. Fix it by hand in the sheet.', links: links };
    var prefix = (id.match(/^([A-Za-z]+)/) || [])[1] || 'ID', changed = [];
    dup.rows.slice(1).forEach(function(r) { var nid = veraNewId_(prefix); sh.getRange(r, 1).setValue(nid); changed.push({ row: r, id: nid }); });
    return { ok: true, tab: tab, id: id, kept: dup.rows[0], changed: changed };
  });
}
