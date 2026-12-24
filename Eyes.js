// ============================================================
// VERA — Eyes.js
// Health › Care › Eyes: glasses and contacts prescriptions for each person, read from a photo or a
// PDF (Claude fills the numbers; anything it wasn't sure of is marked for you to check), the usual
// brands and stores, and the orders that tell VERA how long the contacts last.
//
//   Eye Rx       one row per prescription; the newest saved for a person + kind is the current one,
//                earlier ones are its history. The photo lives in a private Drive folder.
//   Eye Usual    what each person buys (contacts, frames, solution) and where; for contacts, how
//                many lenses a pack holds and how long each lens lasts (a month, 2 weeks, a day).
//   Eye Orders   what was bought, when, how many boxes per eye, and when it arrived (Received).
//
// Contacts (#270): the count starts on the Received date, in pairs (one lens per eye). Each change
// is a Task "Change contacts · pair N of M", due one lens life after the last one was ticked, so a
// late tick moves every later date. A received order that arrives early queues behind the lenses in
// use. Reorder: a Task and a Flag 1 month before the last pair ends, 2 months when the prescription
// expires first (book the exam, then reorder); High 2 weeks out; both close when the next order is
// logged. When the next prescription is due soon after, the reorder says how many pairs bridge to it.
// The yearly exam isn't kept here: it comes from Appointments ("DR: <person> - Eye Exam" events);
// a "book it" Task comes 2 months before the prescription expires (Appointments' own appt_book),
// and once the exam is on the calendar an "order on the new prescription" Task follows it.
// Nightly checkEyes_ raises the flags (each closes itself) and makes the Tasks (each once).
// ============================================================

var EY_RX_TAB_ = 'Eye Rx';
var EY_RX_HEADERS_ = ['ID', 'Person', 'Kind', 'Exam', 'Expires', 'Doctor', 'OD SPH', 'OD CYL', 'OD AXIS', 'OD ADD', 'OS SPH', 'OS CYL', 'OS AXIS', 'OS ADD',
  'PD', 'BC', 'DIA', 'Lens', 'Wear', 'Photo', 'Notes', 'Updated'];
var EY_USUAL_TAB_ = 'Eye Usual';
var EY_USUAL_HEADERS_ = ['ID', 'Person', 'What', 'Brand', 'Lenses per pack', 'Each lens lasts', 'Store', 'Link', 'Price'];
var EY_ORDER_TAB_ = 'Eye Orders';
var EY_ORDER_HEADERS_ = ['ID', 'Person', 'Date', 'What', 'Boxes per eye', 'Store', 'Cost', 'Paid with', 'Notes', 'Received'];
var EY_FOLDER_ = 'prescriptions';   // DriveSave.js kind: Docs › Files › Prescriptions
var EY_FLAG_PREFIX_ = 'EYES|';
var EY_EXPIRY_LEAD_DAYS_ = 45, EY_HIGH_DAYS_ = 14, EY_ARRIVE_DAYS_ = 14;
var EY_RX_READY_DAYS_ = 20, EY_NEW_ORDER_DAYS_ = 7;   // the exam → the final prescription → the order on it
var EY_TASK_TAG_ = 'VERA eyes:';
var EY_LIFE_WORDS_ = { month: 'a month', '2weeks': '2 weeks', day: 'a day' };
var EY_MAX_B64_ = 14000000;   // ~10 MB
var EY_MIMES_ = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
// The numbers a prescription carries, by kind (the dashboard shows the same).
var EY_FIELDS_ = { glasses: ['odSph', 'odCyl', 'odAxis', 'odAdd', 'osSph', 'osCyl', 'osAxis', 'osAdd', 'pd'],
                   contacts: ['odSph', 'odCyl', 'odAxis', 'osSph', 'osCyl', 'osAxis', 'bc', 'dia'] };
var EY_COLS_ = { odSph: 6, odCyl: 7, odAxis: 8, odAdd: 9, osSph: 10, osCyl: 11, osAxis: 12, osAdd: 13, pd: 14, bc: 15, dia: 16 };

function eyText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function eyYmd_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = eyText_(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

// ---- pure ------------------------------------------------------------------------------------

/** Pure: a lens power as the optician writes it: "-2.25", "+0.50", "plano"/"pl" → "0.00". null if not a number. */
function eyPower_(v) {
  var s = eyText_(v).replace(/[−–]/g, '-').replace(/^\+/, '');
  if (/^(pl|plano|0|0\.0+)$/i.test(s)) return '0.00';
  var n = Number(s);
  if (s === '' || !isFinite(n)) return null;
  return (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n).toFixed(2);
}

/**
 * Pure: the fields read (or typed) for one prescription → { values, unsure: [field] }.
 * A power must be a multiple of 0.25 within ±20, an axis 0–180, ADD 0–4, PD 40–80, BC 7.5–10, DIA 12–16;
 * anything else, or anything the reader itself marked, is unsure (kept as typed, for you to check).
 */
function eyRxClean_(kind, raw, readUnsure) {
  raw = raw || {}; var vals = {}, unsure = (readUnsure || []).slice();
  var mark = function(f) { if (unsure.indexOf(f) === -1) unsure.push(f); };
  (EY_FIELDS_[kind] || []).forEach(function(f) {
    var t = eyText_(raw[f]);
    if (!t || t === '—' || t === '-') { vals[f] = ''; return; }
    if (/Sph|Cyl|Add/.test(f)) {
      var p = eyPower_(t), n = Number(p);
      if (p == null || Math.abs(n) > 20 || Math.abs(Math.round(n * 4) - n * 4) > 1e-9 || (/Add/.test(f) && (n < 0 || n > 4))) { vals[f] = t; mark(f); }
      else vals[f] = p;
      return;
    }
    var x = Number(t.replace(/[^\d.]/g, ''));
    var ok = /Axis/.test(f) ? (Math.round(x) === x && x >= 0 && x <= 180) : f === 'pd' ? (x >= 40 && x <= 80) : f === 'bc' ? (x >= 7.5 && x <= 10) : (x >= 12 && x <= 16);
    if (!isFinite(x) || !ok) { vals[f] = t; mark(f); } else vals[f] = /Axis/.test(f) ? String(x) : String(x);
  });
  // A cylinder needs an axis, and the other way round.
  ['od', 'os'].forEach(function(e) { var c = vals[e + 'Cyl'], a = vals[e + 'Axis'];
    if (c && Number(c) !== 0 && !a) mark(e + 'Axis'); if (a && !c) mark(e + 'Cyl'); });
  return { values: vals, unsure: unsure.filter(function(f) { return (EY_FIELDS_[kind] || []).indexOf(f) !== -1; }) };
}

/** Pure: when a prescription runs out. Typed date wins; else glasses 2 years and contacts 1 year from the exam. */
function eyExpiry_(kind, exam, typed, years) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(eyText_(typed))) return eyText_(typed);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eyText_(exam))) return '';
  var y = (years && years[kind]) || (kind === 'contacts' ? 1 : 2);
  return (Number(exam.slice(0, 4)) + y) + exam.slice(4);
}

