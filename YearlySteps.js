// ============================================================
// VERA — YearlySteps.js (#311)
// System › Yearly steps: two checklists for the turn of the year, Year-end and New year.
//
// A season runs from Dec 1 of year S to Jan 31 of S+1 (flags and the Home card: Dec 1 – Jan 15).
// Every step is keyed by season, so it's done at most once a year. Three kinds:
//   ☐ tick   you tick it (card credits, tax documents, next year's PTO allowance…);
//   👁 seen  VERA checks it every night and ticks it "seen by VERA" even if you didn't
//            (next year's figures, work holidays, goals, a vacation sketch, the FSA, subscriptions, and the
//            Household Split figures: a "Household Split <S>" tab plus the live tab titled for S+1);
//   ⏱ auto  VERA does it on Jan 1 night: PTO close-out (PTOYear.js, as today), the Household Split
//            copy ("Household Split <S>", values only, same file), the flags and logs tidy, and the
//            year views (they roll over by themselves). Each has Dry run and "Run again…" (asks first).
// Locks: a job VERA ran can't be unticked, only run again; a step VERA still sees as done can't be
// unticked; a ticked step VERA doesn't see stays ticked with "VERA doesn't see it yet".
// One Medium flag per list while steps are left (Year-end Dec 1–31, New year Dec 1 – Jan 15).
// State: VERA State YEARLY_STEPS = { "<S>": { "<id>": { state: done|skipped, by: you|auto|seen, on, note } } }.
// Every tick, skip and run says what happened (#293). Pure: ystSeason_, ystView_, ystFlags_, ystTidyPlan_.
// ============================================================

var YST_KEY_ = 'YEARLY_STEPS';
var YST_PREFIX_ = 'YEARLY|';
var YST_STEPS_ = [
  // Year-end
  { id: 'perks', list: 'end', day: '12-01', kind: 'tick', who: 'AV', later: true, title: 'Use card credits that reset Jan 1', go: { tab: 'finances', sub: 'cards' } },
  { id: 'fsa', list: 'end', day: '12-01', kind: 'seen', who: 'A', title: 'FSA: spend what won’t carry over', go: { tab: 'health', sub: 'accounts' } },
  { id: 'subs', list: 'end', day: '12-01', kind: 'seen', who: 'AV', title: 'Review subscriptions renewing Jan–Feb', go: { tab: 'finances', sub: 'subscriptions' } },
  { id: 'ptopreview', list: 'end', day: '12-15', kind: 'tick', who: 'AV', title: 'Look at the PTO close-out preview (days left, carryover cap)', go: { tab: 'pto' } },
  { id: 'tax', list: 'end', day: '12-15', kind: 'tick', who: 'AV', later: true, title: 'Tax documents checklist ready', go: { tab: 'finances' } },
  { id: 'ptoclose', list: 'end', day: '12-31', kind: 'auto', who: 'AV', title: 'PTO close-out: carryover into the new year' },
  { id: 'split', list: 'end', day: '12-31', kind: 'auto', who: 'AV', title: 'Copy Household Split to “Household Split {S}” (values only)' },
  { id: 'tidy', list: 'end', day: '12-31', kind: 'auto', who: 'A', title: 'Flags and logs tidy' },
  // New year
  { id: 'figures', list: 'new', day: '12-01', kind: 'seen', who: 'A', title: 'Set up {N} figures (FSA/HSA limits, HSA plan, Ramadan)', go: { tab: 'finances' } },
  { id: 'ptoallow', list: 'new', day: '12-01', kind: 'tick', who: 'AV', title: '{N} PTO allowance and carryover rules', go: { tab: 'pto' } },
  { id: 'holidays', list: 'new', day: '12-01', kind: 'seen', who: 'AV', title: '{N} work holidays on the calendar' },
  { id: 'yearviews', list: 'new', day: '01-01', kind: 'auto', who: 'AV', title: 'Year views roll over to {N}' },
  { id: 'goals', list: 'new', day: '01-01', kind: 'seen', who: 'AV', title: 'Goals for {N}', go: { tab: 'life', sub: 'goals' } },
  { id: 'vacation', list: 'new', day: '01-01', kind: 'seen', who: 'AV', title: 'A vacation sketch for {N}', go: { tab: 'travel' } },
  { id: 'splitcheck', list: 'new', day: '01-01', kind: 'seen', who: 'AV', title: 'Household Split figures checked for {N}', go: { tab: 'finances', sub: 'budget' } }
];

