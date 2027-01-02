// The year turns over by itself (PTOYear.js, YearSetup.js, HealthAccounts.js limits, Budget HSA,
// the planner's default year). Runs the REAL PTO.js + PTOYear.js in a vm with a fake clock, a
// fake Config tab and fake work calendars, so the year close is checked end to end.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', start); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error('unbalanced: ' + name);
}

/**
 * A world: today (yyyy-MM-dd), Config rows {key: value}, work calendar events per person per year
 * ({ahmed: {2026: [...]}, victoria: {...}}), and the PTO_YEAR state. Returns the vm context.
 */
function world(today, config, cal, state) {
  const FIXED = new Date(today + 'T12:00:00').getTime();
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(FIXED); } static now() { return FIXED; } }
  const cfg = Object.assign({}, config);
  const st = { PTO_CLOSE: state ? JSON.stringify(state) : '' };
  const log = { writes: [], slack: [], logs: [], flags: [] };
  const ctx = {
    console, Math, String, Number, parseInt, parseFloat, isNaN, isFinite, JSON, Object, Array, RegExp, Set,
    Date: FakeDate,
    Logger: { log: () => {} },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: { formatDate: (d) => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); } },
    TABS: { CONFIG: 'Config' },
    getSpreadsheet: () => ({ getSheetByName: () => ({ getDataRange: () => ({ getValues: () => Object.keys(cfg).map(k => [k, cfg[k]]) }) }) }),
    getConfigValues: () => Object.assign({}, cfg),
    setConfigRow_: (k, v) => { cfg[k] = String(v); log.writes.push([k, String(v)]); ctx.invalidatePTOConfigRows_(); },
    veraStateGet_: () => ({ PTO_CLOSE: st.PTO_CLOSE }),
    veraStateSet_: (b, patch) => { st.PTO_CLOSE = patch.PTO_CLOSE; },
    veraLog_: (a, b, c, m) => log.logs.push(m),
    sendSlackLog_: m => log.slack.push(m),
    writeFlags: f => log.flags.push.apply(log.flags, f),
    PTO_DEFAULT_ACCRUAL_DAY_: 16,
  };
  vm.createContext(ctx);
  vm.runInContext(read('PTO.js'), ctx);
  vm.runInContext(read('PTOYear.js'), ctx);
  vm.runInContext(read('YearSetup.js'), ctx);
  vm.runInContext(['HA_LIMITS_', 'HA_LIMIT_KEYS_'].map(v => read('HealthAccounts.js').match(new RegExp('^var ' + v + '_? = \\{[\\s\\S]*?\\n\\};|^var ' + v + ' = \\{[^\\n]*\\};', 'm'))[0]).join('\n') + '\n' +
    ['haMoney_', 'haLimits_', 'haLimitNote_', 'haSeedLimits_'].map(n => extractFn(read('HealthAccounts.js'), n)).join('\n'), ctx);
  vm.runInContext("var HP_RAMADAN_STARTS_ = " + read('HomePurchases.js').match(/var HP_RAMADAN_STARTS_ = (\[[^\]]*\]);/)[1] + ';', ctx);
  // The work calendars: Vacation events for a person's year (status from the fake today).
  ctx.getPTOEvents_ = function(c) {
    const who = /westat/i.test(c.calendarName) ? 'victoria' : 'ahmed';
    const evs = ((cal[who] || {})[c.year] || []).map(e => Object.assign({ type: 'Vacation', status: e.startDate < today ? 'Used' : 'Planned' }, e));
    return { events: evs, holidays: [], holidaySet: new Set() };
  };
  ctx.__cfg = cfg; ctx.__st = st; ctx.__log = log;
  ctx.__state = () => JSON.parse(st.PTO_CLOSE || '{}');
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);
const BASE = { pto_year: '2026', pto_rollover_days: '3', pto_vacation_days: '20', victoria_pto_year: '2026',
  victoria_pto_rollover_days: '0', victoria_pto_max_carryover: '0', victoria_pto_balance_hours: '40', victoria_pto_balance_date: '2026-11-30',
  victoria_pto_accrual_hours: '6.6', victoria_pto_accrual_days: '6,20' };
