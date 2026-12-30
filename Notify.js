// ============================================================
// VERA — Notify.js  (issue #250)
// One home for every message, and fewer pings.
// ============================================================
//
// Every notification kind (NOTIF_REGISTRY, Code.js) has ONE place it goes:
//   - Where: Slack, the morning email, or off. Config notif_<key>_delivery ('slack' |
//     'email' | 'off') overrides the default; the old notif_<key>_enabled = FALSE still
//     means off. Check-ins (they expect a reply) are Slack or off; the long reads
//     (weekly trends, monthly review, the weekend memo) are email or off.
//   - The Slack channel: notif_<key>_channel, as before.
//   - While away: hold / send / if due (Away.js).
//
// Before a push goes out, notifGate_ decides:
//   off                    → nothing;
//   Where = morning email  → it waits for tomorrow's email ("Held for this email");
//   Away mode holds it     → held, counted for the catch-up (Away.js);
//   quiet hours            → (notif_quiet_start–notif_quiet_end, 21:00–07:00) into the email,
//                            except travel, leaving home and act-now;
//   the daily cap          → (notif_daily_cap, 6) past it, into the email; check-ins and act-now
//                            don't count against it;
//   otherwise              → sent, and counted.
// A day's counts become "Yesterday: 5 pushes · 2 check-ins · 3 held for the email" in the
// nightly #vera-logs summary, which replaces the old per-nudge "Reminder sent" lines.
//
// Movement replaces the desk break, water break and free-calendar-block nudges: one rule at
// movement_times (10:30, 13:30, 15:30) inside work_hours, at most movement_daily_cap (3) a
// day, workdays only, never on a holiday, PTO or while away. VERA can't see work meetings,
// so it runs on a schedule.
// ============================================================

var NOTIF_KINDS_ = {
  gym_checkin: 'checkin', evening_mobility: 'checkin', morning_checkin: 'checkin',
  weekly_trend_review: 'read', monthly_review: 'read', weekend_memo: 'read', health_performance_insight: 'read',
};
// Their home is the morning email unless you choose otherwise (#250, "one home per kind").
var NOTIF_EMAIL_DEFAULT_ = ['flag_medium', 'flag_low', 'vehicle_renewals', 'contract_expiry', 'coupon_expiry', 'home_service',
  'travel_docs', 'career_cert_expiry', 'pto_strategy', 'quarterly_checkin', 'goal_checkin', 'growth_nudge', 'daily_discovery', 'usps_mail'];
// Through quiet hours and past the cap: travel, leaving home, and decisions with a clock on them.
var NOTIF_ALWAYS_ = ['travel_day_briefing', 'pretrip_briefing', 'leave_home', 'aria_book_now', 'act_now_vera'];
// System messages are never gated: they're how you'd find out the gate broke something.
var NOTIF_SYSTEM_ = ['nightly_log', 'error_alerts', 'watchdog_slack', 'watchdog_flag', 'watchdog_email', 'morning_briefing'];
var NOTIF_DIGEST_MAX_ = 40;

function notifKind_(key) { return NOTIF_KINDS_[key] || (String(key).indexOf('act_now_') === 0 ? 'act' : 'push'); }

/** Pure: where a kind goes, from its Config values. → 'slack' | 'email' | 'off' */
function notifDeliveryFrom_(key, cfg) {
  cfg = cfg || {};
  var v = String(cfg['notif_' + key + '_delivery'] || '').trim().toLowerCase();
  var kind = notifKind_(key);
  if (String(cfg['notif_' + key + '_enabled'] || '').toUpperCase() === 'FALSE') return 'off';
  if (v === 'off') return 'off';
  // Its feature is off in Settings › Feature Flags (#254): off too, and back as it was with it.
  try { if (typeof featureOffForNotif_ === 'function' && featureOffForNotif_(key, cfg)) return 'off'; } catch (e) {}
  if (kind === 'checkin') return 'slack';                       // a reply needs Slack
  if (kind === 'read') return 'email';                          // a long read is an email
  if (v === 'slack' || v === 'email') return v;
  return NOTIF_EMAIL_DEFAULT_.indexOf(key) !== -1 ? 'email' : 'slack';
}
function notifDelivery_(key) { var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {} return notifDeliveryFrom_(key, cfg); }

/** Pure: minutes past midnight for 'HH:mm', else the fallback. */
function notifMinutes_(s, fallback) {
  var m = String(s || '').trim().match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return fallback;
  var h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? h * 60 + mi : fallback;
}

/** Pure: is this minute of the day inside quiet hours (which may run past midnight)? */
function notifQuietAt_(minute, cfg) {
  var a = notifMinutes_((cfg || {}).notif_quiet_start, 21 * 60), b = notifMinutes_((cfg || {}).notif_quiet_end, 7 * 60);
  if (a === b) return false;
  return a < b ? (minute >= a && minute < b) : (minute >= a || minute < b);
}

/** Pure: the daily cap (1–50), 6 by default. */
function notifCap_(cfg) { var n = parseInt((cfg || {}).notif_daily_cap, 10); return n >= 1 && n <= 50 ? n : 6; }

/**
 * Pure: the decision for one push. st: { delivery, kind, away (bool: Away holds it),
 * quiet (bool), pushed (today's count), cap }. → 'send' | 'digest' | 'skip', with why.
 */
function notifDecide_(key, st) {
  if (NOTIF_SYSTEM_.indexOf(key) !== -1) return { go: 'send', why: 'system' };
  if (st.delivery === 'off') return { go: 'skip', why: 'off' };
  if (st.kind === 'read') return { go: 'send', why: 'read' };
  if (st.delivery === 'email') return { go: 'digest', why: 'email' };
  if (st.away) return { go: 'skip', why: 'away' };
  var always = NOTIF_ALWAYS_.indexOf(key) !== -1 || st.kind === 'act';
  if (st.kind === 'checkin') return { go: 'send', why: 'checkin' };
  if (st.quiet && !always) return { go: 'digest', why: 'quiet' };
  if (!always && st.pushed >= st.cap) return { go: 'digest', why: 'cap' };
  return { go: 'send', why: always ? 'always' : 'push' };
}

// ---- the day's counts and the email's waiting list ---------------------------------

function notifToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** The counts, rolled over at the first touch of a new day. → { day, counts, yesterday } */
function notifCounts_() {
  var st = {}; try { st = veraStateGet_('NOTIF'); } catch (e) { st = {}; }
  var today = notifToday_(), counts = {}, yest = {};
  try { counts = JSON.parse(st.NOTIF_COUNTS || '{}') || {}; } catch (e) { counts = {}; }
  try { yest = JSON.parse(st.NOTIF_YESTERDAY || '{}') || {}; } catch (e) { yest = {}; }
  if (st.NOTIF_DAY && st.NOTIF_DAY !== today) {
    yest = counts; yest.day = st.NOTIF_DAY; counts = {};
    try { veraStateSet_('NOTIF', { NOTIF_DAY: today, NOTIF_COUNTS: '{}', NOTIF_YESTERDAY: JSON.stringify(yest) }); } catch (e) {}
  } else if (!st.NOTIF_DAY) {
    try { veraStateSet_('NOTIF', { NOTIF_DAY: today }); } catch (e) {}
  }
  return { day: today, counts: counts, yesterday: yest };
}
function notifBump_(what) {
  try {
    var c = notifCounts_().counts; c[what] = (c[what] || 0) + 1;
    veraStateSet_('NOTIF', { NOTIF_DAY: notifToday_(), NOTIF_COUNTS: JSON.stringify(c) });
  } catch (e) {}
}