function ystText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function ystToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** Pure: the season a day belongs to: December → that year; Jan–Nov → the year before. */
function ystSeason_(today) { var y = +today.slice(0, 4); return today.slice(5, 7) === '12' ? y : y - 1; }

/** Pure: a step's date in season S ("12-31" → S-12-31; "01-01" → S+1-01-01). */
function ystDate_(day, S) { return (day.slice(0, 2) === '12' ? S : S + 1) + '-' + day; }

function ystTitle_(t, S) { return t.replace(/\{S\}/g, String(S)).replace(/\{N\}/g, String(S + 1)); }

/**
 * Pure: the two lists for season S. rec: that season's records; seen: {id: true|false} from the
 * nightly checks; today. → {season, lists: {end: [...], new: [...]}, left: {end, new}}
 */
function ystView_(S, rec, seen, today) {
  rec = rec || {}; seen = seen || {};
  var lists = { end: [], new: [] }, left = { end: 0, new: 0 };
  YST_STEPS_.forEach(function(s) {
    var r = rec[s.id] || null, isSeen = seen[s.id] === true, when = ystDate_(s.day, S);
    var state = r && r.state === 'skipped' ? 'skipped' : (r && r.state === 'done') || isSeen ? 'done' : when > today ? 'later' : 'needs';
    var by = state === 'done' ? (r && r.state === 'done' ? r.by : 'seen') : '';
    if (state === 'done' && isSeen && by === 'you') by = 'you';
    var locked = state === 'done' && (by === 'auto' || (isSeen && (s.kind === 'seen' || s.kind === 'auto')));
    var row = { id: s.id, title: ystTitle_(s.title, S), kind: s.kind, who: s.who, later: !!s.later, go: s.go || null, when: when,
      state: state, by: by, on: r && r.on || '', note: r && r.note || '', locked: locked,
      notSeen: s.kind === 'seen' && state === 'done' && by === 'you' && seen[s.id] === false,
      canRun: s.kind === 'auto' && today >= ystDate_('01-01', S) };
    lists[s.list].push(row);
    if (state === 'needs' || (state === 'later' && s.kind !== 'auto')) left[s.list]++;
  });
  return { season: S, next: S + 1, lists: lists, left: left };
}

/** Pure: the flags wanted for the view on `today` → {key: {flag, reason, urgency, due}}. */
function ystFlags_(view, today) {
  var S = view.season, out = {}, inEnd = today >= S + '-12-01' && today <= S + '-12-31', inNew = today >= S + '-12-01' && today <= (S + 1) + '-01-15';
  var names = function(l) { return view.lists[l].filter(function(r) { return r.state === 'needs' || (r.state === 'later' && r.kind !== 'auto'); }).map(function(r) { return r.title; }); };
  if (inEnd && view.left.end) out[YST_PREFIX_ + 'end|' + S] = { flag: '📅 Year-end steps: ' + view.left.end + ' left', reason: names('end').join(' · ') + '. System › Yearly steps.', urgency: 'Medium', due: S + '-12-31' };
  if (inNew && view.left.new) out[YST_PREFIX_ + 'new|' + S] = { flag: '📅 New year steps for ' + (S + 1) + ': ' + view.left.new + ' left', reason: names('new').join(' · ') + '. System › Yearly steps.', urgency: 'Medium', due: (S + 1) + '-01-15' };
  return out;
}

// ---- state ---------------------------------------------------------------------------------------

function ystAll_() { try { var x = JSON.parse(veraStoreGet_(YST_KEY_) || '{}'); return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } }
function ystSave_(all) { veraStoreSet_(YST_KEY_, JSON.stringify(all)); }

// ---- what VERA can see -------------------------------------------------------------------------------