function eyUtc_(iso) { var p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function eyDays_(fromIso, toIso) { return Math.round((eyUtc_(toIso) - eyUtc_(fromIso)) / 86400000); }
function eyAddDays_(iso, n) { var d = new Date(eyUtc_(iso) + n * 86400000); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }

/** Pure: how long one lens lasts, from what's typed: 'month' (the default), '2weeks' or 'day'. A bare number is days. */
function eyLife_(v) {
  var t = eyText_(v).toLowerCase();
  if (!t) return 'month';
  if (/day|daily/.test(t) && !/\d\d/.test(t)) return 'day';
  if (/2 ?weeks?|two weeks|bi-?weekly|fortnight/.test(t)) return '2weeks';
  if (/month/.test(t)) return 'month';
  var n = Number(t.replace(/[^\d.]/g, ''));
  return n > 0 && n <= 2 ? 'day' : n > 2 && n <= 20 ? '2weeks' : 'month';
}
/** Pure: a date N months on, kept on the same day or the month's last day (Jan 31 → Feb 28). */
function eyAddMonths_(iso, n) {
  var p = iso.split('-').map(Number), m = p[1] - 1 + n, y = p[0] + Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(Math.min(p[2], last)).padStart(2, '0');
}
/** Pure: k lens lives after a date (calendar months for monthly lenses). */
function eyLifeAdd_(iso, life, k) { return life === 'day' ? eyAddDays_(iso, k) : life === '2weeks' ? eyAddDays_(iso, 14 * k) : eyAddMonths_(iso, k); }
/** Pure: the change Task's tag for a person, an order and a pair. */
function eyChangeTag_(person, orderId, k) { return EY_TASK_TAG_ + 'change|' + person + '|' + orderId + '|' + k; }

/**
 * Pure: a person's contacts, in pairs, counted from the day they arrived (#270). Each order is its own
 * size: boxes per eye × lenses per pack (2 boxes of 6 = 12 pairs; 3 boxes = 18).
 *   orders  Eye Orders rows; usual  Eye Usual rows; ticks  { tag: day the change Task was ticked };
 *   rxExpires  the contacts prescription's expiry; exam  { on, booked } from Appointments, or null.
 * → null (no usual contacts or no order), or { pending, orderId, received, pairs, pair, life, starts,
 *   nextChange: {k, due, overdue}, lastsTo, daysLeft, ordered, reorderOn, highOn, rxFirst, bridge,
 *   bookExamOn, examOn, examBooked, rxReadyOn, newOrderOn, lastOrder, boxes, reorderBy, store, link }.
 */
function eySupply_(person, orders, usual, today, ticks, rxExpires, exam) {
  ticks = ticks || {};
  var u = (usual || []).filter(function(x) { return x.person === person && /contact/i.test(x.what) && Number(x.lensesPerPack) > 0; })[0];
  var mine = (orders || []).filter(function(o) { return o.person === person && /contact/i.test(o.what) && /^\d{4}-\d{2}-\d{2}$/.test(o.date); });
  if (!u || !mine.length) return null;
  var life = eyLife_(u.lensLife), lpp = Number(u.lensesPerPack);
  var pending = mine.filter(function(o) { return !o.received; }).sort(function(a, b) { return a.date < b.date ? -1 : 1; })
    .map(function(o) { return { id: o.id, date: o.date, days: eyDays_(o.date, today) }; });
  var got = mine.filter(function(o) { return o.received; }).sort(function(a, b) { return a.received < b.received ? -1 : a.received > b.received ? 1 : (a.date < b.date ? -1 : 1); });
  var base = { pending: pending, store: u.store, link: u.link, life: life, lensesPerPack: lpp };
  if (!got.length) return Object.assign(base, { onWay: true });
  // Each received order in turn; one that arrives while lenses are still in use waits for them to run out.
  var chain = [], prevEnd = '';
  got.forEach(function(o) {
    var n = Math.max(1, Math.round((Number(o.boxes) || 1) * lpp)), start = prevEnd && prevEnd > o.received ? prevEnd : o.received;
    var starts = [start], dues = [''], ticked = 1;
    for (var k = 2; k <= n; k++) {
      var due = eyLifeAdd_(starts[k - 2], life, 1), t = life === 'day' ? '' : (ticks[eyChangeTag_(person, o.id, k)] || '');
      dues.push(due);
      if (life === 'day') { starts.push(due); continue; }
      if (t && ticked === k - 1) { starts.push(t); ticked = k; }
      else starts.push(due < today ? today : due);   // not ticked yet: the counter waits; an overdue one counts from today
    }
    var end = eyLifeAdd_(starts[n - 1], life, 1);
    chain.push({ o: o, n: n, start: start, starts: starts, dues: dues, ticked: ticked, end: end }); prevEnd = end;
  });
  var cur = chain[0];
  chain.forEach(function(c) { if (c.start <= today) cur = c; });
  var last = chain[chain.length - 1], lastsTo = last.end;
  var pair = life === 'day' ? Math.min(cur.n, Math.max(1, eyDays_(cur.start, today) + 1)) : cur.ticked;
  var nextChange = null;
  if (life !== 'day' && cur.ticked < cur.n && cur.start <= today) { var nk = cur.ticked + 1; nextChange = { k: nk, of: cur.n, due: cur.dues[nk - 1], overdue: cur.dues[nk - 1] < today }; }
  var rxFirst = !!rxExpires && rxExpires < lastsTo, lead = rxFirst ? 2 : 1;
  var reorderOn = life === 'month' ? eyAddMonths_(lastsTo, -lead) : eyAddDays_(lastsTo, -30 * lead);
  // The next exam: on the calendar when it's booked, else expected when the prescription runs out.
  var examOn = exam && exam.on ? exam.on : (rxExpires || ''), rxReadyOn = examOn ? eyAddDays_(examOn, EY_RX_READY_DAYS_) : '';
  var newOrderOn = rxReadyOn ? eyAddDays_(rxReadyOn, EY_NEW_ORDER_DAYS_) : '';
  var bridge = !rxFirst && newOrderOn > lastsTo && life === 'month' ? Math.round(eyDays_(lastsTo, newOrderOn) / 30.4) : 0;
  return Object.assign(base, { orderId: cur.o.id, received: cur.o.received, pairs: cur.n, pair: pair, starts: cur.starts, nextChange: nextChange,
    queued: chain.length - 1 - chain.indexOf(cur), lastsTo: lastsTo, daysLeft: eyDays_(today, lastsTo), ordered: pending.length > 0,
    reorderOn: reorderOn, highOn: eyAddDays_(lastsTo, -EY_HIGH_DAYS_), rxFirst: rxFirst, rxExpires: rxExpires || '', bridge: bridge > 0 && bridge < 12 ? bridge : 0,
    bookExamOn: rxExpires ? eyAddMonths_(rxExpires, -2) : '', examOn: examOn, examBooked: !!(exam && exam.on), rxReadyOn: rxReadyOn, newOrderOn: newOrderOn,
    lastOrder: cur.o.date, latestOrder: mine.map(function(o) { return o.date; }).sort().pop(), boxes: Number(cur.o.boxes) || 1, reorderBy: reorderOn });
}

/** Pure: "Oct 2027". */
function eyMonth_(iso) { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+iso.slice(5, 7) - 1] + ' ' + iso.slice(0, 4); }
/** Pure: the words for the reorder (the Flag's reason and the Task's notes). */
function eyReorderText_(s) {
  var b = s.bridge ? ' Your new prescription’s lenses are due about ' + eyMonth_(s.newOrderOn) + ', so you need about ' + s.bridge + ' pair' + (s.bridge === 1 ? '' : 's') + ' to bridge to it; one box per eye (' + s.lensesPerPack + ' pairs) lasts to about ' + eyMonth_(eyLifeAdd_(s.lastsTo, s.life, s.lensesPerPack)) + '.' : '';
  return 'The last pair runs out ' + s.lastsTo + '.' + (s.rxFirst ? ' The prescription expires ' + s.rxExpires + ', before that, and the exam and testing take about a month: book the exam first.' : '') + b +
    ' Log the order in Health › Care › Eyes › Buying and this closes.';
}

