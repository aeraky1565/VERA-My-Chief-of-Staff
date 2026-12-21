// ============================================================
// VERA — Voting.js
// Voting reminders (#305): every election at home, for Ahmed.
// ============================================================
//
// Which elections: Google's free elections service (GOOGLE_CIVIC_KEY, else the Google Maps key) for the
// voting address (Config voting_address, else home_address): every upcoming election in the
// address's state that has information for it (November, primaries, specials). Ahmed's own
// calendar events with "Early Voting" or "Election Day" in the title count too, so one the
// service misses still gets its reminders. Looked up once a month, and weekly in the six
// weeks before a known election (that's when counties publish polling places and hours).
//
// What it does:
//  - Joint Chaos: "✦ 🇺🇸 🗳️ Early voting" (the whole window) and "✦ 🇺🇸 🗳️ Election Day", with
//    the place and hours (#309 color "voting"). Skipped when Ahmed already has an event for it;
//    redone when the place is published or changes.
//  - Morning email: on early voting's first day, "Early voting is open until …"; the day before,
//    "Election Day is tomorrow", with the place and hours ("not published yet" until then).
//  - Slack, 8 AM (Ahmed only): on early voting's first day and on Election Day, with ✓ Voted;
//    Election Day also has "Remind me at 5 PM". Voted (either day) ends that election's reminders.
// Every save and change says what happened (#293).
// ============================================================

var VT_DATA_KEY_ = 'VT_DATA';
var VT_TEST_ELECTION_ = '2000';            // the service's own test election
var VT_MONTH_DAYS_ = 30, VT_CLOSE_DAYS_ = 42, VT_CLOSE_EVERY_ = 7;
var VT_NUDGE_MIN_ = 8 * 60, VT_LATER_MIN_ = 17 * 60;
var VT_FLAG_ = '🇺🇸';

// ---- pure ------------------------------------------------------------------------------------
function vtText_(v) { return String(v == null ? '' : v).trim(); }
function vtAdd_(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.toISOString().slice(0, 10); }
function vtDays_(a, b) { var u = function(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }; return Math.round((u(b) - u(a)) / 86400000); }
function vtShort_(iso) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], p = iso.split('-');
  return D[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()] + ', ' + M[+p[1] - 1] + ' ' + (+p[2]); }
function vtMonthDay_(iso) { var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], p = iso.split('-'); return M[+p[1] - 1] + ' ' + (+p[2]); }

/** Pure: the state from an address ("…, Sampletown, VA" or "…, VA 20000") → 'va', '' when none. */
function vtStateOf_(address) {
  var m = /,\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/.exec(vtText_(address));
  return m ? m[1].toLowerCase() : '';
}

/** Pure: the service's elections that can be for this address: upcoming, in its state, not the test one. */
function vtPickElections_(list, state, todayIso) {
  return (list || []).filter(function(e) {
    var id = vtText_(e && e.id), day = vtText_(e && e.electionDay), ocd = vtText_(e && e.ocdDivisionId).toLowerCase();
    return id && id !== VT_TEST_ELECTION_ && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= todayIso && !!state && ocd.indexOf('/state:' + state) !== -1;
  }).map(function(e) { return { id: vtText_(e.id), name: vtText_(e.name), day: vtText_(e.electionDay) }; });
}

/** Pure: a place from the service → {place, address, hours, start, end} or null. */
function vtPlace_(p) {
  if (!p || !p.address) return null;
  var a = p.address, line = [a.line1, a.city].map(vtText_).filter(Boolean).join(', ');
  var name = vtText_(a.locationName) || line;
  if (!name) return null;
  return { place: name, address: name === line ? '' : line, hours: vtText_(p.pollingHours), start: vtText_(p.startDate), end: vtText_(p.endDate) };
}

