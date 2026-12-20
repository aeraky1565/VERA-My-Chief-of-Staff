// ============================================================
// VERA — VehicleMiles.js  (miles over time)
// Every miles reading is kept with its date, so a car's card can say how much it was
// driven in the last 12 months, against a typical year and the year before, and the
// insurance renewal flag can carry the same line.
// ============================================================
//
// Readings come from three places, read together:
//   · the Vehicle Miles tab: one row per reading (Update miles, oil, tires, service, adding a car);
//   · the Vehicle Upkeep Log: a visit with miles counts on its own date;
//   · the car's Current Mileage on its Mileage Updated date (so a car has a reading
//     before this tab existed).
// _vehicleSetFields_ (WebApp.js) writes the tab whenever Current Mileage changes.
//
// The line (vmSummary_):
//   · a year of readings: "Last 12 months: 9,400 mi" — the miles between the newest
//     reading and the reading a year before it (read between readings, straight-line);
//   · two months to a year: "On pace for 9,400 mi a year" — the same, scaled to a year;
//   · less than two months: no line yet.
//   Then "· 22% under a typical year (12,000)" (within 10% reads "about a typical
//   year"), Config vehicle_typical_miles, and, with two years of readings, "· about the
//   same as the year before" (within 10%) or "· 15% more than the year before".
// Nothing is drawn: one line, and the log under History.
// ============================================================

var VM_TAB_ = 'Vehicle Miles';
var VM_HEADERS_ = ['Date', 'Vehicle ID', 'Miles', 'Source', 'Logged At'];
var VM_TYPICAL_DEFAULT_ = 12000;
var VM_MIN_SPAN_DAYS_ = 60;

function vmIso_(v) { return typeof renewalIso_ === 'function' ? renewalIso_(v) : String(v || '').slice(0, 10); }
function vmNum_(v) { var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) && n > 0 ? Math.round(n) : 0; }
function vmDays_(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000); }
function vmAddDays_(iso, n) { var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * 86400000); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }
function vmFmt_(n) { return Math.round(n).toLocaleString('en-US'); }

/** Pure: Config vehicle_typical_miles, a whole number above 0, else 12,000. */
function vmTypical_(cfg) { var n = vmNum_((cfg || {}).vehicle_typical_miles); return n || VM_TYPICAL_DEFAULT_; }

/**
 * Pure: one car's readings, cleaned: dated, above 0, oldest first, one per day (the
 * highest), and never going down (a lower reading after a higher one is a typo and is
 * left out). → [{date, miles, source}]
 */
function vmClean_(readings) {
  var byDay = {};
  (readings || []).forEach(function(r) {
    var d = vmIso_(r && r.date), m = vmNum_(r && r.miles);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !m) return;
    if (!byDay[d] || m > byDay[d].miles) byDay[d] = { date: d, miles: m, source: String((r && r.source) || '') };
  });
  var out = [], top = 0;
  Object.keys(byDay).sort().forEach(function(d) { if (byDay[d].miles >= top) { out.push(byDay[d]); top = byDay[d].miles; } });
  return out;
}

/** Pure: the miles on a day, read straight-line between readings; null outside them. */
function vmAt_(clean, iso) {
  if (!clean.length || iso < clean[0].date || iso > clean[clean.length - 1].date) return null;
  for (var i = 0; i < clean.length; i++) {
    if (clean[i].date === iso) return clean[i].miles;
    if (clean[i].date > iso) {
      var a = clean[i - 1], b = clean[i], span = vmDays_(a.date, b.date);
      return a.miles + (b.miles - a.miles) * vmDays_(a.date, iso) / span;
    }
  }
  return null;
}

/** Pure: "22% under a typical year (12,000)" / "about a typical year (12,000)". */
function vmVsTypical_(miles, typical) {
  var pct = Math.round((miles - typical) / typical * 100);
  return Math.abs(pct) <= 10 ? 'about a typical year (' + vmFmt_(typical) + ')' : Math.abs(pct) + '% ' + (pct < 0 ? 'under' : 'over') + ' a typical year (' + vmFmt_(typical) + ')';
}

/**
 * Pure: the card's line and what's behind it.
 * → { line, miles, kind: 'year'|'pace'|'', prior, typical, from, to, readings }
 */
