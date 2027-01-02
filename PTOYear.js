// ============================================================
// VERA — PTOYear.js
// The PTO year turns over by itself, for Ahmed and Victoria alike.
// ============================================================
//
// - The year always comes from today's date (ptoYearNow_). Config's pto_year and
//   victoria_pto_year are written by VERA so you can see which year it is on; they are
//   never read to decide it.
// - The year close: once a year has ended, each person's carryover into the new year is
//   worked out and written to their rollover row (pto_rollover_days,
//   victoria_pto_rollover_days). A missed year is caught up, oldest first.
//     Ahmed:    his allowance + what he carried in − the vacation he used (never cut: Verizon
//               doesn't take away earned balance; the accrual cap only stops more accruing).
//     Victoria: her Dec 31 balance in hours (victoriaAccrual_), limited by
//               victoria_pto_max_carryover in days (blank: no limit; 0: nothing carries).
//               Her balance is then re-anchored on Dec 31 at the carry, so the new year
//               starts from it.
// - Provisional through January: the close is worked out again each night, so December
//   time off logged late still counts. When a rollover row no longer holds what VERA wrote,
//   you changed it: that number is final and VERA leaves it alone. From Feb 1 it's final.
// - The PTO tab shows last year's close through January, and a preview of this year's in
//   December (nothing saved).
//
// State: VERA State bundle PTO_YEAR, one JSON record per person:
//   { closed: <last year closed>, wrote: <the carry VERA wrote>, final: bool,
//     base: <what came into that year: Ahmed's rollover, Victoria's balance hours>,
//     baseDate: <Victoria's balance date before the re-anchor> }
//
// Pure: ptoYearNow_, ptoMaxCarry_, ptoCarryAhmed_, ptoCarryVictoria_, ptoYearsToClose_,
//       ptoProvisional_. The rest reads and writes around them.
// ============================================================

var PTO_YEAR_PEOPLE_ = [
  { id: 'ahmed', name: 'Ahmed', yearKey: 'pto_year', rollKey: 'pto_rollover_days' },
  { id: 'victoria', name: 'Victoria', yearKey: 'victoria_pto_year', rollKey: 'victoria_pto_rollover_days' }
];

/** The calendar year, in the script's time zone (Jan 1 at midnight is the new year). */
function ptoYearNow_(now) {
  var d = now || new Date();
  return Number(ptoTodayIso_(d).slice(0, 4));
}

/** Today as "yyyy-MM-dd" in the script's time zone. */
function ptoTodayIso_(now) {
  var d = now || new Date();
  try { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); } catch (e) { return d.toISOString().slice(0, 10); }
}

/** Pure: a carryover limit cell → a number of days (0 included), or null for no limit. */
function ptoMaxCarry_(v) {
  var t = String(v == null ? '' : v).trim();
  if (t === '' || isNaN(Number(t))) return null;
  return Math.max(0, Number(t));
}

function ptoR1_(x) { return Math.round(x * 10) / 10; }

/** Pure: Ahmed's carry out of a year. → { carry, total, used } (days). */
function ptoCarryAhmed_(vacationDays, carriedIn, usedVacDays) {
  var total = (Number(vacationDays) || 0) + (Number(carriedIn) || 0);
  return { carry: ptoR1_(Math.max(0, total - (Number(usedVacDays) || 0))), total: ptoR1_(total), used: ptoR1_(Number(usedVacDays) || 0) };
}

/**
 * Pure: Victoria's carry out of a year from her Dec 31 balance in hours.
 * → { carry (days), hours (carry × 8), left (days she had), limit, forfeit (days) }.
 */
function ptoCarryVictoria_(yearEndHours, limit) {
  var left = ptoR1_(Math.max(0, Number(yearEndHours) || 0) / 8);
  var carry = limit == null ? left : Math.min(left, limit);
  carry = ptoR1_(carry);
  return { carry: carry, hours: ptoR1_(carry * 8), left: left, limit: limit, forfeit: ptoR1_(left - carry) };
}

/**
 * Pure: the years still to close for one person, oldest first. A person with no record yet
 * starts as if last year were closed (so a first run in the middle of a year does nothing).
 */
function ptoYearsToClose_(rec, nowYear) {
  var closed = rec && rec.closed ? Number(rec.closed) : nowYear - 1;
  var out = [];
  for (var y = closed + 1; y <= nowYear - 1; y++) out.push(y);
  return out;
}

/**
 * Pure: what to do with a closed year that may still be provisional.
 * rec: the person's record; rowValue: what their rollover row holds now; today "yyyy-MM-dd".
 * → 'final' (nothing to do, already final), 'edited' (you changed the row: make it final),
 *   'expired' (February: make it final), 'recompute' (still January: work it out again).
 */
