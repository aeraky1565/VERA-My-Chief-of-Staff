// ============================================================
// Ahead.js — the Ahead page: the week, and the decisions with a deadline (#269, step 2)
// ============================================================
//
// Two tabs, read from dates VERA already has:
//   Week — decisions due this week, clashes this week (Clashes.js), promises still open
//          (🤝 Tasks), 3 suggested priorities (Swap, Block on calendar) and the week at a glance.
//   Decisions — every decision with a deadline, soonest first: a contract's decide-by date, a CD
//          maturing, a return window closing, a card's annual fee, ARIA's "book now", a TESS job
//          closing, a WILLA plan that lands in a tight month, and any flag keyed DECIDE-. One tap on an option (plus an optional note) logs it; "Ask me
//          tomorrow" hides it for a day. After deciding, VERA offers its next step as a Task.
//          The Log shows past decisions, with "Good call?" 👍/👎 once 30 days have passed.
//
// VERA drafts, you approve: nothing is written until you tap. The log is the "Decisions Log" tab.

var AH_LOG_TAB_ = 'Decisions Log';
var AH_LOG_HEADERS_ = ['ID', 'Decision Key', 'Decision', 'Kind', 'Deadline', 'Choice', 'Note', 'Decided', 'Good Call', 'Ask Again'];
var AH_AHEAD_DAYS_ = 45;