function vmSummary_(readings, typical) {
  typical = typical || VM_TYPICAL_DEFAULT_;
  var c = vmClean_(readings), out = { line: '', miles: null, kind: '', prior: null, typical: typical, readings: c.length };
  if (c.length < 2) return out;
  var last = c[c.length - 1], first = c[0], span = vmDays_(first.date, last.date);
  if (span < VM_MIN_SPAN_DAYS_) return out;
  var yearAgo = vmAddDays_(last.date, -365), miles;
  if (first.date <= yearAgo) {
    miles = last.miles - vmAt_(c, yearAgo); out.kind = 'year'; out.from = yearAgo;
    var twoAgo = vmAddDays_(last.date, -730);
    if (first.date <= twoAgo) out.prior = Math.round(vmAt_(c, yearAgo) - vmAt_(c, twoAgo));
  } else {
    miles = (last.miles - first.miles) / span * 365; out.kind = 'pace'; out.from = first.date;
  }
  out.miles = Math.round(miles); out.to = last.date;
  var parts = [(out.kind === 'year' ? 'Last 12 months: ' + vmFmt_(out.miles) + ' mi' : 'On pace for ' + vmFmt_(out.miles) + ' mi a year'), vmVsTypical_(out.miles, typical)];
  if (out.prior) {
    var d = Math.round((out.miles - out.prior) / out.prior * 100);
    parts.push(Math.abs(d) <= 10 ? 'about the same as the year before' : Math.abs(d) + '% ' + (d > 0 ? 'more' : 'less') + ' than the year before');
  }
  out.line = parts.join(' · ');
  return out;
}

// ---- the reads and writes ----------------------------------------------------------

function vmSheet_() { return tiSchema_(ensureSheet(getSpreadsheet(), VM_TAB_, VM_HEADERS_), VM_HEADERS_); }

/** Every logged reading, by car id: {id: [{date, miles, source}]}. Never throws. */
function vmReadings_() {
  var out = {};
  var add = function(id, date, miles, source) { id = String(id || '').trim(); if (!id) return; (out[id] = out[id] || []).push({ date: vmIso_(date), miles: vmNum_(miles), source: source }); };
  try {
    var sh = getSpreadsheet().getSheetByName(VM_TAB_);
    if (sh && sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, VM_HEADERS_.length).getValues().forEach(function(r) { add(r[1], r[0], r[2], String(r[3] || '')); });
  } catch (e) { Logger.log('vmReadings_ tab: ' + e.message); }
  try { if (typeof vuLog_ === 'function') vuLog_().forEach(function(x) { if (x.miles) add(x.vehicle, x.date, x.miles, 'upkeep: ' + x.job); }); } catch (e2) { Logger.log('vmReadings_ upkeep: ' + e2.message); }
  return out;
}

/**
 * Keeps one reading. The same miles already kept for that car, or a reading lower than
 * one kept on an earlier day, is skipped. → true when a row was added. Never throws.
 */
function vmLog_(id, miles, date, source) {
  try {
    id = String(id || '').trim(); miles = vmNum_(miles); date = vmIso_(date);
    if (!id || !miles || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    var sh = vmSheet_();
    if (sh.getLastRow() >= 2) {
      var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
      for (var i = 0; i < rows.length; i++) if (String(rows[i][1]).trim() === id && vmNum_(rows[i][2]) === miles) return false;
    }
    sh.appendRow([date, id, miles, String(source || 'update'), Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm")]);
    return true;
  } catch (e) { Logger.log('vmLog_: ' + e.message); return false; }
}

/** For one car on the card: its line and its newest readings (12 at most). */
function vmForVehicle_(v, all, typical) {
  var id = String(v['ID'] || '').trim(), list = (all[id] || []).slice();
  if (vmNum_(v['Current Mileage']) && vmIso_(v['Mileage Updated'])) list.push({ date: vmIso_(v['Mileage Updated']), miles: vmNum_(v['Current Mileage']), source: 'card' });
  var s = vmSummary_(list, typical), c = vmClean_(list);
  return { line: s.line, summary: s, log: c.slice(-12).reverse() };
}
