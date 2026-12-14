// ============================================================
// VERA — Away.js  (issue #246)
// Away mode: while you're on a trip, VERA holds what can wait.
// ============================================================
//
// What it is. Away mode is on while you're on a trip: automatically, for a trip in
// your calendars that you're on (Pacing.js's checkVacationMode_, from the Itinerary
// dates; Victoria-only trips don't count), or by hand from the dashboard, for a
// trip VERA can't see. The switch can also end it early.
//
// What it does while on:
//   - flags are still created in the Flags tab, but nothing escalates
//     (escalateAgedFlags_) and the morning Slack post isn't sent;
//   - each notification has a "while away" setting: send, hold, or due (send only
//     when its deadline falls before you're back). The defaults are on the
//     NOTIF_REGISTRY rows (Code.js); Config notif_<key>_while_away overrides one.
//     Held ones are counted, for the Home banner and the catch-up (#244);
//   - the morning email becomes the away edition: today's plan, your flights, and
//     only what got through. A flag gets through when it's High, from a source with
//     a deadline (bills, contracts, coupons, card perks, travel documents), and its
//     Due date (the Flags tab's Due column) falls before you're back.
//
// When it ends (#244), the first morning email after carries "While you were away":
// the flags raised and tasks that went overdue in those days, what was held, and
// the mail waiting. awayCloseIfEnded_ records the period in AWAY_BACK; the email
// shows it once, then clears it.
//
// State lives in VERA_STATE_PACING (Settings.js): AWAY_MANUAL / AWAY_UNTIL /
// AWAY_TRIP for the switch, AWAY_ENDED_TRIP when a trip's automatic mode was
// ended early, AWAY_STARTED (the day it began), AWAY_HELD ({notif key: count}),
// AWAY_BACK (the ended period, waiting for the catch-up).
//
// Two layers: pure deciders (awayDecide_, awayHoldsDecide_, awayFlagGetsThrough_,
// awayEditionHtml_) and the reads and writes around them.
// ============================================================

var AWAY_DATED_PREFIXES_ = ['bill_due_', 'contract_expiry_', 'coupon_expiry_', 'perk_expiry_', 'tp_'];
var AWAY_POLICIES_ = ['send', 'hold', 'due'];

function awayToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function awayIso_(v) { var s = String(v == null ? '' : v).trim().slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }

/**
 * Pure: is Away mode on? st: the pacing state; today: 'yyyy-MM-dd'.
 * → { on, source: 'manual'|'auto'|'', until, trip, started }
 */
function awayDecide_(st, today) {
  st = st || {};
  var until = awayIso_(st.AWAY_UNTIL);
  if (st.AWAY_MANUAL === 'on' && (!until || today <= until)) {
    return { on: true, source: 'manual', until: until, trip: String(st.AWAY_TRIP || ''), started: awayIso_(st.AWAY_STARTED) };
  }
  var trip = String(st.VACATION_TRIP_NAME || '');
  if (st.VACATION_MODE_ACTIVE === 'true' && trip && trip !== String(st.AWAY_ENDED_TRIP || '')) {
    return { on: true, source: 'auto', until: awayIso_(st.VACATION_MODE_ENDS), trip: trip, started: awayIso_(st.AWAY_STARTED) };
  }
  return { on: false, source: '', until: '', trip: '', started: '' };
}

function awayStatus_() {
  try {
    // Off in Settings › Feature Flags (#254): never away, so nothing is held.
    if (typeof featureOn_ === 'function' && !featureOn_('away_mode')) return { on: false, source: '', until: '', trip: '', started: '', off: true };
    return awayDecide_(veraStateGet_('PACING'), awayToday_());
  }
  catch (e) { return { on: false, source: '', until: '', trip: '', started: '' }; }
}

/**
 * The manual switch. on: Away mode until `until` ('yyyy-MM-dd', optional), for `trip`
 * (optional). Off: ends it now, including the current trip's automatic mode.
 * → the new status.
 */
function awaySet_(on, until, trip) {
  var st = veraStateGet_('PACING'), today = awayToday_();
  if (on) {
    var was = awayDecide_(st, today).on;
    veraStateSet_('PACING', {
      AWAY_MANUAL: 'on', AWAY_UNTIL: awayIso_(until), AWAY_TRIP: String(trip || '').slice(0, 80),
      AWAY_ENDED_TRIP: null,
      AWAY_STARTED: was && st.AWAY_STARTED ? st.AWAY_STARTED : today,
      AWAY_HELD: was ? (st.AWAY_HELD || null) : null,
    });
  } else {
    awayCloseIfEnded_(today);   // the catch-up for the days it was on (#244)
    veraStateSet_('PACING', {
      AWAY_MANUAL: null, AWAY_UNTIL: null, AWAY_TRIP: null,
      AWAY_ENDED_TRIP: st.VACATION_MODE_ACTIVE === 'true' ? (st.VACATION_TRIP_NAME || null) : null,
    });
  }
  return awayStatus_();
}

/** A notification's "while away" setting: send | hold | due. Config overrides the registry default. */
function notifWhileAway_(key) {
  var v = '';
  try { v = String((getConfigValues() || {})['notif_' + key + '_while_away'] || '').trim().toLowerCase(); } catch (e) { v = ''; }
  if (AWAY_POLICIES_.indexOf(v) !== -1) return v;
  var reg = (typeof NOTIF_REGISTRY !== 'undefined' && NOTIF_REGISTRY) || [];
  for (var i = 0; i < reg.length; i++) if (reg[i].key === key) return AWAY_POLICIES_.indexOf(reg[i].whileAway) !== -1 ? reg[i].whileAway : 'hold';
  return 'hold';
}

