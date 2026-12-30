// ============================================================
// VERA — PhonePlan.js
// Finances › Day to day › Phone plan (issue #226): the family phone plan, read live from its own
// tracker (Config `phone_plan_sheet_id`). One of us pays the whole bill from Joint; the rest of the
// family pays us back, and that money goes on to Joint. VERA shows this month's split and keeps one
// thing of its own: who has paid back this month ("Phone Paybacks"), marked by tapping.
// ============================================================
//
//   1. THE PHONE TRACKER IS ONLY READ, and BY LABEL: the "Bill due M/D" headings pick the month's
//      column; "Total Plan Due", "Our total", "Credit" and the "Bill N - <who>" rows are found by
//      their text. A row whose label can't be found is worked out from the others, or reported.
//   2. The Budget uses this month's plan total and credit in place of the budget tracker's
//      "Family Plan Payment" and "Family Plan Credit" lines (bgWithPhone_, Budget.js).
// ============================================================

var PHN_TAB_ = 'Phone Paybacks';
var PHN_HEADERS_ = ['Month', 'Payer', 'Amount', 'Received At'];

function phnText_(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
/**
 * A Month cell as 'yyyy-MM'. Sheets turns a typed "2026-12" into a date, and the text compare never
 * matched it again: ticks didn't stick and each tap added a row (Dec 30). Written as text now.
 */
function phnMonth_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()))
    return typeof Utilities !== 'undefined' ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM') : v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2);
  return phnText_(v);
}
function phnNum_(v) { if (typeof v === 'number') return isFinite(v) ? v : null; var s = phnText_(v).replace(/[$,\s]/g, ''); if (!s) return null; var n = parseFloat(s.replace(/[()]/g, '')); return isNaN(n) ? null : (/^\(/.test(s) ? -n : n); }
function phnRound_(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/**
 * Pure: the phone tracker's cells → every month it has, and this month's plan.
 * today: 'YYYY-MM-DD'. people: the two of us, by name (theirs are "our" lines; every other
 * "Bill N - …" row is a family member paying back, one payment per bill).
 * → { ok, month, dueDay, dueLabel, total, ours, credit, members:[{name, amount, ours}], payers:[{name, amount}],
 *     months:[{ month, label, dueDay, people:[{name, amount, ours}], total, bills:[{name, amount, ours}], ours, credit }], missing:[] }
 */
function phnParse_(grid, today, people) {
  grid = grid || []; people = (people || []).map(function(p) { return String(p).toLowerCase(); });
  var head = -1, cols = [];
  for (var r = 0; r < grid.length && head === -1; r++) {
    (grid[r] || []).forEach(function(cell, c) { var m = phnText_(cell).match(/^bill due (\d{1,2})\/(\d{1,2})$/i); if (m) cols.push({ col: c, m: Number(m[1]), d: Number(m[2]) }); });
    if (cols.length) head = r;
  }
  if (head === -1) return { ok: false, error: 'The phone tracker has no “Bill due M/D” headings.' };
  var label = function(row) { for (var c = 0; c < Math.min(row.length, cols[0].col); c++) { var t = phnText_(row[c]); if (t) return t; } return ''; };
  var rowsBy = {}, billRows = [], memberRows = [], inMembers = true;
  for (var i = head + 1; i < grid.length; i++) {
    var row = grid[i] || [], l = label(row), low = l.toLowerCase();
    if (!l) continue;
    if (/^(insurance|total plan due|insurance share|total bill checksum)$/i.test(l)) inMembers = false;
    if (/^bill \d+\s*-\s*/i.test(l)) { billRows.push({ name: l.replace(/^bill \d+\s*-\s*/i, ''), label: l, row: row }); continue; }
    if (rowsBy[low] === undefined) rowsBy[low] = row;
    if (inMembers && !/^if it makes/i.test(l)) memberRows.push({ name: l, row: row });
  }
  var y = Number(String(today).slice(0, 4)), mo = Number(String(today).slice(5, 7));
  var isOurs = function(name) { var n = name.toLowerCase(); return people.some(function(p) { return p && n.indexOf(p) !== -1; }); };
  var missing = [];
  var monthOf = function(c) {
    var at = function(row) { return row ? phnNum_(row[c.col]) : null; };
    var ppl = memberRows.map(function(x) { return { name: x.name, amount: at(x.row), ours: isOurs(x.name) }; }).filter(function(x) { return x.amount != null && (x.amount || x.ours); })
      .map(function(x) { x.amount = phnRound_(x.amount); return x; });
    var bills = billRows.map(function(b) { return { name: b.name, label: b.label, amount: at(b.row), ours: isOurs(b.name) }; }).filter(function(b) { return b.amount != null; })
      .map(function(b) { b.amount = phnRound_(b.amount); return b; });
    var total = at(rowsBy['total plan due']), totalFound = total != null;
    if (total == null) total = ppl.reduce(function(s, x) { return s + x.amount; }, 0);
    var ours = at(rowsBy['our total']);
    if (ours == null) ours = bills.length ? bills.filter(function(b) { return b.ours; }).reduce(function(s, b) { return s + b.amount; }, 0) : ppl.filter(function(x) { return x.ours; }).reduce(function(s, x) { return s + x.amount; }, 0);
    var credit = at(rowsBy['credit']);
    if (credit == null) credit = bills.length ? bills.filter(function(b) { return !b.ours; }).reduce(function(s, b) { return s + b.amount; }, 0) : total - ours;
    return { month: (c.m > mo + 1 ? y - 1 : y) + '-' + String(c.m).padStart(2, '0'), label: phnText_(grid[head][c.col]), dueDay: c.d,
      people: ppl, total: phnRound_(total), totalFound: totalFound, bills: bills, ours: phnRound_(ours), credit: phnRound_(credit) };
  };
  var months = cols.map(monthOf).filter(function(m) { return m.people.length || m.totalFound; });
  if (!months.length) return { ok: false, error: 'The phone tracker has no amounts under its “Bill due” headings.' };
  var cur = months.filter(function(m) { return Number(m.month.slice(5)) === mo && m.totalFound; })[0] || months.filter(function(m) { return m.totalFound; }).slice(-1)[0] || months[months.length - 1];
  if (!cur.totalFound) missing.push('Total Plan Due');
  return { ok: true, month: cur.month, dueDay: cur.dueDay, dueLabel: cur.label, total: cur.total, ours: cur.ours, credit: cur.credit,
    members: cur.people, payers: cur.bills.filter(function(b) { return !b.ours && b.amount; }).map(function(b) { return { name: b.name, amount: b.amount }; }),
    months: months, missing: missing, checks: Math.abs(phnRound_(cur.ours + cur.credit) - cur.total) <= 0.05 };
}

/** The phone tracker's first tab, or null when it isn't connected. */
function phnReadGrid_() {
  var id = '';
  try { id = String((getConfigValues() || {})['phone_plan_sheet_id'] || '').trim(); } catch (e) {}
  if (!id) return null;
  try { var ss = SpreadsheetApp.openById(id); return { grid: ss.getSheets()[0].getDataRange().getValues(), title: ss.getName() }; }
  catch (err) { return { error: 'Can’t open the phone tracker: ' + err.message }; }
}

/** This month's plan, or { configured:false } / { error }. people: the two of us, by name. */
function phnPlan_(people) {
  var g = phnReadGrid_();
  if (!g) return { configured: false };
  if (g.error) return { configured: true, error: g.error };
  var tz = Session.getScriptTimeZone();
  var plan = phnParse_(g.grid, Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), people);
  var name = '';
  try { name = String((getConfigValues() || {})['phone_plan_name'] || '').trim(); } catch (e) {}
  if (plan.ok) plan.name = name || g.title || 'Family phone plan';
  return plan;
}

function phnSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), PHN_TAB_, PHN_HEADERS_), PHN_HEADERS_); }