function ptoProvisional_(rec, rowValue, nowYear, today) {
  if (!rec || !rec.closed || rec.final) return 'final';
  if (Number(rec.closed) !== nowYear - 1) return 'expired';
  if (String(rowValue == null ? '' : rowValue).trim() !== String(rec.wrote == null ? '' : rec.wrote).trim()) return 'edited';
  if (today > nowYear + '-01-31') return 'expired';
  return 'recompute';
}

// ---- state ------------------------------------------------------------------------------

function ptoYearState_() {
  var raw = {};
  try { raw = JSON.parse(veraStateGet_('PTO_YEAR').PTO_CLOSE || '{}') || {}; } catch (e) { raw = {}; }
  return raw;
}

function ptoYearStateSave_(all) {
  try { veraStateSet_('PTO_YEAR', { PTO_CLOSE: JSON.stringify(all) }); } catch (e) { Logger.log('PTOYear: state not saved: ' + e.message); }
}

function ptoConfigRow_(key) {
  try { var v = (getConfigValues() || {})[key]; return v == null ? '' : String(v).trim(); } catch (e) { return ''; }
}

// ---- working out one person's close ------------------------------------------------------

/**
 * One person's close of year y, from what came into that year (base). Reads their work
 * calendar for y. Saves nothing. → { year, carry, ... } or { year, error }.
 *   Ahmed:    base = his rollover into y (days).
 *   Victoria: base = { hours, date } her balance anchor before the close.
 */
function ptoCloseCompute_(personId, y, base) {
  try {
    if (personId === 'ahmed') {
      var cfg = readPTOConfig_();
      var ev = getPTOEvents_(Object.assign({}, cfg, { year: y })).events || [];
      var used = 0;
      ev.forEach(function(e) { if (e.type === 'Vacation') used += Number(e.weekdays) || 0; });
      var a = ptoCarryAhmed_(cfg.vacationDays, base, used);
      return { year: y, carry: a.carry, total: a.total, used: a.used, limit: null, forfeit: 0 };
    }
    var v = readVictoriaPTOConfig_();
    var vev = getPTOEvents_(Object.assign({}, v, { year: y })).events || [];
    var vUsed = 0, persUsed = 0;
    vev.forEach(function(e) { if (e.type === 'Vacation') vUsed += Number(e.weekdays) || 0; if (e.type === 'PTO-Personal') persUsed += Number(e.hours) || 0; });
    // Banked sick / personal carries over in full: what's left at Dec 31 is next year's balance.
    var persLeft = v.personalResets === false ? Math.max(0, Math.round((Number(v.personalHours) || 0) * 100 - persUsed * 100) / 100) : null;
    var anchor = base || { hours: v.balanceHours, date: v.balanceDate };
    var end = y + '-12-31';
    // A balance you entered after the year ended already counts the close: leave it.
    if (String(anchor.date || '') > end) return { year: y, skip: 'Her balance was entered after ' + y + ' ended, so it already counts the carryover.' };
    var acc = victoriaAccrual_(Object.assign({}, v, { balanceHours: anchor.hours, balanceDate: anchor.date }), vev, end, end);
    if (acc.needsBalance) {
      if (v.maxCarryover === 0) return { year: y, carry: 0, hours: 0, left: null, limit: 0, forfeit: null, used: ptoR1_(vUsed) };
      return { year: y, error: 'Victoria’s vacation balance isn’t entered, so her carryover can’t be worked out.' };
    }
    // At Dec 31, less anything still booked ahead (only in a December preview; by January it's taken).
    var c = ptoCarryVictoria_(acc.yearEndHours, v.maxCarryover);
    return { year: y, carry: c.carry, hours: c.hours, left: c.left, limit: c.limit, forfeit: c.forfeit, used: ptoR1_(vUsed), personalLeft: persLeft };
  } catch (e) {
    return { year: y, error: 'The work calendar couldn’t be read: ' + e.message };
  }
}

/** Writes one person's close: the rollover row, and for Victoria her balance re-anchored on Dec 31. */
function ptoCloseWrite_(p, res) {
  setPTOConfigValue_(p.rollKey, String(res.carry));
  if (p.id === 'victoria') {
    setPTOConfigValue_('victoria_pto_balance_hours', String(ptoR1_(res.carry * 8)));
    setPTOConfigValue_('victoria_pto_balance_date', res.year + '-12-31');
    if (res.personalLeft != null) setPTOConfigValue_('victoria_pto_personal_hours', String(res.personalLeft));
  }
}

/** What came into year y for one person, read before the close writes anything. */
function ptoCloseBase_(personId) {
  if (personId === 'ahmed') return Number(ptoConfigRow_('pto_rollover_days')) || 0;
  return { hours: ptoConfigRow_('victoria_pto_balance_hours'), date: ptoConfigRow_('victoria_pto_balance_date') };
}

// ---- the nightly step and the first load of a new year --------------------------------------

