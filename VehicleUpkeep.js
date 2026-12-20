// ============================================================
// VERA — VehicleUpkeep.js (#290): an upkeep list per car, like Homes › Upkeep.
// ============================================================
// Each job (oil change, car wash, tire rotation, service, anything) repeats every N months and/or every
// N miles; whichever comes first makes it due. Its note ("Full detail $75 at Sparkle") goes into the
// job's Task. Logging a visit records the date, miles, cost and where; an oil change, service or tire
// change also updates the car's own fields, so "Coming up" on the card stays in step.
//   - One open Task per job: "🚗 Car wash · Civic", due on its next date (a miles-only job gets one
//     when it's within 500 mi). Ticking the Task logs the job done today at the car's current miles
//     and makes the next one (webCompleteTask_ → vuSyncTasks_). Nightly, vuSyncTasks_ keeps them right.
//   - Every save says what happened, and a logged visit can be undone (#293).
// Tabs: "Vehicle Upkeep" (jobs) and "Vehicle Log" (visits).
// Routes (POST): vehicle_upkeep_save, vehicle_upkeep_delete, vehicle_upkeep_log, vehicle_upkeep_undo.
// get_vehicles carries each car's upkeep and last visits (v.upkeep, v.visits).
// ============================================================

var VU_TAB_ = 'Vehicle Upkeep';
var VU_HEADERS_ = ['ID', 'Vehicle ID', 'Job', 'Kind', 'Every Months', 'Every Miles', 'Last Done', 'Last Miles', 'Note', 'Active', 'Added'];
var VL_TAB_ = 'Vehicle Log';
var VL_HEADERS_ = ['ID', 'Vehicle ID', 'Job ID', 'Job', 'Date', 'Miles', 'Cost', 'Where', 'Note', 'Prev Done', 'Prev Miles', 'Logged', 'Prev Car'];   // Prev Car: the car's fields a visit overwrote (JSON), for Undo
var VU_TAG_ = 'VERA car upkeep:';
var VU_KINDS_ = { oil: 'Oil change', service: 'Service', wash: 'Car wash', tires: 'Tires', other: '' };
var VU_SOON_DAYS_ = 14, VU_SOON_MILES_ = 500;

// ---- pure --------------------------------------------------------------------------------------

/** Pure: a kind key ('other' when unknown). */
function vuKind_(v) { var s = String(v == null ? '' : v).trim().toLowerCase(); return Object.prototype.hasOwnProperty.call(VU_KINDS_, s) ? s : 'other'; }
/** Pure: a whole positive number, or 0. */
function vuNum_(v) { var n = Math.round(parseFloat(String(v == null ? '' : v).replace(/[, ]/g, ''))); return isNaN(n) || n < 0 ? 0 : n; }
/** Pure: yyyy-MM-dd + n months, kept to the month's end. */
function vuAddMonths_(iso, n) {
  var p = String(iso).split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1 + n, 1)), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(p[2], last));
  return d.toISOString().slice(0, 10);
}
function vuDays_(a, b) { var p = function(x) { var q = String(x).split('-'); return Date.UTC(+q[0], +q[1] - 1, +q[2]); }; return Math.round((p(b) - p(a)) / 86400000); }
/** Pure: "1,234 mi". */
function vuMi_(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' mi'; }
/** Pure: how often, in words: "Monthly", "Every 6 months or 5,000 mi", "Every 7,500 mi". */
function vuEvery_(j) {
  var m = j.months, mi = j.miles, a = m ? (m === 1 ? 'Monthly' : m === 12 ? 'Yearly' : 'Every ' + m + ' months') : '';
  if (m && mi) return a + ' or ' + vuMi_(mi);
  if (mi) return 'Every ' + vuMi_(mi);
  return a || 'When you log it';
}
/**
 * Pure: a job's next due and state. curMiles: the car's miles now (0 = unknown).
 * → {nextDate, nextMiles, status: 'due'|'soon'|'ok'|'new', chip}
 */