/** Who has paid back in a month → { '<payer, lower case>': received-at }. */
function phnReceived_(month) {
  var out = {};
  tiRows_(phnSheet_(), PHN_HEADERS_.length).forEach(function(r) {
    if (phnMonth_(r[0]) !== month) return;
    out[phnText_(r[1]).toLowerCase()] = r[3] instanceof Date ? r[3].toISOString() : phnText_(r[3]);
  });
  return out;
}

/** GET phone_plan → { ok, configured, plan, received } */
function webGetPhonePlan_() {
  var people = [];
  try { var t = bgReadTracker_(); if (t.grid) { var m = budgetModel_(t.grid); if (m.ok) people = m.people.map(function(p) { return p.name; }); } } catch (e) {}
  var plan = phnPlan_(people);
  if (plan.configured === false) return { ok: true, configured: false, error: 'The phone tracker isn’t connected (Config phone_plan_sheet_id).' };
  if (plan.error || plan.ok === false) return { ok: true, configured: true, unavailable: true, error: plan.error };
  return { ok: true, configured: true, plan: plan, received: phnReceived_(plan.month) };
}

/** POST phone_payback_mark { month, payer, amount, received } → { ok, receivedAt } */
function webMarkPhonePayback_(body) {
  body = body || {};
  var month = phnText_(body.month), payer = phnText_(body.payer).slice(0, 80);
  if (!/^\d{4}-\d{2}$/.test(month) || !payer) return { ok: false, error: 'Which month and who?' };
  return tiLocked_(function() {
    var sheet = phnSheet_(), rows = tiRows_(sheet, PHN_HEADERS_.length);
    for (var i = rows.length - 1; i >= 0; i--) if (phnMonth_(rows[i][0]) === month && phnText_(rows[i][1]).toLowerCase() === payer.toLowerCase()) sheet.deleteRow(i + 2);
    if (!body.received) return { ok: true, receivedAt: '' };
    var at = tiNow_();
    sheet.appendRow(["'" + month, payer, phnNum_(body.amount) || '', at]);
    return { ok: true, receivedAt: at };
  });
}

