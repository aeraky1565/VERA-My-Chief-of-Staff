// ============================================================
// VERA — Settings.js
// Settings live in the Config tab; Script Properties keep the secrets.
// ============================================================
//
// The Apps Script property editor lists only the first 50 Script Properties and
// turns read-only past that, and VERA had about 80. Most of them were not secrets:
// sheet and doc ids, Slack channel and user ids, the dashboard link, an email
// address, plus one-time "already done" markers. So:
//
//   - SETTINGS (VERA_SETTINGS_) are read with veraSetting_(KEY): the Config row
//     named key.toLowerCase() first, then the old Script Property, so a
//     deployment that hasn't moved yet keeps working. If the Config tab can't be
//     read at all, the copy in VERA_SETTINGS_COPY is used, so a sheet hiccup
//     doesn't silence Slack or the morning email. The nightly run refreshes that
//     copy, and only writes it when something changed.
//   - ONE-TIME MARKERS (VERA_ONCE_MARKERS_) live in one property,
//     VERA_ONCE_MARKERS, as {name: stamp}. veraOnceGet_ still reads the old
//     property when the bundle doesn't have it, so no migration runs twice.
//   - FEATURE STATE (VERA_STATE_BUNDLES_) lives in one property per feature,
//     VERA_STATE_<FEATURE>, as {name: value}: pacing and vacation mode, the PTO
//     buffer, the mail counter, and capacity (your override and the nightly guess
//     kept apart, so one can't undo the other). veraStateGet_ still reads a value's
//     old property until the first write moves it.
//   - CACHES AND HISTORIES (VERA_STORE_KEYS_) live in the hidden VERA State tab,
//     one row each (veraStoreGet_/veraStoreSet_), falling back to the old
//     property, and to the property again if the tab can't be written.
//   - SECRETS, VERA_SHEET_ID (needed to find the Config tab at all) and
//     SLACK_ALLOWED_USER_IDS (who may talk to VERA) stay Script Properties.
//
// moveSettingsToConfig() is run once, by hand, from the editor (after a backup
// copy of the sheet). It copies each setting into Config only where that cell is
// blank, reads it back, and only then deletes the property. It logs names and
// counts, never values.
// ============================================================

var VERA_SETTINGS_ = [
  'SAT_SHEET_ID', 'TRANSACTIONS_SHEET_ID', 'ADDRESS_BOOK_SHEET_ID',
  'LIFE_PLAN_DOC_ID', 'SHOPPING_LIST_DOC_ID', 'VERA_LOGO_FILE_ID',
  'VERA_DASHBOARD_URL', 'VERA_SEARCH_ENGINE', 'MORNING_NUDGE_EMAIL',
  'SLACK_CHAT_CHANNEL_ID', 'SLACK_NOTIFICATIONS_CHANNEL_ID', 'SLACK_LOGS_CHANNEL_ID', 'SLACK_ACT_NOW_CHANNEL_ID',
  'SLACK_AHMED_USER_ID', 'SLACK_VICTORIA_USER_ID', 'NEIGHBORHOOD_HOA_URL',
];

// Old Script Property → the Config row it moves to, where that isn't its own name
// in lower case.
var VERA_SETTING_ROWS_ = { ARIA_SHEET_ID: 'roster_link_aria' };

var VERA_ONCE_MARKERS_ = [
  'CAR_CRED_IMPORTED', 'CAR_MIGRATED_V1', 'CU_CONFIG_SEEDED', 'FLIGHT_POLL_CONFIG_SEEDED',
  'LF_WISH_LIST_MIGRATED', 'LOG_SECRETS_SCRUBBED', 'NETWORTH_MAPPING_SEEDED', 'PL_OCCASION_MOVED',
  'TE_LEGACY_DONE', 'TP_MIGRATED', 'WISHLIST_INITIALS_SEEDED',
];

var VERA_SETTINGS_COPY_PROP_ = 'VERA_SETTINGS_COPY';
var VERA_ONCE_PROP_          = 'VERA_ONCE_MARKERS';

function veraSettingRow_(key) {
  var k = String(key || '');
  return VERA_SETTING_ROWS_[k] || k.toLowerCase();
}

/**
 * Pure: a value left as a setup placeholder ("PASTE_VICTORIA_USER_ID", "TODO",
 * "CHANGE_ME") rather than a real one. Placeholders count as blank everywhere.
 */
function veraIsPlaceholder_(v) {
  var t = String(v == null ? '' : v).trim();
  return /^PASTE_/i.test(t) || /^(TODO|TBD|CHANGE_?ME)$/i.test(t);
}
function veraReal_(v) { var t = String(v == null ? '' : v).trim(); return veraIsPlaceholder_(t) ? '' : t; }

/**
 * A setting: the Config row first, then the old Script Property, then (only when
 * the Config tab couldn't be read at all) the nightly copy. A placeholder counts as
 * blank, so a real value behind it is used. → trimmed string or ''.
 */