/**
 * Pure: the Tasks a person's contacts want, not made yet. tagsSeen: every tag already on a Task (any status).
 * → [{ tag, text, due, notes }]: the next change, the reorder, and the order on the new prescription.
 */
function eyTaskPlan_(person, s, today, tagsSeen, forWho) {
  var out = [], seen = tagsSeen || {}, who = forWho ? ' for ' + person : '';
  if (!s || s.onWay) return out;
  var add = function(tag, text, due, notes) { if (!seen[tag]) out.push({ tag: tag, text: text, due: due, notes: notes }); };
  if (s.nextChange) add(eyChangeTag_(person, s.orderId, s.nextChange.k), 'Change contacts · pair ' + s.nextChange.k + ' of ' + s.nextChange.of + who, s.nextChange.due,
    'The next change is due ' + EY_LIFE_WORDS_[s.life] + ' after you tick this.');
  if (!s.ordered && today >= s.reorderOn) add(EY_TASK_TAG_ + 'reorder|' + person + '|' + s.orderId, (s.rxFirst ? 'Book eye exam, then reorder contacts' : 'Reorder contacts' + (s.store ? ' · ' + s.store : '')) + who, s.reorderOn, eyReorderText_(s));
  if (s.examBooked && s.examOn && today >= s.examOn && !s.ordered && s.latestOrder < s.examOn) add(EY_TASK_TAG_ + 'neworder|' + person + '|' + s.examOn, 'Order contacts on the new prescription · 12 months' + who, s.newOrderOn,
    'The exam was ' + s.examOn + '; the final prescription is usually ready about 3 weeks later. Save it in Health › Care › Eyes, then order.');
  return out;
}

/** Pure: what changed from the last prescription of that kind → [{field, from, to}]. */
function eyDiff_(kind, prev, next) {
  if (!prev) return [];
  return (EY_FIELDS_[kind] || []).filter(function(f) { return eyText_(prev[f]) !== eyText_(next[f]) && (eyText_(prev[f]) || eyText_(next[f])); })
    .map(function(f) { return { field: f, from: eyText_(prev[f]), to: eyText_(next[f]) }; });
}

/** Pure: a prescription as one line to paste into an online order. */
function eyCopyText_(rx) {
  var eye = function(e) { var s = rx[e + 'Sph'] || '0.00', c = rx[e + 'Cyl'], a = rx[e + 'Axis'], ad = rx[e + 'Add'];
    return e.toUpperCase() + ' ' + s + (c ? ' ' + c + ' x' + a : '') + (ad ? ' ADD ' + ad : ''); };
  var tail = rx.kind === 'contacts' ? [rx.bc ? 'BC ' + rx.bc : '', rx.dia ? 'DIA ' + rx.dia : '', rx.lens].filter(Boolean).join(' · ') : (rx.pd ? 'PD ' + rx.pd : '');
  return [eye('od'), eye('os'), tail].filter(Boolean).join(' · ') + (rx.expires ? ' · expires ' + rx.expires : '');
}