/** Adds a line to tomorrow's email. Never throws. */
function notifHold_(key, text, why) {
  try {
    var st = veraStateGet_('NOTIF'), list = [];
    try { list = JSON.parse(st.NOTIF_DIGEST || '[]') || []; } catch (e) { list = []; }
    var line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    if (!line || list.some(function(x) { return x.key === key && x.text === line; })) return;
    // why: 'quiet' or 'cap' (it would have been pushed: the email's "Held overnight"), else its home is the email ("Also").
    list.push({ key: key, text: line, at: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'EEE h:mm a'), why: why || 'email' });
    if (list.length > NOTIF_DIGEST_MAX_) list = list.slice(-NOTIF_DIGEST_MAX_);
    veraStateSet_('NOTIF', { NOTIF_DIGEST: JSON.stringify(list) });
    notifBump_('held');
  } catch (e) { Logger.log('notifHold_ (non-fatal): ' + e.message); }
}
function notifHeldList_() { try { return JSON.parse(veraStateGet_('NOTIF').NOTIF_DIGEST || '[]') || []; } catch (e) { return []; } }
function notifHeldClear_() { try { veraStateSet_('NOTIF', { NOTIF_DIGEST: null }); } catch (e) {} }

/** Pure: the morning email's "Held for this email" section, grouped by kind. '' when empty. */
function notifHeldHtml_(list, labels) {
  if (!list || !list.length) return '';
  var esc = function(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var html = '<div style="margin:0 0 24px;padding:16px 18px;background:#f7f7fa;border-radius:8px;">' +
    '<p style="margin:0 0 10px;font-size:11px;font-weight:700;color:#0d1b3e;letter-spacing:1px;text-transform:uppercase;">📨 Held for this email</p>';
  list.forEach(function(x) {
    html += '<p style="margin:0 0 6px;font-size:13px;color:#333333;line-height:1.45;"><span style="color:#888888;">' + esc((labels && labels[x.key]) || x.key) + ' · ' + esc(x.at || '') + '</span><br>' + esc(x.text) + '</p>';
  });
  return html + '</div>';
}
function notifHeldHtmlNow_() {
  try {
    var labels = {}; (NOTIF_REGISTRY || []).forEach(function(r) { labels[r.key] = r.emoji + ' ' + r.label; });
    return notifHeldHtml_(notifHeldList_(), labels);
  } catch (e) { return ''; }
}

/** Pure: "Yesterday: 5 pushes · 2 check-ins · 1 email read · 3 held for the morning email". */
function notifCountLine_(y) {
  y = y || {};
  var parts = [], pl = function(n, a, b) { return n + ' ' + (n === 1 ? a : b); };
  if (y.push) parts.push(pl(y.push, 'push', 'pushes'));
  if (y.checkin) parts.push(pl(y.checkin, 'check-in', 'check-ins'));
  if (y.act) parts.push(pl(y.act, 'act-now', 'act-nows'));
  if (y.read) parts.push(pl(y.read, 'email read', 'email reads'));
  if (y.held) parts.push(y.held + ' held for the morning email');
  if (y.off) parts.push(y.off + ' switched off');
  return 'Yesterday: ' + (parts.length ? parts.join(' · ') : 'nothing sent');
}

/**
 * The gate. Returns true when the caller should send now; otherwise it has already done
 * the right thing (held for the email, counted for Away, or nothing). text is what the
 * email shows if it's held. Never throws: a broken gate sends, rather than silencing VERA.
 */
function notifGate_(key, text, due) {
  try {
    var cfg = getConfigValues() || {};
    var now = new Date();
    var minute = parseInt(Utilities.formatDate(now, Session.getScriptTimeZone(), 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, Session.getScriptTimeZone(), 'm'), 10);
    var kind = notifKind_(key), delivery = notifDeliveryFrom_(key, cfg);
    var away = delivery !== 'off' && kind !== 'read' && NOTIF_SYSTEM_.indexOf(key) === -1 && delivery !== 'email' && typeof awayHolds_ === 'function' ? awayHolds_(key, due) : false;
    var d = notifDecide_(key, { delivery: delivery, kind: kind, away: away, quiet: notifQuietAt_(minute, cfg) || (typeof rmQuietNow_ === 'function' && rmQuietNow_(now)), pushed: notifCounts_().counts.push || 0, cap: notifCap_(cfg) });
    if (d.go === 'digest') { notifHold_(key, text, d.why); return false; }
    if (d.go === 'skip') { if (d.why === 'off') notifBump_('off'); return false; }
    if (d.why !== 'system') notifBump_(kind === 'checkin' ? 'checkin' : kind === 'read' ? 'read' : kind === 'act' ? 'act' : 'push');
    return true;
  } catch (e) { Logger.log('notifGate_ (sent anyway): ' + e.message); return true; }
}

// ---- Movement: one rule on a schedule (replaces desk break, water, calendar window) ---------

/** Pure: the movement times ('10:30, 13:30, 15:30'), as minutes, inside work hours. */
function moveTimes_(cfg) {
  cfg = cfg || {};
  var hours = String(cfg.work_hours || '9:00-17:00').split(/\s*[-–]\s*/);
  var a = notifMinutes_(hours[0], 9 * 60), b = notifMinutes_(hours[1], 17 * 60);
  var list = String(cfg.movement_times || '10:30, 13:30, 15:30').split(/[,;\s]+/).map(function(t) { return notifMinutes_(t, -1); })
    .filter(function(m) { return m >= a && m < b; }).sort(function(x, y) { return x - y; });
  var cap = parseInt(cfg.movement_daily_cap, 10); cap = cap >= 0 && cap <= 12 ? cap : 3;
  return list.slice(0, cap);
}

/**
 * Pure: the movement nudge due now, if any. minute: now; sent: the slot minutes already
 * sent today; off: a weekend, holiday, PTO day or Away. A slot is due from its time until
 * the next slot (so an hourly run that lands at :41 still catches 10:30). → the slot, or -1.
 */
function moveDue_(minute, times, sent, off) {
  if (off) return -1;
  for (var i = times.length - 1; i >= 0; i--) {
    if (minute >= times[i]) {
      var until = i + 1 < times.length ? times[i + 1] : times[i] + 120;
      return minute < until && (sent || []).indexOf(times[i]) === -1 ? times[i] : -1;
    }
  }
  return -1;
}

/** Today a day off? Weekend, a holiday or PTO in the work calendar (PTO.js), or Away. */
function moveDayOff_(now) {
  var dow = now.getDay();
  if (dow === 0 || dow === 6) return true;
  try { if (typeof awayStatus_ === 'function' && awayStatus_().on) return true; } catch (e) {}
  var iso = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  try { if (typeof ptsVerizonHolidays_ === 'function' && ptsVerizonHolidays_(now.getFullYear())[iso]) return true; } catch (e) {}
  // PTO from the work calendar: read once a day, not every hour.
  var st = {}; try { st = veraStateGet_('NOTIF'); } catch (e) {}
  try { var c = JSON.parse(st.NOTIF_OFF || '{}'); if (c.day === iso) return !!c.off; } catch (e) {}
  var off = false;
  try { off = movePtoOn_((getPTOEvents_(readPTOConfig_()) || {}).events, iso); } catch (e) { off = false; }
  try { veraStateSet_('NOTIF', { NOTIF_OFF: JSON.stringify({ day: iso, off: off }) }); } catch (e) {}
  return off;
}

/** Pure: is a day inside any PTO block? events: [{startDate, endDate}] */
function movePtoOn_(events, iso) {
  return (events || []).some(function(e) { var s = String(e.startDate || '').slice(0, 10), en = String(e.endDate || s).slice(0, 10); return !!s && s <= iso && iso <= en; });
}

/** From hourlyCheck: the movement nudge, when one is due. */
function checkMovement_(now, cfg) {
  cfg = cfg || {};
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var minute = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
  var st = {}; try { st = veraStateGet_('NOTIF'); } catch (e) {}
  var sent = []; try { var mv = JSON.parse(st.NOTIF_MOVE || '{}'); sent = mv.day === today ? (mv.sent || []) : []; } catch (e) { sent = []; }
  var mv0 = moveState_(st, today), times = moveTimes_(cfg);
  var slot = moveDue_(minute, times, sent, moveDayOff_(now));
  if (slot === -1) return false;
  var next = mv0; next.sent = sent.concat([slot]);
  try { veraStateSet_('NOTIF', { NOTIF_MOVE: JSON.stringify(next) }); } catch (e) {}
  // A Done or Skip tap moves the next one 2 h out (the mockup's rule): a slot that lands
  // inside that window is passed over, quietly.
  if (moveTooSoon_(mv0.tapAt, now.getTime())) return false;
  // In a meeting (Config work_busy_ics, optional): wait. The slot isn't spent, so the next
  // hourly run sends it once the meeting is over, until the next slot's time.
  if (moveBusyAt_(workBusyToday_(cfg, now), minute)) {
    try { veraStateSet_('NOTIF', { NOTIF_MOVE: JSON.stringify(mv0) }); } catch (e) {}
    return false;
  }
  var m = moveMessage_(slot, times);
  sendNudge_('movement_' + today + '_' + slot, 'Movement', m.text, 'movement', null, m.blocks);
  return true;
}

// ---- Work busy times (Config work_busy_ics, optional) -------------------------------------
// VERA can't see work meetings, so movement runs on a schedule. A free/busy link from the
// work calendar (Outlook: Publish calendar → "Can view when I'm busy" → the ICS link) lets
// it wait out a meeting. Read once every 30 minutes; a link that fails is ignored.

/** Pure: unfolded ICS lines. */
function icsLines_(text) { return String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'); }
/** Pure: an ICS date-time → {iso:'yyyy-MM-dd', min} in local time, or null for an all-day date. toLocal(ms) handles UTC ('…Z'). */
function icsWhen_(prop, toLocal) {
  var v = String(prop || '').split(':').pop().trim(), m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m || m[4] === undefined) return null;
  if (m[7]) return toLocal(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return { iso: m[1] + '-' + m[2] + '-' + m[3], min: +m[4] * 60 + +m[5] };
}
/**
 * Pure: today's busy blocks from a free/busy ICS, as [[startMin, endMin]] in local minutes.
 * Handles timed events, UTC or local times, TRANSP:TRANSPARENT / STATUS:CANCELLED (skipped),
 * daily and weekly repeats (INTERVAL, BYDAY, UNTIL, EXDATE) and a moved single occurrence.
 */
function icsBusyBlocks_(text, dayIso, toLocal) {
  var evs = [], cur = null;
  icsLines_(text).forEach(function(l) {
    if (l === 'BEGIN:VEVENT') { cur = { ex: [] }; return; }
    if (l === 'END:VEVENT') { if (cur) evs.push(cur); cur = null; return; }
    if (!cur) return;
    var k = l.split(/[;:]/)[0];
    if (k === 'DTSTART') cur.s = icsWhen_(l, toLocal);
    else if (k === 'DTEND') cur.e = icsWhen_(l, toLocal);
    else if (k === 'RRULE') cur.rr = l.slice(6);
    else if (k === 'EXDATE') l.split(':').pop().split(',').forEach(function(x) { var w = icsWhen_('X:' + x, toLocal); if (w) cur.ex.push(w.iso); });
    else if (k === 'UID') cur.uid = l.slice(4);
    else if (k === 'RECURRENCE-ID') cur.rid = icsWhen_(l, toLocal);
    else if (l === 'TRANSP:TRANSPARENT' || l === 'STATUS:CANCELLED') cur.free = true;
  });
  var moved = {}; evs.forEach(function(e) { if (e.rid) moved[e.uid + '|' + e.rid.iso] = true; });
  var dayNo = function(iso) { return Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000); };
  var DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], out = [];
  evs.forEach(function(e) {
    if (e.free || !e.s || !e.e) return;
    var len = (dayNo(e.e.iso) - dayNo(e.s.iso)) * 1440 + e.e.min - e.s.min;
    if (len <= 0) return;
    var on = e.s.iso === dayIso;
    if (!on && e.rr && !e.rid && dayIso > e.s.iso && e.ex.indexOf(dayIso) === -1 && !moved[e.uid + '|' + dayIso]) {
      var r = {}; e.rr.split(';').forEach(function(p) { var kv = p.split('='); r[kv[0]] = kv[1]; });
      var until = r.UNTIL ? (icsWhen_('X:' + r.UNTIL, toLocal) || { iso: r.UNTIL.slice(0, 4) + '-' + r.UNTIL.slice(4, 6) + '-' + r.UNTIL.slice(6, 8) }).iso : '';
      var gap = dayNo(dayIso) - dayNo(e.s.iso), n = parseInt(r.INTERVAL, 10) || 1, dow = DOW[(dayNo(dayIso) + 4) % 7];
      if (!until || dayIso <= until) {
        if (r.FREQ === 'DAILY') on = gap % n === 0;
        else if (r.FREQ === 'WEEKLY') on = (r.BYDAY ? r.BYDAY.split(',').indexOf(dow) !== -1 : gap % 7 === 0) && Math.floor(gap / 7) % n === 0;
      }
    }
    if (on) out.push([e.s.min, Math.min(e.s.min + len, 1440)]);
  });
  return out;
}
/** Pure: is a minute inside a busy block? */
function moveBusyAt_(blocks, minute) { return (blocks || []).some(function(b) { return minute >= b[0] && minute < b[1]; }); }
/** Today's busy blocks from Config work_busy_ics, cached 30 minutes. null when there's no link or it can't be read. Never throws. */
function workBusyToday_(cfg, now) {
  var url = String((cfg || {}).work_busy_ics || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\//i.test(url)) return null;
  var tz = Session.getScriptTimeZone(), day = Utilities.formatDate(now || new Date(), tz, 'yyyy-MM-dd'), key = 'WORK_BUSY_' + day;
  try { var hit = CacheService.getScriptCache().get(key); if (hit) return JSON.parse(hit); } catch (e) {}
  try {
    var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    if (resp.getResponseCode() !== 200) { Logger.log('workBusyToday_: HTTP ' + resp.getResponseCode()); return null; }
    var blocks = icsBusyBlocks_(resp.getContentText(), day, function(ms) {
      var d = new Date(ms); return { iso: Utilities.formatDate(d, tz, 'yyyy-MM-dd'), min: parseInt(Utilities.formatDate(d, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(d, tz, 'm'), 10) };
    });
    try { CacheService.getScriptCache().put(key, JSON.stringify(blocks), 1800); } catch (e) {}
    return blocks;
  } catch (e) { Logger.log('workBusyToday_ (ignored): ' + e.message); return null; }
}

// ---- The movement message and its taps (docs/mockups/notifications.html) ------------------
var MOVE_GAP_MIN_ = 120;   // after Done or Skip, the next nudge waits at least this long

/** Today's movement state from the NOTIF bundle: {day, sent:[slot minutes], done:n, tapAt:ms}. */
function moveState_(st, today) {
  var mv = {}; try { mv = JSON.parse((st || {}).NOTIF_MOVE || '{}') || {}; } catch (e) { mv = {}; }
  return mv.day === today ? { day: today, sent: mv.sent || [], done: mv.done || 0, tapAt: mv.tapAt || 0 } : { day: today, sent: [], done: 0, tapAt: 0 };
}
/** Pure: is a slot inside the 2 hours after a tap? */
function moveTooSoon_(tapAt, nowMs) { return !!tapAt && nowMs - tapAt < MOVE_GAP_MIN_ * 60000; }
/** Pure: minutes of the day as a clock, "1:30", "10:30". */
function moveClock_(m) { var h = Math.floor(m / 60), mm = m % 60; return ((h + 11) % 12 + 1) + ':' + (mm < 10 ? '0' : '') + mm; }
/** Pure: the movement message for a slot: {text, blocks}. */
function moveMessage_(slot, times) {
  var i = times.indexOf(slot), after = times.filter(function(t) { return t > slot; });
  var line = 'Stand, walk a lap, refill your water. ' + (after.length ? 'Next one around ' + moveClock_(after[0]) + '.' : 'That\u2019s the last one today.');
  return {
    text: '\ud83d\udeb6 5-minute reset: ' + line,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: '\ud83d\udeb6 *5-minute reset*\n' + line } },
      { type: 'actions', block_id: 'move_row', elements: [
        { type: 'button', text: { type: 'plain_text', text: 'Done' }, style: 'primary', action_id: 'move_done', value: String(slot) },
        { type: 'button', text: { type: 'plain_text', text: 'Skip' }, action_id: 'move_skip', value: String(slot) } ] },
      { type: 'context', elements: [{ type: 'mrkdwn', text: 'Movement \u00b7 ' + (i + 1) + ' of ' + times.length + ' today \u00b7 Done moves the next one 2 h out' }] },
    ],
  };
}
/** A Done or Skip tap: counted (Done only) and remembered, so the next one waits 2 h. → the reply line. */
function moveTap_(how, now) {
  now = now || new Date();
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var st = {}; try { st = veraStateGet_('NOTIF'); } catch (e) {}
  var mv = moveState_(st, today);
  if (how === 'done') mv.done = (mv.done || 0) + 1;
  mv.tapAt = now.getTime();
  try { veraStateSet_('NOTIF', { NOTIF_MOVE: JSON.stringify(mv) }); } catch (e) {}
  var nextOk = Utilities.formatDate(new Date(now.getTime() + MOVE_GAP_MIN_ * 60000), tz, 'h:mm a');
  return how === 'done' ? '\u2705 Logged. Nice. Next nudge no sooner than ' + nextOk + '.'
                        : 'Skipped. Next nudge no sooner than ' + nextOk + '.';
}
/** Movement breaks you tapped Done on today. */
function moveDoneToday_(now) {
  var st = {}; try { st = veraStateGet_('NOTIF'); } catch (e) {}
  return moveState_(st, Utilities.formatDate(now || new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')).done;
}

// ---- The evening check-in's context: movement so far, tomorrow, an unpaid bill ----------------
/** Pure: "Tomorrow: Dentist at 4:30. The electric bill is still unpaid." ('' when there's nothing). */
function eveningExtraLine_(first, bills) {
  var parts = [];
  if (first && first.title) parts.push('Tomorrow: ' + first.title + (first.time ? ' at ' + first.time : '') + '.');
  (bills || []).slice(0, 2).forEach(function(b) { parts.push('The ' + b + ' bill is still unpaid.'); });
  return parts.join(' ');
}
/** Pure: the first timed event tomorrow from lgEvents_-shaped events. → {title, time} or null. */
function eveningFirstTomorrow_(events, tomorrowIso) {
  var list = (events || []).filter(function(e) { return !e.allDay && String(e.start || '').slice(0, 10) === tomorrowIso && e.title; })
    .sort(function(a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  if (!list.length) return null;
  var hm = String(list[0].start).slice(11, 16).split(':'), mins = parseInt(hm[0], 10) * 60 + parseInt(hm[1], 10);
  return { title: list[0].title, time: moveClock_(mins) };
}
/** Pure: bill names due today or tomorrow and not paid this month. rows: bsBillRows_ shape. */
function eveningUnpaid_(rows, day, nextDay, month) {
  return (rows || []).filter(function(r) {
    var name = String(r[0] || '').trim(), due = Number(r[2]);
    if (!name || String(r[8] || '').toLowerCase() === 'income') return false;
    // How often it's due (BillSchedule.js): only today's or tomorrow's due dates, unpaid.
    if (typeof bsRowDue_ === 'function' && r.length > 10) {
      return [day, nextDay].some(function(d) { var x = bsRowDue_(r, month, d); return x.due && x.day === d && !x.paid; });
    }
    if (String(r[6] || '').trim() === month) return false;
    return due === day || due === nextDay;
  }).map(function(r) { return String(r[0]).trim().toLowerCase(); });
}
/** Everything the evening check-in shows besides its question. Never throws. */
function eveningContext_(now) {
  now = now || new Date();
  var tz = Session.getScriptTimeZone(), moved = 0, first = null, bills = [];
  try { moved = moveDoneToday_(now); } catch (e) {}
  var tm = new Date(now.getTime() + 86400000), tIso = Utilities.formatDate(tm, tz, 'yyyy-MM-dd');
  try {
    var from = new Date(tIso + 'T00:00:00'), to = new Date(tIso + 'T23:59:59');
    if (typeof lgEvents_ === 'function') first = eveningFirstTomorrow_(lgEvents_(from, to), tIso);
  } catch (e) { Logger.log('eveningContext_ calendar (non-fatal): ' + e.message); }
  try {
    var month = Utilities.formatDate(now, tz, 'yyyy-MM'), rows = typeof bsBillRows_ === 'function' ? bsBillRows_(month) : null;
    var nextDay = tm.getMonth() === now.getMonth() ? tm.getDate() : -1;
    bills = eveningUnpaid_(rows, now.getDate(), nextDay, month);
  } catch (e) { Logger.log('eveningContext_ bills (non-fatal): ' + e.message); }
  return { moved: moved, extra: eveningExtraLine_(first, bills) };
}

// ---- Check-in times (minutes, not just hours) ---------------------------------

/** Pure: today's check-in time for a kind, in minutes. weekend: a Saturday or Sunday. */
function checkinAt_(which, cfg, weekend) {
  cfg = cfg || {};
  if (which === 'morning') {
    if (weekend) return notifMinutes_(cfg.morning_checkin_weekend_time, 8 * 60 + 30);
    var oldH = parseInt(cfg.wellness_checkin_hour, 10);
    return notifMinutes_(cfg.morning_checkin_time, oldH >= 0 && oldH < 24 ? oldH * 60 : 6 * 60 + 30);
  }
  var oldE = parseInt(cfg.mobility_reminder_hour, 10);
  return notifMinutes_(cfg.evening_checkin_time, oldE >= 0 && oldE < 24 ? oldE * 60 : 20 * 60);
}

/** Pure: due now? From its time for the next two hours (the check-in tick runs every 15 minutes). */
function checkinDue_(minute, at) { return minute >= at && minute < at + 120; }

// ---- #vera-act-now: a decision with a clock on it ------------------------------------
// A post here must expire, be yours to decide, and move forward in one tap. VERA's own are
// its decision deadlines: a return window, a card perk or a contract's notice date ending
// within 2 days. Each item posts once; Done and Later use the flag buttons (Slack.js).
// Each assistant has a daily cap (act_now_cap_aria, act_now_cap_vera, 3 by default); past
// it, the item waits for the morning email.

var ACT_NOW_DECISIONS_ = ['PPURCH|return|', 'perk_expiry_', 'contract_expiry_'];

/** Pure: an assistant's daily act-now cap (0–20), 3 by default. */
function actNowCap_(cfg, who) { var n = parseInt((cfg || {})['act_now_cap_' + who], 10); return n >= 0 && n <= 20 ? n : 3; }

/** May this assistant post one more today? Counts it when it may. */
function actNowAllowed_(who) {
  var cfg = {}; try { cfg = getConfigValues() || {}; } catch (e) {}
  var c = notifCounts_().counts, k = 'act_' + who;
  if ((c[k] || 0) >= actNowCap_(cfg, who)) return false;
  notifBump_(k);
  return true;
}

/**
 * Pure: the open flags that are VERA decisions ending soon, not posted yet.
 * rows: Flags tab rows (FLAG_HEADERS); posted: keys already posted. → [{id, key, title, reason, due}]
 */
function actNowVeraPicks_(rows, today, posted) {
  var soon = (function() { var p = today.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 2)); return d.toISOString().slice(0, 10); })();
  return (rows || []).filter(function(r) {
    var key = String(r[9] || ''), due = String(r[11] instanceof Date ? r[11].toISOString() : r[11] || '').slice(0, 10);
    if (String(r[8]).toLowerCase() === 'yes' || String(r[6]).toLowerCase() === 'yes') return false;
    if (!ACT_NOW_DECISIONS_.some(function(p) { return key.indexOf(p) === 0; })) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || due < today || due > soon) return false;
    return !actNowWas_(posted, key + '|' + due);
  }).map(function(r) {
    return { id: String(r[0]), key: String(r[9]), title: String(r[3] || ''), reason: String(r[4] || ''), due: String(r[11] instanceof Date ? r[11].toISOString() : r[11]).slice(0, 10) };
  });
}

// ---- "Remind me at 11 AM" on #vera-act-now posts (docs/mockups/notifications.html) ------------
var ACT_REMIND_LAST_HOUR_ = 21;   // never later than 9 PM
/**
 * Pure: when "Remind me" lands: about 3 hours on, on the hour; an hour before the deadline when
 * that's sooner; never after 9 PM. 0 when there's no sensible time (then there's no button).
 * nowMs, endMs: times; hourAt(ms) → that time's local hour (0–23).
 */
function actRemindAt_(nowMs, endMs, hourAt) {
  var H = 3600000, at = Math.ceil((nowMs + 3 * H) / H) * H;
  if (endMs && at > endMs - H) at = Math.floor((endMs - H) / H) * H;
  // Never after 9 PM today (3 hours on from 8:40 PM is past midnight, not "early").
  var lastToday = Math.floor(nowMs / H) * H + (ACT_REMIND_LAST_HOUR_ - hourAt(nowMs)) * H;
  if (at > lastToday) at = lastToday;
  return at - nowMs >= 45 * 60000 ? at : 0;
}
/** Pure: "11 AM", "9 PM", "1:30 PM" for a local hour and minute. */
function actClock_(h, m) { return ((h + 11) % 12 + 1) + (m ? ':' + (m < 10 ? '0' : '') + m : '') + (h < 12 ? ' AM' : ' PM'); }
/** The button, or null. endMs: the post's deadline (0 = end of today). */
function actRemindButton_(endMs) {
  try {
    var now = Date.now(), tz = Session.getScriptTimeZone();
    if (!endMs) { var d = new Date(); d.setHours(23, 59, 0, 0); endMs = d.getTime(); }
    var hourAt = function(ms) { return parseInt(Utilities.formatDate(new Date(ms), tz, 'H'), 10); };
    var at = actRemindAt_(now, endMs, hourAt);
    if (!at) return null;
    return { type: 'button', text: { type: 'plain_text', text: 'Remind me at ' + actClock_(hourAt(at), 0) }, action_id: 'act_remind', value: String(at) };
  } catch (e) { return null; }
}
/** Pure: the post after a "Remind me" tap: the button gone, a line saying when. */
function actRemindAfterTap_(blocks, line) {
  var out = [];
  (blocks || []).forEach(function(b) {
    if (b.type === 'actions') {
      var els = (b.elements || []).filter(function(e) { return e.action_id !== 'act_remind'; });
      if (els.length) out.push(Object.assign({}, b, { elements: els }));
    } else if (b.type === 'section' && b.accessory) {
      // The compact layout (Slack.js slackCompact_): the button on the right, or one choice in a ⋯ menu.
      var acc = b.accessory, c = Object.assign({}, b);
      if (acc.action_id === 'act_remind') delete c.accessory;
      else if (acc.options) {
        var opts = acc.options.filter(function(o) { return String(o.value || '').indexOf('act_remind::') !== 0; });
        if (!opts.length) delete c.accessory;
        else if (opts.length === 1) {   // a menu of one is a button again
          var v = String(opts[0].value), k = v.indexOf('::');
          c.accessory = { type: 'button', text: opts[0].text, action_id: v.slice(0, k), value: v.slice(k + 2) };
          if (opts[0].url) c.accessory.url = opts[0].url;
        } else c.accessory = Object.assign({}, acc, { options: opts });
      }
      out.push(c);
    } else out.push(b);
  });
  out.push({ type: 'context', elements: [{ type: 'mrkdwn', text: line }] });
  return out;
}
/** Pure: a post's title, for the reminder: its first *bold* text, else its plain text. */
function actRemindTitle_(message) {
  var m = message || {}, t = '';
  (m.blocks || []).some(function(b) { var s = b.type === 'section' && b.text && b.text.text; var x = s && String(s).match(/\*([^*]+)\*/); if (x) t = x[1]; return !!x; });
  return (t || String(m.text || '').replace(/[*_]/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200);
}
/** The tap: remembered in the NOTIF bundle (at most 30). → the line shown under the post. */
function actRemindTap_(payload) {
  var at = parseInt(payload.actions[0].value, 10), tz = Session.getScriptTimeZone();
  var list = []; try { list = JSON.parse(veraStateGet_('NOTIF').NOTIF_REMIND || '[]') || []; } catch (e) { list = []; }
  var ch = (payload.channel && payload.channel.id) || (payload.container && payload.container.channel_id) || '';
  list.push({ at: at, ch: ch, title: actRemindTitle_(payload.message), from: Utilities.formatDate(new Date(), tz, 'h:mm a') });
  veraStateSet_('NOTIF', { NOTIF_REMIND: JSON.stringify(list.slice(-30)) });
  return '⏰ I’ll remind you at ' + Utilities.formatDate(new Date(at), tz, 'h:mm a') + '.';
}
/** Pure: the reminders due now, and the rest. */
function actRemindDue_(list, nowMs) {
  var due = [], keep = [];
  (list || []).forEach(function(r) { (r.at <= nowMs ? due : keep).push(r); });
  return { due: due, keep: keep };
}
/** Every 15 minutes (checkinTick_): posts each reminder that's due, in the post's channel. Never throws. */
function actRemindTick_(now) {
  try {
    var list = JSON.parse(veraStateGet_('NOTIF').NOTIF_REMIND || '[]') || [];
    if (!list.length) return 0;
    var split = actRemindDue_(list, (now || new Date()).getTime());
    if (!split.due.length) return 0;
    veraStateSet_('NOTIF', { NOTIF_REMIND: split.keep.length ? JSON.stringify(split.keep) : null });
    split.due.forEach(function(r) {
      if (!r.ch) return;
      sendSlackMessage_(r.ch, '⏰ Reminder: ' + r.title, [{ type: 'section', text: { type: 'mrkdwn', text: '⏰ *Reminder:* ' + r.title + '\n_You asked at ' + r.from + '. The post with its buttons is above._' } }]);
    });
    return split.due.length;
  } catch (e) { Logger.log('actRemindTick_ (non-fatal): ' + e.message); return 0; }
}

/** Pure: the Slack blocks for one act-now post: badge, deadline, title, why, Done / Later. */
function actNowBlocks_(who, item, n, cap, today) {
  var ends = item.due === today ? 'Ends today' : 'Ends ' + item.due;
  return [
    { type: 'context', elements: [{ type: 'mrkdwn', text: '*' + who + '*  ·  ⏳ ' + ends + '  ·  decision' }] },
    { type: 'section', text: { type: 'mrkdwn', text: '*' + item.title + '*' + (item.reason ? '\n' + item.reason : '') } },
    { type: 'actions', elements: [
      { type: 'button', text: { type: 'plain_text', text: '✓ Done' }, style: 'primary', action_id: 'acknowledge_flag', value: item.id },
      typeof actRemindButton_ === 'function' ? actRemindButton_(new Date(item.due + 'T23:59:00').getTime()) : null,
      { type: 'button', text: { type: 'plain_text', text: 'Later' }, action_id: 'snooze_flag', value: item.id },
    ].filter(Boolean) },
    { type: 'context', elements: [{ type: 'mrkdwn', text: who + ' · act-now ' + n + ' of ' + cap + ' today · ' + ends.toLowerCase() }] },
  ];
}

/** From hourlyCheck, 8 AM to 8 PM: VERA's decision deadlines to #vera-act-now. Never throws. */
function actNowVeraSync_(now) {
  try {
    var h = now.getHours();
    if (h < 8 || h >= 20) return 0;
    if (notifDelivery_('act_now_vera') === 'off' || !isSlackConfigured_()) return 0;
    var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (!sheet || sheet.getLastRow() < 2) return 0;
    var today = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var posted = actNowPostedGet_();
    var picks = actNowVeraPicks_(sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.min(12, sheet.getLastColumn())).getValues(), today, posted);
    var cfg = getConfigValues() || {}, cap = actNowCap_(cfg, 'vera'), sent = 0;
    picks.forEach(function(p) {
      posted.push(p.key + '|' + p.due);
      if (typeof awayHolds_ === 'function' && awayHolds_('act_now_vera', p.due)) return;
      if (!actNowAllowed_('vera')) { notifHold_('act_now_vera', p.title + ' (ends ' + p.due + ')'); return; }
      var n = notifCounts_().counts.act_vera || 1;
      var chId = getSlackChannelId_(getNotifChannel_('act_now_vera'));
      if (chId && sendSlackMessage_(chId, '⏳ ' + p.title, actNowBlocks_('VERA', p, n, cap, today)).ok) { sent++; notifBump_('act'); }
    });
    actNowPostedSave_(posted);
    return sent;
  } catch (e) { Logger.log('actNowVeraSync_ (non-fatal): ' + e.message); return 0; }
}

/**
 * Every 15 minutes (it rides on the flight-status trigger, the only one that runs that
 * often): the morning and evening check-ins, so 6:30 means 6:30 and not 6:41. Each goes
 * once a day; hourlyCheck asks too, as a backstop. Never throws.
 */
function checkinTick_() {
  try {
    var cfg = getConfigValues() || {};
    try { if (typeof vtTick_ === 'function') vtTick_(new Date()); } catch (e) { Logger.log('checkinTick_ voting: ' + e.message); }   // Voting.js (#305): its own switch
    if (String(cfg['reminders_enabled'] || 'true').toLowerCase() === 'false') return;
    var now = new Date();
    try { if (typeof wdTick_ === 'function') wdTick_(now); } catch (e) { Logger.log('checkinTick_ office days: ' + e.message); }   // WorkDays.js: the 7:30 office-or-home question
    try { checkMorningWellnessCheckin_(now, now.getHours(), cfg); } catch (e) { Logger.log('checkinTick_ morning: ' + e.message); }
    try { actRemindTick_(now); } catch (e) { Logger.log('checkinTick_ reminders: ' + e.message); }   // "Remind me at …" on #vera-act-now
    try { checkEveningMobility_(now, now.getHours(), cfg); } catch (e) { Logger.log('checkinTick_ evening: ' + e.message); }
  } catch (e) { Logger.log('checkinTick_ (non-fatal): ' + e.message); }
}

// ---- HAILEY and TESS in #vera-act-now (read only, from their own sheets) -------------------
// HAILEY (Listings tab, Config roster_link_hailey): a listing first seen today and Under its
// cost ceiling, or a price cut made today. There's no score column, so the ceiling is the bar.
// TESS (Tracker tab, the TESS sheet Agent health reads): a New match found today scoring at
// least act_now_tess_min_score (85). Each posts once, with a link to open it. VERA never writes
// their sheets, so "Pass" stays in the assistant's own tools.

/** Pure: a header row → {lower-cased name: index}. */
function actNowCols_(head) { var m = {}; (head || []).forEach(function(h, i) { m[String(h || '').trim().toLowerCase()] = i; }); return m; }
function actNowIso_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v || '').trim().slice(0, 10); }