/** Pure: voterinfo's answer → {early, poll} (the first site of each; null when not published). */
function vtParseVoterInfo_(json) {
  json = json || {};
  var early = vtPlace_((json.earlyVoteSites || [])[0]), poll = vtPlace_((json.pollingLocations || [])[0]);
  if (early) { var starts = (json.earlyVoteSites || []).map(function(s) { return vtText_(s.startDate); }).filter(Boolean).sort(), ends = (json.earlyVoteSites || []).map(function(s) { return vtText_(s.endDate); }).filter(Boolean).sort();
    early.start = starts[0] || early.start; early.end = ends[ends.length - 1] || early.end; }
  return { early: early && /^\d{4}-\d{2}-\d{2}$/.test(early.start) ? early : null, poll: poll };
}

/**
 * Pure: Ahmed's own events → [{kind: 'early'|'day', start, end, place, title}] (all-day ends are
 * the day after, as Google counts them; timed events are one day).
 */
function vtOwnEvents_(events) {
  var out = [];
  (events || []).forEach(function(e) {
    var t = vtText_(e && e.title);
    if (/✦/.test(t)) return;   // VERA's own
    var kind = /early\s*vot/i.test(t) ? 'early' : /election\s*day/i.test(t) ? 'day' : '';
    if (!kind || !/^\d{4}-\d{2}-\d{2}$/.test(vtText_(e.start))) return;
    var end = vtText_(e.end) && e.allDay ? vtAdd_(e.end, -1) : vtText_(e.start);
    out.push({ kind: kind, start: e.start, end: end < e.start ? e.start : end, place: vtText_(e.location), title: t });
  });
  return out;
}

/**
 * Pure: the service's elections (with their voterinfo) and Ahmed's own events, as one list
 * by Election Day: [{id, name, day, early:{start,end,place,address,hours}|null, poll:{…}|null,
 * ownDay, ownEarly}]. An own "Election Day" with no election that day becomes one; an own early
 * window belongs to the first election within 45 days after it ends.
 */
function vtMerge_(api, own) {
  var byDay = {};
  (api || []).forEach(function(e) { byDay[e.day] = { id: e.id, name: e.name || 'Election', day: e.day, early: e.early || null, poll: e.poll || null, ownDay: false, ownEarly: false }; });
  (own || []).filter(function(o) { return o.kind === 'day'; }).forEach(function(o) {
    var e = byDay[o.start] || (byDay[o.start] = { id: 'own-' + o.start, name: 'Election', day: o.start, early: null, poll: null, ownDay: false, ownEarly: false });
    e.ownDay = true;
    if (!e.poll && o.place) e.poll = { place: o.place, address: '', hours: '' };
  });
  var days = Object.keys(byDay).sort();
  (own || []).filter(function(o) { return o.kind === 'early'; }).forEach(function(o) {
    var day = days.filter(function(d) { return d > o.end && vtDays_(o.end, d) <= 45; })[0];
    if (!day) return;
    var e = byDay[day]; e.ownEarly = true;
    if (!e.early) e.early = { start: o.start, end: o.end, place: o.place, address: '', hours: '' };
  });
  return days.map(function(d) { return byDay[d]; });
}

/** Pure: should the service be asked again? Monthly; weekly in the six weeks before a known election. */
function vtShouldRefresh_(lastIso, nextDay, todayIso) {
  if (!lastIso) return true;
  var since = vtDays_(lastIso, todayIso);
  if (since >= VT_MONTH_DAYS_) return true;
  return !!nextDay && vtDays_(todayIso, nextDay) <= VT_CLOSE_DAYS_ && since >= VT_CLOSE_EVERY_;
}

/** Pure: "Government Center, 12000 Example Pkwy · 8 AM–4:30 PM" (or the not-yet line). */
function vtWhere_(p, what) {
  if (!p || !p.place) return 'The ' + what + ' isn’t published yet. VERA adds it once the county does.';
  return p.place + (p.address ? ', ' + p.address : '') + (p.hours ? ' · ' + p.hours : '');
}

/** Pure: the morning email's lines for a day: [{title, detail}] (empty when nothing). */
function vtEmailLines_(iso, elections, voted) {
  var out = [];
  (elections || []).forEach(function(e) {
    if ((voted || {})[e.id]) return;
    if (e.early && e.early.start === iso) out.push({ title: VT_FLAG_ + ' Early voting is open until ' + vtMonthDay_(e.early.end), detail: e.name + ' (' + vtMonthDay_(e.day) + ') · ' + vtWhere_(e.early, 'early voting place') });
    if (vtAdd_(e.day, -1) === iso) out.push({ title: VT_FLAG_ + ' Election Day is tomorrow', detail: e.name + ' · Your polling place: ' + vtWhere_(e.poll, 'polling place') });
  });
  return out;
}

