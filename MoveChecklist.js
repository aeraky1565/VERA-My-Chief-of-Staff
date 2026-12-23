// ============================================================
// VERA — MoveChecklist.js (#291)
// When the main residence in Household › Homes changes (a new home becomes the main one, or its
// address changes), one Medium flag lists where the address needs updating, each line ticked on the
// card: each person's driver's license / Real ID (Virginia wants the DMV told within 30 days), each
// car's registration, voter registration and USPS mail forwarding. The flag clears once every line
// is ticked. State: VERA State MOVE_CHECKLIST = { lastMain: {id, address}, open: {...} | null }.
// ============================================================

var MVC_KEY_ = 'MOVE_CHECKLIST';
var MVC_PREFIX_ = 'MOVE|';
var MVC_RECENT_DAYS_ = 30;   // the first look: a main home that started this recently still gets its checklist

function mvcText_(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
function mvcDays_(from, to) {
  var p = function(s) { var x = String(s).split('-').map(Number); return Date.UTC(x[0], x[1] - 1, x[2]); };
  return Math.round((p(to) - p(from)) / 86400000);
}
function mvcAdd_(iso, n) { var x = iso.split('-').map(Number), d = new Date(Date.UTC(x[0], x[1] - 1, x[2] + n)); return d.toISOString().slice(0, 10); }

/** Pure: the lines to tick. people: names with a license (or the two of you); cars: [{id, name}]. */
function mvcLines_(people, cars) {
  var out = [];
  (people && people.length ? people : ['Ahmed', 'Victoria']).forEach(function(p) {
    out.push({ id: 'license_' + p.toLowerCase().replace(/[^a-z0-9]+/g, '_'), label: 'Driver’s license / Real ID · ' + p });
  });
  (cars || []).forEach(function(c) { out.push({ id: 'car_' + c.id, label: 'Car registration · ' + c.name }); });
  if (!(cars || []).length) out.push({ id: 'cars', label: 'Car registration (each car)' });
  out.push({ id: 'voter', label: 'Voter registration' }, { id: 'usps', label: 'USPS mail forwarding' });
  return out;
}

/**
 * Pure: has the main residence changed? state: {lastMain, open}; main: {id, name, address, since}.
 * → { state, opened: bool }. The first look only remembers the home, unless it started recently.
 */
function mvcStep_(state, main, today, lines) {
  var s = JSON.parse(JSON.stringify(state || {})), opened = false;
  if (!main) return { state: s, opened: false };
  var was = s.lastMain, moved = was ? (was.id !== main.id || mvcText_(was.address).toLowerCase() !== mvcText_(main.address).toLowerCase())
    : !!(main.since && main.since <= today && mvcDays_(main.since, today) <= MVC_RECENT_DAYS_);
  if (moved && (!main.since || main.since <= today)) {
    var since = main.since && main.since <= today ? main.since : today;
    s.open = { key: MVC_PREFIX_ + main.id + '|' + since, home: main.id, homeName: main.nickname || main.name || 'the new home', since: since, lines: lines, done: {} };
    opened = true;
  }
  if (!main.since || main.since <= today) s.lastMain = { id: main.id, address: main.address };
  return { state: s, opened: opened };
}

/** Pure: the flag wanted → {key: {flag, reason, urgency, due}} (empty once every line is ticked). */
function mvcFlags_(open, today) {
  if (!open) return {};
  var left = (open.lines || []).filter(function(l) { return !(open.done || {})[l.id]; });
  if (!left.length) return {};
  var age = mvcDays_(open.since, today), out = {};
  out[open.key] = { flag: '🏠 New address: update it in these places',
    reason: 'You moved to ' + open.homeName + ' on ' + open.since + '. Virginia wants the DMV told within 30 days. Left: ' + left.map(function(l) { return l.label; }).join(' · ') + '.',
    urgency: age >= 21 ? 'High' : 'Medium', due: mvcAdd_(open.since, 30) };
  return out;
}

// ---- reading and writing --------------------------------------------------------------------

function mvcState_() { try { var x = JSON.parse(veraStoreGet_(MVC_KEY_) || '{}'); return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } }
function mvcSave_(s) { veraStoreSet_(MVC_KEY_, JSON.stringify(s)); }
function mvcToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

/** The people with a driver's license or Real ID in Traveler profiles. Never throws. */
function mvcPeople_() {
  try {
    var seen = {}, out = [];
    (tpItems_() || []).forEach(function(i) { if ((i.kind === 'drivers_license' || i.kind === 'real_id') && i.person && !seen[i.person]) { seen[i.person] = 1; out.push(i.person); } });
    return out;
  } catch (e) { return []; }
}
/** The cars in Vehicles: [{id, name}]. Never throws. */
function mvcCars_() {
  try {
    return ((webGetVehicles_() || {}).vehicles || []).filter(function(v) { return v && v.ID && !/^(sold|gone|inactive)$/i.test(mvcText_(v.Status)); })
      .map(function(v) { return { id: mvcText_(v.ID), name: mvcText_(v.Nickname) || [v.Year, v.Make, v.Model].map(mvcText_).filter(Boolean).join(' ') || mvcText_(v.ID) }; });
  } catch (e) { return []; }
}

function mvcSyncFlag_(open, today) {
  try {
    var sheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
    if (sheet) upsertKeyedFlags_(sheet, MVC_PREFIX_, 'Household', mvcFlags_(open, today), today);
  } catch (e) { Logger.log('mvcSyncFlag_: ' + e.message); }
}

/** Nightly: notice a move and keep the flag in step. */
function mvcNightly_() {
  var today = mvcToday_(), main = typeof hmMain_ === 'function' ? hmMain_(hmHomes_()) : null;
  var s = mvcState_(), step = mvcStep_(s, main, today, main ? mvcLines_(mvcPeople_(), mvcCars_()) : []);
  if (JSON.stringify(step.state) !== JSON.stringify(s)) mvcSave_(step.state);
  mvcSyncFlag_(step.state.open, today);
  return { opened: step.opened, open: !!step.state.open };
}

/** For the Flags screen: the lines with their ticks, or null. */
function mvcFlagInfo_(key) {
  var o = mvcState_().open;
  if (!o || o.key !== key) return null;
  return { home: o.homeName, since: o.since, lines: (o.lines || []).map(function(l) { return { id: l.id, label: l.label, done: !!(o.done || {})[l.id] }; }) };
}

/** GET move_check {id: flag key, line, on} → tick or untick one line; every line ticked clears the flag. */
function webMoveCheck_(p) {
  var key = mvcText_(p && p.id), line = mvcText_(p && p.line), on = !(p && (p.on === '' || p.on === 'false' || p.on === false));
  var s = mvcState_(), o = s.open, today = mvcToday_();
  if (!o || o.key !== key) return { ok: false, error: 'That checklist is already closed.' };
  var hit = (o.lines || []).filter(function(l) { return l.id === line; })[0];
  if (!hit) return { ok: false, error: 'That line isn’t on the checklist.' };
  o.done = o.done || {};
  if (on) o.done[line] = today; else delete o.done[line];
  var left = o.lines.filter(function(l) { return !o.done[l.id]; }).length;
  mvcSave_(s);
  mvcSyncFlag_(o, today);
  return { ok: true, left: left, message: on ? (left ? '✓ ' + hit.label + ' · ' + left + ' left' : '✓ All updated · the flag is cleared') : 'Unticked: ' + hit.label };
}
