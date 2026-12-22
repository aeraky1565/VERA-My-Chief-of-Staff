// ============================================================
// VERA — ApptTitles.js (#295)
// Loose appointment titles: Health › Appointments reads "DR: <Who> - <What>" titles. A title that
// only loosely looks like a doctor visit ("DR Victoria…", "Dr. Patel", "Weight Management Appt
// 11am", "Dentist", "Annual physical", "Dermatology", "Urgent care", "Eye exam"…) is counted there
// too, marked loose, and an upcoming one gets one Low flag (Key APPTNAME|<event id>) offering the
// standard title:
//   Rename             → the event is renamed to the suggestion (or the edited one), flag resolved;
//   ✎ Edit first       → the card lets you change the suggestion, then Rename;
//   Not a doctor visit → never counted or asked about again (VERA State APPT_TITLE_SKIP).
// Upcoming only (the next 90 days): past visits are left as they are. Titles about a car or a pet
// (car, vet, dog, oil change, tires, service…) and other bookings (haircut, salon, spa, cleaning,
// meetings, calls) are never caught. VERA never renames on its own.
// ============================================================

var AT_PREFIX_ = 'APPTNAME|';
var AT_SKIP_KEY_ = 'APPT_TITLE_SKIP';
var AT_AHEAD_DAYS_ = 90;
// What makes a title look like a doctor visit.
var AT_CATCH_RE_ = /(^|[^a-z])(dr\.?|doctor|appt|appointment|dentist|dental|orthodont\w*|physical|check-?up|\w+ology|\w+ologist|clinic|urgent care|eye exam|optometrist|ophthalm\w*|pediatric\w*|chiropract\w*|physio\w*|therap(y|ist)|lab work|blood work|mri|x-?ray|ultrasound|ob-?gyn|gyn)(?=$|[^a-z])/i;
// Never a doctor visit, even with "appt" in it.
var AT_SKIP_RE_ = /(^|[^a-z])(car|cars|auto|vet|vets|veterinar\w*|dog|dogs|cat|cats|pet|pets|puppy|groom\w*|oil change|tires?|tyres?|service|inspection|dmv|bmw|honda|toyota|mechanic|detail\w*|haircut|hair|barber|salon|nails?|manicure|pedicure|spa|massage|wax\w*|(apartment|house|home|carpet|window|gutter|car|deep) clean\w*|cleaners?|homeaglow|interview|meeting|call|zoom)(?=$|[^a-z])/i;

function atText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }

/** Pure: who a title is for: Victoria or Ahmed when named, else Ahmed (as Appointments does). */
function atWho_(title) { return /(^|[^a-z])(victoria|vic)(?=$|[^a-z])/i.test(title) ? 'Victoria' : 'Ahmed'; }

/**
 * Pure: a loosely named doctor visit → {who, what, suggested}, or null: already standard ("DR: …"),
 * about a car or a pet, or not like a visit at all.
 */