/** Pure: the flags wanted today. rxCurrent: current prescriptions; supply: { person: eySupply_ }. */
function eyFlags_(rxCurrent, supply, today) {
  var wanted = {};
  (rxCurrent || []).forEach(function(r) {
    if (!r.expires) return;
    var d = eyDays_(today, r.expires);
    if (d > EY_EXPIRY_LEAD_DAYS_) return;
    var what = (r.kind === 'contacts' ? 'contacts' : 'glasses') + ' prescription';
    wanted[EY_FLAG_PREFIX_ + 'exp|' + r.id] = { flag: '👓 ' + r.person + '’s ' + what + (d < 0 ? ' expired ' + (-d) + ' day' + (d === -1 ? '' : 's') + ' ago' : d === 0 ? ' expires today' : ' expires in ' + d + ' day' + (d === 1 ? '' : 's')),
      reason: 'Expires ' + r.expires + (r.doctor ? ' · ' + r.doctor : '') + '. Book the eye exam from Health › Care › Eyes, then add the new prescription.', urgency: d < 0 ? 'High' : 'Medium' };
  });
  Object.keys(supply || {}).forEach(function(p) { var s = supply[p];
    if (!s) return;
    // Did it arrive? 14 days after ordering with nothing marked received.
    (s.pending || []).forEach(function(o) { if (o.days < EY_ARRIVE_DAYS_) return;
      wanted[EY_FLAG_PREFIX_ + 'arrive|' + o.id] = { flag: '📦 Did ' + p + '’s contacts arrive?', reason: 'Ordered ' + o.date + ', not marked received yet. Mark it received in Health › Care › Eyes › Buying: the count starts that day.', urgency: 'Medium' }; });
    if (s.onWay || s.ordered || today < s.reorderOn) return;
    var left = s.daysLeft <= 0 ? 'have run out' : 'run out in ' + s.daysLeft + ' day' + (s.daysLeft === 1 ? '' : 's');
    wanted[EY_FLAG_PREFIX_ + 'supply|' + p] = { flag: (s.rxFirst ? '👓 ' + p + ': book the eye exam, then reorder contacts (they ' + left + ')' : '👁 ' + p + '’s contacts ' + left),
      reason: eyReorderText_(s), urgency: today >= s.highOn || s.daysLeft <= 0 ? 'High' : 'Medium' };
  });
  return wanted;
}

// ---- sheets ----------------------------------------------------------------------------------

function eySheet_(name, headers) { return tiSchema_(ensureSheet(getSpreadsheet(), name, headers), headers); }

function eyRxRows_() {
  return tiRows_(eySheet_(EY_RX_TAB_, EY_RX_HEADERS_), EY_RX_HEADERS_.length).filter(function(r) { return eyText_(r[0]); }).map(function(r) {
    var x = { id: eyText_(r[0]), person: eyText_(r[1]), kind: /contact/i.test(r[2]) ? 'contacts' : 'glasses', exam: eyYmd_(r[3]), expires: eyYmd_(r[4]), doctor: eyText_(r[5]),
      lens: eyText_(r[17]), wear: eyText_(r[18]), photo: eyText_(r[19]), notes: eyText_(r[20]), updated: eyText_(r[21]) };
    Object.keys(EY_COLS_).forEach(function(f) { x[f] = eyText_(r[EY_COLS_[f]]); });
    return x;
  });
}
function eyUsualRows_() {
  return tiRows_(eySheet_(EY_USUAL_TAB_, EY_USUAL_HEADERS_), EY_USUAL_HEADERS_.length).filter(function(r) { return eyText_(r[0]); }).map(function(r) {
    var lpp = eyText_(r[4]).replace(/[^\d.]/g, '');
    return { id: eyText_(r[0]), person: eyText_(r[1]), what: eyText_(r[2]), brand: eyText_(r[3]), lensesPerPack: lpp, lensLife: eyText_(r[5]) ? eyLife_(r[5]) : '', store: eyText_(r[6]), link: eyText_(r[7]), price: eyText_(r[8]) };
  });
}
function eyOrderRows_() {
  return tiRows_(eySheet_(EY_ORDER_TAB_, EY_ORDER_HEADERS_), EY_ORDER_HEADERS_.length).filter(function(r) { return eyText_(r[0]); }).map(function(r) {
    return { id: eyText_(r[0]), person: eyText_(r[1]), date: eyYmd_(r[2]), what: eyText_(r[3]), boxes: eyText_(r[4]), store: eyText_(r[5]), cost: eyText_(r[6]), paidWith: eyText_(r[7]), notes: eyText_(r[8]), received: eyYmd_(r[9]) };
  });
}

/** Pure: each person's current glasses and contacts (the newest exam), and the rest as history. */
function eyCurrent_(rows) {
  var by = {};
  (rows || []).slice().sort(function(a, b) { return (a.exam || '') < (b.exam || '') ? 1 : (a.exam || '') > (b.exam || '') ? -1 : (a.updated < b.updated ? 1 : -1); })
    .forEach(function(r) { var k = r.person + '|' + r.kind; (by[k] = by[k] || []).push(r); });
  var current = [], history = [];
  Object.keys(by).forEach(function(k) { current.push(by[k][0]); history = history.concat(by[k].slice(1)); });
  return { current: current, history: history };
}

function eyToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** GET eyes → { ok, people, current, history, usual, orders, supply, exams, today }. */
function webGetEyes_() {
  var rows = eyRxRows_(), cur = eyCurrent_(rows), usual = eyUsualRows_(), orders = eyOrderRows_(), today = eyToday_();
  var people = [];
  var add = function(p) { if (p && people.indexOf(p) === -1) people.push(p); };
  // The household, from the cheat sheet's insurance and doctors (as Coverage reads it), then the
  // owner's name if Config has one (not the "Owner" placeholder), then Config eyes_people.
  try { cvPeople_((getHouseholdInfoData_() || {}).sections || []).forEach(add); } catch (e) {}
  try { var on = peopleOwnerName_(); if (on && on !== 'Owner') add(on); } catch (e) {}
  rows.concat(usual, orders).forEach(function(x) { add(x.person); });
  try { (getConfigValues().eyes_people || '').split(',').forEach(function(p) { add(eyText_(p)); }); } catch (e) {}
  var exams = [];
  try { exams = (getHealthAppointments_() || []).filter(function(a) { return /eye|optom|ophthal/i.test(a.type); })
    .map(function(a) { return { person: a.person, type: a.type, provider: a.provider, lastVisit: a.lastVisit, nextDue: a.nextDue, daysUntil: a.daysUntil, scheduledNext: a.scheduledNext }; }); } catch (e) {}
  exams.forEach(function(x) { add(x.person); });
  var tasks = eyTaskRows_(), ticks = eyTicks_(tasks), supply = {};
  people.forEach(function(p) { supply[p] = eySupplyOf_(p, cur.current, orders, usual, exams, ticks, today); });
  return { ok: true, today: today, people: people, current: cur.current.map(function(r) { return Object.assign(r, { copy: eyCopyText_(r) }); }), history: cur.history,
    usual: usual, orders: orders.sort(function(a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 40), supply: supply, exams: exams };
}

/** One person's contacts supply from the current prescriptions, orders, usual brands, exams and ticks (the page, the previews and the saves alike). */
function eySupplyOf_(p, current, orders, usual, exams, ticks, today) {
  var rx = (current || []).filter(function(r) { return r.person === p && r.kind === 'contacts'; })[0];
  var ex = (exams || []).filter(function(x) { return x.person === p; })[0], rxExam = rx ? rx.exam : '';
  // The next exam counts once it's on the calendar: booked ahead, or a visit after the current prescription's exam.
  var on = ex ? (ex.scheduledNext || (ex.lastVisit && rxExam && ex.lastVisit > rxExam ? ex.lastVisit : '')) : '';
  return eySupply_(p, orders, usual, today, ticks, rx ? rx.expires : '', on ? { on: on } : null);
}

/**
 * #316: a person's supply before and after a change, with the change applied by `mod(inp)` (it edits
 * the copies of the orders, usual brands or current prescriptions it's given). → { before, after }.
 */
function eySupplyChange_(person, mod) {
  var rows = eyRxRows_(), cur = eyCurrent_(rows), usual = eyUsualRows_(), orders = eyOrderRows_(), today = eyToday_(), exams = [];
  try { exams = (getHealthAppointments_() || []).filter(function(a) { return /eye|optom|ophthal/i.test(a.type); })
    .map(function(a) { return { person: a.person, type: a.type, lastVisit: a.lastVisit, scheduledNext: a.scheduledNext }; }); } catch (e) {}
  var ticks = eyTicks_(eyTaskRows_());
  var before = eySupplyOf_(person, cur.current, orders, usual, exams, ticks, today);
  var inp = { current: cur.current.map(function(r) { return Object.assign({}, r); }), orders: orders.map(function(o) { return Object.assign({}, o); }), usual: usual.map(function(u) { return Object.assign({}, u); }) };
  mod(inp);
  return { before: before, after: eySupplyOf_(person, inp.current, inp.orders, inp.usual, exams, ticks, today) };
}

/**
 * Pure (#316): a contacts supply before and after, in words. first: a line to lead with (or '').
 * → lines ({t, warn} when the prescription runs out first).
 */
function eySupplyLines_(before, after, first) {
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var nice = function(iso) { if (!iso) return ''; var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); return D[d.getUTCDay()] + ' ' + M[+p[1] - 1] + ' ' + (+p[2]); };
  var was = function(a, b) { return b && b !== a ? ' (was ' + nice(b) + ')' : ''; };
  var out = first ? [first] : [], b = before && !before.onWay ? before : null;
  if (!after) return out.concat(['Not counted yet: set the usual contacts’ lenses per pack, and log an order']);
  if (after.onWay) return out.concat(['On the way: the count starts the day it arrives']);
  if (after.queued > 0) out.push('It waits behind the lenses in use: it starts after ' + nice(after.lastsTo));
  if (after.nextChange) out.push('Next “Change contacts” (pair ' + after.nextChange.k + ' of ' + after.nextChange.of + ') is due ' + nice(after.nextChange.due) + (b && b.nextChange ? was(after.nextChange.due, b.nextChange.due) : ''));
  out.push('They run out around ' + nice(after.lastsTo) + (b ? was(after.lastsTo, b.lastsTo) : ''));
  if (!after.ordered) out.push('Reorder Task and flag from ' + nice(after.reorderOn) + (b ? was(after.reorderOn, b.reorderOn) : '') + '; High from ' + nice(after.highOn));
  if (after.rxFirst) out.push({ t: 'The prescription expires ' + nice(after.rxExpires) + ', before they run out: book the exam first', warn: true });
  return out;
}

/** The Tasks tab's rows (ID, Task, Added, Due, Status, Recurring, Notes, Flagged, Completed), or [] when there's none. */
function eyTaskRows_() {
  var sh = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues();
}
/** Pure: { change tag: the day its Task was ticked } from the Tasks rows. */
function eyTicks_(rows) {
  var out = {};
  (rows || []).forEach(function(r) { var n = eyText_(r[6]), m = n.match(/VERA eyes:change\|[^|]+\|[^|]+\|\d+/);
    if (m && eyText_(r[4]) === 'Done') out[m[0]] = eyYmd_(r[8]) || eyYmd_(r[3]); });
  return out;
}
/** Pure: every VERA eyes tag already on a Task, any status → { tag: true }. */
function eyTagsSeen_(rows) {
  var out = {};
  (rows || []).forEach(function(r) { var m = eyText_(r[6]).match(/VERA eyes:[a-z]+\|.*?(?= \(from Health|$)/); if (m) out[m[0]] = true; });
  return out;
}

// ---- reading a photo -------------------------------------------------------------------------

/** The Claude content block for an image or a PDF. */
function eyBlock_(b64, mime) {
  return mime === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: mime, data: b64 } }
                                    : { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
}