const CAL = { ahmed: { 2026: [{ startDate: '2026-03-02', weekdays: 5 }, { startDate: '2026-07-06', weekdays: 10 }], 2027: [{ startDate: '2027-04-05', weekdays: 4 }] },
  victoria: { 2026: [{ startDate: '2026-12-21', weekdays: 2 }] } };

// ---- the year comes from the date -------------------------------------------------------
console.log('\nThe year comes from the date, never from Config');
{
  const ctx = world('2027-01-02', Object.assign({}, BASE, { pto_year: '2019', victoria_pto_year: '2031' }), CAL, null);
  check('Ahmed’s config year is this year, whatever pto_year says', run(ctx, 'readPTOConfig_().year') === 2027);
  check('Victoria’s too, whatever victoria_pto_year says', run(ctx, 'readVictoriaPTOConfig_().year') === 2027);
  run(ctx, 'ptoYearRowsSync_(2027)');
  check('VERA writes both year rows so you can see the year it’s on', ctx.__cfg.pto_year === '2027' && ctx.__cfg.victoria_pto_year === '2027', JSON.stringify([ctx.__cfg.pto_year, ctx.__cfg.victoria_pto_year]));
  const ctx2 = world('2026-12-08', Object.assign({}, BASE), CAL, null);
  run(ctx2, 'ptoYearRowsSync_(2026)');
  check('…and leaves them alone when they’re right', ctx2.__log.writes.length === 0, JSON.stringify(ctx2.__log.writes));
  const ctx3 = world('2026-12-08', Object.assign({}, BASE, { pto_year: '' }), CAL, null);
  delete ctx3.__cfg.victoria_pto_year;
  run(ctx3, 'ptoYearRowsSync_(2026)');
  check('a blank or missing row is filled in', ctx3.__cfg.pto_year === '2026' && ctx3.__cfg.victoria_pto_year === '2026');
}

// ---- pure pieces ----------------------------------------------------------------------
console.log('\nPure pieces');
{
  const ctx = world('2026-12-08', BASE, CAL, null);
  check('limit: blank is no limit', run(ctx, 'ptoMaxCarry_("")') === null && run(ctx, 'ptoMaxCarry_(null)') === null);
  check('limit: 0 is none', run(ctx, 'ptoMaxCarry_("0")') === 0);
  check('limit: a number of days', run(ctx, 'ptoMaxCarry_(" 3 ")') === 3);
  check('Ahmed: allowance + carried in − used', JSON.stringify(run(ctx, 'ptoCarryAhmed_(20, 3, 15)')) === JSON.stringify({ carry: 8, total: 23, used: 15 }));
  check('Ahmed: never below 0', run(ctx, 'ptoCarryAhmed_(20, 0, 25).carry') === 0);
  check('Victoria: limit 0 carries nothing, says what’s lost', JSON.stringify(run(ctx, 'ptoCarryVictoria_(52.8, 0)')) === JSON.stringify({ carry: 0, hours: 0, left: 6.6, limit: 0, forfeit: 6.6 }), JSON.stringify(run(ctx, 'ptoCarryVictoria_(52.8, 0)')));
  check('Victoria: limit 3 caps it', run(ctx, 'ptoCarryVictoria_(52.8, 3).carry') === 3);
  check('Victoria: no limit carries it all', run(ctx, 'ptoCarryVictoria_(52.8, null).carry') === 6.6);
  check('years to close: none mid-year with no record', JSON.stringify(run(ctx, 'ptoYearsToClose_(null, 2026)')) === '[]');
  check('years to close: last year once the year turns', JSON.stringify(run(ctx, 'ptoYearsToClose_({closed: 2025}, 2027)')) === '[2026]');
  check('years to close: a missed year is caught up, oldest first', JSON.stringify(run(ctx, 'ptoYearsToClose_({closed: 2024}, 2027)')) === '[2025,2026]');
  check('provisional: recompute in January while the row holds what VERA wrote', run(ctx, 'ptoProvisional_({closed: 2026, wrote: "8"}, "8", 2027, "2027-01-15")') === 'recompute');
  check('provisional: you changed the row → final', run(ctx, 'ptoProvisional_({closed: 2026, wrote: "8"}, "10", 2027, "2027-01-15")') === 'edited');
  check('provisional: February → final', run(ctx, 'ptoProvisional_({closed: 2026, wrote: "8"}, "8", 2027, "2027-02-01")') === 'expired');
  check('provisional: Jan 31 still recomputes', run(ctx, 'ptoProvisional_({closed: 2026, wrote: "8"}, "8", 2027, "2027-01-31")') === 'recompute');
  check('provisional: final stays final', run(ctx, 'ptoProvisional_({closed: 2026, wrote: "8", final: true}, "8", 2027, "2027-01-15")') === 'final');
}