/** Pure: is this notification held right now? due: its deadline, 'yyyy-MM-dd' or ''. */
function awayHoldsDecide_(away, policy, due) {
  if (!away || !away.on) return false;
  if (policy === 'send') return false;
  if (policy === 'due') { var d = awayIso_(due); return !(d && (!away.until || d <= away.until)); }
  return true;
}

/** Held while away? Counts it when it is, for the banner and the catch-up. Never throws. */
function awayHolds_(key, due) {
  try {
    var held = awayHoldsDecide_(awayStatus_(), notifWhileAway_(key), due);
    if (held) awayNoteHeld_(key);
    return held;
  } catch (e) { return false; }
}

function awayNoteHeld_(key) {
  try {
    var m = awayHeldMap_();
    m[key] = (m[key] || 0) + 1;
    veraStateSet_('PACING', { AWAY_HELD: JSON.stringify(m) });
  } catch (e) {}
}
function awayHeldMap_() {
  try { var m = JSON.parse(veraStateGet_('PACING').AWAY_HELD || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; }
}

/** Pure: does an open flag get through while away? flag: { urgency, key, due }. */
function awayFlagGetsThrough_(flag, away) {
  if (!away || !away.on) return true;
  if (String(flag && flag.urgency) !== 'High') return false;
  var k = String(flag.key || '');
  if (!AWAY_DATED_PREFIXES_.some(function(p) { return k.indexOf(p) === 0; })) return false;
  var due = awayIso_(flag.due);
  return !!due && (!away.until || due <= away.until);
}

/**
 * Pure: what the banner and the catch-up count. flags: open flag rows as objects
 * { date, urgency, key, due }; held: AWAY_HELD. → { flags, reminders, nudges, total }
 * "flags" are those raised since Away mode began that didn't get through.
 */
var AWAY_REMINDER_KEYS_ = ['bill_due', 'home_service', 'contract_expiry', 'coupon_expiry', 'career_cert_expiry', 'packing_reminder', 'cycle_reminders', 'usps_mail', 'quarterly_checkin', 'goal_checkin', 'calendar_opportunity'];
function awayHeldSummary_(flags, held, away) {
  var since = (away && away.started) || '';
  var f = (flags || []).filter(function(x) { return (!since || awayIso_(x.date) >= since) && !awayFlagGetsThrough_(x, away); }).length;
  var reminders = 0, nudges = 0;
  Object.keys(held || {}).forEach(function(k) {
    var n = Number(held[k]) || 0;
    if (AWAY_REMINDER_KEYS_.indexOf(k) !== -1) reminders += n; else nudges += n;
  });
  return { flags: f, reminders: reminders, nudges: nudges, total: f + reminders + nudges };
}

/** Open flags as objects (unresolved, unacknowledged), with their Due date. */
function awayOpenFlags_() {
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sh || sh.getLastRow() < 2) return [];
  var w = FLAG_HEADERS.length, due = FLAG_HEADERS.indexOf('Due');
  return sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().filter(function(r) {
    return String(r[8]).toLowerCase() !== 'yes' && String(r[6]).toLowerCase() !== 'yes';
  }).map(function(r) {
    var d = r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[1] || '');
    var dv = due === -1 ? '' : r[due];
    var di = dv instanceof Date ? Utilities.formatDate(dv, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(dv || '');
    return { id: String(r[0] || '').trim(), date: d, source: String(r[2] || ''), flag: String(r[3] || ''), reason: String(r[4] || ''), urgency: String(r[5] || ''), key: String(r[9] || ''), due: di };
  });
}

/** For the dashboard: the status plus what's held. */
function awaySummary_() {
  var a = awayStatus_();
  if (!a.on) return { on: false };
  var flags = [];
  try { flags = awayOpenFlags_(); } catch (e) { flags = []; }
  var held = awayHeldSummary_(flags, awayHeldMap_(), a);
  return { on: true, source: a.source, until: a.until, trip: awayTripLabel_(a.trip), started: a.started, held: held,
           through: flags.filter(function(f) { return awayFlagGetsThrough_(f, a); }).length };
}

// ---- the morning email, away edition ----------------------------------------------

function awayEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

/** 'Sun, Nov 16' from 'yyyy-MM-dd' (no time zone shift: built from its parts). */
function awayNiceDate_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(+m[1], +m[2] - 1, +m[3]);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ', ' +
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate();
}