function vuState_(j, curMiles, today) {
  var nextDate = j.months && j.lastDone ? vuAddMonths_(j.lastDone, j.months) : (j.months && !j.lastDone ? today : '');
  var nextMiles = j.miles && j.lastMiles ? j.lastMiles + j.miles : 0;
  var days = nextDate ? vuDays_(today, nextDate) : null, left = nextMiles && curMiles ? nextMiles - curMiles : null;
  var status = 'ok';
  if ((days != null && days <= 0) || (left != null && left <= 0)) status = 'due';
  else if ((days != null && days <= VU_SOON_DAYS_) || (left != null && left <= VU_SOON_MILES_)) status = 'soon';
  if (!j.lastDone && !j.lastMiles) status = j.months ? 'due' : 'new';
  var parts = [];
  if (nextDate) parts.push(days <= 0 ? 'Due now' : days === 1 ? 'Due tomorrow' : days < 7 ? 'Due in ' + days + ' days' : nextDate);
  if (nextMiles) parts.push((left != null && left <= 0 ? 'past ' : 'at ') + vuMi_(nextMiles));
  return { nextDate: nextDate, nextMiles: nextMiles, status: status, chip: status === 'new' ? 'Log the last one' : parts.join(' · ') || '—' };
}
/** Pure: should a job have an open Task now, and due when? → '' (no) or yyyy-MM-dd. */
function vuTaskDue_(j, st, curMiles, today) {
  if (st.nextDate) return st.nextDate;
  if (st.nextMiles && curMiles && st.nextMiles - curMiles <= VU_SOON_MILES_) return today;
  return '';
}
/** Pure: the car's name. */
function vuCarName_(v) { return String(v.Nickname || '').trim() || [v.Year, v.Make, v.Model].filter(Boolean).join(' ') || 'the car'; }
/** Pure: the Task text for a job. */
function vuTaskText_(j, carName) { return '🚗 ' + j.job + ' · ' + carName; }

// ---- sheets ------------------------------------------------------------------------------------

function vuToday_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function vuIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim(); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}
function vuJobsSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), VU_TAB_, VU_HEADERS_), VU_HEADERS_); }
function vuLogSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), VL_TAB_, VL_HEADERS_), VL_HEADERS_); }
function vuJobs_() {
  var sh = getSpreadsheet().getSheetByName(VU_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, VU_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, id: String(r[0] || '').trim(), vehicle: String(r[1] || '').trim(), job: String(r[2] || '').trim(), kind: vuKind_(r[3]), months: vuNum_(r[4]), miles: vuNum_(r[5]),
      lastDone: vuIso_(r[6]), lastMiles: vuNum_(r[7]), note: String(r[8] || ''), active: String(r[9]).trim().toLowerCase() !== 'no' };
  }).filter(function(j) { return j.id && j.vehicle && j.job; });
}
function vuLog_() {
  var sh = getSpreadsheet().getSheetByName(VL_TAB_);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, VL_HEADERS_.length).getValues().map(function(r, i) {
    return { row: i + 2, id: String(r[0] || '').trim(), vehicle: String(r[1] || '').trim(), jobId: String(r[2] || '').trim(), job: String(r[3] || ''), date: vuIso_(r[4]),
      miles: vuNum_(r[5]), cost: parseFloat(r[6]) || 0, where: String(r[7] || ''), note: String(r[8] || ''), prevDone: vuIso_(r[9]), prevMiles: vuNum_(r[10]), prevCar: String(r[12] || '') };
  }).filter(function(x) { return x.id; });
}
/** The cars, by id: {id: {name, miles, row}}. */
function vuCars_() {
  var sh = getSpreadsheet().getSheetByName(TABS.VEHICLES), out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  var w = Math.min(VEHICLE_HEADERS.length, sh.getLastColumn ? sh.getLastColumn() : VEHICLE_HEADERS.length);
  sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().forEach(function(r) {
    var v = {}; VEHICLE_HEADERS.forEach(function(h, i) { v[h] = r[i]; });
    var id = String(v.ID || '').trim(); if (id) out[id] = { id: id, name: vuCarName_(v), miles: vuNum_(v['Current Mileage']) };
  });
  return out;
}

/** The car's current values for some columns, by header. → {header: value} */
function vuCarFields_(sheet, id, headers) {
  var out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  var w = Math.min(VEHICLE_HEADERS.length, sheet.getLastColumn ? sheet.getLastColumn() : VEHICLE_HEADERS.length);
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, w).getValues();
  for (var i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === id) {
    headers.forEach(function(h) { var k = VEHICLE_HEADERS.indexOf(h), v = k === -1 ? '' : rows[i][k]; out[h] = v instanceof Date ? vuIso_(v) : (v == null ? '' : v); });
    break;
  }
  return out;
}