// ---- the first run after release, in December ---------------------------------------------
console.log('\nFirst run in December: nothing is closed early');
{
  const ctx = world('2026-12-08', BASE, CAL, null);
  run(ctx, 'ptoYearTick_({nightly: true})');
  const s = ctx.__state();
  check('both people start as "2025 closed"', s.ahmed && s.ahmed.closed === 2025 && s.victoria && s.victoria.closed === 2025, JSON.stringify(s));
  check('no rollover row is touched', ctx.__cfg.pto_rollover_days === '3' && ctx.__cfg.victoria_pto_rollover_days === '0' && !ctx.__log.writes.some(w => /rollover|balance/.test(w[0])), JSON.stringify(ctx.__log.writes));
}

// ---- Jan 1: the year close for both ------------------------------------------------------
console.log('\nThe year close on Jan 1, for Ahmed and Victoria');
{
  const ctx = world('2027-01-01', BASE, CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx, 'ptoYearTick_({nightly: true})');
  const s = ctx.__state();
  check('Ahmed: 20 + 3 − 15 used = 8 carried into 2027', ctx.__cfg.pto_rollover_days === '8', ctx.__cfg.pto_rollover_days);
  // Victoria: 40 h on Nov 30 + Dec 6 and Dec 20 accruals (13.2) − 2 days taken (16) = 37.2 h = 4.7 days; limit 0 → 0.
  check('Victoria: her limit is 0, so nothing carries', ctx.__cfg.victoria_pto_rollover_days === '0', ctx.__cfg.victoria_pto_rollover_days);
  check('…and her balance starts 2027 at 0 on Dec 31', ctx.__cfg.victoria_pto_balance_hours === '0' && ctx.__cfg.victoria_pto_balance_date === '2026-12-31', JSON.stringify([ctx.__cfg.victoria_pto_balance_hours, ctx.__cfg.victoria_pto_balance_date]));
  check('both are closed, provisional, with what came in kept for January', s.ahmed.closed === 2026 && !s.ahmed.final && s.ahmed.base === 3 && s.victoria.closed === 2026 && !s.victoria.final && String(s.victoria.base) === '40' && s.victoria.baseDate === '2026-11-30', JSON.stringify(s));
  check('the year rows read 2027', ctx.__cfg.pto_year === '2027' && ctx.__cfg.victoria_pto_year === '2027');
  check('a Run Log line and a Slack note for each', ctx.__log.logs.filter(l => /2026 closed/.test(l)).length === 2 && ctx.__log.slack.length === 2, JSON.stringify(ctx.__log.logs));
  // Run again the same day: nothing new.
  const before = ctx.__log.writes.length;
  run(ctx, 'ptoYearTick_({nightly: true})');
  check('running again the same day writes nothing more', ctx.__log.writes.length === before, JSON.stringify(ctx.__log.writes.slice(before)));

  const ctx3 = world('2027-01-01', Object.assign({}, BASE, { victoria_pto_max_carryover: '3' }), CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx3, 'ptoYearTick_({nightly: true})');
  check('Victoria with a 3-day limit: 3 carried, balance 24 h', ctx3.__cfg.victoria_pto_rollover_days === '3' && ctx3.__cfg.victoria_pto_balance_hours === '24', JSON.stringify([ctx3.__cfg.victoria_pto_rollover_days, ctx3.__cfg.victoria_pto_balance_hours]));
  const ctx4 = world('2027-01-01', Object.assign({}, BASE, { victoria_pto_max_carryover: '' }), CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx4, 'ptoYearTick_({nightly: true})');
  check('Victoria with no limit: all 4.7 days carried', ctx4.__cfg.victoria_pto_rollover_days === '4.7', ctx4.__cfg.victoria_pto_rollover_days);
}