/** Pure: whole days from a to b ('yyyy-MM-dd'), or null. */
function awayDaysBetween_(a, b) {
  var p = function(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
  var x = p(a), y = p(b);
  return x === null || y === null ? null : Math.round((y - x) / 86400000);
}

/** Pure: the trip label without its date prefix ("2026-11-06|Island Cruise" → "Island Cruise"). */
function awayTripLabel_(trip) { var s = String(trip || ''); var i = s.indexOf('|'); return i === -1 ? s : s.slice(i + 1); }

/**
 * Pure: the away edition (#246, redesigned in #279). d: { away, today: 'yyyy-MM-dd', trip (meTripToday_ or
 * null), weatherHtml, items: [{time, title, where}], canWait: [{chip, text, area}], clashes: [{kind, text,
 * days, when, area}], comingUp: [{date, time, title, where}], flights: [{date, title, time}], paused: [names],
 * held: {flags, reminders, nudges, total}, dashboardUrl } → { subject, html, text }
 *
 *   ✈️ Away · Mon Dec 14 · Chicago day 2 of 21 · 3 can't wait
 *   Day 2 of 21 in Chicago, back Saturday, Jan 2. Slack is quiet; only what can't wait is here.
 *   CAN'T WAIT UNTIL YOU'RE BACK · ⚡ CLASHES & DECISIONS · TODAY IN CHICAGO · COMING UP ON THE TRIP
 *   YOUR FLIGHTS · AT HOME WHILE YOU'RE AWAY
 * A section with nothing in it isn't printed, except Today: "Nothing planned yet" says where to add plans.
 */
function awayEditionHtml_(d) {
  var a = d.away || {}, trip = d.trip || null, label = awayTripLabel_(a.trip), held = d.held || { flags: 0, reminders: 0, nudges: 0, total: 0 };
  var city = trip ? trip.city : '';
  var dayLine;
  if (trip) dayLine = 'Day ' + trip.day + ' of ' + trip.of + ' in ' + awayEsc_(city) + ', back ' + awayEsc_(trip.back) + '.';
  else {
    var n = a.started ? awayDaysBetween_(a.started, d.today) : null, N = (a.started && a.until) ? awayDaysBetween_(a.started, a.until) : null;
    dayLine = (n !== null && N !== null && n >= 0 && N >= n) ? 'Day ' + (n + 1) + ' of ' + (N + 1) + (label ? ' of the <strong>' + awayEsc_(label) + '</strong>' : '') + '.'
            : (label ? 'On the <strong>' + awayEsc_(label) + '</strong>.' : 'You’re away.');
  }
  var canWait = d.canWait || [], clashes = d.clashes || [];
  var count = canWait.length + clashes.length;
  var heldBits = [];
  if (held.flags) heldBits.push(held.flags + ' flag' + (held.flags === 1 ? '' : 's'));
  if (held.reminders) heldBits.push(held.reminders + ' reminder' + (held.reminders === 1 ? '' : 's'));
  if (held.nudges) heldBits.push(held.nudges + ' nudge' + (held.nudges === 1 ? '' : 's'));
  var label12 = function(t) { return '<p style="margin:22px 0 8px;font-size:12px;font-weight:700;letter-spacing:1.5px;color:#8a94a6;">' + t + '</p>'; };
  var cell = 'padding:7px 0;border-top:1px solid #f0f0f5;font-size:14px;color:#333333;line-height:1.45;vertical-align:top;';
  var chipCss = { High: 'background:#fdecea;color:#c62828;', Due: 'background:#fff4e0;color:#b25e00;', 'Act today': 'background:#fdecea;color:#c62828;' };
  var chip = function(c) { return '<span style="display:inline-block;min-width:52px;text-align:center;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;white-space:nowrap;' + (chipCss[c] || 'background:#eef1f7;color:#3d4a66;') + '">' + awayEsc_(c) + '</span>'; };
  var row = function(lead, body, tail) {
    return '<tr>' + (lead !== null ? '<td style="' + cell + 'width:1%;white-space:nowrap;padding-right:10px;color:#777777;">' + lead + '</td>' : '') +
      '<td style="' + cell + '"' + (lead !== null ? '' : ' colspan="2"') + '>' + body + '</td>' +
      '<td style="' + cell + 'padding-left:10px;font-size:12px;color:#8a93a6;text-align:right;white-space:nowrap;">' + awayEsc_(tail || '') + '</td></tr>';
  };
  var table = function(rows) { return '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' + rows.join('') + '</table>'; };
  var clashChip = function(x) { return typeof meClashChip_ === 'function' ? meClashChip_(x) : (x.kind === 'clash' ? 'Clash' : 'Decide'); };
  var sec = [];
  sec.push('<p style="margin:0 0 6px;font-size:17px;font-weight:600;color:#0d1b3e;">Good morning, Ahmed.</p>' +
    '<p style="margin:0 0 18px;font-size:15px;color:#555555;">' + dayLine + (count ? ' Slack is quiet; only what can’t wait until you’re back is here.' : ' Nothing needs you before you’re back.') + '</p>');
  sec.push('<table width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:12px 14px;background:#f2f6ff;border-left:4px solid #0d1b3e;border-radius:6px;">' +
    '<span style="font-size:14px;font-weight:600;color:#0d1b3e;">✈️ Away mode on' + (a.until ? ' until ' + awayEsc_(awayNiceDate_(a.until)) : '') + '</span><br>' +
    '<span style="font-size:13px;color:#5a6680;line-height:1.6;">Slack is quiet and nothing escalates.' +
    (held.total ? ' <strong>' + held.total + ' item' + (held.total === 1 ? '' : 's') + ' held</strong> for when you’re back: ' + heldBits.join(', ') + '.' : '') + '</span>' +
    (d.dashboardUrl ? '<br><a href="' + awayEsc_(d.dashboardUrl) + '" style="font-size:12px;color:#0d1b3e;">End away mode early →</a>' : '') +
    '</td></tr></table>');
  if (canWait.length) sec.push(label12('CAN’T WAIT UNTIL YOU’RE BACK') + table(canWait.map(function(x) { return row(chip(x.chip), awayEsc_(x.text), x.area); })));
  if (clashes.length) sec.push(label12('⚡ CLASHES &amp; DECISIONS') + table(clashes.map(function(x) {
    return row(chip(clashChip(x)), awayEsc_(x.text) + (x.when ? ' · <strong>' + awayEsc_(x.when === 'today' ? 'today' : 'by ' + x.when) + '</strong>' : ''), x.area);
  })));
  sec.push(label12(city ? 'TODAY IN ' + awayEsc_(city.toUpperCase()) : 'TODAY') + ((d.items && d.items.length)
    ? table(d.items.map(function(it) { return row(awayEsc_(it.time || ''), awayEsc_(it.title) + (it.where ? ' · ' + awayEsc_(it.where) : ''), ''); }))
    : '<p style="margin:0;font-size:14px;color:#555555;">Nothing planned yet.' + (d.dashboardUrl ? ' <a href="' + awayEsc_(d.dashboardUrl) + '" style="color:#1a56db;">Add plans in Travel →</a>' : '') + '</p>'));
  if (d.comingUp && d.comingUp.length) sec.push(label12('COMING UP ON THE TRIP') + table(d.comingUp.map(function(it) {
    return row('<strong style="color:#0d1b3e;">' + awayEsc_(awayNiceDate_(it.date)) + '</strong>', awayEsc_(it.title) + (it.time ? ' · ' + awayEsc_(it.time) : '') + (it.where ? ' · ' + awayEsc_(it.where) : ''), '');
  })));
  if (d.flights && d.flights.length) sec.push(label12('YOUR FLIGHTS') + table(d.flights.map(function(f) { return row(null, awayEsc_(awayNiceDate_(f.date)) + (f.time ? ' ' + awayEsc_(f.time) : '') + ' · ' + awayEsc_(f.title), ''); })));
  if (d.paused && d.paused.length) sec.push(label12('AT HOME WHILE YOU’RE AWAY') + table([row(null, awayEsc_(d.paused.join(', ')) + ' · paused until you’re back', 'Home')]));
  if (d.dashboardUrl) sec.push('<table cellpadding="0" cellspacing="0" style="margin:24px 0 8px;"><tr><td style="background:#0d1b3e;border-radius:6px;padding:10px 18px;"><a href="' + awayEsc_(d.dashboardUrl) + '" style="color:#ffffff;font-size:14px;text-decoration:none;font-weight:600;">Open VERA Dashboard →</a></td></tr></table>');
  var html = '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f0f0f5;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f5;padding:24px 0;"><tr><td align="center" style="padding:0 8px;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden;">' +
    '<tr><td style="padding:22px 40px;background:#0d1b3e;text-align:center;"><span style="color:#ffffff;font-size:26px;font-weight:bold;letter-spacing:4px;">VERA</span><br><span style="color:#c9a84c;font-size:11px;letter-spacing:2px;">AWAY EDITION</span></td></tr>' +
    (d.weatherHtml || '') +
    '<tr><td style="padding:28px 24px 8px;">' + sec.join('') + '</td></tr>' +
    '<tr><td style="padding:16px 40px;background:#f7f7fa;border-top:1px solid #eeeeee;"><p style="margin:0;font-size:12px;color:#aaaaaa;text-align:center;">' +
    (held.total ? 'The ' + held.total + ' held item' + (held.total === 1 ? '' : 's') + ' arrive' + (held.total === 1 ? 's' : '') + ' in “While you were away”, the morning after you’re home.' : 'Held items arrive in “While you were away”, the morning after you’re home.') +
    '</p></td></tr></table></td></tr></table></body></html>';
  var plain = function(s) { return String(s).replace(/<[^>]+>/g, ''); };
  var text = ['VERA · Away edition', plain(dayLine), 'Away mode on' + (a.until ? ' until ' + awayNiceDate_(a.until) : '') + '. Slack is quiet and nothing escalates.' + (held.total ? ' ' + held.total + ' held.' : '')];
  if (canWait.length) text = text.concat(['', 'Can’t wait until you’re back:'], canWait.map(function(x) { return '- ' + x.chip + ' · ' + x.text + (x.area ? ' · ' + x.area : ''); }));
  if (clashes.length) text = text.concat(['', 'Clashes & decisions:'], clashes.map(function(x) { return '- ' + clashChip(x) + ' · ' + x.text + (x.when ? ' · ' + (x.when === 'today' ? 'today' : 'by ' + x.when) : ''); }));
  text = text.concat(['', city ? 'Today in ' + city + ':' : 'Today:'], (d.items && d.items.length) ? d.items.map(function(it) { return '- ' + (it.time ? it.time + ' ' : '') + it.title; }) : ['- Nothing planned yet.']);
  if (d.comingUp && d.comingUp.length) text = text.concat(['', 'Coming up on the trip:'], d.comingUp.map(function(it) { return '- ' + awayNiceDate_(it.date) + ' · ' + it.title; }));
  if (d.paused && d.paused.length) text = text.concat(['', 'At home: ' + d.paused.join(', ') + ' · paused until you’re back']);
  var short = typeof meShortDate_ === 'function' ? meShortDate_(awayNiceDate_(d.today)) : awayNiceDate_(d.today);
  return { subject: '✈️ Away · ' + short + (trip ? ' · ' + city + ' day ' + trip.day + ' of ' + trip.of : (label ? ' · ' + label : '')) +
                    (count ? ' · ' + count + ' can’t wait' : ''), html: html, text: text.join('\n') };
}

/**
 * Pure: what can't wait until you're back. flags: open flags as objects (awayOpenFlags_);
 * tasks: getOpenTasks(); taskIndex: ftTaskIndex_(); bills: billsDueSoon_(); limit: the last day
 * that counts ('yyyy-MM-dd': the day you're back, at most a week out).
 * → { canWait: [{chip, text, area}], clashes: [{kind, text, days, when, area}], paused: [names] }
 *
 * A flag gets through when awayFlagGetsThrough_ says so, OR when its Task is due by `limit`:
 * the AMEX flag had no date of its own, so on Dec 14 the email said "Nothing needs you" while its
 * Task was due Thursday. Tasks due by `limit` come too, once (not a second time beside their flag),
 * except home chores, which pause. All the bills due by `limit` are one line.
 */
function awayCanWait_(away, flags, tasks, taskIndex, bills, today, limit) {
  var wd = function(iso) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(iso + 'T12:00:00').getDay()]; };
  var area = function(src) { return typeof meArea_ === 'function' ? meArea_(src) : ''; };
  var clashKey = typeof ME_CLASH_KEY_ !== 'undefined' ? ME_CLASH_KEY_ : /^(CLASH|DECIDE|DECISION)[-_:]/i;
  var out = { canWait: [], clashes: [], paused: [] }, linked = {};
  (flags || []).forEach(function(f) {
    if (clashKey.test(f.key || '')) {
      // A decision or clash counts if it's due before you're back, not just this week (the lease, Dec 31).
      var due = awayIso_(f.due), back = (away && away.until) || limit;
      if (due && due > back) return;
      var days = due ? awayDaysBetween_(today, due) : null;
      out.clashes.push({ kind: /^CLASH/i.test(f.key) ? 'clash' : 'decide', text: f.flag, area: area(f.source), days: days, when: !due ? '' : days <= 0 ? 'today' : wd(due) });
      return;
    }
    var link = typeof ftLinkTask_ === 'function' ? ftLinkTask_({ id: f.id, flag: f.flag, reason: f.reason }, taskIndex || [], today) : null;
    var tdue = link && !link.done ? awayIso_(link.due) : '';
    var viaTask = !!tdue && tdue <= limit;
    if (!viaTask && !awayFlagGetsThrough_(f, away)) return;
    if (link) linked[String(link.title).trim().toLowerCase()] = 1;
    var when = viaTask ? ' · Task due ' + (tdue <= today ? 'today' : wd(tdue)) : (awayIso_(f.due) ? ' · due ' + awayNiceDate_(awayIso_(f.due)) : '');
    out.canWait.push({ chip: f.urgency === 'High' ? 'High' : 'Due', text: f.flag + when, area: area(f.source) });
  });
  (tasks || []).forEach(function(t) {
    var due = awayIso_(t.dueDate);
    if (!due || due < today || due > limit) return;
    if (typeof meIsHomeChore_ === 'function' && meIsHomeChore_(t)) { if (out.paused.indexOf(t.task) === -1) out.paused.push(t.task); return; }
    if (linked[String(t.task).trim().toLowerCase()]) return;
    out.canWait.push({ chip: 'Due', text: t.task + ' · ' + (due === today ? 'due today' : 'due ' + wd(due)), area: 'Tasks' });
  });
  var bl = (bills || []).filter(function(b) { return b.days <= awayDaysBetween_(today, limit); });
  if (bl.length) {
    var now = bl.filter(function(b) { return b.days === 0; }).map(function(b) { return b.name; });
    var later = bl.filter(function(b) { return b.days > 0; }).map(function(b) { return b.name + ' ' + wd(awayAddDays_(today, b.days)); });
    var list = typeof meList_ === 'function' ? meList_ : function(xs) { return xs.join(', '); };
    out.canWait.push({ chip: now.length ? 'Due' : 'Bills', area: 'Bills',
      text: (now.length ? list(now) + ' bill payment' + (now.length === 1 ? '' : 's') + ' today' : '') + (now.length && later.length ? ' · ' : '') + later.join(' · ') });
  }
  return out;
}

