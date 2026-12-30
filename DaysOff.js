// ============================================================
// VERA — DaysOff.js
// Days off together (Dec 30): Ahmed's and Victoria's stretches off in the next 6 months, on one
// list, so you can plan time off together. Booked PTO from each work calendar, plus the breaks
// accepted in the PTO plan that aren't booked yet ("planned"). Dates only: no notes, no balances.
// Read by lite Home, lite Time off and the Plan card on the full PTO page.
// ============================================================

var DO_MONTHS_DAYS_ = 183;

/** Pure: Saturday or Sunday. */
function doWeekend_(iso) { var w = new Date(iso + 'T12:00:00Z').getUTCDay(); return w === 0 || w === 6; }

/** Pure: every date from a to b. */
function doRange_(a, b) { var out = []; for (var d = a, g = 0; d <= b && g < 400; d = ptsAdd_(d, 1), g++) out.push(d); return out; }

/**
 * Pure: one person's stretches off. booked: [[start, end]] (work calendar); planned: [{start, end, days:[iso]}]
 * (accepted plan breaks); holidays: {iso: name}. A stretch is the PTO days, joined across weekends and
 * holidays, then widened over the weekend and holidays either side. → [{start, end, pto, status}]
 */
function doStretches_(booked, planned, holidays) {
  holidays = holidays || {};
  var day = {};   // iso → 'b' booked | 'p' planned
  (booked || []).forEach(function(r) { doRange_(r[0], r[1] || r[0]).forEach(function(d) { if (!doWeekend_(d) && !holidays[d]) day[d] = 'b'; }); });
  (planned || []).forEach(function(s) { (s.days || []).forEach(function(d) { if (!day[d] && !doWeekend_(d) && !holidays[d]) day[d] = 'p'; }); });
  var free = function(d) { return doWeekend_(d) || !!holidays[d]; };
  var out = [], ds = Object.keys(day).sort(), cur = null;
  ds.forEach(function(d) {
    if (cur) { var gap = ptsAdd_(cur.last, 1), ok = true; while (gap < d) { if (!free(gap)) { ok = false; break; } gap = ptsAdd_(gap, 1); }
      if (ok) { cur.last = d; cur.pto++; if (day[d] === 'p') cur.planned = true; return; } }
    cur = { first: d, last: d, pto: 1, planned: day[d] === 'p' }; out.push(cur);
  });
  return out.map(function(s) {
    var a = s.first, b = s.last;
    while (free(ptsAdd_(a, -1))) a = ptsAdd_(a, -1);
    while (free(ptsAdd_(b, 1))) b = ptsAdd_(b, 1);
    return { start: a, end: b, pto: s.pto, status: s.planned ? 'planned' : 'booked' };
  });
}

/** Pure: the days in [a, b] that a person is off (weekends, their holidays, their stretches). */
function doOffSet_(stretches, holidays, a, b) {
  var set = {};
  doRange_(a, b).forEach(function(d) { if (doWeekend_(d) || (holidays || {})[d]) set[d] = 1; });
  (stretches || []).forEach(function(s) { doRange_(s.start, s.end).forEach(function(d) { if (d >= a && d <= b) set[d] = 1; }); });
  return set;
}