/**
 * Pure: the Slack nudge due now, or null. 8 AM on early voting's first day and on Election Day;
 * "later" once the remind time set by a tap has come. sent: {early, day, later} for that election.
 */
function vtNudgeDue_(iso, minute, e, voted, sent) {
  sent = sent || {};
  if (voted) return null;
  if (e.early && e.early.start === iso && !sent.early && minute >= VT_NUDGE_MIN_) return 'early';
  if (e.day === iso) {
    if (!sent.day && minute >= VT_NUDGE_MIN_) return 'day';
    if (sent.remindAt && !sent.later && minute >= sent.remindAt) return 'later';
  }
  return null;
}

/** Pure: the Slack message for a nudge → {text, blocks}. */
function vtMessage_(kind, e) {
  var line = kind === 'early'
    ? VT_FLAG_ + ' *Early voting is open* until ' + vtMonthDay_(e.early.end) + ' (' + e.name + ', ' + vtMonthDay_(e.day) + ').\n' + vtWhere_(e.early, 'early voting place')
    : VT_FLAG_ + ' *Election Day' + (kind === 'later' ? ': still time' : '') + '.* ' + vtWhere_(e.poll, 'polling place');
  var buttons = [{ type: 'button', text: { type: 'plain_text', text: '✓ Voted' }, style: 'primary', action_id: 'vote_done', value: e.id }];
  if (kind === 'day') buttons.push({ type: 'button', text: { type: 'plain_text', text: 'Remind me at 5 PM' }, action_id: 'vote_later', value: e.id });
  return { text: line.replace(/\*/g, ''), blocks: [{ type: 'section', text: { type: 'mrkdwn', text: line } }, { type: 'actions', block_id: 'vote_row', elements: buttons }] };
}

/** Pure: the calendar events wanted for an election: [{key, title, day, endDay?, description, location}]. */
function vtWantedEvents_(e) {
  var out = [];
  if (e.early && !e.ownEarly) out.push({ key: 'early', title: VT_FLAG_ + ' 🗳️ Early voting', day: e.early.start, endDay: vtAdd_(e.early.end, 1),
    description: e.name + ' (' + vtShort_(e.day) + '). ' + vtWhere_(e.early, 'early voting place'), location: e.early.place ? e.early.place + (e.early.address ? ', ' + e.early.address : '') : '' });
  if (!e.ownDay) out.push({ key: 'day', title: VT_FLAG_ + ' 🗳️ Election Day', day: e.day,
    description: e.name + '. ' + vtWhere_(e.poll, 'polling place'), location: e.poll && e.poll.place ? e.poll.place + (e.poll.address ? ', ' + e.poll.address : '') : '' });
  return out;
}
/** Pure: what an event shows, to tell when it needs redoing. */
function vtEventSig_(w) { return [w.title, w.day, w.endDay || '', w.description, w.location].join('|'); }

// ---- reads and writes -------------------------------------------------------------------------
function vtToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function vtCfg_() { try { return getConfigValues() || {}; } catch (e) { return {}; } }
function vtAddress_(cfg) { return vtText_(cfg.voting_address) || vtText_(cfg.home_address); }
/** The Civic key: GOOGLE_CIVIC_KEY (Script Properties or Settings › API keys), else the Google Maps key
 *  (it works once the Civic Information API is turned on for it in Google Cloud). */