/** The away edition's data, from the sheet and the trip. */
function awayEditionData_() {
  var a = awayStatus_(), today = awayToday_(), tz = Session.getScriptTimeZone();
  var flags = [];
  try { flags = awayOpenFlags_(); } catch (e) { flags = []; }
  var iso = function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : awayIso_(v); };
  var time = function(v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'h:mm a') : String(v || '').trim(); };
  var rows = [];
  try {
    if (a.source === 'auto' && a.trip) rows = readTripRows_(a.trip);
    else {
      var sh = getSpreadsheet().getSheetByName(TABS.ITINERARY);
      if (sh && sh.getLastRow() >= 2) rows = sh.getRange(2, 1, sh.getLastRow() - 1, ITINERARY_HEADERS.length).getValues();
    }
  } catch (e) { rows = []; }
  // Where you are, counted from the trip's real first day: one day count for every email (#279).
  var trip = null;
  try { trip = meTripToday_(getUpcomingTravel_(readPTOConfig_()), today, typeof wxStayToday_ === 'function' ? wxStayToday_() : ''); } catch (e) { trip = null; }
  var until = a.until || (trip && trip.end) || '';
  var week = awayAddDays_(today, 7), limit = until && until < week ? until : week;
  var stayType = typeof WX_STAY_TYPES_ !== 'undefined' ? WX_STAY_TYPES_ : /^(hotel|arranged_stay|stay|airbnb|rental|lodging)$/i;
  // Itinerary: ID, Trip Key, Type, Title, Date, Start Time, End Time, Location, …
  var items = rows.filter(function(r) { return iso(r[4]) === today && !stayType.test(String(r[2] || '').trim()); })
    .map(function(r) { return { time: time(r[5]), title: String(r[3] || ''), where: String(r[7] || '') }; });
  var flights = rows.filter(function(r) { var d = iso(r[4]); return /flight/i.test(String(r[2] || '')) && d >= today && (!a.until || d <= a.until); })
    .map(function(r) { return { date: iso(r[4]), time: time(r[5]), title: String(r[3] || '') }; });
  var comingUp = rows.filter(function(r) { var d = iso(r[4]); return d > today && d <= limit && !/flight/i.test(String(r[2] || '')) && !stayType.test(String(r[2] || '').trim()); })
    .map(function(r) { return { date: iso(r[4]), time: time(r[5]), title: String(r[3] || ''), where: String(r[7] || '') }; })
    .sort(function(x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
  var tasks = [], taskIndex = [], bills = [];
  try { tasks = getOpenTasks(); } catch (e) { tasks = []; }
  try { taskIndex = typeof ftTaskIndex_ === 'function' ? ftTaskIndex_() : []; } catch (e) { taskIndex = []; }
  try { bills = typeof billsDueSoon_ === 'function' ? billsDueSoon_(7) : []; } catch (e) { bills = []; }
  var cw = awayCanWait_(a, flags, tasks, taskIndex, bills, today, limit);
  var weatherHtml = '';
  try { weatherHtml = getWeatherTicker_([]) || ''; } catch (e) { weatherHtml = ''; }
  var url = '';
  try { url = veraSetting_('VERA_DASHBOARD_URL'); } catch (e) { url = ''; }
  return {
    away: a, today: today, trip: trip, items: items, flights: flights, comingUp: comingUp, weatherHtml: weatherHtml, dashboardUrl: url,
    canWait: cw.canWait, clashes: cw.clashes, paused: cw.paused,
    through: flags.filter(function(f) { return awayFlagGetsThrough_(f, a); }),
    held: awayHeldSummary_(flags, awayHeldMap_(), a),
  };
}

/** Sends the away edition in place of the morning briefing (Code.js morningNudge). */
function sendAwayEditionEmail_() {
  var e = awayEditionHtml_(awayEditionData_());
  sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, e.subject, e.text, { name: 'VERA', htmlBody: e.html }, 'morning_briefing');
  Logger.log('morningNudge: away edition sent');
  return e;
}

