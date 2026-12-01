// ============================================================
// VERA — PhotoRead.js  (issue #260, phase 2: photos without AI)
// ============================================================
//
// Every photo reader (receipts, grocery runs, Uber receipts, eye prescriptions, gift cards,
// coupons, schedules, flyers) goes through prRead_:
//
//   1. OCR    Google Drive turns the photo into text (free, no AI): the photo is uploaded into
//             the "_VERA check" folder as a Google Doc, its text read, and the copy deleted.
//   2. AI     the reader's own AI call, exactly as before (veraAiFetch_ in AiGateway.js).
//   3. learn  when AI answered and OCR found text, VERA pairs the two and keeps what it can
//             reuse as rules (store names, item lines, the label before a card number) in the
//             hidden "VERA Rules" tab. A rule is kept only if reading the same text with it gives
//             the AI's answer back.
//   4. no AI  when AI is off, failing or "Never AI" is set for Photos, the answer is built from
//             the OCR text by the plain readers below plus the learned rules, and marked
//             source 'learned' (a rule was used) or 'rules' (patterns only) so the screen says
//             "Read without AI · check each field".
//
// The Rules tab keeps results and patterns only: no photo and no full receipt text.
// Columns: Kind | Key | Rule | Source | Used | Right | Corrected | Last used | Status
//   kind    store (a header line → the store) · line (an item line → name, food, kind)
//           · field (a store's label before its card number, PIN or code)
//   status  active · check (corrected once) · review (corrected twice in a row: not applied
//           until an AI read or your save agrees with it again)

var PR_RULES_TAB_ = 'VERA Rules';
var PR_HEADERS_ = ['Kind', 'Key', 'Rule', 'Source', 'Used', 'Right', 'Corrected', 'Last used', 'Status'];
var PR_KINDS_ = ['store', 'line', 'field', 'phrase', 'email', 'sender'];   // email, sender: emails without AI (EmailNoAi.js, phase 4)   // phrase: Chat without AI (ChatNoAi.js, phase 3)
var PR_MAX_RULES_ = 3000;                 // a safety stop; a year is expected to need under 100
var PR_CACHE_KEY_ = 'PR_RULES_V1';
var PR_CACHE_SECS_ = 6 * 3600;
var PR_OCR_MIMES_ = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
var PR_MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
var PR_MON_ = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
function prMon_(w) { return PR_MONTHS_[String(w || '').toLowerCase().slice(0, 3)]; }
var PR_SKIP_LINE_ = /\b(sub\s*-?total|total|tax|change|cash|visa|master\s*card|mastercard|amex|discover|debit|credit|balance|tender|payment|card\s*#|auth|approv|saving|discount|coupon|bag fee|you saved|points|member|thank|receipt|cashier|register|store\s*#|tel|phone|www\.|\.com|items? sold|ref\b|trans|chip|aid\b|account)\b/i;

// ---- OCR -----------------------------------------------------------------------------

/**
 * Drive OCR: the photo's text, or '' with why. The temporary Google Doc is always deleted,
 * even when reading it fails. → { ok, text, ms, error }
 */
function veraOcr_(b64, mime) {
  var t0 = Date.now(), data = String(b64 || '').replace(/^data:[^,]+,/, ''), m = String(mime || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!data) return { ok: false, text: '', ms: 0, error: 'No file.' };
  if (PR_OCR_MIMES_.indexOf(m) === -1) return { ok: false, text: '', ms: 0, error: 'Not a photo or PDF.' };
  var id = '', text = '', err = '';
  try {
    var folder = '';
    try { folder = veraDriveFolderId_('check'); } catch (e) {}
    var meta = { name: 'VERA OCR ' + new Date().toISOString(), mimeType: 'application/vnd.google-apps.document' };
    if (folder) meta.parents = [folder];
    var blob = Utilities.newBlob(Utilities.base64Decode(data), m, 'ocr');
    id = Drive.Files.create(meta, blob, { ocrLanguage: 'en', fields: 'id' }).id;
    text = DocumentApp.openById(id).getBody().getText() || '';
  } catch (e) {
    err = String(e && e.message || e).slice(0, 200);
  } finally {
    if (id) { try { Drive.Files.remove(id); } catch (e2) { err = err || ('The OCR copy could not be deleted: ' + String(e2 && e2.message || e2).slice(0, 120)); } }
  }
  try { if (typeof recordApiHealth_ === 'function') recordApiHealth_('drive:ocr', !err, err); } catch (e3) {}
  return { ok: !err && !!text.trim(), text: String(text).slice(0, 20000), ms: Date.now() - t0, error: err };
}

// ---- small pure helpers ----------------------------------------------------------------

function prStr_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
function prLines_(text) { return String(text || '').split(/\r?\n/).map(function(l) { return prStr_(l, 300); }).filter(String); }

/** Pure: a line's fingerprint: lowercase letters and spaces only (prices, codes and counts dropped). '' if under 3 letters. */
function prLineKey_(s) {
  var k = String(s || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return k.replace(/ /g, '').length >= 3 ? k : '';
}

/** Pure: "$1,234.50" / "12.99-" → 1234.5 / -12.99; null when it isn't money. */
function prMoney_(s) {
  var t = String(s == null ? '' : s).replace(/,/g, ''), m = t.match(/(-?)\$?\s?(\d+\.\d{2})(-?)/);
  if (!m) return null;
  var n = Number(m[2]); return m[1] || m[3] ? -n : n;
}

function prPad_(n) { return (n < 10 ? '0' : '') + n; }
function prYmd_(y, mo, d) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return '';
  var dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCMonth() === mo - 1 ? y + '-' + prPad_(mo) + '-' + prPad_(d) : '';
}

/**
 * Pure: every date in a piece of text → [{ymd, at}] in order. Reads 12/01/2026, 12/1/26,
 * 2026-12-01, Dec 1, 2026, December 1 and 1 Dec 2026. A date without a year takes today's
 * year (or last year when past is set and it would be in the future).
 */
function prDates_(text, today, past) {
  var s = String(text || ''), out = [], ty = Number(String(today || '').slice(0, 4)) || new Date().getFullYear();
  var noYear = function(mo, d) {
    var ymd = prYmd_(ty, mo, d);
    if (past && ymd && today && ymd > today) ymd = prYmd_(ty - 1, mo, d);
    return ymd;
  };
  var add = function(ymd, at) { if (ymd && !out.some(function(x) { return x.at === at; })) out.push({ ymd: ymd, at: at }); };
  var re, m;
  re = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = re.exec(s))) add(prYmd_(+m[1], +m[2], +m[3]), m.index);
  re = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  while ((m = re.exec(s))) {
    if (!m[3] && /\d\/\d+\s*(oz|lb|ct)/i.test(s.slice(m.index, m.index + 12))) continue;
    var y = m[3] ? +m[3] : 0; if (y && y < 100) y += 2000;
    add(y ? prYmd_(y, +m[1], +m[2]) : noYear(+m[1], +m[2]), m.index);
  }
  re = new RegExp('\\b' + PR_MON_ + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2})\\b)?', 'gi');
  while ((m = re.exec(s))) add(m[3] ? prYmd_(+m[3], prMon_(m[1]), +m[2]) : noYear(prMon_(m[1]), +m[2]), m.index);
  re = new RegExp('\\b(\\d{1,2})\\s+' + PR_MON_ + '\\.?,?\\s+(20\\d{2})\\b', 'gi');
  while ((m = re.exec(s))) add(prYmd_(+m[3], prMon_(m[2]), +m[1]), m.index);
  return out.sort(function(a, b) { return a.at - b.at; });
}