/** Each "seen" step's nightly check → {id: true|false}; a check that can't read stays out. Never throws. */
function ystSense_(S, today) {
  var out = {}, N = S + 1, tryIt = function(id, fn) { try { var v = fn(); if (v === true || v === false) out[id] = v; } catch (e) { Logger.log('ystSense_ ' + id + ': ' + e.message); } };
  tryIt('figures', function() { return ysMissing_(getConfigValues() || {}, N, typeof HP_RAMADAN_STARTS_ !== 'undefined' ? HP_RAMADAN_STARTS_ : []).length === 0; });   // YearSetup.js
  tryIt('goals', function() { return (getGoals_() || []).some(function(g) { return Number(g.year) === N; }); });
  tryIt('vacation', function() { return (getUpcomingTripsForLegs_() || []).some(function(t) { return String(t.startDate || '').slice(0, 4) === String(N); }); });
  tryIt('fsa', function() {
    var f = (webGetHealthAccounts_().fsa || []).filter(function(a) { return Number(a.year) === S; })[0];
    if (!f || f.balance == null) return undefined;
    return f.balance <= 0 || f.balance <= (Number(f.carryover) || 0);
  });
  tryIt('subs', function() {
    var due = (subRows_() || []).filter(function(r) { return r.status !== 'Ended' && r.billing !== 'Monthly' && r.nextCharge >= N + '-01-01' && r.nextCharge <= N + '-02-29'; });
    return due.every(function(r) { return ystText_(r.updated).slice(0, 10) >= S + '-12-01'; });
  });
  tryIt('holidays', function() {
    var cal = CalendarApp.getDefaultCalendar(), evs = cal.getEvents(new Date(N + '-01-01T00:00:00'), new Date(N + '-12-31T23:59:59'));
    return evs.some(function(e) { return e.isAllDayEvent() && /holiday|office closed|day off|company closed/i.test(e.getTitle()); });
  });
  tryIt('ptoclose', function() {
    var st = ptoYearState_();   // PTOYear.js
    return ['ahmed', 'victoria'].every(function(p) { return st[p] && Number(st[p].closed) >= S; });
  });
  tryIt('yearviews', function() { return today >= N + '-01-01'; });
  // The Household Split copy, done by hand or by VERA: a "Household Split <S>" tab, and the live tab's title naming S+1.
  tryIt('split', function() {
    var s = bgSplitSheet_();   // Budget.js
    if (s.error) return undefined;
    var head = s.sheet.getRange(1, 1, 3, 1).getValues().map(function(r) { return ystText_(r[0]); }).join(' ');
    return !!s.sheet.getParent().getSheetByName('Household Split ' + S) && new RegExp('(^|\\D)' + N + '(\\D|$)').test(head);
  });
  // The figures check counts as done on the same two signals: last year kept as its own tab, and the live tab titled for N.
  if ('split' in out) out.splitcheck = out.split;
  return out;
}

// ---- the jobs ---------------------------------------------------------------------------------------