function veraSetting_(key) {
  var k = String(key || ''), cfg = null, v = '';
  try { cfg = getConfigValues() || {}; } catch (e) { cfg = null; }
  if (cfg) v = veraReal_(cfg[veraSettingRow_(k)]);
  if (v) return v;
  var props;
  try { props = PropertiesService.getScriptProperties(); } catch (e) { return ''; }
  try { v = veraReal_(props.getProperty(k)); } catch (e) { v = ''; }
  if (v) return v;
  if (cfg && Object.keys(cfg).length) return '';
  try { v = veraReal_((JSON.parse(props.getProperty(VERA_SETTINGS_COPY_PROP_) || '{}') || {})[k]); } catch (e) { v = ''; }
  return v;
}

/**
 * Saves a setting from the dashboard: into its Config row (added if missing), and
 * drops the old Script Property, so the two can't disagree. → true when saved.
 */
function veraSetSetting_(key, value) {
  var k = String(key || ''), row = veraSettingRow_(k), v = String(value == null ? '' : value).trim();
  if (!setConfigRow_(row, v)) return false;
  try { var props = PropertiesService.getScriptProperties(); if (props.getProperty(k) != null) props.deleteProperty(k); } catch (e) {}
  return true;
}

/** A Drive id from a setting that may hold a bare id or a pasted link. */
function veraIdFrom_(v) {
  var t = String(v == null ? '' : v).trim();
  var m = t.match(/\/d\/([A-Za-z0-9_-]{20,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]+$/.test(t) ? t : '';
}
function veraSettingId_(key) { return veraIdFrom_(veraSetting_(key)); }

/**
 * Nightly: keeps VERA_SETTINGS_COPY in step with the Config tab. Writes only when
 * a value changed, and never when the Config tab couldn't be read.
 */
function veraSettingsCopyRefresh_() {
  var cfg;
  try { cfg = getConfigValues() || {}; } catch (e) { return { written: false, reason: 'config unreadable' }; }
  if (!Object.keys(cfg).length) return { written: false, reason: 'config unreadable' };
  var props = PropertiesService.getScriptProperties(), copy = {};
  VERA_SETTINGS_.forEach(function(k) {
    var v = veraReal_(cfg[veraSettingRow_(k)]);
    if (!v) { try { v = veraReal_(props.getProperty(k)); } catch (e) { v = ''; } }
    if (v) copy[k] = v;
  });
  var next = JSON.stringify(copy), was = '';
  try { was = props.getProperty(VERA_SETTINGS_COPY_PROP_) || ''; } catch (e) { was = ''; }
  if (next === was) return { written: false, count: Object.keys(copy).length };
  props.setProperty(VERA_SETTINGS_COPY_PROP_, next);
  return { written: true, count: Object.keys(copy).length };
}

// ---- one-time markers ------------------------------------------------------------

function veraOnceBundle_(props) {
  try { var b = JSON.parse(props.getProperty(VERA_ONCE_PROP_) || '{}'); return (b && typeof b === 'object') ? b : {}; }
  catch (e) { return {}; }
}

/** A one-time marker's stamp, or null: the bundle first, then its old property. */
function veraOnceGet_(name) {
  var props = PropertiesService.getScriptProperties();
  var b = veraOnceBundle_(props);
  if (b[name]) return String(b[name]);
  var old = props.getProperty(name);
  return old ? String(old) : null;
}

/** Records a one-time marker in the bundle, and drops its old property if any. */
function veraOnceSet_(name, stamp) {
  var props = PropertiesService.getScriptProperties();
  var b = veraOnceBundle_(props);
  b[name] = String(stamp == null || stamp === '' ? new Date().toISOString() : stamp);
  props.setProperty(VERA_ONCE_PROP_, JSON.stringify(b));
  try { if (props.getProperty(name) != null) props.deleteProperty(name); } catch (e) {}
}

// ---- feature state ---------------------------------------------------------------

var VERA_STATE_BUNDLES_ = {
  PACING:            ['PACING_FIRST_DETECTED', 'PACING_MODE_ACTIVE', 'PACING_MODE_ENDS', 'PACING_OFFER_FLAG_KEY',
                      'VACATION_MODE_ACTIVE', 'VACATION_MODE_ENDS', 'VACATION_TRIP_NAME',
                      // Away mode (Away.js, #246): the manual switch, when it began, and what it held.
                      'AWAY_MANUAL', 'AWAY_UNTIL', 'AWAY_TRIP', 'AWAY_ENDED_TRIP', 'AWAY_STARTED', 'AWAY_HELD', 'AWAY_BACK'],
  // Office or home days (WorkDays.js, Dec 30): the usual week, the office goal, and the day the 7:30 question went out.
  WORKDAYS:          ['WD_USUAL', 'WD_GOAL', 'WD_SENT'],
  // + how many suggestions in a row you deleted, and until when VERA holds back (PTO.js).
  // People › ★ favorites: household ids, shared by both dashboards (WebApp.js webAddressFav_).
  ADDRESS:           ['AB_FAVS'],
  // The PTO year close per person (PTOYear.js): last year closed, what VERA wrote, final yet.
  PTO_YEAR:          ['PTO_CLOSE'],
  PTO_BUFFER:        ['PTO_BUFFER_EVENT_ID', 'PTO_BUFFER_EVENT_DATE', 'PTO_BUFFER_DECLINED_UNTIL', 'PTO_BUFFER_DECLINES', 'PTO_BUFFER_BACKOFF_UNTIL'],
  // Notifications (Notify.js, #250): the day's counts, yesterday's, what waits for the email,
  // the movement slots sent today, whether today is a day off, the check-ins sent today.
  NOTIF:             ['NOTIF_DAY', 'NOTIF_COUNTS', 'NOTIF_YESTERDAY', 'NOTIF_DIGEST', 'NOTIF_MOVE', 'NOTIF_OFF', 'NOTIF_CHECKINS', 'NOTIF_ACTNOW', 'NOTIF_REMIND'],
  // Act now's memory, in its own property so a long list can't push NOTIF past the 9 KB a
  // Script Property holds: what was posted (short keys), and the last status seen per TESS job.
  ACTNOW:            ['ACTNOW_POSTED', 'ACTNOW_SEEN'],
  // The night in progress, saved between its parts, and steps cut off or near the limit (NightlyRunner.js, #256).
  NIGHT:             ['NIGHTLY_RESUME', 'NIGHTLY_KILLED'],
  // When each nightly/morning step last ran (Features.js), for "last ran …" in Feature Flags.
  STEPS:             ['STEPS_LAST'],
  // What VERA learned from your corrections (Learning.js): receipt groups and seasons per item,
  // and the card per store. One property each, so neither can crowd the other past 9 KB.
  LEARN_ITEMS:       ['LEARN_ITEMS'],
  LEARN_CARDS:       ['LEARN_CARDS'],
  // Snooze habits per kind of flag, and when you answer the morning check-in (Learning.js, B2).
  LEARN_SNOOZE:      ['LEARN_SNOOZE'],
  LEARN_TIMING:      ['LEARN_TIMING'],
  // Recurring tasks you do on your own schedule, and what the meal plan learned (Learning.js, C).
  LEARN_TASKS:       ['LEARN_TASKS'],
  LEARN_MEALS:       ['LEARN_MEALS'],
  // Home Front › Subscriptions: dismissed "Needs you" items, credits told to stop reminding, the one-time fill from Bills.
  SUBSCRIPTIONS:     ['SUB_DISMISSED', 'SUB_QUIET', 'SUB_SEEDED'],
  // Home Front › Savings › Gift cards: dismissed "Needs you" items, e-gift cards found in Gmail, the emails already read.
  GIFTCARDS:         ['GC_DISMISSED', 'GC_FOUND', 'GC_SEEN'],
  ARIA:              ['ARIA_DATECHANGE_SEEN'],   // when VERA first saw each ARIA "Date Change Flag" (Dec 29)
  // Getting to the airport (AirportRide.js): your Uber rides, emails read, the choice / parking reservation / where you parked per trip, the last rates check per airport.
  // Drive folders VERA made itself (DriveSave.js): {name: id}, so a folder of yours with the same name is never used.
  DRIVE:             ['DRIVE_FOLDERS'],
  // The AI gateway (AiGateway.js, #260): calls, tokens and estimated cost per provider per day.
  AI:                ['AI_USAGE'],
  AIRPORTRIDE:       ['AR_RIDES', 'AR_SEEN', 'AR_CHOICE', 'AR_RES', 'AR_SPOT', 'AR_RATECHK'],
  MAIL:              ['MAIL_COUNTER_PIECES', 'MAIL_COUNTER_PACKAGES', 'MAIL_COUNTER_LAST_SCAN',
                      'MAIL_COUNTER_LAST_SCAN_RUN', 'MAIL_COUNTER_LAST_RESET'],
  // Two bundles on purpose: you set the override from chat or Slack while the
  // nightly run writes its guess, and one read-modify-write must never undo the other.
  CAPACITY_OVERRIDE: ['capacity_override_mode', 'capacity_override_date'],
  CAPACITY_INFERRED: ['capacity_inferred_mode', 'capacity_inferred_date'],
  // Slack's debug trail (debug_slack reads it) and the pinned morning post: one
  // property instead of six. SLACK_LAST_POST is written on every doPost.
  SLACK:             ['SLACK_LAST_INTERACT', 'SLACK_LAST_UPDATE', 'SLACK_LAST_PROCESSED', 'SLACK_LAST_QUEUED',
                      'SLACK_LAST_POST', 'SLACK_PINNED_MORNING_TS'],
};

function veraStateProp_(bundle) { return 'VERA_STATE_' + bundle; }

function veraStateNames_(bundle) {
  var names = VERA_STATE_BUNDLES_[bundle];
  if (!names) throw new Error('veraState: unknown bundle ' + bundle);
  return names;
}

/**
 * A feature's state: {name: string}. The bundle first; a value it doesn't hold yet
 * comes from its old Script Property, so nothing resets when this ships.
 */
function veraStateGet_(bundle) {
  var names = veraStateNames_(bundle), props = PropertiesService.getScriptProperties(), b = {}, out = {};
  try { b = JSON.parse(props.getProperty(veraStateProp_(bundle)) || '{}') || {}; } catch (e) { b = {}; }
  names.forEach(function(n) {
    if (b[n] != null && b[n] !== '') { out[n] = String(b[n]); return; }
    var old = props.getProperty(n);
    if (old != null && old !== '') out[n] = String(old);
  });
  return out;
}

/**
 * Changes a feature's state. patch: {name: value}; null or '' clears that value.
 * Writes the one bundle property, reads it back, and only then drops the feature's
 * old properties (their values are carried in the bundle by then). → the new state.
 */
function veraStateSet_(bundle, patch) {
  var names = veraStateNames_(bundle), props = PropertiesService.getScriptProperties();
  var cur = veraStateGet_(bundle);
  Object.keys(patch || {}).forEach(function(k) {
    if (names.indexOf(k) === -1) throw new Error('veraState: ' + k + ' is not in ' + bundle);
    var v = patch[k];
    if (v == null || v === '') delete cur[k]; else cur[k] = String(v);
  });
  var prop = veraStateProp_(bundle), next = JSON.stringify(cur);
  if (Object.keys(cur).length) props.setProperty(prop, next);
  else if (props.getProperty(prop) != null) props.deleteProperty(prop);
  var back = props.getProperty(prop);
  if ((Object.keys(cur).length ? back === next : back == null)) {
    names.forEach(function(n) { if (props.getProperty(n) != null) props.deleteProperty(n); });
  }
  return cur;
}

/**
 * The same four calls as Script Properties (getProperty, setProperty, setProperties,
 * deleteProperty), backed by one feature's bundle. A name outside the bundle throws,
 * so a feature can't quietly write a stray property.
 */
function veraStateProps_(bundle) {
  veraStateNames_(bundle);
  return {
    getProperty:    function(n) { var v = veraStateGet_(bundle)[n]; return v == null ? null : v; },
    setProperty:    function(n, v) { var p = {}; p[n] = v; veraStateSet_(bundle, p); return this; },
    setProperties:  function(o) { veraStateSet_(bundle, o || {}); return this; },
    deleteProperty: function(n) { var p = {}; p[n] = null; veraStateSet_(bundle, p); return this; },
  };
}

// ---- API keys beyond the Script Properties form ------------------------------------
//
// The Apps Script editor's Script Properties form stops at 50 entries, so keys added
// later live in ONE property, VERA_KEYS (a JSON map), set from Settings › API keys on
// the full dashboard (owner only). A key in Script Properties still wins. A value is
// never sent back to the browser or written to a log: only "set" and its last 4.

var VERA_KEYS_PROP_ = 'VERA_KEYS';
// [name, what it's for, where to get it]
var VERA_API_KEYS_ = [
  ['AIRLABS_KEY', 'Flight status (Airlabs, first choice)', 'airlabs.co › Account › API key'],
  ['GOOGLE_CIVIC_KEY', 'Voting (Google Civic Information)', 'Optional: without it VERA uses your Google Maps key; turn on the Civic Information API for that key in Google Cloud'],
];

function veraKeysBundle_(props) {
  try { var b = JSON.parse(props.getProperty(VERA_KEYS_PROP_) || '{}'); return (b && typeof b === 'object' && !Array.isArray(b)) ? b : {}; }
  catch (e) { return {}; }
}

/** A key's value: Script Properties first, then Settings › API keys. '' when neither has it. Never throws. */
function veraApiKey_(name) {
  try {
    var props = PropertiesService.getScriptProperties();
    var v = props.getProperty(name);
    if (v && String(v).trim()) return String(v).trim();
    var b = veraKeysBundle_(props);
    return b[name] ? String(b[name]) : '';
  } catch (e) { return ''; }
}

/** Pure: a pasted key, checked. → {value} | {error} */
function veraCleanKey_(v) {
  var t = String(v == null ? '' : v).trim();
  if (!t) return { error: 'Paste the key first.' };
  if (/\s/.test(t)) return { error: 'A key has no spaces or line breaks. Paste just the key.' };
  if (t.length < 8 || t.length > 400) return { error: 'That doesn’t look like a key (8 to 400 characters).' };
  return { value: t };
}

/** GET api_keys → which keys are set and where; never the values. */
function webApiKeys_() {
  var props = PropertiesService.getScriptProperties(), b = veraKeysBundle_(props);
  return { ok: true, keys: VERA_API_KEYS_.map(function(k) {
    var plain = String(props.getProperty(k[0]) || '').trim(), mine = b[k[0]] ? String(b[k[0]]) : '';
    var v = plain || mine;
    return { name: k[0], label: k[1], help: k[2], set: !!v, where: plain ? 'script' : mine ? 'settings' : '', ends: v ? v.slice(-4) : '' };
  }) };
}

/** POST api_key_save {name, value} → saved in VERA_KEYS. */
function webApiKeySave_(body) {
  body = body || {};
  var name = String(body.name || '');
  if (!VERA_API_KEYS_.some(function(k) { return k[0] === name; })) return { ok: false, error: 'Unknown key.' };
  var c = veraCleanKey_(body.value);
  if (c.error) return { ok: false, error: c.error };
  var props = PropertiesService.getScriptProperties(), b = veraKeysBundle_(props);
  b[name] = c.value;
  props.setProperty(VERA_KEYS_PROP_, JSON.stringify(b));
  var shadowed = String(props.getProperty(name) || '').trim() ? ' Script Properties also has one, and that one is used.' : '';
  return { ok: true, message: 'Saved ' + name + ' (ends …' + c.value.slice(-4) + ').' + shadowed };
}

/** POST api_key_remove {name} → removed from VERA_KEYS (a Script Property stays where it is). */
function webApiKeyRemove_(body) {
  var name = String((body || {}).name || '');
  if (!VERA_API_KEYS_.some(function(k) { return k[0] === name; })) return { ok: false, error: 'Unknown key.' };
  var props = PropertiesService.getScriptProperties(), b = veraKeysBundle_(props);
  if (!b[name]) return { ok: false, error: String(props.getProperty(name) || '').trim() ? name + ' is in Script Properties; remove it there.' : name + ' isn’t set.' };
  delete b[name];
  if (Object.keys(b).length) props.setProperty(VERA_KEYS_PROP_, JSON.stringify(b)); else props.deleteProperty(VERA_KEYS_PROP_);
  return { ok: true, message: 'Removed ' + name + '.' };
}

// ---- caches and histories: the hidden VERA State tab ------------------------------

var VERA_STORE_KEYS_    = ['FLIGHT_STATUS_CACHE', 'FLIGHT_DAYS', 'EXPLORER_HISTORY', 'WKND_PLAN_HISTORY', 'PRACTICE_LOG_SYNCED', 'PRACTICE_LOG_LAST', 'PANTRY_USAGE'];
var VERA_STORE_HEADERS_ = ['Key', 'Value', 'Updated'];
var VERA_STORE_MAX_     = 45000;   // a cell holds 50,000 characters
var _veraStoreCache_    = null;    // the tab's rows, read once per execution

function veraStoreSheet_(create) {
  var ss = getSpreadsheet(), sh = ss.getSheetByName(TABS.VERA_STATE);
  if (!sh && create) {
    sh = ensureSheet(ss, TABS.VERA_STATE, VERA_STORE_HEADERS_);
    try { sh.getRange(1, 2, sh.getMaxRows(), 1).setNumberFormat('@'); } catch (e) {}
    try { sh.hideSheet(); } catch (e) {}
  }
  return sh;
}

var _veraStoreFree_     = [];      // rows a deleted note left blank, reused before appending

function veraStoreRows_() {
  if (_veraStoreCache_) return _veraStoreCache_;
  var sh = veraStoreSheet_(false), rows = {};
  _veraStoreFree_ = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function(r, i) {
      var k = String(r[0] || '').trim();
      if (!k) { _veraStoreFree_.push(i + 2); return; }
      if (!(k in rows)) rows[k] = { row: i + 2, value: veraStoreText_(r[1]) };
    });
  }
  _veraStoreCache_ = rows;
  return rows;
}