/** Pure: the first "header" line (a store or brand name): letters, not an address, phone, date or web line. */
function prHeaderLine_(lines) {
  for (var i = 0; i < Math.min(lines.length, 8); i++) {
    var l = lines[i];
    if (!prLineKey_(l)) continue;
    if (/^\d+\s+\w+/.test(l) || /\b(st|street|ave|avenue|rd|road|blvd|suite|pkwy|hwy|dr)\b\.?/i.test(l) && /\d/.test(l)) continue;
    if (/\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/.test(l) || /www\.|\.com|https?:/i.test(l)) continue;
    if (/^(welcome|thank|receipt|gift card|e-?gift|coupon|store\s*#)/i.test(l)) continue;
    return l;
  }
  return '';
}

/** Pure: Title Case for a store read off a header ("TRADER JOE'S" → "Trader Joe's"). */
function prTitle_(s) {
  return prStr_(s, 60).toLowerCase().replace(/(^|[\s\-\/])([a-z])/g, function(x, a, b) { return a + b.toUpperCase(); });
}

/** Pure: the store: a learned header rule, then one of your stores named in the top lines, then the header. */
function prStore_(lines, rules, stores) {
  var header = prHeaderLine_(lines), key = prLineKey_(header), rule = prRuleFor_(rules, 'store', key);
  if (rule && rule.store) return { store: rule.store, key: key, learned: true };
  var top = lines.slice(0, 8).join(' ');
  for (var i = 0; i < (stores || []).length; i++) {
    if (typeof gqStoreMatch_ === 'function' && lines.slice(0, 8).some(function(l) { return gqStoreMatch_(l, [stores[i]]); })) return { store: stores[i], key: key, known: true };
    var k = prLineKey_(stores[i]); if (k && (' ' + prLineKey_(top) + ' ').indexOf(' ' + k + ' ') !== -1) return { store: stores[i], key: key, known: true };
  }
  return { store: header ? prTitle_(header) : '', key: key };
}

/** Pure: the list entry an item is, or ''. */
function prMatch_(name, list) {
  var n = prLineKey_(name); if (!n) return '';
  var hit = '';
  (list || []).some(function(x) {
    var k = prLineKey_(x); if (!k) return false;
    if (k === n || (' ' + n + ' ').indexOf(' ' + k + ' ') !== -1 || (' ' + k + ' ').indexOf(' ' + n + ' ') !== -1) { hit = String(x); return true; }
    return false;
  });
  return hit;
}

// ---- the rules ------------------------------------------------------------------------

/** Pure: Rules tab rows → { store: {key: entry}, line: {}, field: {} }; entry = {rule, source, used, right, corrected, last, status, row}. */
function prRulesIndex_(rows) {
  var out = { store: {}, line: {}, field: {}, phrase: {}, email: {}, sender: {} };
  (rows || []).forEach(function(r, i) {
    var kind = String(r[0] || '').trim(), key = String(r[1] || '').trim();
    if (PR_KINDS_.indexOf(kind) === -1 || !key) return;
    var rule = null; try { rule = JSON.parse(String(r[2] || '')); } catch (e) { rule = null; }
    if (!rule || typeof rule !== 'object') return;
    out[kind][key] = { rule: rule, source: String(r[3] || ''), used: Number(r[4]) || 0, right: Number(r[5]) || 0, corrected: Number(r[6]) || 0,
      last: String(r[7] || '').slice(0, 10), status: String(r[8] || 'active'), row: i + 2 };
  });
  return out;
}

/** Pure: a rule's answer when it may be applied (not waiting for review), else null. */
function prRuleFor_(rules, kind, key) {
  var e = key && rules && rules[kind] && rules[kind][key];
  return e && e.status !== 'review' ? e.rule : null;
}

/** Pure: do two rule answers say the same thing? */
function prSameRule_(a, b) {
  var ks = {}; Object.keys(a || {}).concat(Object.keys(b || {})).forEach(function(k) { ks[k] = 1; });
  return Object.keys(ks).every(function(k) { return String((a || {})[k] == null ? '' : a[k]).toLowerCase() === String((b || {})[k] == null ? '' : b[k]).toLowerCase(); });
}

/**
 * Pure: one rule after an event. ev = 'learn' (AI's answer) | 'you' (your save) | 'used' (applied
 * in a no-AI read). Agreeing is Right and makes it active; a different answer replaces it, counts as
 * Corrected and moves active → check → review (two corrections in a row).
 */
function prRuleMerge_(cur, up, today) {
  if (!cur) {
    if (up.ev === 'used' || up.ev === 'wrong' || !up.rule) return null;
    return { rule: up.rule, source: up.source || '', used: 0, right: 0, corrected: 0, last: today, status: 'active' };
  }
  var o = { rule: cur.rule, source: cur.source, used: cur.used || 0, right: cur.right || 0, corrected: cur.corrected || 0, last: today, status: cur.status || 'active' };
  if (up.ev === 'used') { o.used++; return o; }
  if (up.ev === 'wrong') { o.used++; o.corrected++; o.status = o.status === 'active' ? 'check' : 'review'; return o; }   // applied and turned down
  if (prSameRule_(cur.rule, up.rule)) { o.right++; o.status = 'active'; return o; }
  o.rule = up.rule; o.source = up.source || o.source; o.corrected++;
  o.status = o.status === 'active' ? 'check' : 'review';
  return o;
}

function prRulesSheet_(create) {
  var ss = getSpreadsheet(), sh = ss.getSheetByName(PR_RULES_TAB_);
  if (!sh && create) {
    sh = ensureSheet(ss, PR_RULES_TAB_, PR_HEADERS_);
    try { sh.getRange(1, 1, sh.getMaxRows(), 3).setNumberFormat('@'); } catch (e) {}
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

var _prRules_ = null;
/** The learned rules (cached 6 hours; any write clears the cache). */
function prRules_() {
  if (_prRules_) return _prRules_;
  var cache = null, hit = null;
  try { cache = CacheService.getScriptCache(); hit = cache.get(PR_CACHE_KEY_); } catch (e) {}
  if (hit) { try { _prRules_ = JSON.parse(hit); return _prRules_; } catch (e) {} }
  var rows = [];
  try { var sh = prRulesSheet_(false); if (sh && sh.getLastRow() >= 2) rows = sh.getRange(2, 1, sh.getLastRow() - 1, PR_HEADERS_.length).getValues(); } catch (e) { Logger.log('prRules_: ' + e.message); }
  _prRules_ = prRulesIndex_(rows);
  try { var s = JSON.stringify(_prRules_); if (cache && s.length < 90000) cache.put(PR_CACHE_KEY_, s, PR_CACHE_SECS_); } catch (e) {}
  return _prRules_;
}

/** Saves rule events [{kind, key, rule, source, ev}] to the Rules tab. Never throws. → rows changed. */
function prRulesSave_(ups) {
  ups = (ups || []).filter(function(u) { return u && PR_KINDS_.indexOf(u.kind) !== -1 && u.key; });
  if (!ups.length) return 0;
  var lock = null;
  try {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) return 0;
    var sh = prRulesSheet_(true), last = sh.getLastRow(), today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var rows = last >= 2 ? sh.getRange(2, 1, last - 1, PR_HEADERS_.length).getValues() : [];
    var idx = prRulesIndex_(rows), changed = 0, fresh = [];
    ups.forEach(function(u) {
      var cur = idx[u.kind][u.key] || null, next = prRuleMerge_(cur, u, today);
      if (!next) return;
      var row = [u.kind, u.key, JSON.stringify(next.rule), next.source, next.used, next.right, next.corrected, next.last, next.status];
      if (cur && cur.row) { sh.getRange(cur.row, 1, 1, row.length).setValues([row]); }
      else if (rows.length + fresh.length < PR_MAX_RULES_) { fresh.push(row); next.row = 0; }
      else return;
      idx[u.kind][u.key] = next;
      changed++;
    });
    if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, PR_HEADERS_.length).setNumberFormat('@').setValues(fresh);
    _prRules_ = null;
    try { CacheService.getScriptCache().remove(PR_CACHE_KEY_); } catch (e) {}
    return changed;
  } catch (e) {
    Logger.log('prRulesSave_ (non-fatal): ' + e.message);
    return 0;
  } finally {
    try { if (lock) lock.releaseLock(); } catch (e) {}
  }
}

/** Pure: how much has been learned, for the AI page: { stores, lines, fields, active, review }. */
function prRulesCounts_(rules) {
  var out = { stores: 0, lines: 0, fields: 0, phrases: 0, emails: 0, senders: 0, active: 0, review: 0 };
  PR_KINDS_.forEach(function(k) {
    Object.keys((rules || {})[k] || {}).forEach(function(key) {
      out[{ store: 'stores', line: 'lines', field: 'fields', phrase: 'phrases', email: 'emails', sender: 'senders' }[k]]++;
      if (rules[k][key].status === 'review') out.review++; else out.active++;
    });
  });
  return out;
}

// ---- the plain readers (OCR text → the same shape AI returns) -------------------------------

/**
 * Pure: a receipt's lines → [{key, desc, price, qty}]. An item is "description … price" on one
 * line, or a description line followed by a price-only line. Totals, tax and payment lines are skipped.
 */
function prReceiptLines_(lines) {
  var out = [], pend = '';
  lines.forEach(function(l) {
    var m = l.match(/^(.*?)\s*(-?\$?\d{1,4}(?:,\d{3})*\.\d{2}-?)\s*[A-Z]{0,2}\s*$/);
    if (m) {
      var desc = m[1] || pend; pend = '';
      if (!prLineKey_(desc) || PR_SKIP_LINE_.test(desc) || PR_SKIP_LINE_.test(l)) return;
      var price = prMoney_(m[2]); if (price == null || price <= 0) return;
      var q = desc.match(/^(\d{1,2})\s*[x@]\s*|\s(\d{1,2})\s*@\s*\$?\d/i);
      out.push({ key: prLineKey_(desc), desc: desc, price: price, qty: q ? Number(q[1] || q[2]) : null });
    } else {
      pend = prLineKey_(l) && !PR_SKIP_LINE_.test(l) ? l : '';
    }
  });
  return out.slice(0, 100);
}

/** Pure: a plain item name from a receipt line ("KS ORG BANANAS 3LB 4011" → "ks org bananas"). */
function prItemName_(desc) {
  var n = String(desc || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (typeof normalizeItemName_ === 'function') n = normalizeItemName_(n) || n;   // "2 lb", "12 ct" and the like first
  return n.replace(/\$?\d+(\.\d+)?/g, ' ').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Pure: a receipt read without AI → { obj: {store, date, total, items:[{name, qty, price, food, kind, match, rk, rn}]}, unsure, learned, used }.
 * opts: { stores: your store names, list: list entries to match, today }.
 */
function prReceipt_(text, rules, opts) {
  opts = opts || {};
  var lines = prLines_(text), used = [], learned = false, unsure = [];
  var st = prStore_(lines, rules, opts.stores);
  if (st.learned) { learned = true; used.push({ kind: 'store', key: st.key }); }
  else if (!st.known) unsure.push('store');
  var dates = prDates_(text, opts.today, true).filter(function(d) { return !opts.today || d.ymd <= opts.today; }), date = dates.length ? dates[0].ymd : '';
  if (!date) unsure.push('date');
  var total = null;
  lines.forEach(function(l) {
    if (/\b(grand\s+total|total|amount\s+due|balance\s+(due|to\s+pay))\b/i.test(l) && !/sub\s*-?total|total\s+(tax|saving|discount)|items?/i.test(l)) {
      var v = prMoney_(l); if (v != null && v > 0 && (total == null || v > total)) total = v;
    }
  });
  if (total == null) unsure.push('total');
  var items = prReceiptLines_(lines).map(function(x) {
    var r = prRuleFor_(rules, 'line', x.key), name, food, kind;
    if (r && r.name) { name = r.name; food = r.food !== false; kind = r.kind || (food ? 'grocery' : 'supply'); learned = true; used.push({ kind: 'line', key: x.key }); }
    else { name = prItemName_(x.desc); var aisle = typeof pantryAisle_ === 'function' ? pantryAisle_(name) : 'Other'; food = aisle !== 'Household'; kind = food ? 'grocery' : 'supply'; }
    return { name: name, qty: x.qty, price: x.price, food: food, kind: kind, match: prMatch_(name, opts.list), rk: x.key, rn: name, ruled: !!(r && r.name) };
  }).filter(function(x) { return x.name; });
  return { obj: { store: st.store, date: date, total: total, items: items }, unsure: unsure, learned: learned, used: used };
}

/** Pure: an eye prescription read without AI → { obj: {odSph…, exam, expires, doctor, lens, wear}, unsure }. */
function prEyeRx_(text, kind) {
  var lines = prLines_(String(text || '').replace(/[−–]/g, '-')), o = {}, unsure = [];
  var eyeOf = function(l) {
    if (/^\s*(o\.?\s?d\.?|r\.?e\.?|r(ight)?)\b[\s:.]/i.test(l)) return 'od';
    if (/^\s*(o\.?\s?s\.?|l\.?e\.?|l(eft)?)\b[\s:.]/i.test(l)) return 'os';
    return '';
  };
  lines.forEach(function(l) {
    var eye = eyeOf(l); if (!eye || o[eye + 'Sph'] != null) return;
    var rest = l.replace(/^\s*\S+/, ' ');
    var toks = rest.match(/[+\-]?\d{1,2}\.\d{1,2}|\bpl(ano)?\b|\bx\s?\d{1,3}\b|\b\d{1,3}\b(?!\.\d)/gi) || [];
    var pows = [], axis = null, bc = null, dia = null;
    toks.forEach(function(t) {
      var s = t.replace(/\s/g, '');
      if (/^pl/i.test(s)) { pows.push('0.00'); return; }
      if (/^x?\d{1,3}$/i.test(s)) { var a = Number(s.replace(/x/i, '')); if (axis == null && a >= 0 && a <= 180 && pows.length >= 2) axis = String(a); return; }
      var n = Number(s);
      if (kind === 'contacts' && !/^[+\-]/.test(s) && n >= 7.5 && n <= 10 && bc == null) { bc = s; return; }
      if (kind === 'contacts' && !/^[+\-]/.test(s) && n >= 12 && n <= 16 && dia == null) { dia = s; return; }
      pows.push(s);
    });
    o[eye + 'Sph'] = pows[0] || '';
    if (axis != null) { o[eye + 'Cyl'] = pows[1] || ''; o[eye + 'Axis'] = axis; if (kind === 'glasses') o[eye + 'Add'] = pows[2] || ''; }
    else if (pows.length > 1) { if (kind === 'glasses' && Number(pows[1]) > 0) o[eye + 'Add'] = pows[1]; else { o[eye + 'Cyl'] = pows[1]; unsure.push(eye + 'Axis'); } }
    if (kind === 'contacts') { if (bc && !o.bc) o.bc = bc; if (dia && !o.dia) o.dia = dia; }
  });
  var all = lines.join('\n'), m;
  if (kind === 'glasses' && (m = all.match(/\bP\.?D\.?\b[^0-9\n]{0,12}(\d{2}(?:\.\d)?)/i))) o.pd = m[1];
  if (kind === 'contacts') {
    if (!o.bc && (m = all.match(/\bB\.?C\.?\b[^0-9\n]{0,8}(\d{1,2}\.\d{1,2})/i))) o.bc = m[1];
    if (!o.dia && (m = all.match(/\b(DIA|DIAM)\b[^0-9\n]{0,8}(\d{2}\.\d{1,2})/i))) o.dia = m[2];
    var lens = lines.filter(function(l) { return /\b(acuvue|dailies|biofinity|air optix|bausch|ultra|oasys|precision|total|proclear|avaira|clariti|myday)\b/i.test(l); })[0];
    o.lens = lens ? prStr_(lens, 80) : '';
    var wear = all.match(/\b(daily|2[- ]week|bi-?weekly|monthly|weekly)\b/i); o.wear = wear ? wear[1] : '';
  }
  // Each date with the words just before it on its line ("Exam: 10/02/2026   Expires: 10/02/2027").
  var dates = [];
  lines.forEach(function(l) { var from = 0; prDates_(l, '', false).forEach(function(d) { dates.push({ ymd: d.ymd, l: l.slice(from, d.at) || l }); from = d.at + 1; }); });
  var exp = dates.filter(function(d) { return /exp|valid|until|thru/i.test(d.l); })[0];
  var ex = dates.filter(function(d) { return d !== exp && /exam|date|issued|visit/i.test(d.l); })[0] || dates.filter(function(d) { return d !== exp; })[0];
  o.exam = ex ? ex.ymd : ''; o.expires = exp ? exp.ymd : '';
  var doc = lines.filter(function(l) { return /\b(dr\.?|o\.?d\.?,|m\.?d\.?|optometr|ophthalm|eye care|vision|eyecare)\b/i.test(l) && !eyeOf(l); })[0];
  o.doctor = doc ? prStr_(doc, 80) : '';
  if (!o.odSph && !o.osSph) return null;
  return { obj: o, unsure: unsure, learned: false, used: [] };
}

/** Pure: the label words right before a value in the text (the "field" rule), or ''. */
function prLabelBefore_(lines, value) {
  var digits = String(value || '').replace(/[^0-9A-Za-z]/g, '');
  if (digits.length < 3) return '';
  for (var i = 0; i < lines.length; i++) {
    var flat = lines[i].replace(/[^0-9A-Za-z]/g, ''), at = flat.indexOf(digits);
    if (at === -1) continue;
    var cut = 0, seen = 0;
    for (var j = 0; j < lines[i].length && seen < at; j++) if (/[0-9A-Za-z]/.test(lines[i][j])) { seen++; cut = j + 1; }
    var before = prLineKey_(lines[i].slice(0, at ? cut : 0));
    if (!before && i > 0) before = prLineKey_(lines[i - 1]);
    return before ? before.split(' ').slice(-3).join(' ') : '';
  }
  return '';
}

/** Pure: the value right after a label ("Access Number: 1234-5678" → "1234-5678"), digits and letters. */
function prValueAfter_(lines, label, re) {
  if (!label) return '';
  for (var i = 0; i < lines.length; i++) {
    var low = prLineKey_(lines[i]), at = (' ' + low + ' ').indexOf(' ' + label + ' ');
    if (at === -1) continue;
    var tail = lines[i].replace(new RegExp('^.*?' + label.split(' ').map(function(w) { return w.replace(/[^a-z]/g, ''); }).join('[^A-Za-z0-9]+'), 'i'), '');
    var m = tail.match(re) || (lines[i + 1] || '').match(re);
    if (m) return prStr_(m[0], 40);
  }
  return '';
}

var PR_CARDNUM_RE_ = /\b\d(?:[ \-]?\d){11,18}\b/;
var PR_PIN_RE_ = /\b\d{3,8}\b/;
var PR_CODE_RE_ = /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{4,20}\b|\b[A-Z]{5,20}\b|\b\d{4,20}\b/;

/** Pure: a gift card read without AI → { obj: {store, kind, number, pin, balance, expires}, unsure, learned, used }. */
function prGiftCard_(text, rules, opts) {
  var lines = prLines_(text), all = lines.join('\n'), used = [], learned = false, unsure = [];
  var st = prStore_(lines, rules, (opts && opts.stores) || []);
  if (st.learned) { learned = true; used.push({ kind: 'store', key: st.key }); } else unsure.push('store');
  var sk = prLineKey_(st.store), field = function(f, re) {
    var r = prRuleFor_(rules, 'field', sk + '|' + f);
    var v = r && r.label ? prValueAfter_(lines, r.label, re) : '';
    if (v) { learned = true; used.push({ kind: 'field', key: sk + '|' + f }); }
    return v;
  };
  var number = field('number', PR_CARDNUM_RE_), pin = field('pin', PR_PIN_RE_), m;
  if (!number) { m = all.match(PR_CARDNUM_RE_); number = m ? m[0] : ''; if (number) unsure.push('number'); }
  if (!pin) { m = all.match(/\b(pin|access\s*(code|number|#)?|security\s*code|scratch\s*off|cvv|claim\s*code)\b\W{0,4}([A-Z0-9\-]{3,20})/i); pin = m ? m[3] : ''; if (pin) unsure.push('pin'); }
  // Cards print MM/YY after "valid thru" / "exp"; anything else is a full date.
  var mmyy = all.match(/\b(?:exp\w*|valid\s+thru|good\s+thru)\W{0,4}(\d{2})\/(\d{2})\b(?!\/)/i);
  var bal = all.match(/\$\s?(\d{1,4}(?:\.\d{2})?)\b/), exp = mmyy ? null : lines.filter(function(l) { return /exp|valid|use by|thru/i.test(l); }).map(function(l) { return prDates_(l, '', false)[0]; }).filter(Boolean)[0];
  var expires = exp ? exp.ymd : '';
  if (mmyy) { var y = 2000 + Number(mmyy[2]), mo = Number(mmyy[1]); if (mo >= 1 && mo <= 12) expires = y + '-' + prPad_(mo) + '-' + prPad_(new Date(Date.UTC(y, mo, 0)).getUTCDate()); }
  var kind = /\b(visa|mastercard|master card|amex|american express)\b/i.test(all) ? 'Prepaid' : /\bstore credit|merchandise credit\b/i.test(all) ? 'Store credit' : /\bbonus|promo(tional)? card\b/i.test(all) ? 'Bonus card' : 'Gift card';
  if (!number && !st.store) return null;
  return { obj: { store: st.store, kind: kind, number: number, pin: pin, balance: bal ? Number(bal[1]) : '', expires: expires }, unsure: unsure, learned: learned, used: used };
}

/** Pure: a coupon read without AI → { obj: {store, offer, discount, minSpend, offerCode, customerCode, expires, channel, addressedTo}, unsure, learned, used }. */
function prCoupon_(text, rules, opts) {
  var lines = prLines_(text), all = lines.join('\n'), used = [], learned = false, unsure = [];
  var st = prStore_(lines, rules, (opts && opts.stores) || []);
  if (st.learned) { learned = true; used.push({ kind: 'store', key: st.key }); } else unsure.push('store');
  var dm = all.match(/(\$\s?\d+(?:\.\d{2})?|\d{1,2}\s?%)\s*off\b/i), discount = dm ? dm[1].replace(/\s/g, '') + ' OFF' : '';
  var offer = dm ? (lines.filter(function(l) { return l.indexOf(dm[1]) !== -1 || /\boff\b/i.test(l); })[0] || '') : '';
  var mm = all.match(/\b(min(imum)?(\s+purchase)?(\s+of)?|purchase\s+of|when\s+you\s+spend|orders?\s+(of\s+)?(over|\$))\D{0,12}\$?\s?(\d{1,5})(?:\.\d{2})?/i);
  var sk = prLineKey_(st.store), r = prRuleFor_(rules, 'field', sk + '|offerCode'), code = r && r.label ? prValueAfter_(lines, r.label, PR_CODE_RE_) : '';
  if (code) { learned = true; used.push({ kind: 'field', key: sk + '|offerCode' }); }
  else { var cm = all.match(/\b(promo(tion)?\s*code|offer\s*code|coupon\s*code|use\s+code|code)\b\W{0,4}([A-Z0-9]{4,20})\b/i); code = cm ? cm[3] : ''; if (code) unsure.push('offerCode'); }
  var exp = lines.filter(function(l) { return /exp|valid|through|thru|until|ends|by\b/i.test(l); }).map(function(l) { return prDates_(l, (opts && opts.today) || '', false)[0]; }).filter(Boolean)[0];
  var online = /\bonline|\.com\b|web\b/i.test(all), inStore = /\bin[- ]?store\b|\bat (the )?register\b|\bpresent\b/i.test(all);
  if (!discount && !code) return null;
  if (!discount) unsure.push('discount');
  return { obj: { store: st.store, offer: prStr_(offer, 200), discount: discount, minSpend: mm ? mm[7] : '', offerCode: code, customerCode: '', expires: exp ? exp.ymd : '',
    channel: online && inStore ? 'Both' : online ? 'Online' : inStore ? 'In-Store' : '', addressedTo: '' }, unsure: unsure, learned: learned, used: used };
}

/** Pure: Uber receipts or the ride list without AI → { obj: {rides:[{date, pickup, dropoff, total}]}, unsure }. */
function prParking_(text, today) {
  var lines = prLines_(text), rides = [], cur = null;
  lines.forEach(function(l) {
    var d = prDates_(l, today, true)[0];
    if (d) { if (cur && cur.total) rides.push(cur); if (!cur || cur.total || cur.date) cur = { date: d.ymd, pickup: '', dropoff: '', total: null }; else cur.date = d.ymd; }
    if (!cur) return;
    if (/dulles|\bIAD\b|reagan|\bDCA\b|national airport|\bBWI\b|thurgood|airport/i.test(l)) { if (!cur.dropoff) cur.dropoff = prStr_(l, 120); else if (!cur.pickup) cur.pickup = prStr_(l, 120); }
    var money = /\btotal\b/i.test(l) ? prMoney_(l) : (!cur.total && /^\$\s?\d+\.\d{2}$/.test(l) ? prMoney_(l) : null);
    if (money != null && money > 0 && (cur.total == null || /\btotal\b/i.test(l))) cur.total = money;
  });
  if (cur && cur.total) rides.push(cur);
  if (!rides.length) return null;
  return { obj: { rides: rides.slice(0, 20) }, unsure: ['rides'], learned: false, used: [] };
}

/** Pure: a flyer without AI → { obj: {title, type, date, time, location, description, recurring, tags}, unsure }. */
function prFlyer_(text, today) {
  var lines = prLines_(text), all = lines.join('\n'), unsure = ['title'];
  if (!lines.length) return null;
  var title = lines.slice(0, 5).filter(function(l) { return prLineKey_(l) && !prDates_(l, today, false).length && !/\d{1,2}(:\d{2})?\s*[ap]\.?\s?m\b/i.test(l) && !/^(where|location|place|when|time)\s*[:\-]/i.test(l); })
    .sort(function(a, b) { var u = function(s) { return s === s.toUpperCase() ? 1 : 0; }; return u(b) - u(a) || b.length - a.length; })[0] || lines[0];
  var d = prDates_(all, today, false)[0];
  var tm = all.match(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\.?\b/i), time = '';
  if (tm) { var h = Number(tm[1]) % 12 + (/p/i.test(tm[3]) ? 12 : 0); time = prPad_(h) + ':' + (tm[2] || '00'); }
  var loc = lines.filter(function(l) { return /^(where|location|place|at)\s*[:\-]/i.test(l); }).map(function(l) { return l.replace(/^\w+\s*[:\-]\s*/, ''); })[0] ||
            lines.filter(function(l) { return /\d+\s+\w+.*\b(st|street|ave|avenue|rd|road|dr|drive|ct|court|ln|lane|blvd|way|pkwy|park|center|centre|school|library|church|clubhouse|pool)\b/i.test(l); })[0] || '';
  var recurring = /\bevery\s+(day|week|month|mon|tue|wed|thu|fri|sat|sun)\w*|\bweekly\b|\bmonthly\b/i.test(all);
  return { obj: { title: prStr_(title, 120), type: d ? 'Event' : 'Notice', date: d ? d.ymd : '', time: time, location: prStr_(loc, 120),
    description: prStr_(lines.slice(0, 8).join(' · '), 240), recurring: recurring, tags: [] }, unsure: unsure.concat(d ? [] : ['date']), learned: false, used: [] };
}

/** Pure: a schedule without AI: each dated line is an all-day event → { obj: [{title, date, allDay, description}], unsure }. */
function prSchedule_(text, today) {
  var events = [];
  prLines_(text).forEach(function(l) {
    var ds = prDates_(l, today, false); if (!ds.length) return;
    var title = prStr_(l.replace(/\b(20\d{2})-\d{1,2}-\d{1,2}\b|\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(st|nd|rd|th)?(,?\s+20\d{2})?\b|\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b,?/gi, ' ').replace(/^[\s\-–:•|,]+|[\s\-–:•|,]+$/g, ''), 120);
    if (!prLineKey_(title)) return;
    ds.forEach(function(d) { events.push({ title: title, date: d.ymd, allDay: true, description: '' }); });
  });
  if (!events.length) return null;
  events.sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return { obj: events.slice(0, 40), unsure: [], learned: false, used: [] };
}

// ---- learning from an AI read ------------------------------------------------------------

/** Pure: the JSON the AI wrote (object or array), or null. */
function prAiJson_(text) {
  var raw = String(text || '').replace(/^```[a-z]*\s*/i, '').replace(/\s*```\s*$/, '').trim();
  try { return JSON.parse(raw); } catch (e) {}
  var m = raw.match(/[\[{][\s\S]*[\]}]/); try { return m ? JSON.parse(m[0]) : null; } catch (e2) { return null; }
}

/** Pure: a copy of the rules with extra ones added (for checking a rule reproduces the answer). */
function prWith_(rules, kind, key, rule) {
  var out = { store: Object.assign({}, (rules || {}).store), line: Object.assign({}, (rules || {}).line), field: Object.assign({}, (rules || {}).field), phrase: Object.assign({}, (rules || {}).phrase) };
  out[kind][key] = { rule: rule, status: 'active' };
  return out;
}

/** Pure: the store rule worth learning: the header line → the AI's store, kept only if it reads back. */
function prLearnStore_(ocrText, store, rules) {
  var s = prStr_(store, 60), lines = prLines_(ocrText), key = prLineKey_(prHeaderLine_(lines));
  if (!s || !key) return [];
  if (prLineKey_(s) === key) return [];   // the header already says it
  var check = prStore_(lines, prWith_(rules, 'store', key, { store: s }), []);
  return check.store === s ? [{ kind: 'store', key: key, rule: { store: s }, ev: 'learn' }] : [];
}

/**
 * Pure: rules from a receipt the AI read: for each AI item whose price is on an OCR item line,
 * that line → the AI's name, food and kind. Kept only when reading the text with the rule gives
 * that item the AI's name at that price.
 */
function prLearnReceipt_(ocrText, aiObj, rules) {
  var items = Array.isArray(aiObj) ? aiObj : (aiObj && Array.isArray(aiObj.items) ? aiObj.items : []);
  var ups = [], lines = prLines_(ocrText), ocrItems = prReceiptLines_(lines), taken = {};
  if (aiObj && !Array.isArray(aiObj) && aiObj.store) ups = ups.concat(prLearnStore_(ocrText, aiObj.store, rules));
  // Each AI item found by its price on exactly one OCR item line; then one rule per line text.
  var byKey = {}, order = [];
  items.forEach(function(it) {
    var price = it && it.price != null ? Number(String(it.price).replace(/[^0-9.\-]/g, '')) : NaN, name = prStr_(it && it.name, 80).toLowerCase();
    if (!name || !isFinite(price) || price <= 0) return;
    var hits = ocrItems.filter(function(o, i) { return !taken[i] && Math.abs(o.price - price) < 0.005; });
    if (hits.length !== 1) return;   // two lines at the same price: can't tell which is which
    var o = hits[0], food = it.food !== false, kind = ['grocery', 'supply', 'home'].indexOf(String(it.kind || '').toLowerCase()) !== -1 ? String(it.kind).toLowerCase() : (food ? 'grocery' : 'supply');
    taken[ocrItems.indexOf(o)] = 1;
    if (!byKey[o.key]) { byKey[o.key] = []; order.push(o.key); }
    byKey[o.key].push({ price: price, rule: { name: name, food: food, kind: kind } });
  });
  // Kept only when reading the text with the rule gives every one of that line's items the AI's name
  // (the same line text named two ways by AI is never learned).
  order.forEach(function(key) {
    var rule = byKey[key][0].rule, back = prReceipt_(ocrText, prWith_(rules, 'line', key, rule), {}).obj.items;
    var ok = byKey[key].every(function(p) { return back.some(function(x) { return x.rk === key && Math.abs(x.price - p.price) < 0.005 && x.name === p.rule.name; }); });
    if (ok) ups.push({ kind: 'line', key: key, rule: rule, ev: 'learn' });
  });
  return ups;
}

/** Pure: field rules (the label before a value) for a store, kept only when the label reads the same value back. */
function prLearnFields_(ocrText, store, values, re) {
  var lines = prLines_(ocrText), sk = prLineKey_(store), ups = [];
  if (!sk) return ups;
  Object.keys(values || {}).forEach(function(f) {
    var v = prStr_(values[f], 40); if (!v) return;
    var label = prLabelBefore_(lines, v); if (!label) return;
    var back = prValueAfter_(lines, label, re[f]);
    if (back && back.replace(/[^0-9A-Za-z]/g, '') === v.replace(/[^0-9A-Za-z]/g, '')) ups.push({ kind: 'field', key: sk + '|' + f, rule: { label: label }, ev: 'learn' });
  });
  return ups;
}

/** Pure: what your save says about lines read without AI: same name → Right, a new name → the rule becomes yours. */
function prSavedLines_(items) {
  return (items || []).filter(function(x) { return x && x.rk && prLineKey_(x.rk) === String(x.rk) && prStr_(x.name); }).slice(0, 100).map(function(x) {
    var food = x.food !== false, kind = ['grocery', 'supply', 'home'].indexOf(String(x.kind || '').toLowerCase()) !== -1 ? String(x.kind).toLowerCase() : (food ? 'grocery' : 'supply');
    return { kind: 'line', key: String(x.rk), rule: { name: prStr_(x.name, 80).toLowerCase().replace(/^🤖\s*/, ''), food: food, kind: kind }, source: 'you', ev: 'you' };
  });
}

/** Called after a receipt is saved (Pantry and Grocery Run): teaches the line rules. Never throws. */
function prNoteSaved_(items) { try { return prRulesSave_(prSavedLines_(items)); } catch (e) { return 0; } }

// ---- the one flow --------------------------------------------------------------------

/** Pure: the AI's text from a Claude-shaped response body, or ''. */
function prAiText_(resp) {
  try { var j = JSON.parse(resp.getContentText()); return (j.content && j.content[0] && j.content[0].text) || ''; } catch (e) { return ''; }
}

/** The plain message when neither AI nor OCR could read a photo. */
function prNoReadText_(code) {
  return code === 503 ? 'AI is off and VERA couldn’t read that on its own. Type it in instead.'
                      : 'VERA couldn’t read that, with AI (HTTP ' + code + ') or without. Type it in instead.';
}

/**
 * Reads one photo. o = {
 *   files: [{b64, mime}]          the photo(s) to OCR,
 *   ai:    function() → resp      the reader's AI call (veraAiFetch_),
 *   read:  function(ocrText, rules) → {obj, unsure, learned, used} | null   the plain reader,
 *   learn: function(ocrText, aiText, rules) → [rule events]                 (optional)
 * }
 * → { ok:true, source:'ai', text } · { ok:true, source:'learned'|'rules', obj, unsure } · { ok:false, code, error }
 */
function prRead_(task, o) {
  var ocr = '';
  (o.files || []).forEach(function(f) {
    if (!f || !f.b64) return;
    var r = veraOcr_(f.b64, f.mime);
    if (r.ok) ocr += (ocr ? '\n' : '') + r.text;
  });
  var resp = null, code = 0;
  try { resp = o.ai(); code = resp.getResponseCode(); } catch (e) { code = 0; Logger.log('prRead_ ' + task + ': ' + e.message); }
  if (code === 200) {
    var text = prAiText_(resp);
    if (ocr && o.learn) { try { prRulesSave_(o.learn(ocr, text, prRules_())); } catch (e) { Logger.log('prRead_ learn (non-fatal): ' + e.message); } }
    return { ok: true, source: 'ai', text: text, code: 200 };
  }
  if (ocr) {
    var rules = prRules_(), got = null;
    try { got = o.read(ocr, rules); } catch (e) { Logger.log('prRead_ ' + task + ' read: ' + e.message); got = null; }
    if (got && got.obj) {
      if (got.used && got.used.length) prRulesSave_(got.used.map(function(u) { return { kind: u.kind, key: u.key, ev: 'used' }; }));
      return { ok: true, source: got.learned ? 'learned' : 'rules', obj: got.obj, unsure: got.unsure || [], code: code };
    }
  }
  return { ok: false, code: code, error: prNoReadText_(code) };
}

/** Pure: the line a screen shows under a photo result. */
function prSourceLabel_(source) {
  return source === 'learned' ? 'Read without AI · learned' : source === 'rules' ? 'Read without AI · check each field' : 'Read by AI';
}