/** Pure: 'yyyy-MM-dd' + n days, and whole days between. */
function ahAddDays_(iso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function ahDays_(a, b) {
  var p = function(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
  var x = p(a), y = p(b);
  return x === null || y === null ? null : Math.round((y - x) / 86400000);
}
function ahIso_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function ahText_(s) { return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[=+\-@]+\s*/, '').slice(0, 300); }

// ---- TESS deadlines and WILLA's tight months ---------------------------------------------------
// TESS: a New or Saved job with a closing date (tessDeadline_, Notify.js) is an "apply or pass".
// WILLA: a month is tight when it has at least AH_TIGHT_MIN_ITEMS_ cash-flow items and more goes
// out than comes in. Out: Plan items. In: RSUs paying out, CDs maturing, and any Plan item that is
// income (a negative amount, or an Income category). A Plan item that can wait, in a tight month
// that hasn't started yet, is a "keep it or push it" decision, due the 1st of that month.

var AH_TIGHT_MIN_ITEMS_ = 2;

function ahShortId_(k) { return typeof actNowShort_ === 'function' ? actNowShort_(k) : String(k || '').slice(0, 40); }
function ahMoney_(n) { return '$' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US'); }
function ahMonthName_(ym) {
  var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : String(ym || '');
}
function ahPlanIsIn_(p) { return (Number(p.amount) || 0) < 0 || /income|bonus|refund|payout/i.test(p.category || ''); }

/** Pure: TESS's Tracker rows (with header) → New and Saved jobs that have a closing date. */
function ahTessJobs_(rows) {
  if (!rows || rows.length < 2 || typeof tessDeadline_ !== 'function') return [];
  var c = actNowCols_(rows[0]), col = function(r, n) { var i = c[n]; return i === undefined ? '' : r[i]; };
  return rows.slice(1).map(function(r) {
    var status = String(col(r, 'status')).trim().toLowerCase();
    if (status !== 'new' && status !== 'saved') return null;
    var title = String(col(r, 'title')).trim(), co = String(col(r, 'company')).trim();
    var deadline = tessDeadline_(col(r, 'notes'), col(r, 'deadline') || col(r, 'closes'));
    if ((!title && !co) || !deadline) return null;
    return { title: title, company: co, status: status, deadline: deadline, url: String(col(r, 'job link')).trim(), score: String(col(r, 'score') || '').trim() };
  }).filter(Boolean);
}

/** Pure: WILLA's months → {'yyyy-MM': {in, out, inTotal, outTotal, why}} for the tight ones only. */
function ahTightMonths_(plans, rsus, cds) {
  var m = {}, at = function(ym) { return m[ym] = m[ym] || { in: 0, out: 0, inTotal: 0, outTotal: 0 }; };
  (plans || []).forEach(function(p) {
    if (!/^\d{4}-\d{2}$/.test(p.month || '')) return;
    var x = at(p.month), a = Math.abs(Number(p.amount) || 0);
    if (ahPlanIsIn_(p)) { x.in++; x.inTotal += a; } else { x.out++; x.outTotal += a; }
  });
  (rsus || []).forEach(function(r) { if (/^\d{4}-\d{2}$/.test(r.month || '')) { var x = at(r.month); x.in++; x.inTotal += Number(r.value) || 0; } });
  (cds || []).forEach(function(c) { var ym = String(c.matures || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(ym)) { var x = at(ym); x.in++; x.inTotal += Number(c.amount) || 0; } });
  var out = {};
  Object.keys(m).forEach(function(ym) {
    var x = m[ym];
    if (x.in + x.out < AH_TIGHT_MIN_ITEMS_ || x.outTotal <= x.inTotal) return;
    x.why = ahMonthName_(ym) + ' is tight: ' + x.out + ' going out (' + ahMoney_(x.outTotal) + '), ' + (x.in ? x.in + ' coming in (' + ahMoney_(x.inTotal) + ')' : 'nothing coming in') + '.';
    out[ym] = x;
  });
  return out;
}

/**
 * Pure: the decisions from each source's items. src: {contracts:[{id,name,endDate,noticeDays,status}],
 * cds:[{name, matures}], returns:[{id, item, returnBy}], cards:[{id, name, fee, feeDate}],
 * flags:[{id, key, flag, due}]} → [{key, kind, title, deadline, options:[], from, tab}]
 */
function ahCandidates_(src, todayIso) {
  src = src || {};
  var out = [], until = ahAddDays_(todayIso, AH_AHEAD_DAYS_);
  var add = function(d) { if (d.deadline && d.deadline >= todayIso && d.deadline <= until) out.push(d); };
  (src.contracts || []).forEach(function(c) {
    if (!c.endDate || !/active/i.test(c.status || 'Active')) return;
    // Decide by the end date less its notice period (its own, else its kind's default: Contracts.js).
    var nd = c.noticeDays === '' || c.noticeDays == null || isNaN(Number(c.noticeDays)) ? 60 : Number(c.noticeDays);
    var kind = c.kind || (typeof ctKind_ === 'function' ? ctKind_(c.category, c.name) : 'Other'), ends = ahMonthDay_(c.endDate);
    var why = nd ? 'Notice: ' + nd + ' days before it ends' + (c.noticeSet === false ? ' (the ' + (kind === 'Insurance' ? 'policy' : kind === 'Housing' ? 'lease' : 'usual') + ' default)' : '') + '.' : 'No notice needed: decide by the day it ends.';
    var d = { key: 'contract|' + c.id + '|' + c.endDate, kind: 'contract', name: c.name, sort: kind, deadline: ahAddDays_(c.endDate, -nd), from: 'Contracts', tab: 'finances' };
    if (kind === 'Insurance') add(Object.assign(d, { title: c.name + ' renews ' + ends + ': keep it or cancel?', options: ['Keep it', 'Cancel it', 'Not sure yet'],
      why: why + ' Check the renewal price, and that autopay stays set on the right card.' }));
    else if (kind === 'Housing') add(Object.assign(d, { title: c.name + ' ends ' + ends + ': renew, go month-to-month, or give notice?', options: ['Renew', 'Month-to-month', 'Give notice', 'Not sure yet'],
      why: why + ' Notice goes in writing.' }));
    else add(Object.assign(d, { title: c.name + ': renew or give notice', options: ['Renew', 'Give notice', 'Not sure yet'], why: why }));
  });
  (src.cds || []).forEach(function(c) {
    var d = ahIso_(c.matures);
    add({ key: 'cd|' + c.name + '|' + d, kind: 'cd', title: c.name + ' matures: roll it over or move it', deadline: d,
      options: ['Roll it over', 'Move to savings', 'Something else'], from: 'Net worth', tab: 'finances' });
  });
  (src.returns || []).forEach(function(p) {
    var d = ahIso_(p.returnBy);
    add({ key: 'return|' + (p.id || p.item) + '|' + d, kind: 'return', title: 'Keep or return ' + p.item, deadline: d,
      options: ['Keep it', 'Return it'], from: 'Planned purchases', tab: 'shopping' });
  });
  (src.cards || []).forEach(function(c) {
    add({ key: 'fee|' + (c.id || c.name) + '|' + c.feeDate, kind: 'fee', title: c.name + ': keep it for its ' + c.fee + ' annual fee?', deadline: c.feeDate,
      options: ['Keep it', 'Downgrade or cancel'], from: 'Cards', tab: 'finances' });
  });
  (src.jobs || []).forEach(function(j) {
    var name = [j.title, j.company].filter(Boolean).join(' · ');
    add({ key: 'job|' + ahShortId_(j.url || j.company + '|' + j.title) + '|' + j.deadline, kind: 'job',
      title: (j.status === 'saved' ? 'Apply before it closes: ' : 'Apply or pass: ') + name, deadline: j.deadline,
      why: 'TESS ' + (j.status === 'saved' ? 'job you saved' : 'match') + (j.score ? ', score ' + j.score : '') + '. Closes ' + j.deadline + '.',
      options: ['Apply', 'Pass', 'Not sure yet'], from: 'TESS', tab: 'career', url: j.url || '' });
  });
  var tight = ahTightMonths_(src.plans, src.rsus, src.cds);
  (src.plans || []).forEach(function(p) {
    var t = tight[p.month];
    if (!t || !p.canDefer || ahPlanIsIn_(p)) return;   // a month already started drops out with its past deadline
    var mon = ahMonthName_(p.month);
    add({ key: 'tight|' + p.item + '|' + p.month, kind: 'tight', title: p.item + (p.amount ? ' (' + ahMoney_(p.amount) + ')' : '') + ' lands in a tight month: keep it in ' + mon + ' or push it?',
      deadline: p.month + '-01', why: t.why, item: p.item, options: ['Keep it in ' + mon, 'Push it later', 'Not sure yet'], from: 'WILLA', tab: 'finances', url: src.willaUrl || '' });
  });
  (src.flags || []).forEach(function(f) {
    var k = String(f.key || ''), aria = /^ARIA\|/.test(k) && /book/i.test(f.flag || '');
    if (!/^(DECIDE|DECISION)[-_:]/i.test(k) && !aria) return;
    add({ key: 'flag|' + k, kind: aria ? 'book' : 'flag', title: String(f.flag || '').trim(), deadline: ahIso_(f.due) || todayIso,
      options: aria ? ['Book it', 'Wait'] : ['Yes', 'No', 'Not sure yet'], from: aria ? 'ARIA' : 'Flags', tab: aria ? 'travel' : 'flags', flagId: f.id });
  });
  return out.sort(function(a, b) { return a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0; });
}

/** Pure: the open decisions — not decided, not put off until later than today. log: rows as objects. */
function ahOpen_(cands, log, todayIso) {
  var decided = {}, later = {};
  (log || []).forEach(function(r) {
    if (r.choice) decided[r.key] = true;
    else if (r.askAgain && r.askAgain > todayIso) later[r.key] = true;
  });
  return (cands || []).filter(function(d) { return !decided[d.key] && !later[d.key]; })
    .map(function(d) { var n = ahDays_(todayIso, d.deadline); return Object.assign({}, d, { days: n }); });
}

/** Pure: a contract's next step, by its kind. */
function ahContractStep_(d, c, due) {
  var n = d.name || d.title.replace(/: renew or give notice$/, '');
  if (d.sort === 'Insurance') return /cancel/i.test(c) ? { title: 'Cancel ' + n + ' before it renews', due: due }
    : { title: 'Check ' + n + '’s renewal: the new price, and autopay still on the right card', due: due };
  if (/month-to-month/i.test(c)) return { title: 'Tell the landlord in writing: month-to-month after ' + n + ' ends', due: due };
  return { title: (/notice/i.test(c) ? 'Send notice: ' : 'Renew: ') + n, due: due };
}
function ahMonthDay_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + (+m[3]) : '';
}

/** Pure: VERA's next step after a choice: a Task it can make. → {title, due} or null. */
function ahNextStep_(d, choice, todayIso) {
  var due = d.deadline && d.deadline >= todayIso ? d.deadline : todayIso;
  var c = String(choice || '');
  if (/not sure|something else|wait/i.test(c)) return null;
  if (d.kind === 'contract') return ahContractStep_(d, c, due);
  if (d.kind === 'cd') return { title: c + ': ' + d.title.replace(/ matures: .*$/, ''), due: due };
  if (d.kind === 'return') return /return/i.test(c) ? { title: d.title.replace(/^Keep or return /, 'Return '), due: due } : null;
  if (d.kind === 'fee') return /downgrade|cancel/i.test(c) ? { title: 'Call to downgrade or cancel ' + d.title.replace(/: keep it.*$/, ''), due: ahAddDays_(due, -3) < todayIso ? todayIso : ahAddDays_(due, -3) } : null;
  if (d.kind === 'job') return /^apply$/i.test(c) ? { title: 'Apply: ' + d.title.replace(/^(Apply or pass|Apply before it closes): /, ''), due: ahAddDays_(due, -2) < todayIso ? todayIso : ahAddDays_(due, -2) } : null;
  if (d.kind === 'tight') return /push/i.test(c) ? { title: 'Move ' + d.item + ' to a later month in WILLA', due: todayIso } : null;
  if (d.kind === 'book') return /book/i.test(c) ? { title: 'Book it: ' + d.title, due: todayIso } : null;
  return { title: 'Follow up: ' + d.title + ' (' + c + ')', due: due };
}

/**
 * Pure: the week. open: ahOpen_; clashes: [{id, flag, due}] (open CLASH- flags); tasks: getOpenTasks;
 * events: [{day:'yyyy-MM-dd', allDay}]; bills: billsDueSoon_; trips: [{label, startDate}].
 * → {decisions, clashes, promises, priorities:[{text, kind, by}], glance:{meetings, busiest, bills, trips}}
 */
function ahWeek_(open, clashes, tasks, events, bills, trips, todayIso) {
  var end = ahAddDays_(todayIso, 6), wd = function(iso) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T12:00:00Z').getUTCDay()]; };
  var decisions = (open || []).filter(function(d) { return d.deadline <= end; });
  var cl = (clashes || []).filter(function(c) { var d = ahIso_(c.due); return !d || d <= end; });
  var promises = (tasks || []).filter(function(t) { return /^\s*🤝/.test(t.task); }).map(function(t) { return { id: t.id, text: String(t.task).replace(/^\s*🤝\s*/, ''), due: t.dueDate || '' }; });
  var pri = [];
  cl.forEach(function(c) { pri.push({ text: 'Sort the clash: ' + String(c.flag || '').replace(/^\S+\s/, '').replace(/, during .*$/, ''), kind: 'clash', by: ahIso_(c.due) || todayIso }); });
  decisions.forEach(function(d) { pri.push({ text: 'Decide: ' + d.title, kind: 'decide', by: d.deadline }); });
  promises.filter(function(p) { return !p.due || p.due <= end; }).forEach(function(p) { pri.push({ text: 'Keep a promise: ' + p.text, kind: 'promise', by: p.due || end }); });
  (tasks || []).filter(function(t) { return !/^\s*🤝/.test(t.task) && t.isOverdue; }).sort(function(a, b) { return (a.daysUntilDue || 0) - (b.daysUntilDue || 0); })
    .slice(0, 3).forEach(function(t) { pri.push({ text: 'Clear an overdue Task: ' + t.task, kind: 'task', by: todayIso }); });
  (tasks || []).filter(function(t) { return !/^\s*🤝/.test(t.task) && !t.isOverdue && t.daysUntilDue != null && t.daysUntilDue <= 6 && !/VERA home (trash|upkeep):/.test(t.notes || ''); })
    .forEach(function(t) { pri.push({ text: t.task, kind: 'task', by: t.dueDate || end }); });
  var meet = {};
  (events || []).forEach(function(e) { if (!e.allDay && e.day >= todayIso && e.day <= end) meet[e.day] = (meet[e.day] || 0) + 1; });
  var total = Object.keys(meet).reduce(function(s, k) { return s + meet[k]; }, 0);
  var busiest = Object.keys(meet).sort(function(a, b) { return meet[b] - meet[a] || (a < b ? -1 : 1); })[0] || '';
  return {
    decisions: decisions, clashes: cl, promises: promises, priorities: pri.slice(0, 9),
    glance: { meetings: total, busiest: busiest && meet[busiest] >= 3 ? wd(busiest) : '', bills: (bills || []).filter(function(x) { return x.days <= 6; }).length,
              trips: (trips || []).filter(function(t) { return t.startDate >= todayIso && t.startDate <= end; }).map(function(t) { return String(t.label || '') + ' ' + wd(t.startDate); }) },
  };
}

/** Pure: the counts for the Home card. */
function ahCounts_(week) {
  return { decisions: (week.decisions || []).length, clashes: (week.clashes || []).length, promises: (week.promises || []).length };
}

// ---- promises (#269, step 3) ----------------------------------------------------------------------
// "remind me I promised Sam the photos by Friday" in Chat makes a 🤝 Task, due Friday. The evening
// before, VERA nudges once. Open promises show on Ahead › Week; one leaves once ticked off.

/** Pure: a promise's Task text from what you said: "Sam the photos" → "🤝 Sam the photos"; "to call Mom" → "🤝 Call Mom". */
function ahPromiseText_(said) {
  var s = String(said || '').replace(/^\s*🤝\s*/, '').replace(/^(that\s+)?(i('ll| will)?\s+)?/i, '').replace(/^to\s+/i, '').trim().replace(/[.!]+$/, '');
  return s ? '🤝 ' + s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/** Pure: open 🤝 Tasks due tomorrow — tonight's nudges. */
function ahPromisesDueTomorrow_(tasks, todayIso) {
  var tomorrow = ahAddDays_(todayIso, 1);
  return (tasks || []).filter(function(t) { return /^\s*🤝/.test(t.task) && String(t.dueDate || '').slice(0, 10) === tomorrow; });
}

/** Hourly, 6–9 PM: one nudge for each promise due tomorrow, once. → how many sent. */
function ahPromiseNudges_(now, hour) {
  if (hour < 18 || hour > 21) return 0;
  var today = Utilities.formatDate(now || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'), n = 0;
  ahPromisesDueTomorrow_(getOpenTasks(), today).forEach(function(t) {
    var key = 'promise_nudge_' + t.id + '_' + t.dueDate;
    if (wasRecentlySent_(key, 3 * 1440)) return;
    sendNudge_(key, 'Promise due tomorrow', '🤝 Tomorrow: ' + String(t.task).replace(/^\s*🤝\s*/, '') + '. You promised it.', 'promise_nudge', String(t.dueDate).slice(0, 10));
    n++;
  });
  return n;
}

/**
 * Pure: the morning email's share of Ahead. On every day: decisions due within 7 days, as
 * Clashes & decisions items (DECIDE- flags are already there, so not again). On Mondays: 3
 * priorities and the week at a glance, for 🗓️ Your week. ahead: webAhead_'s result.
 */
function ahForEmail_(ahead, monday) {
  var wd = function(iso) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T12:00:00Z').getUTCDay()]; };
  var out = { decisions: [], priorities: [], glance: '' };
  if (!ahead || ahead.ok === false) return out;
  (ahead.decisions || []).forEach(function(d) {
    if (d.kind === 'flag' || d.days == null || d.days > 7) return;
    out.decisions.push({ kind: 'decide', text: d.title, area: d.from, days: d.days, when: d.days <= 0 ? 'today' : wd(d.deadline) });
  });
  if (monday && ahead.week) {
    out.priorities = (ahead.week.priorities || []).slice(0, 3).map(function(p) { return p.text; });
    var g = ahead.week.glance || {};
    out.glance = [g.meetings + ' meeting' + (g.meetings === 1 ? '' : 's'), g.busiest ? g.busiest + ' is the busiest' : '', g.bills ? g.bills + ' bill' + (g.bills === 1 ? '' : 's') + ' due' : '',
      (g.trips || []).length ? 'leaving: ' + g.trips.join(', ') : ''].filter(Boolean).join(' · ');
  }
  return out;
}

// ---- reading and writing ----------------------------------------------------------------------

function ahToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function ahLogSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), AH_LOG_TAB_, AH_LOG_HEADERS_), AH_LOG_HEADERS_); }
function ahLog_() {
  var sh = getSpreadsheet().getSheetByName(AH_LOG_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, AH_LOG_HEADERS_.length).getValues().filter(function(r) { return String(r[0]).trim(); }).map(function(r, i) {
    return { row: i + 2, id: String(r[0]), key: String(r[1]), title: String(r[2]), kind: String(r[3]), deadline: ahIso_(r[4]), choice: String(r[5] || ''),
             note: String(r[6] || ''), decided: ahIso_(r[7]), goodCall: String(r[8] || ''), askAgain: ahIso_(r[9]) };
  });
}

/** Each source's items; each fails on its own. */
function ahSources_(todayIso) {
  var src = { contracts: [], cds: [], returns: [], cards: [], flags: [], jobs: [], plans: [], rsus: [], willaUrl: '' };
  var cfg = {};
  try { cfg = getConfigValues() || {}; } catch (e) {}
  try { src.contracts = getContracts_(); } catch (e) { Logger.log('ahSources_ contracts: ' + e.message); }
  try {
    var id = typeof ariaSheetIdFrom_ === 'function' ? ariaSheetIdFrom_(cfg['planner_sheet_id']) : String(cfg['planner_sheet_id'] || '').trim();
    if (id) {
      var tabs = nwReadTabs_(id, ['CDs', 'RSUs', 'Plan items']), ok = function(r) { return r && r.status === 'ok' ? r.items || [] : []; };
      src.cds = tabs['CDs'] ? ok(nwParseCds_(tabs['CDs'])) : [];
      src.rsus = tabs['RSUs'] ? ok(nwParseRsus_(tabs['RSUs'])) : [];
      src.plans = tabs['Plan items'] ? ok(nwParsePlans_(tabs['Plan items'])) : [];
      src.willaUrl = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
    }
  } catch (e) { Logger.log('ahSources_ WILLA: ' + e.message); }
  try {
    var tId = typeof ariaSheetIdFrom_ === 'function' ? ariaSheetIdFrom_(cfg['career_' + 'alert_sheet_id']) : '';
    var tr = tId ? SpreadsheetApp.openById(tId).getSheetByName('Tracker') : null;
    if (tr && tr.getLastRow() >= 2) src.jobs = ahTessJobs_(tr.getRange(1, 1, Math.min(tr.getLastRow(), 600), tr.getLastColumn()).getValues());
  } catch (e) { Logger.log('ahSources_ TESS: ' + e.message); }
  try { var p = webPlannedPurchases_(); src.returns = ((p && (p.purchases || p.items)) || []).filter(function(x) { return x.returnBy; }).map(function(x) { return { id: x.id, item: x.item, returnBy: x.returnBy }; }); } catch (e) { Logger.log('ahSources_ returns: ' + e.message); }
  try {
    var y = Number(todayIso.slice(0, 4)), mo = Number(todayIso.slice(5, 7));
    ((webGetCards_() || {}).cards || []).forEach(function(c) {
      var fm = fsCardFeeMonthOf_(c);
      if (!fm || !c.annualFee || String(c.active || 'Yes') !== 'Yes') return;
      var fy = fm < mo ? y + 1 : y;
      src.cards.push({ id: c.id || c.cardName, name: c.cardName, fee: (typeof fsMoney_ === 'function' ? fsMoney_(c.annualFee) : '$' + c.annualFee), feeDate: fy + '-' + ('0' + fm).slice(-2) + '-01' });
    });
  } catch (e) { Logger.log('ahSources_ cards: ' + e.message); }
  try {
    var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (sh && sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, FLAG_HEADERS.length).getValues().forEach(function(r) {
      if (String(r[8]).toLowerCase() === 'yes' || String(r[6]).toLowerCase() === 'yes') return;
      src.flags.push({ id: String(r[0]), key: String(r[9] || ''), flag: String(r[3] || ''), due: r[11] });
    });
  } catch (e) { Logger.log('ahSources_ flags: ' + e.message); }
  return src;
}

/** GET ahead → {ok, today, week, decisions, log, counts}. Never throws. */
function webAhead_() {
  var today = ahToday_(), src = ahSources_(today), log = [];
  try { log = ahLog_(); } catch (e) { Logger.log('webAhead_ log: ' + e.message); }
  var open = ahOpen_(ahCandidates_(src, today), log, today);
  var clashes = src.flags.filter(function(f) { return f.key.indexOf('CLASH-') === 0; }).map(function(f) { return { id: f.id, flag: f.flag, due: ahIso_(f.due) }; });
  var tasks = [], events = [], bills = [], trips = [];
  try { tasks = getOpenTasks(); } catch (e) {}
  try { events = (getUpcomingEvents(7) || []).map(function(e) { return { day: String(e.start || '').slice(0, 10), allDay: !!e.isAllDay }; }); } catch (e) {}
  try { bills = typeof billsDueSoon_ === 'function' ? billsDueSoon_(7) : []; } catch (e) {}
  try { trips = (getUpcomingTravel_(readPTOConfig_()) || []).filter(function(t) { return !t.isExtendedFamily; }); } catch (e) {}
  var week = ahWeek_(open, clashes, tasks, events, bills, trips, today);
  return { ok: true, today: today, week: week, decisions: open, counts: ahCounts_(week),
           log: log.filter(function(r) { return r.choice; }).sort(function(a, b) { return a.decided < b.decided ? 1 : -1; }).slice(0, 40)
             .map(function(r) { return Object.assign(r, { askGoodCall: !r.goodCall && r.decided && ahDays_(r.decided, today) >= 30 }); }) };
}

/** GET ahead_decide — key, choice, note; or later=1 for "Ask me tomorrow". → {ok, next:{title, due}|null} */
function webAheadDecide_(p) {
  p = p || {};
  var key = String(p.key || '').trim(), today = ahToday_();
  if (!key) return { ok: false, error: 'Which decision? (key is missing)' };
  var d = ahOpen_(ahCandidates_(ahSources_(today), [], today), [], today).filter(function(x) { return x.key === key; })[0];
  if (!d) return { ok: false, error: 'That decision isn’t open any more. Refresh Ahead.' };
  var later = String(p.later || '') === '1', choice = ahText_(p.choice);
  if (!later && d.options.indexOf(choice) === -1) return { ok: false, error: 'Pick one of the options shown.' };
  return veraLocked_(function() {
    var sh = ahLogSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, 1, AH_LOG_HEADERS_.length).setValues([[
      typeof veraNewId_ === 'function' ? veraNewId_('DEC') : 'DEC-' + Date.now(), key, d.title, d.kind, d.deadline,
      later ? '' : choice, ahText_(p.note), later ? '' : today, '', later ? ahAddDays_(today, 1) : '']]);
    return { ok: true, later: later, next: later ? null : ahNextStep_(d, choice, today) };
  });
}

/** GET ahead_good_call — id, good: yes|no. */
function webAheadGoodCall_(p) {
  p = p || {};
  var id = String(p.id || '').trim(), good = String(p.good || '');
  if (!id || (good !== 'yes' && good !== 'no')) return { ok: false, error: 'Say 👍 or 👎.' };
  var row = ahLog_().filter(function(r) { return r.id === id; })[0];
  if (!row) return { ok: false, error: 'That decision isn’t in the log.' };
  getSpreadsheet().getSheetByName(AH_LOG_TAB_).getRange(row.row, 9).setValue(good === 'yes' ? 'Good call' : 'Wouldn’t again');
  return { ok: true };
}

/** GET ahead_block — title, date (yyyy-MM-dd), minutes: a block on your calendar at 7 PM. */
function webAheadBlock_(p) {
  p = p || {};
  var title = ahText_(p.title), date = ahIso_(p.date), mins = Math.max(10, Math.min(120, Number(p.minutes) || 30));
  if (!title || !date) return { ok: false, error: 'A title and a day are needed.' };
  var start = new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), 19, 0, 0), end = new Date(start.getTime() + mins * 60000);
  var cal;
  try { cal = veraSharedCal_(); } catch (err) { return { ok: false, error: err.message }; }
  var vTitle = veraTitle_('🧭 ' + title);
  var ev = cal.createEvent(vTitle, start, end, { description: veraDesc_('Blocked from VERA › Ahead.') });
  return { ok: true, id: ev.getId(), when: date + ' 7:00 PM', minutes: mins, calendar: cal.getName(), title: vTitle,
    message: 'Added to ' + cal.getName() + ': ' + vTitle + ', ' + date + ' 7:00 PM for ' + mins + ' min' };
}