/**
 * A VERA State cell as the text that was saved. A row added past the tab's text-format
 * range turns a saved "2026-12-21" into a date; read it back as that same date, not as
 * "Mon Dec 21 2026 00:00:00 GMT-0500" (#249: the Trip IDs clean-night count reset nightly).
 */
function veraStoreText_(x) {
  if (x == null) return '';
  if (Object.prototype.toString.call(x) === '[object Date]' && !isNaN(x.getTime())) {
    var tz = 'UTC';
    try { tz = Session.getScriptTimeZone(); } catch (e) {}
    var day = Utilities.formatDate(x, tz, 'yyyy-MM-dd');
    return Utilities.formatDate(x, tz, 'HH:mm:ss') === '00:00:00' ? day : x.toISOString();
  }
  return String(x);
}

/** A cache or history (a string), or null: the VERA State tab, else its old property. */
function veraStoreGet_(key) {
  try { var r = veraStoreRows_()[key]; if (r && r.value !== '') return r.value; }
  catch (e) { Logger.log('veraStoreGet_: the VERA State tab couldn’t be read for ' + key); }
  try { return PropertiesService.getScriptProperties().getProperty(key); } catch (e) { return null; }
}

/**
 * Saves a cache or history to its row in the VERA State tab (added if missing), reads
 * it back, then drops its old property. If the tab can't be written, it stays a
 * Script Property, so a sheet hiccup never breaks a flight poll. → true when in the tab.
 */
