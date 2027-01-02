// ============================================================
// VERA — YearSetup.js
// December's "Set up next year" check: one flag listing what next year still needs.
// ============================================================
//
// Most yearly views move to the new year on Jan 1 by themselves (PTO: PTOYear.js). A few
// need figures only you can type, and a missing one shows as a blank or an old number in
// January. From Dec 1 the nightly looks at next year and, when something is missing, writes
// one flag ("Set up 2027") listing each item and where to fix it:
//   - FSA/HSA limits: fsa_limit_<y>, fsa_carryover_<y>, hsa_limit_self_<y>, hsa_limit_family_<y>
//     (until typed, the newest known limit is used and labelled "2026 limit, 2027 not set");
//   - the HSA plan: hsa_annual_<y> (Budget keeps last year's plan until it's set);
//   - Ramadan's dates, when HP_RAMADAN_STARTS_ (HomePurchases.js) has no date for that year.
// The step also copies the built-in limits (HA_LIMITS_) into Config rows that don't exist,
// so every limit is in one place to edit.
//
// Pure: ysMissing_. The flag is written once per year (writeFlags never writes a key twice).
// ============================================================

/**
 * Pure: what next year (ny) still needs. cfg: Config values; ramadan: the known start dates.
 * → [{ key, what, where }] (empty when all set).
 */
function ysMissing_(cfg, ny, ramadan) {
  cfg = cfg || {};
  var out = [], has = function(k) { return String(cfg[k] == null ? '' : cfg[k]).trim() !== ''; };
  [['fsa_limit', 'FSA limit'], ['fsa_carryover', 'FSA carryover limit'], ['hsa_limit_self', 'HSA limit, self-only'], ['hsa_limit_family', 'HSA limit, family']].forEach(function(x) {
    var builtIn = typeof HA_LIMITS_ !== 'undefined' && HA_LIMITS_[ny] && HA_LIMITS_[ny][{ fsa_limit: 'fsa', fsa_carryover: 'carry', hsa_limit_self: 'hsaSelf', hsa_limit_family: 'hsaFamily' }[x[0]]] != null;
    if (!has(x[0] + '_' + ny) && !builtIn) out.push({ key: x[0] + '_' + ny, what: ny + ' ' + x[1], where: 'Config › ' + x[0] + '_' + ny + ' (from your benefits site or the IRS announcement)' });
  });
  if (!has('hsa_annual_' + ny)) out.push({ key: 'hsa_annual_' + ny, what: 'How much you’ll put in the HSA in ' + ny, where: 'Finances › Budget › HSA › Set up ' + ny });
  if (!(ramadan || []).some(function(d) { return String(d).slice(0, 4) === String(ny); })) {
    out.push({ key: 'ramadan_' + ny, what: 'Ramadan’s start date in ' + ny, where: 'HP_RAMADAN_STARTS_ in HomePurchases.js (ask me to add it)' });
  }
  // Reach out's Eid al-Adha table: named two years before it runs out, so the reminder never just stops.
  if (typeof RO_ADHA_ !== 'undefined') {
    var gap = [ny, ny + 1, ny + 2].filter(function(y) { return !RO_ADHA_[y]; })[0];
    if (gap) out.push({ key: 'eid_adha_' + gap, what: 'Eid al-Adha’s expected date in ' + gap + ' (Reach out)', where: 'RO_ADHA_ in ReachOut.js (ask me to add the next few years)' });
  }
  return out;
}

/** The nightly step. Dec 1–31 only; the built-in limits are copied into Config every night (cheap, once). */
function checkYearSetup_(now) {
  try { if (typeof haSeedLimits_ === 'function') haSeedLimits_(); } catch (e) {}
  var today = ptoTodayIso_(now);
  if (today.slice(5, 7) !== '12') return { skipped: 'not December' };
  var ny = Number(today.slice(0, 4)) + 1;
  var miss = ysMissing_(getConfigValues() || {}, ny, typeof HP_RAMADAN_STARTS_ !== 'undefined' ? HP_RAMADAN_STARTS_ : []);
  if (!miss.length) return { ny: ny, missing: 0 };
  try {
    writeFlags([{ source: 'Year setup', flag: 'Set up ' + ny + ': ' + miss.length + ' thing' + (miss.length === 1 ? '' : 's') + ' to fill in',
      reason: miss.map(function(m) { return '• ' + m.what + ' → ' + m.where; }).join('\n') +
        '\nUntil they’re in, January keeps the last known figures, labelled as such.',
      urgency: 'Low', key: 'year_setup_' + ny }]);
  } catch (e) { Logger.log('checkYearSetup_: flag not written: ' + e.message); }
  return { ny: ny, missing: miss.length };
}