// ============================================================
// Updating the tracker from the Verizon bill (Dec 30, full dashboard): ① screenshots are read once
// (nothing kept), ② the account-wide charges & credits get who pays them, then ONE column is written
// in the tracker's own pattern: each line =amount (+ its share of an account-wide item), Insurance
// =total−n×share, Total Plan Due =sum, Insurance Share =total/n, the Verizon total typed in the
// checksum row, and the Bill / Our total / Credit rows copied from the column before. Nothing is
// written unless the lines + account-wide items equal the Verizon total to the cent.
// ============================================================

/** Pure: a 0-based column → its letter (0 → A). */
function phnCol_(c) { var s = ''; c++; while (c > 0) { var m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }

/**
 * Pure: where everything is in the tracker. grid: values; formulas: the same cells' formulas ('' when none).
 * → { ok, head, cols:[{col, label, m, d, written}], people:[{name, row}], insRow, totalRow, shareRow, checkRow,
 *     copyRows:[row] (the Bill rows and their heading, Our total, Credit), error }
 */
function phnLayout_(grid, formulas) {
  grid = grid || []; formulas = formulas || [];
  var head = -1, cols = [];
  for (var r = 0; r < grid.length && head === -1; r++) {
    (grid[r] || []).forEach(function(cell, c) { var m = phnText_(cell).match(/^bill due (\d{1,2})\/(\d{1,2})$/i); if (m) cols.push({ col: c, label: phnText_(cell), m: Number(m[1]), d: Number(m[2]) }); });
    if (cols.length) head = r;
  }
  if (head === -1) return { ok: false, error: 'The phone tracker has no “Bill due M/D” headings.' };
  var out = { ok: true, head: head, cols: cols, people: [], copyRows: [] }, inPeople = true;
  for (var i = head + 1; i < grid.length; i++) {
    var l = phnText_((grid[i] || [])[0]), low = l.toLowerCase();
    if (low === 'insurance') { out.insRow = i; inPeople = false; continue; }
    if (low === 'total plan due') { out.totalRow = i; inPeople = false; continue; }
    if (low === 'insurance share') { out.shareRow = i; continue; }
    if (low === 'total bill checksum') { out.checkRow = i; continue; }
    if (inPeople && l) { out.people.push({ name: l, row: i }); continue; }
    if (out.totalRow != null && i > out.totalRow) {
      var anyF = cols.some(function(c) { return /^=/.test(String((formulas[i] || [])[c.col] || '')); });
      if (anyF && !/^(insurance share|total bill checksum)$/.test(low)) out.copyRows.push(i);
    }
  }
  if (!out.people.length || out.insRow == null || out.totalRow == null || out.shareRow == null) return { ok: false, error: 'The phone tracker’s Insurance, Total Plan Due or Insurance Share row is missing.' };
  cols.forEach(function(c) { c.written = phnNum_((grid[out.totalRow] || [])[c.col]) != null && phnNum_((grid[out.totalRow] || [])[c.col]) !== 0; });
  return out;
}

/** Pure: who paid the account-wide share in a column, from its formulas (the people whose cell uses the share cell). */
function phnSharePayers_(L, formulas, col) {
  var ref = new RegExp('\\b' + phnCol_(col) + String(L.shareRow + 1) + '\\b');
  return L.people.filter(function(p) { return ref.test(String((formulas[p.row] || [])[col] || '')); }).map(function(p) { return p.name; });
}

/**
 * Pure: the next bill to write → { col, label, header (true when the heading must be added), written, prevCol }.
 * redo: the last written bill instead (to fix it; written is true, so Write needs Replace).
 * The column after the last written one: its heading if there is one (an empty "Bill due 1/13" you typed), else the next empty column.
 */
function phnNextCol_(L, redo) {
  var written = L.cols.filter(function(c) { return c.written; }), last = written[written.length - 1];
  if (!last) return { error: 'The phone tracker has no month written yet.' };
  // Fixing the bill just written: that column again, its pattern taken from the month before it.
  if (redo) { var before = written[written.length - 2]; return before ? { col: last.col, label: last.label, header: false, written: true, prevCol: before.col } : { error: 'There’s no earlier month to copy the pattern from.' }; }
  var after = L.cols.filter(function(c) { return c.col > last.col; })[0];
  var m = last.m % 12 + 1, label = 'Bill due ' + m + '/' + last.d;
  if (after) return { col: after.col, label: after.label, header: false, written: after.written, prevCol: last.col };
  return { col: Math.max.apply(null, L.cols.map(function(c) { return c.col; })) + 1, label: label, header: true, written: false, prevCol: last.col };
}

/** Pure: a money amount as it goes in a formula (2 decimals, no trailing zeros). */
function phnF_(n) { return String(Math.round(Number(n) * 100) / 100); }

/**
 * Pure: the column's cells. input: { lines:[{person, amount}], items:[{name, amount, payers:[names]}], total }.
 * The first item named like insurance uses the tracker's Insurance rows (share = amount ÷ n, each payer +(n/k)×share);
 * any other item goes into its payers' cells as +amount/k. → { ok, cells:[{row, value}], sum, error }
 */
function phnColumnCells_(L, formulas, at, input) {
  var n = L.people.length, col = phnCol_(at.col), share = col + String(L.shareRow + 1);
  var lines = input.lines || [], items = input.items || [], byName = {};
  for (var i = 0; i < lines.length; i++) {
    var who = phnText_(lines[i].person), amt = phnNum_(lines[i].amount);
    if (!who) continue;   // left out on purpose
    if (!L.people.some(function(p) { return p.name === who; })) return { ok: false, error: '“' + who + '” isn’t one of the people in the tracker.' };
    if (amt == null) return { ok: false, error: 'A number is missing for ' + who + '.' };
    byName[who] = (byName[who] || 0) + amt;
  }
  var missing = L.people.filter(function(p) { return byName[p.name] == null; }).map(function(p) { return p.name; });
  if (missing.length) return { ok: false, error: 'No line for ' + missing.join(', ') + ' on the bill. Pick whose line each one is.' };
  var ins = null, extra = {}, sum = 0;
  Object.keys(byName).forEach(function(k) { sum += byName[k]; });
  for (var j = 0; j < items.length; j++) {
    var it = items[j], a = phnNum_(it.amount), pays = (it.payers || []).filter(function(x) { return L.people.some(function(p) { return p.name === x; }); });
    if (a == null) return { ok: false, error: 'A number is missing for ' + (phnText_(it.name) || 'an account-wide item') + '.' };
    if (!pays.length) return { ok: false, error: 'Pick who pays ' + (phnText_(it.name) || 'the account-wide item') + '.' };
    sum += a;
    if (!ins && /insur/i.test(it.name)) { ins = { amount: a, payers: pays }; continue; }
    pays.forEach(function(x) { (extra[x] = extra[x] || []).push(phnF_(a) + '/' + pays.length); });
  }
  var total = phnNum_(input.total);
  if (total == null) return { ok: false, error: 'The bill total from the Verizon app is missing.' };
  if (Math.abs(phnRound_(sum) - phnRound_(total)) > 0.005) return { ok: false, sum: phnRound_(sum), error: 'The lines and account-wide items add up to ' + phnMoney_(sum) + ', the Verizon total is ' + phnMoney_(total) + ' (' + phnMoney_(Math.abs(sum - total)) + ' apart). Check a number.' };
  var insAmt = ins ? ins.amount : 0, k = ins ? ins.payers.length : 0;
  var cells = L.people.map(function(p) {
    var f = '=' + phnF_(byName[p.name]);
    if (ins && ins.payers.indexOf(p.name) !== -1) f += k === n ? '+' + share : '+' + (n % k === 0 ? String(n / k) : '(' + n + '/' + k + ')') + '*' + share;
    (extra[p.name] || []).forEach(function(x) { f += '+' + x; });
    return { row: p.row, value: f };
  });
  cells.push({ row: L.insRow, value: '=' + phnF_(insAmt) + '-' + n + '*' + share });
  cells.push({ row: L.totalRow, value: '=sum(' + col + (L.people[0].row + 1) + ':' + col + (L.insRow + 1) + ')' });
  cells.push({ row: L.shareRow, value: '=' + phnF_(insAmt) + '/' + n });
  if (L.checkRow != null) cells.push({ row: L.checkRow, value: phnRound_(total) });
  var from = phnCol_(at.prevCol);
  L.copyRows.forEach(function(r) {
    var f = String((formulas[r] || [])[at.prevCol] || '');
    if (/^=/.test(f)) cells.push({ row: r, value: f.replace(new RegExp('\\b' + from + '(\\d+)\\b', 'g'), col + '$1') });
  });
  return { ok: true, cells: cells, sum: phnRound_(sum) };
}
function phnMoney_(n) { return '$' + (Math.round(Number(n) * 100) / 100).toFixed(2); }

/** The tracker for writing: { sheet, grid, formulas, L } or { error }. */
function phnOpenForWrite_() {
  var id = '';
  try { id = String((getConfigValues() || {})['phone_plan_sheet_id'] || '').trim(); } catch (e) {}
  if (!id) return { error: 'The phone tracker isn’t connected (Config phone_plan_sheet_id).' };
  try { var sh = SpreadsheetApp.openById(id).getSheets()[0], rg = sh.getDataRange(); var grid = rg.getValues(), formulas = rg.getFormulas(); }
  catch (err) { return { error: 'Can’t open the phone tracker: ' + err.message }; }
  var L = phnLayout_(grid, formulas);
  return L.ok ? { sheet: sh, grid: grid, formulas: formulas, L: L } : { error: L.error };
}

/** GET phone_bill_next → { ok, label, written, people:[names], items:[{name, payers}] } — what the update writes next, and last time's choice. */
function webPhoneBillNext_() {
  var t = phnOpenForWrite_(); if (t.error) return { ok: false, error: t.error };
  var at = phnNextCol_(t.L); if (at.error) return { ok: false, error: at.error };
  var last = phnNextCol_(t.L, true);
  return { ok: true, label: at.label, written: !!at.written, lastLabel: last.error ? '' : last.label, people: t.L.people.map(function(p) { return p.name; }),
    lastPayers: phnSharePayers_(t.L, t.formulas, at.prevCol), lastInsurance: phnNum_((t.grid[t.L.shareRow] || [])[at.prevCol]) * t.L.people.length || null };
}

/**
 * Pure: the AI's reading → lines matched to the tracker's people. A Verizon line is matched when its name
 * contains a person's name (or the other way round); anything else is left for you to pick.
 */
function phnMatchLines_(read, people) {
  var used = {};
  var lines = (read.lines || []).map(function(x) {
    var nm = phnText_(x.name), low = nm.toLowerCase(), hit = '';
    people.forEach(function(p) { var pl = p.toLowerCase(); if (!hit && !used[p] && (low.indexOf(pl) !== -1 || (low && pl.indexOf(low) !== -1))) hit = p; });
    if (hit) used[hit] = true;
    return { label: nm.slice(0, 60), amount: phnNum_(x.amount), person: hit };
  });
  var items = (read.accountWide || []).map(function(x) { return { name: phnText_(x.name).slice(0, 60) || 'Account-wide', amount: phnNum_(x.amount) }; });
  return { lines: lines, items: items, total: phnNum_(read.total), unsure: Array.isArray(read.unsure) ? read.unsure.slice(0, 10).map(phnText_) : [] };
}

/** POST phone_bill_read { files:[{imageBase64, mime}] } → { ok, lines, items, total, unsure } (nothing kept). */
function webPhoneBillRead_(body) {
  var files = ((body && body.files) || []).slice(0, 3).map(function(f) { return { b64: String(f.imageBase64 || '').replace(/^data:[^,]+,/, ''), mime: String(f.mime || 'image/jpeg').toLowerCase().replace('image/jpg', 'image/jpeg') }; })
    .filter(function(f) { return f.b64; });
  if (!files.length) return { ok: false, error: 'Add a screenshot of the bill first.' };
  if (files.some(function(f) { return f.b64.length > 14000000; })) return { ok: false, error: 'A screenshot is over 10 MB.' };
  var t = phnOpenForWrite_(); if (t.error) return { ok: false, error: t.error };
  var prompt = 'These are screenshots of one issued Verizon family-plan bill. Read it exactly as written.\n' +
    'Return ONLY JSON (no markdown): {"lines":[{"name":"the line\'s name as shown","amount":number}],"accountWide":[{"name":"each item under Account-wide charges & credits","amount":number (credits negative)}],"total":number (the bill total),"unsure":["anything you could not read with confidence"]}.\n' +
    'One entry per phone line with that line\'s total for this bill. Do not add anything that is not on the bill. Do not guess: if a digit is unclear, give your best reading and list it in unsure.';
  var content = files.map(function(f) { return { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.b64 } }; }).concat([{ type: 'text', text: prompt }]);
  var res;
  try { res = veraAiFetch_('phone_bill_read', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 1200, messages: [{ role: 'user', content: content }] }) }); }
  catch (e) { return { ok: false, error: 'Couldn’t read it right now (' + e.message + '). You can type the numbers instead.' }; }
  if (res.getResponseCode() !== 200) return { ok: false, error: 'Couldn’t read it right now (HTTP ' + res.getResponseCode() + '). You can type the numbers instead.' };
  var got = null;
  try { var txt = (JSON.parse(res.getContentText()).content || []).map(function(c) { return c.text || ''; }).join(''); var m = txt.match(/\{[\s\S]*\}/); got = m ? JSON.parse(m[0]) : null; } catch (e) {}
  if (!got || !Array.isArray(got.lines) || !got.lines.length) return { ok: false, error: 'VERA couldn’t find the phone lines in that. Try the bill’s breakdown screen, or type the numbers.' };
  return Object.assign({ ok: true }, phnMatchLines_(got, t.L.people.map(function(p) { return p.name; })));
}