function veraStoreSet_(key, value) {
  var v = String(value == null ? '' : value), props = PropertiesService.getScriptProperties();
  if (v.length > VERA_STORE_MAX_) { Logger.log('veraStoreSet_: ' + key + ' is ' + v.length + ' characters, over the limit; not saved'); return false; }
  var ok = false;
  try {
    // Under the lock, so two triggers can't both append the same key.
    ok = veraLocked_(function() {
      var sh = veraStoreSheet_(true), rows = veraStoreRows_(), now = new Date().toISOString();
      if (rows[key]) sh.getRange(rows[key].row, 2, 1, 2).setValues([[v, now]]);
      else if (_veraStoreFree_.length) { var at = _veraStoreFree_.shift(); sh.getRange(at, 1, 1, 3).setValues([[key, v, now]]); rows[key] = { row: at, value: v }; }
      else { sh.appendRow([key, v, now]); rows[key] = { row: sh.getLastRow(), value: v }; }
      rows[key].value = v;
      var cell = sh.getRange(rows[key].row, 2);
      try { cell.setNumberFormat('@'); cell.setValue(v); } catch (e) {}   // kept as text, never turned into a date
      return veraStoreText_(cell.getValue()) === v;
    });
  } catch (e) { ok = false; }
  if (!ok) {
    Logger.log('veraStoreSet_: the VERA State tab couldn’t be written for ' + key + '; kept in Script Properties');
    _veraStoreCache_ = null;
    try { props.setProperty(key, v); } catch (e) {}
    return false;
  }
  try { if (props.getProperty(key) != null) props.deleteProperty(key); } catch (e) {}
  return true;
}