/** Pure: HAILEY's posts for today. rows include the header. → [{key, title, reason, url, kind}] */
function actNowHaileyPicks_(rows, today, posted, iso) {
  iso = iso || actNowIso_;
  if (!rows || rows.length < 2) return [];
  var c = actNowCols_(rows[0]), out = [];
  var col = function(r, n) { var i = c[n]; return i === undefined ? '' : r[i]; };
  rows.slice(1).forEach(function(r) {
    var status = String(col(r, 'status')).trim().toLowerCase(), addr = String(col(r, 'address')).trim(), url = String(col(r, 'zillow url')).trim();
    if (!addr) return;
    var facts = [col(r, 'beds') && col(r, 'beds') + ' bd', col(r, 'baths') && col(r, 'baths') + ' ba', col(r, 'sqft') && col(r, 'sqft') + ' sqft', col(r, 'market')].filter(Boolean).join(' · ');
    if (status === 'new' && iso(col(r, 'first seen')) === today && /under/i.test(String(col(r, 'cost flag')))) {
      out.push({ key: 'hailey|new|' + (url || addr), kind: 'New listing under your ceiling', title: addr + ' · ' + String(col(r, 'price')),
        reason: 'About ' + String(col(r, 'est. monthly cost')) + ' a month, under your ceiling. ' + facts, url: url });
    }
    var cuts = String(col(r, 'notes')).match(/Price cut \$[\d,]+ on \d{4}-\d{2}-\d{2}/g) || [];
    var last = cuts.length ? cuts[cuts.length - 1] : '';
    if (status !== 'gone' && last && last.slice(-10) === today) {
      out.push({ key: 'hailey|cut|' + (url || addr) + '|' + today, kind: 'Price cut on a home HAILEY is watching', title: addr + ' · now ' + String(col(r, 'price')),
        reason: last.replace(/ on \d{4}-\d{2}-\d{2}$/, ' today') + '. About ' + String(col(r, 'est. monthly cost')) + ' a month (' + String(col(r, 'cost flag')).toLowerCase() + '). ' + facts, url: url });
    }
  });
  return out.filter(function(p) { return !actNowWas_(posted, p.key); });
}

