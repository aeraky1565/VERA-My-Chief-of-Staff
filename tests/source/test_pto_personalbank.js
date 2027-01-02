// Sick / personal that carries over (victoria_pto_personal_resets FALSE): read from Config, labelled, shown but
// never counted toward the pace or the planner's days, and re-anchored in full at the year close. Personal time
// that resets (the default, Ahmed's) works as before. Invented figures.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PTO = read('PTO.js'), PS = read('PTOStrategy.js'), PY = read('PTOYear.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
function fn(src, name) { const s = src.indexOf('function ' + name + '('); if (s === -1) return ''; let d = 0; for (let j = src.indexOf('{', s); j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1); } return ''; }

console.log('\nreading the setting');
{
  const mk = rows => { const c = { String, parseInt, parseFloat, Object, Math, Date, RegExp, readPTOConfigRows_: () => rows, ptoYearNow_: () => 2027, ptoMaxCarry_: v => v == null || v === '' ? null : Number(v) }; vm.createContext(c);
    vm.runInContext(fn(PTO, 'readPTOConfig_') + '\n' + fn(PTO, 'readVictoriaPTOConfig_'), c); return c; };
  const c = mk([['victoria_pto_personal_hours', '817.07'], ['victoria_pto_personal_resets', 'FALSE'], ['pto_personal_hours', '48']]);
  let v = null; try { v = c.readVictoriaPTOConfig_(); } catch (e) { v = { err: e.message }; }
  check('Victoria: hours kept to the hundredth, and it doesn’t reset', v && v.personalHours === 817.07 && v.personalResets === false, JSON.stringify(v && { h: v.personalHours, r: v.personalResets, e: v.err }));
  const c2 = mk([['victoria_pto_personal_hours', '80']]);
  let v2 = null; try { v2 = c2.readVictoriaPTOConfig_(); } catch (e) {}
  check('no setting: it resets, as before', v2 && v2.personalResets === true);
  check('Ahmed reads pto_personal_resets too (default: resets)', /personalResets:\s+!\/\^\(false\|no\|0\)\$\/i\.test\(String\(raw\['personal_resets'\] == null \? 'TRUE' : raw\['personal_resets'\]\)\.trim\(\)\),\n\s+\};?/.test(PTO) || (PTO.match(/personalResets:\s+!\/\^\(false\|no\|0\)\$\/i/g) || []).length === 2);
}

console.log('\nthe pace and the planner');
{
  const stats = fn(PTO, 'computePTOStats_');
  check('banked hours are left out of the pace totals', /var pk = cfg\.personalResets === false \? 0 : 1;/.test(stats) && /totalVacDays   \+ pk \* totalPersHrs   \/ 8/.test(stats) && /usedVacDays    \+ pk \* usedPersHrs/.test(stats));
  check('…and the stats say which it is, with the label', /personalResets: cfg\.personalResets !== false,/.test(stats) && /personalLabel: cfg\.personalResets === false \? 'Sick \/ personal' : 'Personal Time',/.test(stats));
  check('the planner plans with none of it', /personal = bank \? 0 : Math\.floor/.test(PS) && /personal = bank \? 0 : Math\.round/.test(PS) && /personalLeft: v\.cfg && v\.cfg\.personalResets === false \? 0 :/.test(PS));
  check('the carryover words’ total leaves it out', /\(cfg\.personalResets === false \? 0 : Math\.round\(\(Number\(cfg\.personalHours\) \|\| 0\) \/ 8 \* 10\) \/ 10\)/.test(PY));
}

console.log('\nthe year close carries it over in full');
{
  const close = fn(PY, 'ptoCloseCompute_'), write = fn(PY, 'ptoCloseWrite_');
  const c = { String, Number, Math, Object, Logger: { log() {} }, writes: {} };
  c.readVictoriaPTOConfig_ = () => ({ personalHours: 817.07, personalResets: c.__resets, balanceHours: '104.17', balanceDate: '2027-01-01', maxCarryover: null });
  c.getPTOEvents_ = () => ({ events: [{ type: 'PTO-Personal', hours: 16 }, { type: 'PTO-Personal', hours: 4.5 }, { type: 'Vacation', weekdays: 3 }] });
  c.victoriaAccrual_ = () => ({ needsBalance: false, yearEndHours: 120 });
  c.ptoCarryVictoria_ = h => ({ carry: 15, hours: h, left: h, limit: null, forfeit: 0 });
  c.ptoR1_ = n => Math.round(n * 10) / 10;
  c.setPTOConfigValue_ = (k, v) => { c.writes[k] = v; };
  vm.createContext(c); vm.runInContext(close + '\n' + write, c);
  c.__resets = false; const r = c.ptoCloseCompute_('victoria', 2027, null);
  check('what’s left at Dec 31 (817.07 − 20.5)', r.personalLeft === 796.57, JSON.stringify(r));
  c.ptoCloseWrite_({ id: 'victoria', rollKey: 'victoria_pto_rollover_days' }, r);
  check('…becomes next year’s balance', c.writes.victoria_pto_personal_hours === '796.57', JSON.stringify(c.writes));
  c.__resets = true; c.writes = {}; const r2 = c.ptoCloseCompute_('victoria', 2027, null);
  c.ptoCloseWrite_({ id: 'victoria', rollKey: 'victoria_pto_rollover_days' }, r2);
  check('personal time that resets isn’t touched', r2.personalLeft === null && !('victoria_pto_personal_hours' in c.writes), JSON.stringify(c.writes));
}

console.log('\nthe PTO cards');
check('her card is titled Sick / personal, with the banked note', /cfg\.personalResets===false\?"🩺 "\+\(cfg\.personalLabel\|\|"Sick \/ personal"\):"☀️ Personal Time"/.test(APP) && /"Banked: carries over in full each year, not counted in days to plan"/.test(APP));
check('the month line says banked, not unplaced', /stats\.config&&stats\.config\.personalResets===false\n\s+\? React\.createElement\("span",\{className:"foot-pers foot-bank"\}/.test(APP));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