/** Blanks a key's row in the VERA State tab (the row is reused by the next new key). → true when it had one. */
function veraStoreDel_(key) {
  try {
    return veraLocked_(function() {
      var rows = veraStoreRows_(), r = rows[key], sh = veraStoreSheet_(false);
      if (!r || !sh) return false;
      sh.getRange(r.row, 1, 1, 3).setValues([['', '', '']]);
      delete rows[key];
      _veraStoreFree_.push(r.row);
      return true;
    });
  } catch (e) { return false; }
}

// ---- VERA's running notes ---------------------------------------------------------
//
// The "already sent" markers, last-run stamps and small histories VERA writes for
// itself used to be Script Properties: 89 of them, past the editor's 50, and the
// per-item families kept growing. They live in the VERA State tab now, one row each,
// read through veraNoteGet_ (the tab, then the old property, so nothing resends before
// the move). System › Checks › Script Properties › "Move running notes" moves the old
// ones (veraMoveNotes_), each read back before its property goes.
//
// STAYING Script Properties on purpose (VERA_KEEP_PROPS_): the watchdog's own keys,
// which must work when a run was killed or the sheet can't be reached, and two read on
// every poll or fetch. Slack's trail is a bundle (VERA_STATE_SLACK).

var VERA_NOTE_NAMES_ = ['ARIA_FLAGS_SYNCED_AT', 'EMAIL_ADMIN_LAST_SCAN',
  'ARIA_BOOK_NOW_POSTED', 'CU_DEBRIEFED', 'LF_WEEKEND_WISHES', 'LG_DID_IT_ASKS', 'LG_TIME_SNAPSHOTS', 'SS_STYLE_DONE'];