/** Pure: which flag rows the tidy moves and which archive rows it drops. rows: Flags data (no header). */
function ystTidyPlan_(rows, today) {
  var y = +today.slice(0, 4), cut1 = (y - 1) + today.slice(4), keep = [], move = [];
  var ymd = function(v) { if (v instanceof Date) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0'); return ystText_(v).slice(0, 10); };
  rows.forEach(function(r) {
    var done = /^yes$/i.test(ystText_(r[8])) || /^yes$/i.test(ystText_(r[6]));
    var snoozed = /^yes$/i.test(ystText_(r[7])) && ymd(r[10]) > today;
    var d = ymd(r[1]);
    if (done && !snoozed && d && d < cut1) move.push(r); else keep.push(r);
  });
  return { keep: keep, move: move, cut1: cut1, cut3: (y - 3) + today.slice(4) };
}

function ystRunTidy_(today, dry) {
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sh) return { ok: false, error: 'The Flags tab wasn’t found.' };
  var w = FLAG_HEADERS.length, n = Math.max(0, sh.getLastRow() - 1);
  var rows = n ? sh.getRange(2, 1, n, w).getValues() : [];
  var plan = ystTidyPlan_(rows, today);
  var mem = getSpreadsheet().getSheetByName(TABS.MEMORY_LOG), memRows = mem && mem.getLastRow() > 1 ? mem.getRange(2, 1, mem.getLastRow() - 1, MEMORY_LOG_HEADERS.length).getValues() : [];
  var memKeep = memRows.filter(function(r) { var t = r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : ystText_(r[1]).slice(0, 10); return !t || t >= plan.cut1; });
  if (dry) return { ok: true, message: 'Dry run: ' + plan.move.length + ' resolved flag(s) older than a year would move to VERA-Logs › Flags archive; ' + (memRows.length - memKeep.length) + ' Memory Log row(s) older than a year would go. Open and snoozed flags stay.' };
  var book = runLogBook_(), arch = book.getSheetByName('Flags archive');   // RunLog.js
  if (!arch) { arch = book.insertSheet('Flags archive'); arch.getRange(1, 1, 1, w + 1).setValues([FLAG_HEADERS.concat(['Archived'])]); }
  if (plan.move.length) {
    arch.getRange(arch.getLastRow() + 1, 1, plan.move.length, w + 1).setValues(plan.move.map(function(r) { return r.concat([today]); }));
    sh.getRange(2, 1, n, w).clearContent();
    if (plan.keep.length) sh.getRange(2, 1, plan.keep.length, w).setValues(plan.keep);
  }
  // The archive keeps 2 more years: rows dated over 3 years ago go.
  var dropped = 0;
  if (arch.getLastRow() > 1) {
    var a = arch.getRange(2, 1, arch.getLastRow() - 1, w + 1).getValues();
    var ak = a.filter(function(r) { var d = r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : ystText_(r[1]).slice(0, 10); return !d || d >= plan.cut3; });
    dropped = a.length - ak.length;
    if (dropped) { arch.getRange(2, 1, a.length, w + 1).clearContent(); if (ak.length) arch.getRange(2, 1, ak.length, w + 1).setValues(ak); }
  }
  var memGone = memRows.length - memKeep.length;
  if (memGone) { mem.getRange(2, 1, memRows.length, MEMORY_LOG_HEADERS.length).clearContent(); if (memKeep.length) mem.getRange(2, 1, memKeep.length, MEMORY_LOG_HEADERS.length).setValues(memKeep); }
  return { ok: true, message: 'Moved ' + plan.move.length + ' resolved flag(s) to VERA-Logs › Flags archive' + (dropped ? ', dropped ' + dropped + ' archived over 3 years old' : '') + ', trimmed ' + memGone + ' Memory Log row(s) older than a year.' };
}

function ystRunSplit_(S, dry) {
  var s = bgSplitSheet_();   // Budget.js
  if (s.error) return { ok: false, error: s.error };
  var ss = s.sheet.getParent(), name = 'Household Split ' + S;
  if (ss.getSheetByName(name)) return { ok: true, message: '“' + name + '” is already there. Nothing copied.' };
  if (dry) return { ok: true, message: 'Dry run: would copy Household Split to “' + name + '” in the same file, values only.' };
  var copy = s.sheet.copyTo(ss).setName(name), rg = copy.getDataRange();
  rg.setValues(rg.getValues());
  return { ok: true, message: 'Copied Household Split to “' + name + '”, values only. The Household Split tab carries on for ' + (S + 1) + '.' };
}

function ystRunPto_(dry) {
  if (dry) return { ok: true, message: 'Dry run: PTO close-out runs every night from Jan 1 (PTOYear.js) and writes each carryover.' };
  var out = ptoYearTick_({});
  return { ok: true, message: out.length ? out.join(' · ') : 'PTO close-out: nothing new to close.' };
}

/** Runs one automatic job → {ok, message|error}. */
function ystRun_(id, S, today, dry) {
  if (id === 'tidy') return ystRunTidy_(today, dry);
  if (id === 'split') return ystRunSplit_(S, dry);
  if (id === 'ptoclose') return ystRunPto_(dry);
  if (id === 'yearviews') return { ok: true, message: 'Year views move to ' + (S + 1) + ' on their own.' };
  return { ok: false, error: 'That step isn’t automatic.' };
}

// ---- nightly ---------------------------------------------------------------------------------------