/** For get_vehicles: one car's jobs (with their state) and last 5 visits. */
function vuForVehicle_(vehicleId, curMiles, today) {
  var jobs = vuJobs_().filter(function(j) { return j.vehicle === vehicleId && j.active; }).map(function(j) {
    var st = vuState_(j, curMiles, today);
    return { id: j.id, job: j.job, kind: j.kind, months: j.months, miles: j.miles, lastDone: j.lastDone, lastMiles: j.lastMiles, note: j.note, every: vuEvery_(j),
      nextDate: st.nextDate, nextMiles: st.nextMiles, status: st.status, chip: st.chip };
  });
  var rank = { due: 0, soon: 1, new: 2, ok: 3 };
  jobs.sort(function(a, b) { return rank[a.status] - rank[b.status] || String(a.nextDate || '9').localeCompare(String(b.nextDate || '9')); });
  var visits = vuLog_().filter(function(x) { return x.vehicle === vehicleId; }).sort(function(a, b) { return b.date.localeCompare(a.date); }).slice(0, 5)
    .map(function(x) { return { id: x.id, job: x.job, date: x.date, miles: x.miles, cost: x.cost, where: x.where, note: x.note }; });
  return { upkeep: jobs, visits: visits };
}

// ---- Tasks -------------------------------------------------------------------------------------

/** Keeps one open Task per active job; a ticked one logs its job first. → {made, logged, ended} */
function vuSyncTasks_() {
  var tasks = getSpreadsheet().getSheetByName(TABS.TASKS), out = { made: 0, logged: 0, ended: 0 };
  if (!tasks) return out;
  var jobs = vuJobs_(), cars = vuCars_(), today = vuToday_(), byId = {};
  jobs.forEach(function(j) { byId[j.id] = j; });
  var last = tasks.getLastRow(), rows = last >= 2 ? tasks.getRange(2, 1, last - 1, TASK_HEADERS.length).getValues() : [];
  // 1. A ticked Task logs its job (its Completed day, at the car's miles now).
  rows.forEach(function(r) {
    var m = String(r[6] || '').match(/VERA car upkeep:(\S+)/);
    if (!m || String(r[4]).trim() !== 'Done' || !byId[m[1]]) return;
    var j = byId[m[1]], when = vuIso_(r[8]) || today;
    if (when > today) when = today;
    if (when > (j.lastDone || '')) { vuMarkDone_(j, when, (cars[j.vehicle] || {}).miles || 0, null); out.logged++; }
  });
  jobs = vuJobs_(); byId = {}; jobs.forEach(function(j) { byId[j.id] = j; });
  // 2. Open Tasks: one per active job, dated as the job says; strays go.
  var have = {};
  for (var i = rows.length - 1; i >= 0; i--) {
    var mm = String(rows[i][6] || '').match(/VERA car upkeep:(\S+)/);
    if (!mm || String(rows[i][4]).trim() !== 'Open') continue;
    var j2 = byId[mm[1]], car = j2 && cars[j2.vehicle];
    var due = j2 && j2.active && car ? vuTaskDue_(j2, vuState_(j2, car.miles, today), car.miles, today) : '';
    if (!due || have[mm[1]]) { tasks.deleteRow(i + 2); out.ended++; continue; }
    have[mm[1]] = true;
    var text = vuTaskText_(j2, car.name), cur = vuIso_(rows[i][3]);
    if (cur !== due) tasks.getRange(i + 2, 4).setValue(due);
    if (String(rows[i][1]) !== text) tasks.getRange(i + 2, 2).setValue(text);
  }
  jobs.forEach(function(j) {
    var car = cars[j.vehicle];
    if (!j.active || !car || have[j.id]) return;
    var due = vuTaskDue_(j, vuState_(j, car.miles, today), car.miles, today);
    if (!due) return;
    veraLocked_(function() {
      var id = taskNextId_(tasks, today.replace(/-/g, ''));
      tasks.getRange(tasks.getLastRow() + 1, 1, 1, TASK_HEADERS.length).setValues([[id, vuTaskText_(j, car.name), today, due, 'Open', '',
        (j.note ? j.note + ' · ' : '') + VU_TAG_ + j.id + ' (from Vehicles › Upkeep; ticking it logs the job)', '', '']]);
    });
    out.made++;
  });
  return out;
}