var VERA_NOTE_FAMILIES_ = [/^PERK_NOTIFY_/, /^TDB_SENT_/, /^SCHED_SLACK_/, /^day_plan_\d{4}-\d{2}-\d{2}$/, /^CHAT_HISTORY_/,
  /^TI_CLIMATE_/, /^PRETRIP_48H_/, /^PRETRIP_NB_/, /^POSTTRIP_NUDGE_/, /^POSTTRIP_RECAP_/, /^POSTTRIP_DEBRIEF_/];
var VERA_KEEP_PROPS_ = ['SYSTEM_HEARTBEATS', 'TRIGGER_REGISTRATIONS', 'WATCHDOG_INCIDENTS', 'WATCHDOG_LAST_SLACK',
  'NIGHTLY_STEP', 'NIGHTLY_TAIL_STEP', 'MORNING_STEP', 'LAST_NIGHTLY_START', 'LAST_NIGHTLY_TAIL_START', 'LAST_MORNING_START',
  'LAST_NIGHTLY_RUN', 'LAST_NIGHTLY_TAIL_RUN',   // the nightly halves coordinate through these, written in finally
  'USPS_SCAN_START', 'AVIATIONSTACK_BACKOFF_UNTIL', 'API_HEALTH_STATE'];

/** Pure: is this one of VERA's running notes (it belongs in the VERA State tab)? */
function veraIsNote_(name) {
  var n = String(name || '');
  if (VERA_KEEP_PROPS_.indexOf(n) !== -1) return false;
  return VERA_NOTE_NAMES_.indexOf(n) !== -1 || VERA_NOTE_FAMILIES_.some(function(re) { return re.test(n); });
}

/** A running note (a string), or null: the VERA State tab, else its old property. */
function veraNoteGet_(key) { return veraStoreGet_(key); }

/** Saves a running note to the VERA State tab (its old property goes once it reads back). */
function veraNoteSet_(key, value) { return veraStoreSet_(key, value); }

/** Removes a running note: its row and any old property. */
function veraNoteDel_(key) {
  veraStoreDel_(key);
  try { var p = PropertiesService.getScriptProperties(); if (p.getProperty(key) != null) p.deleteProperty(key); } catch (e) {}
}

/** Script Properties' three calls, for running notes: a drop-in where code holds a `props`. */
function veraNotes_() {
  return {
    getProperty:    function(k) { return veraNoteGet_(k); },
    setProperty:    function(k, v) { veraNoteSet_(k, v); return this; },
    deleteProperty: function(k) { veraNoteDel_(k); return this; },
  };
}