// ---- "While you were away" (#244) ------------------------------------------------

function awayAddDays_(iso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}
function awayHeldParse_(s) { try { var m = JSON.parse(s || '{}'); return (m && typeof m === 'object') ? m : {}; } catch (e) { return {}; } }

/**
 * Pure: has an Away period ended, and what does it leave for the catch-up?
 * st: the pacing state; today: 'yyyy-MM-dd'; endHint: the day it ended when known
 * (the switch: today); tripHint: the trip, when the caller knows it better.
 * → null, or { back: { start, end, trip, held }, patch } — the patch records AWAY_BACK
 * (merged with one not yet shown) and clears the period, so it closes once.
 */
function awayCloseDecide_(st, today, endHint, tripHint) {
  st = st || {};
  var start = awayIso_(st.AWAY_STARTED);
  if (!start) return null;
  if (!endHint && awayDecide_(st, today).on) return null;
  var until = awayIso_(st.AWAY_UNTIL);
  var end = awayIso_(endHint) || (st.AWAY_MANUAL === 'on' && until && until < today ? until : awayAddDays_(today, -1));
  if (end < start) end = start;
  var trip = awayTripLabel_(tripHint || st.AWAY_TRIP || (st.VACATION_MODE_ACTIVE === 'true' ? st.VACATION_TRIP_NAME : '') || '');
  var held = awayHeldParse_(st.AWAY_HELD);
  var prev = awayHeldParse_(st.AWAY_BACK);
  if (prev.start) {   // two periods before a morning email: one catch-up covers both
    var ph = prev.held || {};
    Object.keys(ph).forEach(function(k) { held[k] = (Number(held[k]) || 0) + (Number(ph[k]) || 0); });
    if (prev.start < start) start = prev.start;
    if (prev.end > end) end = prev.end;
    if (!trip) trip = prev.trip || '';
  }
  var back = { start: start, end: end, trip: trip, held: held };
  var patch = { AWAY_BACK: JSON.stringify(back), AWAY_STARTED: null, AWAY_HELD: null };
  if (st.AWAY_MANUAL === 'on' && until && until < today) { patch.AWAY_MANUAL = null; patch.AWAY_UNTIL = null; patch.AWAY_TRIP = null; }
  return { back: back, patch: patch };
}