/** Sets a job's last done/miles and logs the visit. → the log row's id */
function vuMarkDone_(j, date, miles, extra) {
  extra = extra || {};
  var sh = vuJobsSheet_(), col = function(h) { return VU_HEADERS_.indexOf(h) + 1; };
  sh.getRange(j.row, col('Last Done')).setValue(date);
  if (miles) sh.getRange(j.row, col('Last Miles')).setValue(miles);
  var log = vuLogSheet_(), id = veraNewId_('VL');
  log.appendRow([id, j.vehicle, j.id, j.job, date, miles || '', extra.cost || '', extra.where || '', extra.note || '', j.lastDone || '', j.lastMiles || '', vuToday_()]);
  return id;
}

// ---- routes ------------------------------------------------------------------------------------

/** POST vehicle_upkeep_save {vehicleId, id?, job, kind, months, miles, note, lastDone?, lastMiles?} */
function webVehicleUpkeepSave_(b) {
  b = b || {};
  var cars = vuCars_(), car = cars[String(b.vehicleId || '').trim()];
  if (!car) return { ok: false, error: 'That car is gone.' };
  var kind = vuKind_(b.kind), job = String(b.job || VU_KINDS_[kind] || '').trim().slice(0, 80);
  if (!job) return { ok: false, error: 'Name the job.' };
  if (/^[=+@]/.test(job)) return { ok: false, error: 'A job can’t start with =, + or @.' };
  var months = vuNum_(b.months), miles = vuNum_(b.miles);
  if (!months && !miles) return { ok: false, error: 'Say how often: every N months, every N miles, or both.' };
  var lastDone = vuIso_(b.lastDone), lastMiles = vuNum_(b.lastMiles), today = vuToday_();
  if (lastDone > today) return { ok: false, error: 'Last done can’t be in the future.' };
  var sh = vuJobsSheet_(), id = String(b.id || '').trim();
  if (id) {
    var j = vuJobs_().filter(function(x) { return x.id === id; })[0];
    if (!j) return { ok: false, error: 'That job is gone.' };
    sh.getRange(j.row, 3, 1, 4).setValues([[job, kind, months || '', miles || '']]);
    sh.getRange(j.row, 9).setValue(String(b.note || '').trim().slice(0, 300));
    if ('lastDone' in b) sh.getRange(j.row, 7).setValue(lastDone);
    if ('lastMiles' in b) sh.getRange(j.row, 8).setValue(lastMiles || '');
  } else {
    id = veraNewId_('VU');
    sh.appendRow([id, car.id, job, kind, months || '', miles || '', lastDone, lastMiles || '', String(b.note || '').trim().slice(0, 300), 'Yes', today]);
  }
  var s = vuSyncTasks_();
  return { ok: true, id: id, message: 'Saved “' + job + '” on the ' + car.name + ' · ' + vuEvery_({ months: months, miles: miles }).toLowerCase() + (s.made ? '. Its Task is in your list.' : '.') };
}

/** POST vehicle_upkeep_delete {id} — the job stops (its log stays); its open Task goes. */
function webVehicleUpkeepDelete_(b) {
  var id = String((b || {}).id || '').trim(), j = vuJobs_().filter(function(x) { return x.id === id; })[0];
  if (!j) return { ok: false, error: 'That job is gone.' };
  vuJobsSheet_().getRange(j.row, VU_HEADERS_.indexOf('Active') + 1).setValue('No');
  vuSyncTasks_();
  return { ok: true, message: 'Stopped “' + j.job + '”. Its open Task is gone; past visits stay in the log.' };
}

/**
 * POST vehicle_upkeep_log {vehicleId, jobId?, kind, job, date, miles, cost, where, note, repeat, months, everyMiles}
 * Logs a visit. With jobId, that job is done. Without, "repeat" makes it a job from here on.
 * An oil change, service or tire change also updates the car's own fields. → {ok, logId, message}
 */