// ---- January: provisional, your edit, February --------------------------------------------
console.log('\nProvisional through January');
{
  const ctx = world('2027-01-01', BASE, CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx, 'ptoYearTick_({nightly: true})');
  // A December day off is logged late: Ahmed now used 16 days in 2026.
  CAL.ahmed[2026].push({ startDate: '2026-12-31', weekdays: 1 });
  const later = world('2027-01-10', ctx.__cfg, CAL, ctx.__state());
  run(later, 'ptoYearTick_({nightly: true})');
  check('time off logged late in January updates the carry (8 → 7)', later.__cfg.pto_rollover_days === '7', later.__cfg.pto_rollover_days);
  check('…from what came into 2026, not from the row VERA overwrote', later.__state().ahmed.base === 3 && later.__state().ahmed.wrote === '7');
  run(later, 'ptoYearTick_({})');
  check('a dashboard load doesn’t re-read the calendar for it', later.__log.writes.filter(w => w[0] === 'pto_rollover_days').length === 1);
  // You change the row by hand: final.
  later.__cfg.pto_rollover_days = '9';
  CAL.ahmed[2026].push({ startDate: '2026-12-30', weekdays: 1 });
  const edited = world('2027-01-12', later.__cfg, CAL, later.__state());
  run(edited, 'ptoYearTick_({nightly: true})');
  check('your number stays: VERA never overwrites an edit', edited.__cfg.pto_rollover_days === '9' && edited.__state().ahmed.final === true, JSON.stringify(edited.__state().ahmed));
  const feb = world('2027-02-01', later.__cfg, CAL, Object.assign(later.__state(), { ahmed: Object.assign(later.__state().ahmed, { wrote: '9' }) }));
  run(feb, 'ptoYearTick_({nightly: true})');
  check('February 1: final either way', feb.__state().ahmed.final === true && feb.__state().victoria.final === true, JSON.stringify(feb.__state()));
  CAL.ahmed[2026].splice(2);
}

// ---- a missed year is caught up ----------------------------------------------------------
console.log('\nA missed year');
{
  const ctx = world('2028-01-03', Object.assign({}, BASE, { pto_rollover_days: '3' }), CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx, 'ptoYearTick_({nightly: true})');
  // 2026: 20 + 3 − 15 = 8; 2027: 20 + 8 − 4 = 24.
  check('two years closed in order: 2026 then 2027 (24 days into 2028)', ctx.__cfg.pto_rollover_days === '24' && ctx.__state().ahmed.closed === 2027, ctx.__cfg.pto_rollover_days + ' ' + JSON.stringify(ctx.__state().ahmed));
  check('the older year is final at once; the last one provisional', ctx.__log.logs.filter(l => /Ahmed: 202[67] closed/.test(l)).length === 2 && ctx.__state().ahmed.final === false);
}