function eyCheckFile_(b) {
  var b64 = String((b && b.imageBase64) || '').replace(/^data:[^,]+,/, ''), mime = String((b && b.mime) || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (!b64) return { error: 'No photo came through.' };
  if (EY_MIMES_.indexOf(mime) === -1) return { error: 'That isn’t a photo or a PDF.' };
  if (b64.length > EY_MAX_B64_) return { error: 'That file is over 10 MB.' };
  return { b64: b64, mime: mime };
}

/** POST eye_read { imageBase64, mime, kind } → { ok, kind, values, unsure, exam, expires, doctor, lens, wear } (nothing saved). */
function webEyeRead_(body) {
  var f = eyCheckFile_(body); if (f.error) return { ok: false, error: f.error };
  var kind = /contact/i.test(body && body.kind) ? 'contacts' : 'glasses';
  var prompt = 'This is an eye ' + (kind === 'contacts' ? 'CONTACT LENS' : 'GLASSES (spectacle)') + ' prescription. Read it exactly as written.\n' +
    'Return ONLY JSON (no markdown): {"odSph","odCyl","odAxis",' + (kind === 'glasses' ? '"odAdd",' : '') + '"osSph","osCyl","osAxis",' + (kind === 'glasses' ? '"osAdd","pd",' : '"bc","dia","lens","wear",') +
    '"exam":"yyyy-mm-dd or empty","expires":"yyyy-mm-dd or empty","doctor":"name and practice or empty","unsure":[names of any field you could not read with confidence]}.\n' +
    'OD is the right eye, OS the left. Keep signs on powers (e.g. "-2.25", "+0.50"); use "" for anything not written. Do not guess: if a digit is unclear, give your best reading and list the field in unsure.';
  // #260 phase 2 (PhotoRead.js): OCR, then AI; without AI the numbers are read from the OCR text.
  var pr = prRead_('eye_read', {
    files: [{ b64: f.b64, mime: f.mime }],
    ai: function() {
      return veraAiFetch_('eye_read', { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01' },
        payload: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 800, messages: [{ role: 'user', content: [eyBlock_(f.b64, f.mime), { type: 'text', text: prompt }] }] }) });
    },
    read: function(ocr) { return prEyeRx_(ocr, kind); }
  });
  if (!pr.ok) return { ok: false, error: pr.code === 503 ? pr.error : 'Couldn’t read it right now (HTTP ' + pr.code + '). You can type the numbers instead.' };
  var got = null;
  if (pr.source === 'ai') { var m = pr.text.match(/\{[\s\S]*\}/); try { got = m ? JSON.parse(m[0]) : null; } catch (e) {} }
  else got = pr.obj;
  if (!got) return { ok: false, error: 'VERA couldn’t make out a prescription in that. Try a closer photo, or type the numbers.' };
  // Read without AI, every number is marked for you to check against the paper before saving.
  var marks = pr.source === 'ai' ? (Array.isArray(got.unsure) ? got.unsure : []) : (EY_FIELDS_[kind] || []).filter(function(k) { return eyText_(got[k]); }).concat(pr.unsure || []);
  var clean = eyRxClean_(kind, got, marks);
  return { ok: true, kind: kind, values: clean.values, unsure: clean.unsure, exam: eyYmd_(got.exam), expires: eyYmd_(got.expires), doctor: eyText_(got.doctor).slice(0, 80),
    lens: eyText_(got.lens).slice(0, 80), wear: eyText_(got.wear).slice(0, 30), source: pr.source };
}

/** POST eye_save { id?, person, kind, values, exam, expires, doctor, lens, wear, notes, imageBase64?, mime? } */
function webEyeSave_(body) {
  var b = body || {}, person = eyText_(b.person).slice(0, 40), kind = /contact/i.test(b.kind) ? 'contacts' : 'glasses';
  if (!person) return { ok: false, error: 'Whose prescription is it?' };
  if (/^[=+@]/.test(person) || /^[=+@]/.test(eyText_(b.doctor)) || /^[=+@]/.test(eyText_(b.lens))) return { ok: false, error: 'A name can’t start with =, + or @.' };
  var exam = eyText_(b.exam);
  if (exam && !/^\d{4}-\d{2}-\d{2}$/.test(exam)) return { ok: false, error: 'The exam date isn’t a date.' };
  var clean = eyRxClean_(kind, b.values || {}, []);
  if (!(EY_FIELDS_[kind] || []).some(function(f) { return clean.values[f]; })) return { ok: false, error: 'Add at least the sphere (SPH or PWR) for one eye.' };
  if (clean.unsure.length && !b.confirmed && !b.preview) return { ok: false, unsure: clean.unsure, error: 'Check the marked numbers, then save again.' };
  // #316: a contacts prescription moves the reorder (it comes earlier when the prescription runs out first).
  var rxLines = [];
  if (kind === 'contacts') {
    try { var newExp = eyExpiry_(kind, exam, b.expires);
      var ch = eySupplyChange_(person, function(inp) {
        var cur = { id: eyText_(b.id) || 'new', person: person, kind: 'contacts', exam: exam, expires: newExp, updated: new Date().toISOString() };
        inp.current = inp.current.filter(function(r) { return !(r.person === person && r.kind === 'contacts') || (exam && r.exam > exam); });
        if (!inp.current.some(function(r) { return r.person === person && r.kind === 'contacts'; })) inp.current.push(cur); });
      rxLines = eySupplyLines_(ch.before, ch.after, newExp ? 'This prescription expires ' + newExp : ''); } catch (e) { Logger.log('eye_save lines: ' + e.message); }
  }
  if (b.preview) return { ok: true, preview: true, lines: rxLines };
  var photo = eyText_(b.photo), photoError = '';
  if (b.imageBase64) {
    var f = eyCheckFile_(b); if (f.error) return { ok: false, error: f.error };
    var ext = f.mime === 'application/pdf' ? '.pdf' : '';
    // The prescription is saved even when Drive refuses the photo; you're told why.
    try { photo = veraDriveSave_(EY_FOLDER_, Utilities.newBlob(Utilities.base64Decode(f.b64), f.mime, person + ' ' + kind + ' ' + (exam || eyToday_()) + ext)); }
    catch (e) { Logger.log('eye_save photo: ' + e.message); photoError = veraDriveErrorText_(e.message); }
  }
  return tiLocked_(function() {
    var sh = eySheet_(EY_RX_TAB_, EY_RX_HEADERS_), id = eyText_(b.id) || tiMintId_('EY-');
    var row = [id, person, kind === 'contacts' ? 'Contacts' : 'Glasses', exam, eyExpiry_(kind, exam, b.expires), eyText_(b.doctor).slice(0, 80)];
    ['odSph', 'odCyl', 'odAxis', 'odAdd', 'osSph', 'osCyl', 'osAxis', 'osAdd', 'pd', 'bc', 'dia'].forEach(function(k) { row.push(clean.values[k] || ''); });
    row.push(eyText_(b.lens).slice(0, 80), eyText_(b.wear).slice(0, 30), photo, eyText_(b.notes).slice(0, 300), new Date().toISOString());
    var at = tiRowOf_(sh, EY_RX_HEADERS_.length, id);
    sh.getRange(at === -1 ? sh.getLastRow() + 1 : at, 1, 1, EY_RX_HEADERS_.length).setNumberFormat('@').setValues([row]);
    return { ok: true, id: id, photo: photo, expires: row[4], photoError: photoError, lines: rxLines };
  });
}