function webVehicleUpkeepLog_(b) {
  b = b || {};
  var cars = vuCars_(), car = cars[String(b.vehicleId || '').trim()];
  if (!car) return { ok: false, error: 'That car is gone.' };
  var today = vuToday_(), date = vuIso_(b.date) || today, miles = vuNum_(b.miles), cost = parseFloat(String(b.cost || '').replace(/[$,]/g, '')) || 0;
  if (date > today) return { ok: false, error: 'A visit can’t be in the future.' };
  var j = b.jobId ? vuJobs_().filter(function(x) { return x.id === String(b.jobId); })[0] : null;
  if (b.jobId && !j) return { ok: false, error: 'That job is gone.' };
  var kind = j ? j.kind : vuKind_(b.kind), name = j ? j.job : String(b.job || VU_KINDS_[kind] || '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'Say what was done.' };
  var made = false;
  if (!j && (b.repeat === true || String(b.repeat) === 'true')) {
    var saved = webVehicleUpkeepSave_({ vehicleId: car.id, job: name, kind: kind, months: b.months, miles: b.everyMiles, note: b.note });
    if (!saved.ok) return saved;
    j = vuJobs_().filter(function(x) { return x.id === saved.id; })[0];
    made = true;
  }
  var extra = { cost: cost, where: String(b.where || '').trim().slice(0, 80), note: String(b.note || '').trim().slice(0, 300) }, logId;
  if (j) logId = vuMarkDone_(j, date, miles, extra);
  else {
    logId = veraNewId_('VL');
    vuLogSheet_().appendRow([logId, car.id, '', name, date, miles || '', cost || '', extra.where, extra.note, '', '', today]);
  }
  // The car's own fields, so Coming up on its card stays in step (the same columns the Done… buttons write).
  var fields = {};
  if (kind === 'oil') { fields['Last Oil Change Date'] = date; if (miles) fields['Last Oil Change Mileage'] = miles; }
  if (kind === 'tires') { fields['Tires Last Replaced Date'] = date; if (miles) fields['Tires Last Replaced Mileage'] = miles; }
  if (kind === 'service') fields['Last Service'] = date;
  if (miles && miles > car.miles) { fields['Current Mileage'] = miles; fields['Mileage Updated'] = today; fields._milesOn = date; }   // _milesOn: the miles log keeps the visit's own date
  if (Object.keys(fields).length && typeof _vehicleSetFields_ === 'function') {
    try {
      var vs = getSpreadsheet().getSheetByName(TABS.VEHICLES), prev = vuCarFields_(vs, car.id, Object.keys(fields));
      _vehicleSetFields_(vs, car.id, fields);
      var lg = vuLog_().filter(function(x) { return x.id === logId; })[0];
      if (lg) vuLogSheet_().getRange(lg.row, VL_HEADERS_.indexOf('Prev Car') + 1).setValue(JSON.stringify(prev));
    } catch (e) { Logger.log('vehicle_upkeep_log fields: ' + e.message); }
  }
  // The job's done Task closes and the next one is made.
  var s = vuSyncTasks_();   // a logged job's open Task moves on to its next date
  var next = '';
  if (j) { var jj = vuJobs_().filter(function(x) { return x.id === j.id; })[0], st = vuState_(jj, Math.max(miles, car.miles), today); next = [st.nextDate, st.nextMiles ? vuMi_(st.nextMiles) : ''].filter(Boolean).join(' or '); }
  var msg = 'Logged ' + name.toLowerCase() + ' on the ' + car.name + (cost ? ' · $' + cost.toFixed(2).replace(/\.00$/, '') : '') + (next ? ' · next due ' + next : '') + (made ? ' · it now repeats' : '') + (s.made ? ' · Task made' : '') + '.';
  return { ok: true, logId: logId, message: msg };
}

/** POST vehicle_upkeep_undo {logId} — takes a logged visit back (the job's last done/miles go back too). */
function webVehicleUpkeepUndo_(b) {
  var id = String((b || {}).logId || '').trim(), x = vuLog_().filter(function(l) { return l.id === id; })[0];
  if (!x) return { ok: false, error: 'That visit is already gone.' };
  if (x.jobId) {
    var j = vuJobs_().filter(function(q) { return q.id === x.jobId; })[0];
    if (j) { var sh = vuJobsSheet_(); sh.getRange(j.row, 7).setValue(x.prevDone || ''); sh.getRange(j.row, 8).setValue(x.prevMiles || ''); }
  }
  // The car's fields this visit changed go back to what they were (its miles too: Undo means it didn't happen).
  if (x.prevCar && typeof _vehicleSetFields_ === 'function') { try { _vehicleSetFields_(getSpreadsheet().getSheetByName(TABS.VEHICLES), x.vehicle, JSON.parse(x.prevCar)); } catch (e) { Logger.log('vehicle_upkeep_undo fields: ' + e.message); } }
  vuLogSheet_().deleteRow(x.row);
  vuSyncTasks_();
  return { ok: true, message: 'Taken back: ' + x.job + ' on ' + x.date + '.' };
}