/** Writes this year into pto_year and victoria_pto_year when they say otherwise. → years written. */
function ptoYearRowsSync_(nowYear) {
  var wrote = [];
  PTO_YEAR_PEOPLE_.forEach(function(p) {
    if (ptoConfigRow_(p.yearKey) !== String(nowYear)) { try { setPTOConfigValue_(p.yearKey, String(nowYear)); wrote.push(p.yearKey); } catch (e) {} }
  });
  return wrote;
}

/**
 * The year's housekeeping. opts.nightly: also work out last year's close again while it is
 * provisional (it reads the work calendar, so a dashboard load doesn't). → a short summary.
 */
function ptoYearTick_(opts) {
  opts = opts || {};
  var nowYear = ptoYearNow_(), today = ptoTodayIso_(), all = ptoYearState_(), changed = false, out = [];
  ptoYearRowsSync_(nowYear);
  PTO_YEAR_PEOPLE_.forEach(function(p) {
    var rec = all[p.id] || null;
    // 1. Years not closed yet, oldest first (normally just last year, once).
    var todo = ptoYearsToClose_(rec, nowYear);
    if (!rec) { all[p.id] = { closed: nowYear - 1, final: true }; changed = true; }
    todo.forEach(function(y) {
      var base = ptoCloseBase_(p.id);
      var res = ptoCloseCompute_(p.id, y, base);
      if (res.error || res.skip) {
        all[p.id] = { closed: y, final: true, note: res.error || res.skip };
        out.push(p.name + ' ' + y + ': ' + (res.error || res.skip));
        try { veraLog_('ptoYear', 'PTO', res.error ? 'Warning' : 'Info', p.name + ' ' + y + ': ' + (res.error || res.skip), 0); } catch (e) {}
      } else {
        ptoCloseWrite_(p, res);
        all[p.id] = { closed: y, wrote: String(res.carry), final: y !== nowYear - 1, base: p.id === 'ahmed' ? base : base.hours, baseDate: p.id === 'ahmed' ? '' : base.date };
        out.push(p.name + ' ' + y + ' closed: ' + res.carry + ' day(s) carried into ' + (y + 1));
        try { veraLog_('ptoYear', 'PTO', 'Info', p.name + ': ' + y + ' closed, ' + res.carry + ' day(s) carried into ' + (y + 1) + ' (provisional through January).', 0); } catch (e) {}
        try { sendSlackLog_('🎉 New vacation year for ' + p.name + ': ' + (y + 1) + ' — ' + res.carry + ' day(s) carried over from ' + y + ' (VERA checks it again each night through January).'); } catch (e) {}
      }
      changed = true;
    });
    // 2. Last year's close, while it's still provisional.
    var r = all[p.id];
    var what = ptoProvisional_(r, ptoConfigRow_(p.rollKey), nowYear, today);
    if (what === 'edited' || what === 'expired') {
      r.final = true; changed = true;
      if (what === 'edited' && p.id === 'victoria') ptoVictoriaFollowRow_(r);
      out.push(p.name + ': ' + r.closed + ' carryover is final (' + (what === 'edited' ? 'you changed it' : 'January is over') + ')');
    } else if (what === 'recompute' && opts.nightly) {
      var base2 = p.id === 'ahmed' ? Number(r.base) || 0 : { hours: r.base, date: r.baseDate };
      var again = ptoCloseCompute_(p.id, r.closed, base2);
      if (!again.error && !again.skip && String(again.carry) !== String(r.wrote)) {
        ptoCloseWrite_(p, again);
        r.wrote = String(again.carry); changed = true;
        out.push(p.name + ': ' + r.closed + ' carryover updated to ' + again.carry);
      }
    }
  });
  if (changed) ptoYearStateSave_(all);
  return out;
}

/** You changed Victoria's rollover row by hand: her Dec 31 balance follows it. */
function ptoVictoriaFollowRow_(rec) {
  var row = Number(ptoConfigRow_('victoria_pto_rollover_days'));
  if (!isFinite(row) || ptoConfigRow_('victoria_pto_balance_date') !== rec.closed + '-12-31') return;
  try { setPTOConfigValue_('victoria_pto_balance_hours', String(ptoR1_(Math.max(0, row) * 8))); } catch (e) {}
}

// ---- the route: last year's close in January, a preview in December --------------------------

/**
 * GET pto_close [preview] → { ok, mode: 'recap'|'preview'|'none', year, people: [...] }.
 *   January: last year's close as written (provisional or final), per person.
 *   preview (or any day in December): this year's close as it would be today. Saves nothing.
 */