function vtKey_() {
  var k = typeof veraApiKey_ === 'function' ? veraApiKey_('GOOGLE_CIVIC_KEY') : '';
  if (k) return k;
  try { return PropertiesService.getScriptProperties().getProperty('GOOGLE_STATIC_MAPS_API_KEY') || ''; } catch (e) { return ''; }
}
function vtKeyIsMaps_() { return !(typeof veraApiKey_ === 'function' && veraApiKey_('GOOGLE_CIVIC_KEY')) && !!vtKey_(); }
function vtLoad_(k, def) { try { var v = JSON.parse(veraStoreGet_(k) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
function vtSave_(k, v) { veraStoreSet_(k, JSON.stringify(v)); }

/** One call to the service. → parsed JSON, or null (recorded in API health). */
function vtFetch_(path, params) {
  var key = vtKey_();
  if (!key) { try { recordApiHealth_('google_civic', false, 'No key: add GOOGLE_CIVIC_KEY in Settings › API keys, or a Google Maps key', 0); } catch (e) {} return null; }
  var q = Object.keys(params || {}).map(function(k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
  var r = UrlFetchApp.fetch('https://www.googleapis.com/civicinfo/v2/' + path + '?key=' + encodeURIComponent(key) + (q ? '&' + q : ''), { muteHttpExceptions: true });
  var code = r.getResponseCode();
  if (code === 400 && path === 'voterinfo') return { _none: true };   // no information for this address and election
  if (code !== 200) { try { recordApiHealth_('google_civic', false, 'HTTP ' + code + (code === 403 && vtKeyIsMaps_() ? ': turn on the Civic Information API for your Google Maps key in Google Cloud' : ''), code); } catch (e) {} return null; }
  try { recordApiHealth_('google_civic', true, '', code); } catch (e) {}
  return JSON.parse(r.getContentText() || '{}');
}

/** Ahmed's own voting events, a year ahead, on his calendar and Joint Chaos. */
function vtReadOwn_(todayIso) {
  var evs = [], from = new Date(todayIso + 'T00:00:00'), to = new Date(from.getTime() + 366 * 86400000), tz = Session.getScriptTimeZone(), cals = [];
  try { cals.push(CalendarApp.getDefaultCalendar()); } catch (e) {}
  try { var jc = veraSharedCal_(); if (!cals.length || jc.getId() !== cals[0].getId()) cals.push(jc); } catch (e) {}
  cals.forEach(function(cal) {
    try {
      cal.getEvents(from, to).forEach(function(ev) {
        var t = ev.getTitle() || '';
        if (!/early\s*vot|election\s*day/i.test(t)) return;
        evs.push({ title: t, start: Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd'), end: Utilities.formatDate(ev.getEndTime(), tz, 'yyyy-MM-dd'), allDay: ev.isAllDayEvent(), location: ev.getLocation() || '' });
      });
    } catch (e) { Logger.log('vtReadOwn_: ' + e.message); }
  });
  return vtOwnEvents_(evs);
}

/** The elections, refreshed from the service when due. → {at, elections, address, error?} */
function vtElections_(todayIso, force) {
  var cfg = vtCfg_(), data = vtLoad_(VT_DATA_KEY_, null) || { at: '', api: [] }, addr = vtAddress_(cfg);
  var next = (data.api || []).filter(function(e) { return e.day >= todayIso; }).map(function(e) { return e.day; }).sort()[0];
  if (force || data.address !== addr || vtShouldRefresh_(data.at, next, todayIso)) {
    var list = vtFetch_('elections', {});
    if (list) {
      var api = [];
      vtPickElections_(list.elections, vtStateOf_(addr), todayIso).forEach(function(e) {
        var info = vtFetch_('voterinfo', { address: addr, electionId: e.id });
        if (!info || info._none) return;   // not for this address
        var p = vtParseVoterInfo_(info);
        api.push({ id: e.id, name: e.name, day: e.day, early: p.early, poll: p.poll });
      });
      data = { at: todayIso, address: addr, api: api };
      vtSave_(VT_DATA_KEY_, data);
    } else data.error = vtKey_() ? 'The elections service didn’t answer.' : 'No key: add GOOGLE_CIVIC_KEY in Settings › API keys, or a Google Maps key.';
  }
  data.elections = vtMerge_((data.api || []).filter(function(e) { return e.day >= todayIso; }), vtReadOwn_(todayIso));
  return data;
}
function vtVoted_() { return vtLoad_('VT_VOTED', {}); }

/** Joint Chaos: the events wanted, made or redone when what they show changed. */
function vtSyncCalendar_(elections, todayIso) {
  var cal = veraSharedCal_(), out = { added: 0, updated: 0 }, kept = vtLoad_('VT_EV', {});
  (elections || []).forEach(function(e) {
    if (vtDays_(todayIso, e.day) > 365) return;
    vtWantedEvents_(e).forEach(function(w) {
      var key = e.id + '|' + w.key, was = kept[key], sig = vtEventSig_(w);
      if (was && was.sig === sig) return;
      if (was && was.id) { try { var old = cal.getEventById(was.id); if (old) old.deleteEvent(); } catch (x) {} }
      var r = veraCreateEvent_('voting', { cal: cal, title: w.title, day: new Date(w.day + 'T00:00:00'), endDay: w.endDay ? new Date(w.endDay + 'T00:00:00') : null, description: w.description, location: w.location });
      kept[key] = { id: r.id, sig: sig };
      if (was) out.updated++; else out.added++;
    });
  });
  vtSave_('VT_EV', kept);
  return out;
}

/** For the morning email (Code.js): [{title, detail}] or null. */
function vtEmailBox_(iso) {
  if (typeof featureOn_ === 'function' && !featureOn_('voting')) return null;
  var data = vtLoad_(VT_DATA_KEY_, null);
  if (!data) return null;
  var lines = vtEmailLines_(iso, vtMerge_((data.api || []).filter(function(e) { return e.day >= iso; }), vtReadOwn_(iso)), vtVoted_());
  return lines.length ? lines : null;
}

/** Nightly: the elections (when due) and the calendar. */
function vtNightly_() {
  var iso = vtToday_(), out = {};
  try { var d = vtElections_(iso); out.elections = d.elections.length; if (d.error) out.error = d.error; out.calendar = vtSyncCalendar_(d.elections, iso); } catch (e) { out.error = e.message; }
  return out;
}

/** Every 15 minutes (Notify.js checkinTick_): the 8 AM nudge and "Remind me at 5 PM". */
function vtTick_(now) {
  if (typeof featureOn_ === 'function' && !featureOn_('voting')) return '';
  now = now || new Date();
  var tz = Session.getScriptTimeZone(), iso = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var minute = parseInt(Utilities.formatDate(now, tz, 'H'), 10) * 60 + parseInt(Utilities.formatDate(now, tz, 'm'), 10);
  if (minute < VT_NUDGE_MIN_) return '';
  var data = vtLoad_(VT_DATA_KEY_, null);
  if (!data) return '';
  var els = vtMerge_((data.api || []).filter(function(e) { return e.day >= iso; }), []);
  if (!els.some(function(e) { return e.day === iso || (e.early && e.early.start === iso); })) return '';   // most days: nothing to read
  els = vtMerge_((data.api || []).filter(function(e) { return e.day >= iso; }), vtReadOwn_(iso));
  var voted = vtVoted_(), sent = vtLoad_('VT_SENT', {}), did = '';
  els.forEach(function(e) {
    var s = sent[e.id] || {}, kind = vtNudgeDue_(iso, minute, e, voted[e.id], s);
    if (!kind) return;
    var m = vtMessage_(kind, e);
    sendNudge_('voting_' + e.id + '_' + kind, 'Voting', m.text, 'voting', null, m.blocks);
    s[kind] = iso; sent[e.id] = s; did = kind;
  });
  if (did) vtSave_('VT_SENT', sent);
  return did;
}

/** A tap on ✓ Voted or Remind me at 5 PM (Slack.js). → the reply line. */
function vtTap_(how, electionId) {
  electionId = vtText_(electionId);
  if (how === 'done') {
    var v = vtVoted_(); v[electionId] = vtToday_(); vtSave_('VT_VOTED', v);
    return '✓ Marked as voted. No more reminders for this election.';
  }
  var sent = vtLoad_('VT_SENT', {}), s = sent[electionId] || {};
  s.remindAt = VT_LATER_MIN_; delete s.later; sent[electionId] = s; vtSave_('VT_SENT', sent);
  return 'OK. VERA reminds you again at 5 PM.';
}