/** Pure: TESS's posts for today: New, found today, score at least min. */
function actNowTessPicks_(rows, today, posted, min, iso) {
  iso = iso || actNowIso_;
  if (!rows || rows.length < 2) return [];
  var c = actNowCols_(rows[0]), out = [];
  var col = function(r, n) { var i = c[n]; return i === undefined ? '' : r[i]; };
  rows.slice(1).forEach(function(r) {
    var score = parseFloat(col(r, 'score'));
    if (String(col(r, 'status')).trim().toLowerCase() !== 'new' || iso(col(r, 'date found')) !== today || !(score >= min)) return;
    var url = String(col(r, 'job link')).trim(), co = String(col(r, 'company')).trim(), title = String(col(r, 'title')).trim();
    if (!co && !title) return;
    var bits = [String(col(r, 'salary range') || ''), col(r, 'track') ? 'Track: ' + col(r, 'track') : '', col(r, 'tier') ? 'Tier ' + col(r, 'tier') : ''].filter(Boolean);
    out.push({ key: 'tess|' + (url || co + '|' + title), kind: 'Strong new match · score ' + score, title: title + ' · ' + co, reason: bits.join(' · '), url: url });
  });
  return out.filter(function(p) { return !actNowWas_(posted, p.key); });
}

// ---- Act now's memory (its own state bundle, ACTNOW) ----------------------------------------