/** Every running note's key matching re (in the tab, or still a property). */
function veraNoteKeys_(re) {
  var seen = {}, out = [];
  var add = function(k) { if (!seen[k] && (!re || re.test(k))) { seen[k] = true; out.push(k); } };
  try { var rows = veraStoreRows_(); Object.keys(rows).forEach(function(k) { if (rows[k].value !== '') add(k); }); } catch (e) {}
  try { Object.keys(PropertiesService.getScriptProperties().getProperties() || {}).forEach(add); } catch (e) {}
  return out;
}

/**
 * The move: every running note still a Script Property goes to the VERA State tab
 * (written, read back, then the property deleted: veraStoreSet_), and Slack's trail
 * into its bundle. Safe to run again. Logs names-free counts, never values.
 * → { moved, kept: [{ name, why }], before, after }
 */
function veraMoveNotes_() {
  return veraLocked_(function() {
    var props = PropertiesService.getScriptProperties(), all = props.getProperties();
    var out = { moved: 0, kept: [], before: Object.keys(all).length, after: 0 };
    Object.keys(all).forEach(function(k) {
      if (!veraIsNote_(k)) return;
      var v = String(all[k] == null ? '' : all[k]);
      if (v.length > VERA_STORE_MAX_) { out.kept.push({ name: k, why: 'too long for one cell' }); return; }
      if (veraStoreSet_(k, v)) out.moved++;
      else out.kept.push({ name: k, why: 'the VERA State tab couldn’t be written' });
    });
    if (VERA_STATE_BUNDLES_.SLACK.some(function(n) { return all[n] != null; })) {
      veraStateSet_('SLACK', {});
      out.moved += VERA_STATE_BUNDLES_.SLACK.filter(function(n) { return all[n] != null && props.getProperty(n) == null; }).length;
    }
    try { out.after = Object.keys(props.getProperties() || {}).length; } catch (e) { out.after = out.before - out.moved; }
    Logger.log('veraMoveNotes_: moved ' + out.moved + ' running note(s) to the VERA State tab; left ' + out.kept.length +
      '; Script Properties ' + out.before + ' → ' + out.after);
    return out;
  });
}

// ---- one writer at a time (#242) ------------------------------------------------
//
// VERA's triggers (every 15 minutes, hourly, nightly) and the dashboard can run at
// the same moment, and a read-modify-write that two of them do together loses one
// of the writes (a counter bumped once instead of twice; two Config rows appended
// for one key). veraLocked_ runs fn holding a lock so they take turns.
//
// It's the USER lock, not the script lock: about fifteen modules already hold the
// script lock around their own work and may call in here, and nesting a second
// script-lock acquire inside one of them risks waiting on itself or releasing the
// outer lock early. Every VERA execution runs as its owner, so the user lock still
// serialises them. A nested veraLocked_ just runs (the depth counter). If the lock
// stays busy past the wait, fn runs anyway and says so: never worse than before.

var _veraLockDepth_ = 0;

function veraLocked_(fn, waitMs) {
  if (_veraLockDepth_ > 0) return fn();
  var lock = null, got = false;
  try { lock = LockService.getUserLock(); got = lock.tryLock(waitMs || 10000); } catch (e) { got = false; }
  if (!got) { try { Logger.log('veraLocked_: the lock stayed busy; going ahead without it'); } catch (e) {} }
  _veraLockDepth_++;
  try { return fn(); }
  finally { _veraLockDepth_--; if (got) { try { lock.releaseLock(); } catch (e) {} } }
}

/**
 * Pure: the next ID for prefix (e.g. 'HAB-20261113-'), from the IDs already in the
 * column: the highest number after the prefix, plus one, zero-padded to width.
 * Counting rows instead (as Habits and Memory did) repeats an ID after a delete,
 * and two writers counting at once mint the same one (#242).
 */
function veraNextSeqId_(prefix, ids, width) {
  var max = 0, p = String(prefix);
  (ids || []).forEach(function(v) {
    var s = String(Array.isArray(v) ? v[0] : v || '').trim();
    if (s.indexOf(p) !== 0) return;
    var n = parseInt(s.slice(p.length), 10);
    if (!isNaN(n) && n > max) max = n;
  });
  var next = String(max + 1);
  while (next.length < (width || 2)) next = '0' + next;
  return p + next;
}

/**
 * Writes one Config row by key: updates it in place, or appends [key, value, note]
 * when there's none. Under veraLocked_, so two writers can't both append the same
 * key. Clears the Config caches. → true when written.
 */
function setConfigRow_(key, value, note) {
  var k = String(key || '').trim();
  if (!k) return false;
  return veraLocked_(function() {
    var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
    if (!sheet) return false;
    var n = Math.max(sheet.getLastRow() - 1, 0), at = 0;
    if (n) {
      var keys = sheet.getRange(2, 1, n, 1).getValues();
      for (var i = 0; i < keys.length; i++) if (String(keys[i][0]).trim() === k) { at = i + 2; break; }
    }
    if (at) sheet.getRange(at, 2).setValue(value);
    else sheet.appendRow(note == null ? [k, value] : [k, value, note]);
    try { _configCache_ = null; } catch (e) {}
    try { if (typeof invalidatePTOConfigRows_ === 'function') invalidatePTOConfigRows_(); } catch (e) {}
    return true;
  });
}