function doShort_(iso) { var d = new Date(iso + 'T12:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate(); }
function doSpan_(a, b) { return a === b ? doShort_(a) : doShort_(a) + ' – ' + doShort_(b); }

/**
 * Pure: both people's stretches as one list from `from` to `to`. people: [{id, name, booked, planned, holidays}].
 * Overlapping stretches of the two of you become one "Both of you" line. Each line says whether the other one
 * is off too, and when one of you is off alone and the other would need 1–5 workdays to match, a 💡 hint
 * names them (and a holiday of theirs that's already off).
 * → [{start, end, label, who:'ahmed'|'victoria'|'both', status:'booked'|'planned', pto, note, hint}]
 */
function doTogether_(people, from, to) {
  var P = (people || []).slice(0, 2), S = P.map(function(p) { return doStretches_(p.booked, p.planned, p.holidays).filter(function(s) { return s.end >= from && s.start <= to; }); });
  var items = [];
  S.forEach(function(list, i) { list.forEach(function(s) { items.push({ i: i, s: s }); }); });
  items.sort(function(x, y) { return x.s.start < y.s.start ? -1 : x.s.start > y.s.start ? 1 : x.i - y.i; });
  var used = {}, out = [];
  items.forEach(function(it, k) {
    if (used[k]) return; used[k] = 1;
    var grp = [it];
    items.forEach(function(o, j) { if (!used[j] && o.i !== it.i && o.s.start <= it.s.end && o.s.end >= it.s.start) { used[j] = 1; grp.push(o); } });
    var start = grp.map(function(g) { return g.s.start; }).sort()[0], end = grp.map(function(g) { return g.s.end; }).sort().slice(-1)[0];
    var planned = grp.some(function(g) { return g.s.status === 'planned'; }), pto = 0; grp.forEach(function(g) { pto += g.s.pto; });
    var total = ptsDays_(start, end) + 1, row = { start: start, end: end, label: doSpan_(start, end), status: planned ? 'planned' : 'booked', pto: pto, note: '', hint: '' };
    if (grp.length > 1) {
      var a = grp.filter(function(g) { return g.i === 0; })[0].s, b = grp.filter(function(g) { return g.i === 1; })[0].s;
      var tog = ptsDays_(a.start > b.start ? a.start : b.start, a.end < b.end ? a.end : b.end) + 1;
      row.who = 'both'; row.days = total + ' days';
      row.note = '✓ both off: ' + tog + ' day' + (tog === 1 ? '' : 's') + ' together' + (planned ? ' once it’s booked' : '');
    } else {
      var me = it.i, other = 1 - me, op = P[other], os = it.s;
      row.who = P[me].id; row.days = os.pto === total ? os.pto + ' day' + (os.pto === 1 ? '' : 's') : os.pto + ' PTO day' + (os.pto === 1 ? '' : 's') + ' · ' + total + ' days off';
      if (!op) { out.push(row); return; }
      var off = doOffSet_(S[other], op.holidays, os.start, os.end), need = doRange_(os.start, os.end).filter(function(d) { return !off[d]; });
      var theirHol = doRange_(os.start, os.end).filter(function(d) { return (op.holidays || {})[d] && !doWeekend_(d); });
      row.note = need.length ? op.name + ' is working' : '✓ ' + op.name + ' is off then too';
      if (need.length >= 1 && need.length <= 5) {
        row.hint = '💡 ' + op.name + ' could take ' + (need.length === 1 ? doShort_(need[0]) : doShort_(need[0]) + ' – ' + doShort_(need[need.length - 1])) + ' (' + need.length + ' day' + (need.length === 1 ? '' : 's') + ') to be off together' +
          (theirHol.length ? '; ' + op.holidays[theirHol[0]] + ' is already off' : '');
      }
    }
    out.push(row);
  });
  return out;
}

/** GET pto_days_off → { ok, from, to, items }. */
function webPtoDaysOff_() {
  var tz = Session.getScriptTimeZone(), today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), to = ptsAdd_(today, DO_MONTHS_DAYS_);
  var years = [Number(today.slice(0, 4))]; if (to.slice(0, 4) !== today.slice(0, 4)) years.push(Number(to.slice(0, 4)));
  var saved = {}; try { saved = ptsSaved_() || {}; } catch (e) { Logger.log('days_off: the PTO plan couldn’t be read'); }
  var people = PTS_PEOPLE_.map(function(p) {
    var x = { id: p.id, name: p.name, booked: [], planned: [], holidays: {} };
    years.forEach(function(y) {
      try { var v = ptsPerson_(p, y, today); x.booked = x.booked.concat(v.booked || []); Object.assign(x.holidays, v.holidays || {}); }
      catch (e) { Logger.log('days_off: ' + p.name + '’s work calendar couldn’t be read for ' + y); }
    });
    Object.keys(saved).forEach(function(id) { var s = saved[id];
      if (s.status === 'accepted' && (s.who === p.id || s.who === 'joint') && s.end >= today) x.planned.push({ start: s.start, end: s.end, days: (s.pto || {})[p.id] || [] }); });
    return x;
  });
  var items = doTogether_(people, today, to).filter(function(r) { return r.end >= today; });
  return { ok: true, from: today, to: to, items: items, names: { ahmed: 'Ahmed', victoria: 'Victoria' } };
}