/** Pure: a short, stable stand-in for a long key (a Zillow or job link), so 200 of them fit. */
function actNowShort_(k) {
  k = String(k || '');
  if (k.length <= 40) return k;
  var a = 5381, b = 52711;
  for (var i = 0; i < k.length; i++) { var c = k.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
  return k.slice(0, 12) + '~' + a.toString(36) + b.toString(36);
}
/** Pure: was this key posted? The list may hold it whole or short. */
function actNowWas_(posted, key) { posted = posted || []; return posted.indexOf(key) !== -1 || posted.indexOf(actNowShort_(key)) !== -1; }
/** What act-now has posted: its own bundle, else the old NOTIF list (carried over once). */
function actNowPostedGet_() {
  var list = [];
  try { list = JSON.parse(veraStateGet_('ACTNOW').ACTNOW_POSTED || '[]') || []; } catch (e) { list = []; }
  if (!list.length) { try { list = JSON.parse(veraStateGet_('NOTIF').NOTIF_ACTNOW || '[]') || []; } catch (e) { list = []; } }
  return list;
}
/** Saves the newest 200, short. Never throws. */
function actNowPostedSave_(list) {
  var seen = {}, out = [];
  (list || []).map(actNowShort_).forEach(function(k) { if (!seen[k]) { seen[k] = 1; out.push(k); } });
  try { veraStateSet_('ACTNOW', { ACTNOW_POSTED: JSON.stringify(out.slice(-200)) }); } catch (e) { Logger.log('actNowPostedSave_: ' + e.message); }
  try { if (veraStateGet_('NOTIF').NOTIF_ACTNOW) veraStateSet_('NOTIF', { NOTIF_ACTNOW: '' }); } catch (e) {}
}

// ---- WILLA (the money planner), and HAILEY and TESS follow-ups (#250 follow-up) --------------
// All read only. WILLA: a CD maturing within 7 days (once per term), and on the 1st–3rd of a
// month one post with that month's Plan items. HAILEY: a home under your ceiling, or one VERA
// already posted, went off the market today. TESS: a job you Saved closes within 3 days (from
// its notes: "deadline …" / "closes …"), or a job's status moved past New / Saved / Passed.

function actNowMoney_(n) { return n == null || isNaN(n) ? '' : '$' + Math.round(n).toLocaleString('en-US'); }
function actNowDays_(fromIso, toIso) { return Math.round((new Date(toIso + 'T12:00:00Z') - new Date(fromIso + 'T12:00:00Z')) / 86400000); }

/** Pure: WILLA's posts. cds / plans as nwParseCds_ / nwParsePlans_ give them. */
function actNowWillaPicks_(cds, plans, today, posted, url) {
  var out = [];
  (cds || []).forEach(function(cd) {
    if (!cd.name || !/^\d{4}-\d{2}-\d{2}$/.test(cd.matures || '')) return;
    var d = actNowDays_(today, cd.matures);
    if (d < 0 || d > 7) return;
    out.push({ key: 'willa|cd|' + cd.name + '|' + cd.matures, kind: 'CD matures ' + (d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days'),
      title: cd.name + (cd.amount != null ? ' · ' + actNowMoney_(cd.amount) : ''),
      reason: 'Decide before ' + cd.matures + ': roll it over, move it, or let it pay out.' + (cd.apy ? ' It earns ' + cd.apy + '% now.' : '') + (cd.owner ? ' ' + cd.owner + '’s.' : ''), url: url || '' });
  });
  var month = today.slice(0, 7), day = +today.slice(8, 10);
  var due = (plans || []).filter(function(p) { return p.item && p.month === month; });
  if (day <= 3 && due.length) {
    var total = due.reduce(function(s, p) { return s + (p.amount || 0); }, 0), wait = due.filter(function(p) { return p.canDefer; }).length;
    out.push({ key: 'willa|plan|' + month, kind: 'Planned spending this month',
      title: due.length + ' planned this month · ' + actNowMoney_(total),
      reason: due.map(function(p) { return p.item + ' ' + actNowMoney_(p.amount) + (p.confidence ? ' (' + p.confidence + ')' : ''); }).join('; ') + '.' + (wait ? ' ' + wait + ' can wait.' : ''), url: url || '' });
  }
  return out.filter(function(p) { return !actNowWas_(posted, p.key); });
}

/** Pure: HAILEY follow-ups: a home that matters went off the market today. */
function actNowHaileyGonePicks_(rows, today, posted) {
  if (!rows || rows.length < 2) return [];
  var c = actNowCols_(rows[0]), out = [];
  var col = function(r, n) { var i = c[n]; return i === undefined ? '' : r[i]; };
  rows.slice(1).forEach(function(r) {
    var addr = String(col(r, 'address')).trim(), url = String(col(r, 'zillow url')).trim(), id = url || addr;
    if (!addr || String(col(r, 'status')).trim().toLowerCase() !== 'gone') return;
    if (String(col(r, 'notes')).indexOf('Gone ' + today) === -1) return;
    var under = /under/i.test(String(col(r, 'cost flag')));
    var shown = actNowWas_(posted, 'hailey|new|' + id) || (posted || []).some(function(k) { return String(k).indexOf('hailey|cut|' + id) === 0; });
    if (!under && !shown) return;
    out.push({ key: 'hailey|gone|' + id, kind: 'Off the market', title: addr + ' · was ' + String(col(r, 'price')),
      reason: 'HAILEY stopped seeing it today' + (under ? '; it was under your ceiling' : '') + (shown ? '. VERA posted it here before.' : '.'), url: url });
  });
  return out.filter(function(p) { return !actNowWas_(posted, p.key); });
}

var TESS_QUIET_STATUSES_ = ['', 'new', 'saved', 'passed'];

// How TESS writes a closing date in a job's notes: "deadline 2026-11-12", "closes 2026-11-26",
// "apply by 2027-01-27", "open through 2026-12-31", "evergreen through …", "applications through …".
var TESS_DEADLINE_RE_ = /(?:deadline|closes|closing(?: date)?|apply by|(?:applications?|accepting applications|open|evergreen)\s+(?:through|until))\s*(?:on|is|:)?\s*(\d{4}-\d{2}-\d{2})/i;

/** Pure: a Tracker job's closing date: a Deadline (or Closes) column when TESS has one, else its notes. '' when none. */
function tessDeadline_(notes, cell) {
  var c = cell instanceof Date ? actNowIso_(cell) : String(cell == null ? '' : cell).trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return c;
  var m = String(notes || '').match(TESS_DEADLINE_RE_);
  return m ? m[1] : '';
}

/** Pure: TESS follow-ups, and the statuses to remember. seen: {short job id: status}. → {picks, seen} */
function actNowTessFollowPicks_(rows, today, posted, seen) {
  // Only Saved and later statuses are remembered (New and Passed are most of the Tracker), so the
  // memory stays small; '_' marks that a first run has happened, so the first run only records.
  var out = [], next = { _: 1 }, firstRun = !seen || !seen._;
  if (!rows || rows.length < 2) return { picks: [], seen: seen || {} };
  var c = actNowCols_(rows[0]);
  var col = function(r, n) { var i = c[n]; return i === undefined ? '' : r[i]; };
  rows.slice(1).forEach(function(r) {
    var url = String(col(r, 'job link')).trim(), co = String(col(r, 'company')).trim(), title = String(col(r, 'title')).trim();
    if (!co && !title) return;
    var id = actNowShort_(url || co + '|' + title), status = String(col(r, 'status')).trim(), low = status.toLowerCase();
    var name = title + ' · ' + co;
    if (low && low !== 'passed' && low !== 'new') next[id] = low;
    if (low === 'saved') {
      var by = tessDeadline_(col(r, 'notes'), col(r, 'deadline') || col(r, 'closes'));
      var d = by ? actNowDays_(today, by) : -1;
      if (by && d >= 0 && d <= 3) out.push({ key: 'tess|closes|' + (url || co + '|' + title) + '|' + by, kind: 'Closes ' + (d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days'),
        title: name, reason: 'You saved this one. Apply before ' + by + ' if you still want it.' + (col(r, 'salary range') ? ' ' + col(r, 'salary range') : ''), url: url });
    }
    if (!firstRun && TESS_QUIET_STATUSES_.indexOf(low) === -1 && seen[id] !== low) {
      out.push({ key: 'tess|status|' + (url || co + '|' + title) + '|' + low, kind: 'Now ' + status, title: name,
        reason: (seen[id] ? 'It was ' + seen[id] + '. ' : '') + 'TESS updated it today.', url: url });
    }
  });
  return { picks: out.filter(function(p) { return !actNowWas_(posted, p.key); }), seen: next };
}

/** Pure: the Slack blocks for an assistant's post: badge, what it is, title, why, Open. */
function actNowAgentBlocks_(who, item, n, cap) {
  var blocks = [
    { type: 'context', elements: [{ type: 'mrkdwn', text: '*' + who + '*  ·  ⏳ today  ·  ' + item.kind }] },
    { type: 'section', text: { type: 'mrkdwn', text: '*' + item.title + '*' + (item.reason ? '\n' + item.reason : '') } },
  ];
  var acts = [];
  if (/^https:\/\//.test(item.url || '')) acts.push({ type: 'button', text: { type: 'plain_text', text: 'Open' }, style: 'primary', url: item.url, action_id: 'act_now_open' });
  var rb = typeof actRemindButton_ === 'function' ? actRemindButton_(0) : null;
  if (rb) acts.push(rb);
  if (acts.length) blocks.push({ type: 'actions', elements: acts });
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: who + ' · act-now ' + n + ' of ' + cap + ' today' }] });
  return blocks;
}