/** GET eye_photo { id } → the photo as a data URL (images) or its Drive link (PDFs). */
function webEyePhoto_(e) {
  var id = eyText_(e && e.parameter && e.parameter.id), r = eyRxRows_().filter(function(x) { return x.id === id; })[0];
  if (!r || !r.photo) return { ok: false, error: 'No photo for that prescription.' };
  var file = DriveApp.getFileById(r.photo), mime = file.getMimeType();
  if (mime === 'application/pdf') return { ok: true, url: file.getUrl(), pdf: true };
  return { ok: true, dataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(file.getBlob().getBytes()) };
}

/** A row by ID removed from one of the three tabs. */
function eyDelete_(tab, headers, id) {
  id = eyText_(id); if (!id) return { ok: false, error: 'id required' };
  return tiLocked_(function() { var sh = eySheet_(tab, headers), at = tiRowOf_(sh, headers.length, id);
    if (at === -1) return { ok: false, error: 'That’s already gone.' }; sh.deleteRow(at); return { ok: true }; });
}
/** POST eye_delete { id } — the photo stays in Drive. */
function webEyeDelete_(body) { return eyDelete_(EY_RX_TAB_, EY_RX_HEADERS_, body && body.id); }

/** POST eye_usual_save { id?, person, what, brand, lensesPerPack, lensLife ('month' | '2weeks' | 'day'), store, link, price } */
function webEyeUsualSave_(body) {
  var b = body || {}, person = eyText_(b.person).slice(0, 40), what = eyText_(b.what).slice(0, 40);
  if (!person || !what) return { ok: false, error: 'Say whose it is and what it is.' };
  if ([person, what, b.brand, b.store].some(function(x) { return /^[=+@]/.test(eyText_(x)); })) return { ok: false, error: 'A name can’t start with =, + or @.' };
  var link = eyText_(b.link); if (link && !/^https?:\/\//i.test(link)) return { ok: false, error: 'The link should start with https://' };
  var lpp = eyText_(b.lensesPerPack); if (lpp && !(Number(lpp) > 0 && Number(lpp) <= 400)) return { ok: false, error: 'Lenses per pack is a number, like 6.' };
  var life = eyText_(b.lensLife); if (life && ['month', '2weeks', 'day'].indexOf(life) === -1) return { ok: false, error: 'Each lens lasts a month, 2 weeks or a day.' };
  // #316: contacts are recounted with the new pack size or lens life, before it's written.
  var lines = [];
  if (/contact/i.test(what)) {
    try { var ch = eySupplyChange_(person, function(inp) {
        var nu = { id: eyText_(b.id) || 'new', person: person, what: what, brand: eyText_(b.brand), lensesPerPack: String(lpp).replace(/[^\d.]/g, ''), lensLife: life, store: eyText_(b.store), link: link, price: eyText_(b.price) };
        var at = -1; inp.usual.forEach(function(u, i) { if (u.id === nu.id) at = i; });
        if (at === -1) inp.usual.unshift(nu); else inp.usual[at] = nu; });
      lines = eySupplyLines_(ch.before, ch.after, ''); } catch (e) { Logger.log('eye_usual_save lines: ' + e.message); }
  }
  if (b.preview) return { ok: true, preview: true, lines: lines };
  return tiLocked_(function() { var sh = eySheet_(EY_USUAL_TAB_, EY_USUAL_HEADERS_), id = eyText_(b.id) || tiMintId_('EU-');
    var row = [id, person, what, eyText_(b.brand).slice(0, 80), lpp, life, eyText_(b.store).slice(0, 60), link.slice(0, 300), eyText_(b.price).slice(0, 20)];
    var at = tiRowOf_(sh, EY_USUAL_HEADERS_.length, id); if (at === -1) sh.appendRow(row); else sh.getRange(at, 1, 1, row.length).setValues([row]);
    return { ok: true, id: id, lines: lines }; });
}
function webEyeUsualDelete_(body) { return eyDelete_(EY_USUAL_TAB_, EY_USUAL_HEADERS_, body && body.id); }

/** POST eye_order_log { person, date, what, boxes, store, cost, paidWith, notes, received? } */
function webEyeOrderLog_(body) {
  var b = body || {}, person = eyText_(b.person).slice(0, 40), date = eyText_(b.date) || eyToday_();
  if (!person) return { ok: false, error: 'Whose order is it?' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Pick the order date.' };
  var boxes = eyText_(b.boxes); if (boxes && !(Number(boxes) > 0)) return { ok: false, error: 'Boxes per eye is a number.' };
  var rec = eyText_(b.received); if (rec && (!/^\d{4}-\d{2}-\d{2}$/.test(rec) || rec < date)) return { ok: false, error: 'The day it arrived is a date on or after the order.' };
  if ([person, b.what, b.store].some(function(x) { return /^[=+@]/.test(eyText_(x)); })) return { ok: false, error: 'A name can’t start with =, + or @.' };
  return tiLocked_(function() { var id = tiMintId_('EO-');
    eySheet_(EY_ORDER_TAB_, EY_ORDER_HEADERS_).appendRow([id, person, date, eyText_(b.what).slice(0, 40) || 'Contacts', boxes, eyText_(b.store).slice(0, 60), eyText_(b.cost).slice(0, 20), eyText_(b.paidWith).slice(0, 30), eyText_(b.notes).slice(0, 200), rec]);
    return { ok: true, id: id }; });
}
/** POST eye_order_received { id, date? (default today; '' clears) } — the count starts the day it arrived. */
function webEyeOrderReceived_(body) {
  var b = body || {}, id = eyText_(b.id), on = b.date === '' ? '' : (eyText_(b.date) || eyToday_());
  if (!id) return { ok: false, error: 'id required' };
  if (on && !/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, error: 'Pick the day it arrived.' };
  // #316: the count it starts, before it's written (the same supply planner the page and the Tasks use).
  var lines = [];
  try {
    var who = (eyOrderRows_().filter(function(o) { return o.id === id; })[0] || {}).person;
    if (who) { var ch = eySupplyChange_(who, function(inp) { inp.orders.forEach(function(o) { if (o.id === id) o.received = on; }); });
      lines = eySupplyLines_(ch.before, ch.after, on ? 'Counting starts ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+on.slice(5, 7) - 1] + ' ' + (+on.slice(8, 10)) + (ch.after && ch.after.orderId === id ? ': ' + ch.after.pairs + ' pairs' : '') : 'Not received after all: the count goes back to what was there'); }
  } catch (e) { Logger.log('eye_order_received lines: ' + e.message); }
  if (b.preview) return { ok: true, preview: true, lines: lines };
  var r = tiLocked_(function() { var sh = eySheet_(EY_ORDER_TAB_, EY_ORDER_HEADERS_), at = tiRowOf_(sh, EY_ORDER_HEADERS_.length, id);
    if (at === -1) return { ok: false, error: 'That order is gone.' };
    var ordered = eyYmd_(sh.getRange(at, 3, 1, 1).getValues()[0][0]);
    if (on && ordered && on < ordered) return { ok: false, error: 'It can’t arrive before it was ordered (' + ordered + ').' };
    sh.getRange(at, 10, 1, 1).setNumberFormat('@').setValues([[on]]); return { ok: true, id: id, received: on }; });
  if (r.ok) { try { eySyncTasks_(); } catch (e) { Logger.log('eye_order_received tasks: ' + e.message); } r.lines = lines; }
  return r;
}
function webEyeOrderDelete_(body) { return eyDelete_(EY_ORDER_TAB_, EY_ORDER_HEADERS_, body && body.id); }

/** Nightly: a prescription about to expire, contacts about to run out. Each flag closes itself. */
function checkEyes_() {
  var ss = getSpreadsheet(), flagSheet = ss.getSheetByName(TABS.FLAGS);
  if (!flagSheet) return { skipped: 'no flags tab' };
  if (!ss.getSheetByName(EY_RX_TAB_) && !ss.getSheetByName(EY_ORDER_TAB_)) return { skipped: 'no eye prescriptions yet' };
  var d = webGetEyes_(), wanted = eyFlags_(d.current, d.supply, d.today);
  upsertKeyedFlags_(flagSheet, EY_FLAG_PREFIX_, 'Eyes', wanted, d.today);
  var made = eySyncTasks_(d);
  return { flags: Object.keys(wanted).length, tasks: made };
}

/**
 * The Tasks contacts want (eyTaskPlan_), each made once and tagged in its notes; and 2 months before a
 * prescription expires, with no exam on the calendar or booked, Appointments' "Call … to book" Task.
 * Runs nightly, and right after a change Task is ticked (WebApp.js webCompleteTask_). → how many made.
 */
function eySyncTasks_(d) {
  d = d || webGetEyes_();
  var sheet = getSpreadsheet().getSheetByName(TABS.TASKS);
  if (!sheet) return 0;
  var rows = eyTaskRows_(), seen = eyTagsSeen_(rows), made = 0, owner = '';
  try { owner = peopleOwnerName_(); } catch (e) {}
  Object.keys(d.supply || {}).forEach(function(p) {
    eyTaskPlan_(p, d.supply[p], d.today, seen, owner && owner !== 'Owner' && p !== owner && (d.people || []).length > 1).forEach(function(t) {
      veraLocked_(function() {
        var id = taskNextId_(sheet, d.today.replace(/-/g, ''));
        sheet.getRange(sheet.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, t.text, d.today, t.due < d.today ? d.today : t.due, 'Open', '', t.tag + ' (from Health › Care › Eyes) ' + t.notes, '', '']]);
      });
      seen[t.tag] = true; made++;
    });
  });
  // Book the exam: 2 months before the contacts (else glasses) prescription expires.
  (d.people || []).forEach(function(p) {
    var rx = (d.current || []).filter(function(r) { return r.person === p && r.expires; }).sort(function(a, b) { return a.kind === 'contacts' ? -1 : 1; })[0];
    if (!rx || d.today < eyAddMonths_(rx.expires, -2)) return;
    var ex = (d.exams || []).filter(function(x) { return x.person === p; })[0] || { type: 'Eye Exam' };
    if (ex.scheduledNext || (ex.lastVisit && ex.lastVisit > rx.exam)) return;
    var from = eyAddMonths_(rx.expires, -2), tag = (typeof APC_TASK_TAG_ === 'string' ? APC_TASK_TAG_ : 'VERA appt book:') + String(p).trim().toLowerCase() + '|' + String(ex.type).trim().toLowerCase();
    if (rows.some(function(r) { return eyText_(r[6]).indexOf(tag) !== -1 && (eyYmd_(r[2]) || '') >= from; })) return;
    try { var r = webApptBook_({ parameter: { person: p, type: ex.type } }); if (r && r.made) made++; } catch (e) { Logger.log('eyes book exam: ' + e.message); }
  });
  return made;
}

/** Chat: the current prescriptions for a person, as text. */
function eyChatText_(person) {
  var d = webGetEyes_(), p = eyText_(person).toLowerCase();
  var rows = d.current.filter(function(r) { return !p || r.person.toLowerCase() === p; });
  if (!rows.length) return 'No eye prescriptions saved' + (person ? ' for ' + person : '') + ' yet (Health › Care › Eyes).';
  return rows.map(function(r) { return r.person + ' · ' + r.kind + (r.exam ? ' (exam ' + r.exam + ')' : '') + ': ' + r.copy; }).join('\n');
}