function webPtoClose_(params) {
  params = params || {};
  var nowYear = ptoYearNow_(), today = ptoTodayIso_(), month = Number(today.slice(5, 7));
  var preview = String(params.preview || '') === '1' || month === 12;
  if (!preview && month !== 1) return { ok: true, mode: 'none', year: nowYear };
  if (month === 1 && String(params.preview || '') !== '1') {
    try { ptoYearTick_({}); } catch (e) {}
    var all = ptoYearState_();
    return { ok: true, mode: 'recap', year: nowYear - 1, people: PTO_YEAR_PEOPLE_.map(function(p) {
      var r = all[p.id] || {};
      return { id: p.id, name: p.name, closed: Number(r.closed) === nowYear - 1, carry: ptoConfigRow_(p.rollKey),
        final: !!r.final, note: r.note || '', limit: p.id === 'victoria' ? ptoMaxCarry_(ptoConfigRow_('victoria_pto_max_carryover')) : null };
    }) };
  }
  return { ok: true, mode: 'preview', year: nowYear, people: PTO_YEAR_PEOPLE_.map(function(p) {
    var res = ptoCloseCompute_(p.id, nowYear, ptoCloseBase_(p.id));
    return Object.assign({ id: p.id, name: p.name, writes: [p.rollKey + ' → ' + (res.carry == null ? '?' : res.carry), p.yearKey + ' → ' + (nowYear + 1)] }, res);
  }) };
}

/**
 * POST pto_close { person, carry } → sets last year's carryover by hand. It's final from then
 * on (VERA stops working it out). For Victoria, her Dec 31 balance follows.
 */
function webPtoCloseSet_(body) {
  body = body || {};
  var p = PTO_YEAR_PEOPLE_.filter(function(x) { return x.id === String(body.person || ''); })[0];
  if (!p) return { ok: false, error: 'Whose carryover?' };
  var n = Number(body.carry);
  if (String(body.carry).trim() === '' || !isFinite(n) || n < 0 || n > 400) return { ok: false, error: 'Days carried over: a number from 0' };
  n = ptoR1_(n);
  var nowYear = ptoYearNow_(), all = ptoYearState_();
  // #316: what setting it does, in words; a preview stops here and writes nothing.
  var lines = [];
  try {
    var oldCarry = Number(ptoConfigRow_(p.rollKey)) || 0, total = null;
    try { var cfg = ptsPerson_({ id: p.id, name: p.name }, nowYear, ptoTodayIso_()).cfg; total = (Number(cfg.vacationDays) || 0) + (Number(cfg.rolloverDays) || 0) + (cfg.personalResets === false ? 0 : Math.round((Number(cfg.personalHours) || 0) / 8 * 10) / 10); } catch (e) {}
    lines = ptoCloseLines_(p, nowYear, oldCarry, n, total);
  } catch (e) { Logger.log('pto_close_set lines: ' + e.message); }
  if (body.preview) return { ok: true, preview: true, lines: lines };
  setPTOConfigValue_(p.rollKey, String(n));
  if (p.id === 'victoria') {
    setPTOConfigValue_('victoria_pto_balance_hours', String(ptoR1_(n * 8)));
    setPTOConfigValue_('victoria_pto_balance_date', (nowYear - 1) + '-12-31');
  }
  all[p.id] = Object.assign({}, all[p.id] || {}, { closed: nowYear - 1, wrote: String(n), final: true });
  ptoYearStateSave_(all);
  try { veraLog_('ptoYear', 'PTO', 'Info', p.name + ': ' + (nowYear - 1) + ' carryover set to ' + n + ' day(s) by hand (final).', 0); } catch (e) {}
  return Object.assign(webPtoClose_({}), { lines: lines });
}

/**
 * Pure (#316): setting last year's carryover by hand, in words. p: PTO_YEAR_PEOPLE_ entry; total: this
 * year's days with the old carryover in (null when unknown).
 */
function ptoCloseLines_(p, nowYear, oldCarry, newCarry, total) {
  var d = function(x) { return ptoR1_(x) + ' day' + (ptoR1_(x) === 1 ? '' : 's'); }, out = [];
  if (ptoR1_(oldCarry) === ptoR1_(newCarry)) out.push(p.name + '’s carryover stays ' + d(newCarry));
  else if (total != null) out.push(p.name + '’s ' + nowYear + ' days: ' + ptoR1_(total) + ' → ' + ptoR1_(total - oldCarry + newCarry) + ' (carryover ' + ptoR1_(oldCarry) + ' → ' + ptoR1_(newCarry) + ')');
  else out.push(p.name + '’s carryover into ' + nowYear + ': ' + d(oldCarry) + ' → ' + d(newCarry));
  out.push('Final from now on: VERA stops working out ' + (p.id === 'victoria' ? 'her' : 'his') + ' ' + (nowYear - 1) + ' close');
  if (p.id === 'victoria') out.push('Her Dec 31 balance follows: ' + d(newCarry) + ' = ' + ptoR1_(newCarry * 8) + ' hours');
  return out;
}