/** Records the catch-up when an Away period has ended. Never throws. → the record, or null. */
function awayCloseIfEnded_(endHint, tripHint) {
  try {
    var r = awayCloseDecide_(veraStateGet_('PACING'), awayToday_(), endHint, tripHint);
    if (!r) return null;
    veraStateSet_('PACING', r.patch);
    Logger.log('Away mode ended: catch-up recorded for ' + r.back.start + ' – ' + r.back.end);
    return r.back;
  } catch (e) { Logger.log('awayCloseIfEnded_ (non-fatal): ' + e.message); return null; }
}

function awayBackGet_() { try { var b = awayHeldParse_(veraStateGet_('PACING').AWAY_BACK); return b.start ? b : null; } catch (e) { return null; } }
function awayBackClear_() { try { veraStateSet_('PACING', { AWAY_BACK: null }); } catch (e) {} }

/** How a held notification reads in the catch-up: [one, many]. */
var AWAY_HELD_NOUNS_ = {
  bill_due: ['bill reminder', 'bill reminders'], water_break: ['water break', 'water breaks'], desk_break: ['desk break', 'desk breaks'],
  evening_mobility: ['mobility nudge', 'mobility nudges'], gym_checkin: ['gym check-in', 'gym check-ins'],
  monthly_review: ['monthly review', 'monthly reviews'], weekly_trend_review: ['weekly trend review', 'weekly trend reviews'],
  health_performance_insight: ['health insight', 'health insights'], daily_discovery: ['daily discovery', 'daily discoveries'],
  calendar_opportunity: ['calendar suggestion', 'calendar suggestions'], goal_checkin: ['goal check-in', 'goal check-ins'],
  home_service: ['home service reminder', 'home service reminders'], contract_expiry: ['contract reminder', 'contract reminders'],
  coupon_expiry: ['coupon reminder', 'coupon reminders'], career_cert_expiry: ['certification reminder', 'certification reminders'],
  cycle_reminders: ['cycle reminder', 'cycle reminders'], growth_nudge: ['growth nudge', 'growth nudges'],
  quarterly_checkin: ['quarterly check-in', 'quarterly check-ins'], usps_mail: ['mail notice', 'mail notices'],
  email_admin: ['email cleanup summary', 'email cleanup summaries'],
};
var AWAY_URGENCY_RANK_ = { High: 0, Medium: 1, Low: 2 };