function atLoose_(title) {
  var t = atText_(title);
  t = t.replace(/^✦\s*/, '');   // VERA's own mark
  if (!t || /^dr:/i.test(t)) return null;
  if (AT_SKIP_RE_.test(t) || !AT_CATCH_RE_.test(t)) return null;
  var who = atWho_(t);
  var what = t
    .replace(/\(\s*\$?[\d.,]+\s*\)/g, ' ')                                          // ($25)
    .replace(/\b\d{1,2}(:\d{2})?\s*(am|pm)(?=$|[^a-z])/gi, ' ')                        // 11am, 9:30 PM
    .replace(/(^|[^a-z])(appt|appointment|my|with|at)(?=$|[^a-z])/gi, '$1 ')
    .replace(/(^|[^a-z])(victoria|vic|ahmed)('s)?(?=$|[^a-z])/gi, '$1 ')
    .replace(/\s*[-–—|:,]+\s*/g, ' ')
    .replace(/\s+/g, ' ').trim();
  // "DR" in capitals is the tag, not a doctor: dropped. "Dr Patel" / "Dr. Patel" is a doctor: kept.
  what = what.replace(/^DR\b\.?\s*/, '').trim();
  if (!what) what = 'Visit';
  what = what.charAt(0).toUpperCase() + what.slice(1).toLowerCase();
  what = what.replace(/(^|\s)dr\.?\s+([a-z])/gi, function(m, sp, c) { return sp + 'Dr ' + c.toUpperCase(); });
  if (/^(doctor|dr)$/i.test(what)) what = 'Visit';
  return { who: who, what: what, suggested: 'DR: ' + who + ' - ' + what };
}

/** Pure: is a new title one Appointments reads (starts "DR:" with something after it)? */
function atStandard_(title) { return /^dr:\s*\S/i.test(atText_(title)); }

function atSkipList_() { try { var x = JSON.parse(veraStoreGet_(AT_SKIP_KEY_) || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } }

/** The calendars Appointments reads: every one but Config skip_calendars. */
function atCalendars_() {
  var skip = String((getConfigValues() || {}).skip_calendars || '').split(',').map(function(s) { return atText_(s).toLowerCase(); }).filter(Boolean);
  return CalendarApp.getAllCalendars().filter(function(c) { return skip.indexOf(c.getName().toLowerCase()) === -1; });
}

/**
 * Nightly: one Low flag per upcoming loosely named doctor visit (the next AT_AHEAD_DAYS_ days).
 * A repeating visit gets one flag (its series shares the id). → {flags, skipped}
 */
function atScan_() {
  var tz = Session.getScriptTimeZone(), now = new Date(), end = new Date(now.getTime() + AT_AHEAD_DAYS_ * 86400000);
  var skip = atSkipList_(), wanted = {}, today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  atCalendars_().forEach(function(cal) {
    var evs = [];
    try { evs = cal.getEvents(now, end); } catch (e) { Logger.log('atScan_: ' + cal.getName() + ' — ' + e.message); return; }
    evs.forEach(function(ev) {
      var id = ev.getId(), key = AT_PREFIX_ + id;
      if (wanted[key] || skip.indexOf(id) !== -1) return;
      var title = atText_(ev.getTitle()), m = atLoose_(title);
      if (!m) return;
      var date = Utilities.formatDate(ev.getStartTime(), tz, 'yyyy-MM-dd');
      wanted[key] = { flag: '📅 Looks like a doctor visit: “' + title + '”',
        reason: 'Standard: “' + m.suggested + '”, so Health › Appointments reads who and what. Rename it, edit it first, or say it isn’t a doctor visit.',
        urgency: 'Low', due: date };
      try { veraNoteSet_(key, JSON.stringify({ title: title, suggested: m.suggested, date: date, cal: cal.getId(), calName: cal.getName() })); } catch (e) {}
    });
  });
  var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (sheet) upsertKeyedFlags_(sheet, AT_PREFIX_, 'Appointments', wanted, today);
  return { flags: Object.keys(wanted).length, skipped: skip.length };
}

/** For the Flags screen: {title, suggested, date, calName}, or null. */
function atFlagInfo_(key) {
  var k = String(key || '');
  if (k.indexOf(AT_PREFIX_) !== 0) return null;
  try { var x = JSON.parse(veraNoteGet_(k) || 'null'); return x && x.title && x.suggested ? { title: x.title, suggested: x.suggested, date: x.date, calName: x.calName } : null; } catch (e) { return null; }
}

/** Resolves this key's open flag (if any). */
function atResolve_(key) {
  var sh = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!sh || sh.getLastRow() < 2) return;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, FLAG_HEADERS.length).getValues();
  rows.forEach(function(r, i) { if (atText_(r[9]) === key && atText_(r[8]).toLowerCase() !== 'yes') sh.getRange(i + 2, 9).setValue('Yes'); });
}

/** GET appt_title_rename { id: flag key, title? } — renames the event (the suggestion, or the edited title). */
function webApptTitleRename_(p) {
  var key = atText_(p && p.id), info = null;
  try { info = JSON.parse(veraNoteGet_(key) || 'null'); } catch (e) { info = null; }
  if (key.indexOf(AT_PREFIX_) !== 0 || !info) return { ok: false, error: 'That suggestion is gone. The next nightly run looks again.' };
  var title = atText_(p.title) || info.suggested;
  if (!atStandard_(title)) return { ok: false, error: 'Start it with “DR:” and who it’s for, e.g. “DR: Ahmed - Dentist”.' };
  if (title.length > 200) return { ok: false, error: 'That title is too long.' };
  var cal = null, ev = null;
  try { cal = CalendarApp.getCalendarById(info.cal); ev = cal ? cal.getEventById(key.slice(AT_PREFIX_.length)) : null; } catch (e) { ev = null; }
  if (!ev) return { ok: false, error: 'Couldn’t find that event on ' + (info.calName || 'its calendar') + '. It may have been moved or deleted.' };
  try {
    var series = ev.isRecurringEvent && ev.isRecurringEvent() && ev.getEventSeries ? ev.getEventSeries() : null;
    if (series) series.setTitle(title); else ev.setTitle(title);
  } catch (e) { return { ok: false, error: 'Couldn’t rename it: ' + e.message }; }
  atResolve_(key);
  return { ok: true, title: title, message: 'Renamed to “' + title + '”. It’s in Appointments now.' };
}

/** GET appt_title_skip { id: flag key } — not a doctor visit: never counted or asked about again. */
function webApptTitleSkip_(p) {
  var key = atText_(p && p.id);
  if (key.indexOf(AT_PREFIX_) !== 0) return { ok: false, error: 'id required' };
  var id = key.slice(AT_PREFIX_.length), list = atSkipList_();
  if (list.indexOf(id) === -1) { list.push(id); veraStoreSet_(AT_SKIP_KEY_, JSON.stringify(list.slice(-300))); }
  atResolve_(key);
  return { ok: true, message: 'Got it: not a doctor visit. VERA won’t count it or ask again.' };
}