/** POST phone_bill_write { label, redo, lines:[{person, amount}], items:[{name, amount, payers}], total, replace } → { ok, saved } (redo: fix the last bill written) */
function webPhoneBillWrite_(body) {
  body = body || {};
  return tiLocked_(function() {
    var t = phnOpenForWrite_(); if (t.error) return { ok: false, error: t.error };
    var at = phnNextCol_(t.L, !!body.redo); if (at.error) return { ok: false, error: at.error };
    if (phnText_(body.label) && phnText_(body.label) !== at.label) return { ok: false, error: 'The tracker changed: the next bill is now ' + at.label + '. Open it again.' };
    if (at.written && !body.replace) return { ok: false, written: true, error: at.label + ' is already in the sheet. Replace it, or keep the one there.' };
    var r = phnColumnCells_(t.L, t.formulas, at, body);
    if (!r.ok) return r;
    if (at.header) t.sheet.getRange(t.L.head + 1, at.col + 1).setValue(at.label);
    r.cells.forEach(function(c) { var cell = t.sheet.getRange(c.row + 1, at.col + 1); if (typeof c.value === 'string' && /^=/.test(c.value)) cell.setFormula(c.value); else cell.setValue(c.value); });
    var items = (body.items || []).map(function(it) { return phnText_(it.name) + ' ' + phnMoney_(phnNum_(it.amount)) + ' (' + (it.payers || []).join(', ') + ')'; }).join('; ');
    return { ok: true, label: at.label, saved: (at.written ? 'Replaced ' : 'Saved ') + at.label + ' in the phone tracker: ' + t.L.people.length + ' lines' + (items ? ', ' + items : '') + ', total ' + phnMoney_(phnNum_(body.total)) + ' matches Verizon.' };
  });
}