// ---- Victoria without a balance -------------------------------------------------------------
console.log('\nVictoria’s balance not entered');
{
  const noBal = Object.assign({}, BASE, { victoria_pto_balance_hours: '', victoria_pto_balance_date: '', victoria_pto_max_carryover: '' });
  const ctx = world('2027-01-01', noBal, CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx, 'ptoYearTick_({nightly: true})');
  check('no limit and no balance: nothing guessed, a note instead', ctx.__cfg.victoria_pto_rollover_days === '0' && /balance isn’t entered/.test(ctx.__state().victoria.note || ''), JSON.stringify(ctx.__state().victoria));
  const ctx0 = world('2027-01-01', Object.assign({}, noBal, { victoria_pto_max_carryover: '0' }), CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  run(ctx0, 'ptoYearTick_({nightly: true})');
  check('limit 0: the answer is 0 whatever the balance', ctx0.__cfg.victoria_pto_rollover_days === '0' && ctx0.__cfg.victoria_pto_balance_hours === '0' && !ctx0.__state().victoria.note);
}

// ---- the route ------------------------------------------------------------------------------
console.log('\npto_close: the January recap, the December preview, setting by hand');
{
  const dec = world('2026-12-08', BASE, CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  const p = run(dec, 'webPtoClose_({})');
  check('December: a preview of 2026 for both', p.mode === 'preview' && p.year === 2026 && p.people.length === 2 && p.people[0].carry === 8, JSON.stringify(p));
  check('…which says what it would write', p.people[0].writes.join(' ').indexOf('pto_rollover_days → 8') !== -1 && p.people[0].writes.join(' ').indexOf('pto_year → 2027') !== -1);
  const dp = run(world('2026-12-08', Object.assign({}, BASE, { victoria_pto_max_carryover: '' }), CAL, null), 'webPtoClose_({})').people[1];
  // 40 h + Dec 6 and Dec 20 (13.2) − Dec 21–22 booked ahead (16) = 37.2 h = 4.7 days.
  check('…Victoria’s preview takes off the December days she has booked', dp.carry === 4.7 && dp.left === 4.7, JSON.stringify(dp));
  check('…and saves nothing', dec.__log.writes.length === 0 && !dec.__st.PTO_CLOSE.includes('2026'), JSON.stringify(dec.__log.writes));
  const jun = world('2027-06-08', BASE, CAL, null);
  check('June: nothing to show', run(jun, 'webPtoClose_({})').mode === 'none');
  check('June, preview asked: a preview', run(jun, 'webPtoClose_({preview: "1"})').mode === 'preview');
  const jan = world('2027-01-05', BASE, CAL, { ahmed: { closed: 2025, final: true }, victoria: { closed: 2025, final: true } });
  const r = run(jan, 'webPtoClose_({})');
  check('January: last year’s recap, closed on first look, provisional', r.mode === 'recap' && r.year === 2026 && r.people[0].closed && r.people[0].carry === '8' && r.people[0].final === false, JSON.stringify(r));
  check('…Victoria shows her limit', r.people[1].limit === 0);
  const set = run(jan, 'webPtoCloseSet_({person: "victoria", carry: "2"})');
  check('setting Victoria’s by hand: the row, her balance, final', jan.__cfg.victoria_pto_rollover_days === '2' && jan.__cfg.victoria_pto_balance_hours === '16' && jan.__cfg.victoria_pto_balance_date === '2026-12-31' && jan.__state().victoria.final === true && set.mode === 'recap', JSON.stringify(set));
  check('a bad number is refused', run(jan, 'webPtoCloseSet_({person: "ahmed", carry: "-1"})').ok === false && run(jan, 'webPtoCloseSet_({person: "nobody", carry: "1"})').ok === false);
}

// ---- limits, setup flag ---------------------------------------------------------------------
console.log('\nFSA/HSA limits and the December setup flag');
{
  const ctx = world('2026-12-08', {}, CAL, null);
  const l27 = run(ctx, 'haLimits_(2027, {})');
  check('2027 family limit is 2027’s; the rest carry from 2026, and say so', l27.hsaFamily === 9000 && l27.from.hsaFamily === 2027 && l27.fsa === 3400 && l27.from.fsa === 2026, JSON.stringify(l27));
  check('…"2026 limit, 2027 not set"', run(ctx, 'haLimitNote_(haLimits_(2027, {}), "fsa", 2027)') === '2026 limit, 2027 not set');
  check('a Config row for the year wins', run(ctx, 'haLimits_(2027, {fsa_limit_2027: "3500"}).fsa') === 3500 && run(ctx, 'haLimits_(2027, {fsa_limit_2027: "3500"}).from.fsa') === 2027);
  check('a newer Config year beats an older built-in', run(ctx, 'haLimits_(2029, {hsa_limit_self_2028: "4700"}).hsaSelf') === 4700);
  check('a later year’s row doesn’t leak backwards', run(ctx, 'haLimits_(2026, {fsa_limit_2027: "3500"}).fsa') === 3400);
  check('paychecks: hsa_paychecks_per_year works (the documented key)', run(ctx, 'haLimits_(2027, {hsa_paychecks_per_year: "24"}).paychecks') === 24);
  check('…and the per-year key still wins', run(ctx, 'haLimits_(2027, {hsa_paychecks_per_year: "24", hsa_paychecks_per_year_2027: "52"}).paychecks') === 52);
  run(ctx, 'haSeedLimits_()');
  check('built-in limits are copied into Config rows once', ctx.__cfg.fsa_limit_2026 === '3400' && ctx.__cfg.hsa_limit_family_2027 === '9000');
  const n = ctx.__log.writes.length; run(ctx, 'haSeedLimits_()');
  check('…and never again', ctx.__log.writes.length === n);

  const miss = run(ctx, 'ysMissing_({}, 2027, HP_RAMADAN_STARTS_)').map(m => m.key);
  check('setup: 2027 needs its FSA limits, self-only HSA limit and the HSA plan', JSON.stringify(miss) === JSON.stringify(['fsa_limit_2027', 'fsa_carryover_2027', 'hsa_limit_self_2027', 'hsa_annual_2027']), JSON.stringify(miss));
  check('setup: Ramadan is named when the table runs out', run(ctx, 'ysMissing_({}, 2032, HP_RAMADAN_STARTS_)').some(m => m.key === 'ramadan_2032'));
  {
    const ra = read('ReachOut.js'), tbl = ra.slice(ra.indexOf('var RO_ADHA_ ='), ra.indexOf(';', ra.indexOf('var RO_ADHA_ =')) + 1);
    run(ctx, tbl);
    check('setup: Eid al-Adha is named two years before its table runs out (2031 asks for 2033)', run(ctx, 'ysMissing_({}, 2031, HP_RAMADAN_STARTS_)').some(m => m.key === 'eid_adha_2033') && !run(ctx, 'ysMissing_({}, 2027, HP_RAMADAN_STARTS_)').some(m => /^eid_adha_/.test(m.key)), JSON.stringify(run(ctx, 'ysMissing_({}, 2031, HP_RAMADAN_STARTS_)').map(m => m.key)));
    run(ctx, 'delete this.RO_ADHA_; RO_ADHA_ = undefined;');
  }
  check('setup: all set → nothing', run(ctx, 'ysMissing_({fsa_limit_2027:"1",fsa_carryover_2027:"1",hsa_limit_self_2027:"1",hsa_annual_2027:"1"}, 2027, HP_RAMADAN_STARTS_)').length === 0);
  const dec = world('2026-12-08', {}, CAL, null);
  run(dec, 'checkYearSetup_()');
  check('December: one "Set up 2027" flag listing each', dec.__log.flags.length === 1 && dec.__log.flags[0].key === 'year_setup_2027' && /Set up 2027/.test(dec.__log.flags[0].flag) && (dec.__log.flags[0].reason.match(/•/g) || []).length === 4, JSON.stringify(dec.__log.flags));
  const nov = world('2026-11-28', {}, CAL, null);
  run(nov, 'checkYearSetup_()');
  check('November: no flag', nov.__log.flags.length === 0);
}

// ---- planner, Budget HSA, wiring ---------------------------------------------------------------
console.log('\nThe planner, Budget and the wiring');
{
  const PS = read('PTOStrategy.js');
  const ctx = vm.createContext({ Number, String });
  vm.runInContext(extractFn(PS, 'ptsDefaultYear_'), ctx);
  check('planner opens on this year in June', run(ctx, 'ptsDefaultYear_("2027-06-30")') === 2027);
  check('…and on next year from July 1', run(ctx, 'ptsDefaultYear_("2027-07-01")') === 2028);
  check('…January 2 opens 2027', run(ctx, 'ptsDefaultYear_("2027-01-02")') === 2027);
  check('the planner’s this-year / next-year branches use the date, not cfg.year', !/year === cfg\.year/.test(extractFn(PS, 'ptsInputs_')) && /year === ty \+ 1/.test(extractFn(PS, 'ptsInputs_')));
  check('Victoria’s planner carry follows her limit (0 counts)', /capCarry = cfg\.maxCarryover == null \? null : cfg\.maxCarryover/.test(extractFn(PS, 'ptsPerson_')));
  const PTO = read('PTO.js');
  check('no PTO reader takes its year from Config', !/raw\['year'\]/.test(extractFn(PTO, 'readPTOConfig_')) && !/raw\['year'\]|shared\['year'\]/.test(extractFn(PTO, 'readVictoriaPTOConfig_')));
  check('the nightly step runs the year tick', /ptoYearTick_\(\{ nightly: true \}\)/.test(extractFn(PTO, 'checkPTOYearRollover_')));
  const WA = read('WebApp.js');
  check('the PTO tab runs the year housekeeping first', /ptoYearTick_\(\{\}\)/.test(extractFn(WA, 'webGetPTO_')));
  check('routes: pto_close and pto_close_set', /case 'pto_close':\s+return jsonOut_\(webPtoClose_\(e\.parameter\)\)/.test(WA) && /case 'pto_close_set':\s+return jsonOut_\(webPtoCloseSet_\(body\)\)/.test(WA));
  check('the PTO_YEAR state bundle', /PTO_YEAR:\s+\['PTO_CLOSE'\]/.test(read('Settings.js')));
  check('the nightly runs checkYearSetup_', /S\('checkYearSetup_', 3/.test(read('NightlyRunner.js')));

  const BG = read('Budget.js');
  const b = vm.createContext({ Number, String, parseFloat, isFinite, Math });
  vm.runInContext('var BG_HSA_RX_ = /\\bhsa\\b/i; function bgRound_(x){return Math.round(x*100)/100;}\n' + extractFn(BG, 'bgWithHsa_'), b);
  const model = () => ({ ok: true, people: [{ key: 'a', name: 'Ahmed', perYear: 26, deductions: [{ name: 'HSA', key: 'a.hsa', per: 100 }] }] });
  const m1 = run(b, 'bgWithHsa_(' + JSON.stringify(model()) + ', {hsa_annual_2026: "2600"}, "2027")');
  check('Budget in January: 2027 not set up, last year’s plan stays, with setupYear', m1.hsa.year === '2026' && m1.hsa.plan === 2600 && m1.hsa.setupYear === '2027', JSON.stringify(m1.hsa));
  const m2 = run(b, 'bgWithHsa_(' + JSON.stringify(model()) + ', {hsa_annual_2026: "2600", hsa_annual_2027: "3000"}, "2027")');
  check('…once 2027 is set up, it’s 2027', m2.hsa.year === '2027' && m2.hsa.plan === 3000 && m2.hsa.setupYear === null, JSON.stringify(m2.hsa));
  const HA = read('HealthAccounts.js');
  check('the HSA card says when this year isn’t set up', /if \(hsaYear < ty\) hsa\.notSetUp = ty;/.test(extractFn(HA, 'webGetHealthAccounts_')));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