/** Nightly: checks what VERA can see, runs Jan 1's jobs once, and keeps the two flags in line. Never throws. */
function ystNightly_() {
  try {
    var today = ystToday_(), S = ystSeason_(today), all = ystAll_(), rec = all[S] || {}, changed = false;
    var seen = ystSense_(S, today);
    all['seen_' + S] = seen; changed = true;
    if (today >= (S + 1) + '-01-01') {
      ['ptoclose', 'split', 'tidy', 'yearviews'].forEach(function(id) {
        if (rec[id] && (rec[id].state === 'done' || rec[id].state === 'skipped')) return;
        if (id === 'ptoclose' && !seen.ptoclose) return;   // PTOYear.js closes it on its own; record once it has
        if (id === 'split' && seen.split) return;          // already done (by hand or before): nothing to copy
        var r = id === 'ptoclose' ? { ok: true, message: 'PTO closed by PTOYear.js.' } : ystRun_(id, S, today, false);
        rec[id] = r.ok ? { state: 'done', by: 'auto', on: today, note: r.message } : { state: 'failed', by: 'auto', on: today, note: r.error };
        try { veraLog_('ystNightly_', 'System', r.ok ? 'Success' : 'Warning', id + ': ' + (r.message || r.error), 0); } catch (e) {}
      });
      all[S] = rec;
    }
    if (changed) ystSave_(all);
    var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (sheet) upsertKeyedFlags_(sheet, YST_PREFIX_, 'System', ystFlags_(ystView_(S, rec, seen, today), today), today);
  } catch (err) { Logger.log('ystNightly_: ' + err.message); }
}

// ---- routes -------------------------------------------------------------------------------------------

/** GET yearly_steps → the two lists for this season (with what VERA saw last night). */
function webYearlySteps_() {
  var today = ystToday_(), S = ystSeason_(today), all = ystAll_();
  // Checked live, so a step done by hand shows now, not after tonight's run.
  try { all['seen_' + S] = ystSense_(S, today); ystSave_(all); } catch (e) { Logger.log('webYearlySteps_: ' + e.message); }
  var v = ystView_(S, all[S] || {}, all['seen_' + S] || {}, today);
  v.ok = true; v.today = today; v.home = today >= S + '-12-01' && today <= (S + 1) + '-01-15';
  return v;
}

/** GET yearly_step_set {id, state: done|open|skipped} — a tick, untick or skip. Locked steps refuse. */
function webYearlyStepSet_(p) {
  var id = ystText_(p && p.id), state = ystText_(p && p.state), step = YST_STEPS_.filter(function(s) { return s.id === id; })[0];
  if (!step) return { ok: false, error: 'That step isn’t on the list.' };
  if (['done', 'open', 'skipped'].indexOf(state) === -1) return { ok: false, error: 'Tick, untick or skip.' };
  var today = ystToday_(), S = ystSeason_(today), all = ystAll_(), rec = all[S] || {}, seen = all['seen_' + S] || {};
  var row = ystView_(S, rec, seen, today).lists[step.list].filter(function(r) { return r.id === id; })[0];
  if (state !== 'done' && row.locked) return { ok: false, error: row.by === 'auto' ? 'VERA ran this one. Use Run again… instead.' : 'VERA still sees this one as done, so it stays ticked.' };
  if (state === 'open') delete rec[id]; else rec[id] = { state: state, by: 'you', on: today, note: '' };
  all[S] = rec; ystSave_(all);
  var title = ystTitle_(step.title, S);
  return { ok: true, message: state === 'done' ? 'Ticked: ' + title + '.' + (step.kind === 'seen' && seen[id] === false ? ' VERA doesn’t see it yet.' : '') : state === 'skipped' ? 'Skipped for this year: ' + title + '.' : 'Unticked: ' + title + '.', view: ystView_(S, rec, seen, today) };
}

/** GET yearly_step_run {id, dry} — run (or dry-run) an automatic job now. */
function webYearlyStepRun_(p) {
  var id = ystText_(p && p.id), dry = String(p && p.dry) === 'true', step = YST_STEPS_.filter(function(s) { return s.id === id; })[0];
  if (!step || step.kind !== 'auto') return { ok: false, error: 'That step isn’t automatic.' };
  var today = ystToday_(), S = ystSeason_(today), all = ystAll_(), rec = all[S] || {};
  if (!dry && today < (S + 1) + '-01-01') return { ok: false, error: 'This runs on Jan 1 night. Try a Dry run to see what it will do.' };
  var r = ystRun_(id, S, today, dry);
  if (!dry && r.ok) { rec[id] = { state: 'done', by: 'auto', on: today, note: r.message }; all[S] = rec; ystSave_(all); }
  return Object.assign(r, { view: ystView_(S, rec, all['seen_' + S] || {}, today) });
}