/**
 * Pure: the catch-up's content. back: AWAY_BACK; flags: flag rows as objects
 * { date, flag, urgency, resolved, acknowledged }; tasks: open tasks { task, dueDate };
 * mail: { pieces, packages }; today: 'yyyy-MM-dd'.
 * → { start, end, trip, flags: {raised, open, list, more}, tasks: {count, list, more},
 *     held: {total, line}, mail: {pieces, packages}, empty }
 */
function awayBackSummary_(back, flags, tasks, mail, today) {
  var s = back.start, e = back.end;
  var inRange = function(d) { d = awayIso_(d); return !!d && d >= s && d <= e; };
  var raised = (flags || []).filter(function(f) { return inRange(f.date); });
  var open = raised.filter(function(f) { return !f.resolved && !f.acknowledged; });
  open.sort(function(a, b) {
    var ra = AWAY_URGENCY_RANK_[a.urgency], rb = AWAY_URGENCY_RANK_[b.urgency];
    ra = ra == null ? 3 : ra; rb = rb == null ? 3 : rb;
    return ra - rb || (awayIso_(a.date) < awayIso_(b.date) ? -1 : awayIso_(a.date) > awayIso_(b.date) ? 1 : 0);
  });
  var overdue = (tasks || []).filter(function(t) { var d = awayIso_(t.dueDate); return inRange(d) && d < today; });
  overdue.sort(function(a, b) { return awayIso_(a.dueDate) < awayIso_(b.dueDate) ? -1 : awayIso_(a.dueDate) > awayIso_(b.dueDate) ? 1 : 0; });
  var h = back.held || {}, total = 0, bits = [];
  Object.keys(h).forEach(function(k) {
    var n = Number(h[k]) || 0;
    if (n <= 0) return;
    total += n;
    var nn = AWAY_HELD_NOUNS_[k] || [k.replace(/_/g, ' '), k.replace(/_/g, ' ')];
    bits.push(n + ' ' + (n === 1 ? nn[0] : nn[1]));
  });
  var m = { pieces: Number(mail && mail.pieces) || 0, packages: Number(mail && mail.packages) || 0 };
  var out = {
    start: s, end: e, trip: back.trip || '',
    flags: { raised: raised.length, open: open.length, list: open.slice(0, 5), more: Math.max(0, open.length - 5) },
    tasks: { count: overdue.length, list: overdue.slice(0, 5), more: Math.max(0, overdue.length - 5) },
    held: { total: total, line: bits.join(' · ') },
    mail: m,
  };
  out.empty = !out.flags.raised && !out.tasks.count && !total && !m.pieces && !m.packages;
  return out;
}