/** From hourlyCheck, 8 AM to 8 PM: HAILEY's and TESS's posts. Read only. Never throws. */
function actNowAgentsSync_(now) {
  try {
    var h = now.getHours();
    if (h < 8 || h >= 20 || !isSlackConfigured_()) return 0;
    var cfg = getConfigValues() || {}, today = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    var posted = actNowPostedGet_(), seen = {};
    try { seen = JSON.parse(veraStateGet_('ACTNOW').ACTNOW_SEEN || '{}') || {}; } catch (e) { seen = {}; }
    var min = parseFloat(cfg.act_now_tess_min_score); min = min > 0 && min <= 100 ? min : 85;
    var grids = {};
    var read = function(id, tab) {
      var k = id + '|' + tab;
      if (grids[k]) return grids[k];   // each tab once an hour, however many kinds read it
      try { var sh = SpreadsheetApp.openById(id).getSheetByName(tab); grids[k] = sh && sh.getLastRow() >= 2 ? sh.getRange(1, 1, Math.min(sh.getLastRow(), 600), sh.getLastColumn()).getValues() : []; }
      catch (e) { Logger.log('actNowAgentsSync_: ' + tab + ' unreadable — ' + e.message); grids[k] = []; }
      return grids[k];
    };
    var tessSheet = cfg['career_' + 'alert_sheet_id'];   // the same TESS sheet Agent health reads
    var hId = ariaSheetIdFrom_(cfg.roster_link_hailey), tId = ariaSheetIdFrom_(tessSheet), wId = ariaSheetIdFrom_(cfg.planner_sheet_id);
    var parsed = function(r) { return r && r.status === 'ok' ? r.items : []; };
    var sources = [
      { who: 'HAILEY', key: 'act_now_hailey', cap: 'hailey', id: hId, pick: function() { return actNowHaileyPicks_(read(hId, 'Listings'), today, posted); } },
      { who: 'HAILEY', key: 'hailey_follow_up', cap: 'hailey', id: hId, pick: function() { return actNowHaileyGonePicks_(read(hId, 'Listings'), today, posted); } },
      { who: 'TESS', key: 'act_now_tess', cap: 'tess', id: tId, pick: function() { return actNowTessPicks_(read(tId, 'Tracker'), today, posted, min); } },
      { who: 'TESS', key: 'tess_follow_up', cap: 'tess', id: tId, pick: function() { var r = actNowTessFollowPicks_(read(tId, 'Tracker'), today, posted, seen); seen = r.seen; return r.picks; } },
      { who: 'WILLA', key: 'act_now_willa', cap: 'willa', id: wId, pick: function() {
        var cds = read(wId, 'CDs'), plans = read(wId, 'Plan items');
        return actNowWillaPicks_(cds.length ? parsed(nwParseCds_(cds)) : [], plans.length ? parsed(nwParsePlans_(plans)) : [], today, posted, 'https://docs.google.com/spreadsheets/d/' + wId + '/edit'); } },
      { who: 'WILLA', key: 'act_now_willa', cap: 'willa', id: wId, pick: function() {   // #272: a tenant lease's notice date (WillaHomes.js)
        if (typeof whLeasePicks_ !== 'function') return [];
        return whLeasePicks_(hmHomes_(), hmContracts_(), today, posted, 'https://docs.google.com/spreadsheets/d/' + wId + '/edit'); } },
    ];
    var sent = 0;
    sources.forEach(function(s) {
      if (!s.id || notifDelivery_(s.key) === 'off') return;
      s.pick().forEach(function(p) {
        posted.push(p.key);
        if (typeof awayHolds_ === 'function' && awayHolds_(s.key)) return;
        if (notifDelivery_(s.key) === 'email' || !actNowAllowed_(s.cap)) { notifHold_(s.key, s.who + ': ' + p.title); return; }
        var chId = getSlackChannelId_(getNotifChannel_(s.key));
        var n = notifCounts_().counts['act_' + s.cap] || 1;
        if (chId && sendSlackMessage_(chId, '⏳ ' + s.who + ': ' + p.title, actNowAgentBlocks_(s.who, p, n, actNowCap_(cfg, s.cap))).ok) { sent++; notifBump_('act'); }
      });
    });
    actNowPostedSave_(posted);
    try { if (tId) veraStateSet_('ACTNOW', { ACTNOW_SEEN: JSON.stringify(seen) }); } catch (e) { Logger.log('actNowAgentsSync_ seen: ' + e.message); }
    return sent;
  } catch (e) { Logger.log('actNowAgentsSync_ (non-fatal): ' + e.message); return 0; }
}