// ---- the one-time move -----------------------------------------------------------

/**
 * Run once by hand from the Apps Script editor, after making a backup copy of the
 * sheet. Moves the settings into the Config tab, the one-time markers and the
 * feature state into their bundles, and the caches into the hidden VERA State tab.
 * Safe to run again.
 *
 * For each setting with a Script Property:
 *   - Config cell blank (or no row): writes it, reads it back, then deletes the property;
 *   - Config already holds the same value: deletes the property;
 *   - Config holds a different value: leaves both and says so (Config wins).
 * Logs names and counts only, never values.
 */
function moveSettingsToConfig() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('moveSettingsToConfig: another run holds the lock; try again in a minute'); return null; }
  try { return veraMoveSettings_(); } finally { lock.releaseLock(); }
}

function veraMoveSettings_() {
  var props = PropertiesService.getScriptProperties();
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) { Logger.log('moveSettingsToConfig: no Config tab, nothing moved'); return null; }
  var out = { moved: [], same: [], kept: [], markers: [], missing: [], placeholders: [] };

  var rowsOf = function() {
    var n = Math.max(sheet.getLastRow() - 1, 0), at = {};
    if (n) sheet.getRange(2, 1, n, 2).getValues().forEach(function(r, i) {
      var k = String(r[0] || '').trim();
      if (k && !(k in at)) at[k] = { row: i + 2, value: String(r[1] == null ? '' : r[1]).trim() };
    });
    return at;
  };

  VERA_SETTINGS_.concat(Object.keys(VERA_SETTING_ROWS_)).forEach(function(k) {
    // A placeholder on either side counts as blank: a real property fills a placeholder
    // cell, and a placeholder property is never copied in.
    var row = veraSettingRow_(k), at = rowsOf(), have = at[row] ? veraReal_(at[row].value) : '';
    var raw = String(props.getProperty(k) || '').trim(), prop = veraReal_(raw);
    if ((at[row] && veraIsPlaceholder_(at[row].value) && !prop) || (raw && !prop)) out.placeholders.push(row);
    if (!prop) { if (!have) out.missing.push(row); return; }
    if (have) {
      if (have === prop || (veraIdFrom_(have) && veraIdFrom_(have) === veraIdFrom_(prop))) { props.deleteProperty(k); out.same.push(k); }
      else out.kept.push(k);
      return;
    }
    if (at[row]) sheet.getRange(at[row].row, 2).setValue(prop);
    else sheet.appendRow([row, prop]);
    try { SpreadsheetApp.flush(); } catch (e) {}
    var back = rowsOf()[row];
    if (back && back.value === prop) { props.deleteProperty(k); out.moved.push(k); }
    else out.kept.push(k);
  });
  try { _configCache_ = null; } catch (e) {}

  VERA_ONCE_MARKERS_.forEach(function(m) {
    var old = props.getProperty(m);
    if (old == null || old === '') return;
    veraOnceSet_(m, old);
    out.markers.push(m);
  });

  // Feature state into its bundles, caches into the VERA State tab (each one read
  // back before its old property goes; see veraStateSet_ and veraStoreSet_).
  out.state = []; out.stores = []; out.storesKept = [];
  Object.keys(VERA_STATE_BUNDLES_).forEach(function(b) {
    var had = VERA_STATE_BUNDLES_[b].filter(function(n) { var v = props.getProperty(n); return v != null && v !== ''; });
    if (!had.length) return;
    veraStateSet_(b, {});
    if (!VERA_STATE_BUNDLES_[b].some(function(n) { return props.getProperty(n) != null; })) out.state.push(b);
  });
  VERA_STORE_KEYS_.forEach(function(k) {
    var old = props.getProperty(k);
    if (old == null || old === '') return;
    if (veraStoreSet_(k, old)) out.stores.push(k); else out.storesKept.push(k);
  });

  try { veraSettingsCopyRefresh_(); } catch (e) {}

  Logger.log('moveSettingsToConfig: moved ' + out.moved.length + (out.moved.length ? ' (' + out.moved.join(', ') + ')' : '') +
    '; already in Config ' + out.same.length + (out.same.length ? ' (' + out.same.join(', ') + ')' : '') +
    '; left as they are ' + out.kept.length + (out.kept.length ? ' (' + out.kept.join(', ') + ': Config holds a different value, or it didn’t read back)' : '') +
    '; markers bundled ' + out.markers.length +
    '; feature state bundled ' + out.state.length + (out.state.length ? ' (' + out.state.join(', ') + ')' : '') +
    '; caches moved to the VERA State tab ' + out.stores.length + (out.stores.length ? ' (' + out.stores.join(', ') + ')' : '') +
    (out.storesKept.length ? '; caches left in Script Properties (the tab couldn’t be written): ' + out.storesKept.join(', ') : '') +
    (out.missing.length ? '; not set anywhere: ' + out.missing.join(', ') : '') +
    (out.placeholders.length ? '; still a placeholder (paste the real value into Config): ' + out.placeholders.join(', ') : ''));
  return out;
}