/** Pure: the "While you were away" box for the morning email. → { html, text }, or null when empty. */
function awayBackSectionHtml_(d, dashboardUrl) {
  if (!d || d.empty) return null;
  var range = awayEsc_(awayNiceDate_(d.start).replace(/^\w+, /, '')) + (d.end !== d.start ? ' – ' + awayEsc_(awayNiceDate_(d.end).replace(/^\w+, /, '')) : '') + (d.trip ? ' (' + awayEsc_(d.trip) + ')' : '');
  var h4 = function(t) { return '<p style="margin:0 0 6px;font-size:14px;font-weight:600;color:#0d1b3e;">' + t + '</p>'; };
  var pill = { High: 'background:#fde8e8;color:#9b1c1c;', Medium: 'background:#fff4d6;color:#7a5a00;', Low: 'background:#e6f4ea;color:#1e6b34;' };
  var li = function(t) { return '<li style="margin:2px 0;">' + t + '</li>'; };
  var ul = function(items) { return '<ul style="margin:0 0 14px;padding-left:18px;font-size:14px;color:#444444;">' + items.join('') + '</ul>'; };
  var more = function(n) { return n ? li('<span style="color:#777777;">… and ' + n + ' more</span>') : ''; };
  var parts = [], text = ['WELCOME BACK · while you were away (' + range.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"') + ')'];
  if (d.flags.raised) {
    parts.push(h4('Flags raised: <strong>' + d.flags.raised + '</strong>' + (d.flags.open ? ', <strong>' + d.flags.open + '</strong> still open' : ', all handled')) +
      (d.flags.list.length ? ul(d.flags.list.map(function(f) {
        return li('<span style="display:inline-block;font-size:11px;font-weight:700;border-radius:4px;padding:0 5px;margin-right:4px;' + (pill[f.urgency] || pill.Low) + '">' + awayEsc_(f.urgency || 'Low') + '</span>' + awayEsc_(f.flag));
      }).concat([more(d.flags.more)])) : '<div style="height:8px"></div>'));
    text.push('Flags raised: ' + d.flags.raised + (d.flags.open ? ', ' + d.flags.open + ' still open' : ', all handled'));
    d.flags.list.forEach(function(f) { text.push('  • ' + (f.urgency || 'Low') + ' · ' + f.flag); });
    if (d.flags.more) text.push('  … and ' + d.flags.more + ' more');
  }
  if (d.tasks.count) {
    parts.push(h4('Tasks that went overdue: <strong>' + d.tasks.count + '</strong>') +
      ul(d.tasks.list.map(function(t) { return li(awayEsc_(t.task) + ' <span style="color:#777777;">(was due ' + awayEsc_(awayNiceDate_(t.dueDate).replace(/^\w+, /, '')) + ')</span>'); }).concat([more(d.tasks.more)])));
    text.push('Tasks that went overdue: ' + d.tasks.count);
    d.tasks.list.forEach(function(t) { text.push('  • ' + t.task + ' (was due ' + awayNiceDate_(t.dueDate).replace(/^\w+, /, '') + ')'); });
    if (d.tasks.more) text.push('  … and ' + d.tasks.more + ' more');
  }
  if (d.held.total) {
    parts.push(h4('Held while you were away: <strong>' + d.held.total + '</strong>') + '<p style="margin:0 0 14px;font-size:14px;color:#444444;">' + awayEsc_(d.held.line) + '</p>');
    text.push('Held while you were away: ' + d.held.total + ' (' + d.held.line + ')');
  }
  if (d.mail.pieces || d.mail.packages) {
    var ml = 'Mail waiting: <strong>' + d.mail.pieces + '</strong> piece' + (d.mail.pieces === 1 ? '' : 's') + (d.mail.packages ? ', <strong>' + d.mail.packages + '</strong> package' + (d.mail.packages === 1 ? '' : 's') : '');
    parts.push(h4(ml) + '<div style="height:6px"></div>');
    text.push(ml.replace(/<[^>]+>/g, ''));
  }
  var btn = dashboardUrl ? '<table cellpadding="0" cellspacing="0" style="margin:2px 0 14px;"><tr><td style="background:#0d1b3e;border-radius:6px;padding:8px 14px;"><a href="' + awayEsc_(dashboardUrl) + '" style="color:#ffffff;font-size:14px;text-decoration:none;font-weight:600;">Open the dashboard →</a></td></tr></table>' : '';
  var html = '<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:26px;border:1px solid #d9e2f5;border-radius:8px;border-collapse:separate;overflow:hidden;">' +
    '<tr><td style="background:#0d1b3e;padding:10px 14px;font-size:12px;font-weight:700;letter-spacing:1.5px;color:#ffffff;">WELCOME BACK <span style="color:#c9a84c;font-weight:600;letter-spacing:0.5px;">while you were away · ' + range + '</span></td></tr>' +
    '<tr><td style="background:#f7f9ff;padding:14px 14px 4px;">' + parts.join('') + btn + '</td></tr></table>';
  return { html: html, text: text.join('\n') };
}

/** The catch-up from the sheet: open tasks may be handed in (the morning run has them). Never throws. */
function awayBackSection_(openTasks) {
  try {
    var back = awayBackGet_();
    if (!back) return null;
    var tz = Session.getScriptTimeZone(), flags = [];
    var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (sh && sh.getLastRow() >= 2) {
      flags = sh.getRange(2, 1, sh.getLastRow() - 1, FLAG_HEADERS.length).getValues().map(function(r) {
        return { date: r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'yyyy-MM-dd') : String(r[1] || ''), flag: String(r[3] || ''), urgency: String(r[5] || ''),
                 acknowledged: String(r[6]).toLowerCase() === 'yes', resolved: String(r[8]).toLowerCase() === 'yes' };
      });
    }
    var tasks = openTasks || getOpenTasks();
    var mail = { pieces: 0, packages: 0 };
    try { mail = getMailCounter_(); } catch (e) {}
    var url = '';
    try { url = veraSetting_('VERA_DASHBOARD_URL'); } catch (e) { url = ''; }
    var d = awayBackSummary_(back, flags, tasks, mail, awayToday_());
    if (d.empty) { awayBackClear_(); return null; }
    return awayBackSectionHtml_(d, url);
  } catch (e) { Logger.log('awayBackSection_ (non-fatal): ' + e.message); return null; }
}

/**
 * On a morning with no flags the briefing isn't sent, so the catch-up goes on its own.
 * → true when it was sent.
 */
function sendAwayBackAlone_() {
  var sec = awayBackSection_(null);
  if (!sec) return false;
  var html = '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f0f0f5;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif;">' +
    '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f5;padding:24px 0;"><tr><td align="center">' +
    '<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;">' +
    '<tr><td style="padding:22px 40px;background:#0d1b3e;text-align:center;"><span style="color:#ffffff;font-size:26px;font-weight:bold;letter-spacing:4px;">VERA</span><br><span style="color:#c9a84c;font-size:11px;letter-spacing:2px;">WELCOME BACK</span></td></tr>' +
    '<tr><td style="padding:30px 40px 8px;"><p style="margin:0 0 6px;font-size:17px;font-weight:600;color:#0d1b3e;">Good morning, Ahmed.</p>' +
    '<p style="margin:0 0 18px;font-size:15px;color:#555555;">Welcome home. Here’s what piled up.</p>' + sec.html + '</td></tr></table></td></tr></table></body></html>';
  var ch = getNotifChannel_('morning_briefing');
  if (ch === 'email') sendVeraEmail_(CONFIG.MORNING_NUDGE_EMAIL, '🏠 VERA · While you were away', sec.text, { name: 'VERA', htmlBody: html }, 'morning_briefing');
  else sendSlack_(ch, 'Good morning, Ahmed. Welcome home.\n\n' + sec.text);
  awayBackClear_();
  Logger.log('morningNudge: welcome-back catch-up sent on its own');
  return true;
}
