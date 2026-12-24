// #316 PTO: "What happens when you save" for accepting a break (Accept asks first), changing how VERA
// plans (the breaks added and dropped), and setting last year's carryover by hand in January. Each card
// comes from the code the save runs, and the save's message repeats it. Invented breaks and balances.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const PS = read('PTOStrategy.js'), PY = read('PTOYear.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
function fnSrc(src, name) { const a = src.indexOf('function ' + name + '('); if (a === -1) throw new Error('not found: ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', a)); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); }
const ctx = code => { const c = { Logger: { log() {} }, JSON, Math, Date, String, Number, Object, Array }; vm.createContext(c); vm.runInContext(code, c); return c; };
const pick = v => (PS.match(new RegExp('var ' + v + ' = [^\\n]+')) || [''])[0];
const c = ctx([pick('PTS_SLOTS_'), pick('PTS_PEOPLE_'), pick('PTS_SLOT_WORDS_')].join('\n') + '\n' + ['ptsShort_', 'ptsAcceptLines_', 'ptsPlanDiffLines_'].map(n => fnSrc(PS, n)).join('\n'));

console.log('\naccepting a break');
{
  const br = { id: 'joint:2027-02-12', label: 'Presidents’ Day long weekend', who: 'joint', start: '2027-02-12', end: '2027-02-16', days: 5, slot: 'longWeekend',
    pto: { ahmed: ['2027-02-12', '2027-02-16'], victoria: ['2027-02-12', '2027-02-16'] } };
  const names = { ahmed: 'Ahmed', victoria: 'Victoria' };
  const l = c.ptsAcceptLines_(br, names, { longWeekend: 1 }, [{ label: 'Ski trip', start: '2027-02-14', end: '2027-02-15' }, { label: 'Far', start: '2027-06-01', end: '2027-06-05' }]);
  check('the card: the calendar event, the PTO each, the request at work, the slot, the overlap in amber', J(l) === J(['🌴 “Time off: Presidents’ Day long weekend” goes on the VERA calendar, Feb 12 – Feb 16', 'PTO: 2 days each (Feb 12, Feb 16)', 'It’s VERA’s note, not the request: ask for the days at work', 'Fills one of your 3 long weekends (2 of 3 now)', { t: 'Overlaps “Ski trip” (Feb 14 – Feb 15) already on the calendar', warn: true }]), J(l));
  const one = c.ptsAcceptLines_(Object.assign({}, br, { who: 'ahmed', pto: { ahmed: ['2027-02-12'] }, slot: 'bigPivot' }), names, { bigPivot: 1 }, []);
  check('one person’s break names them; a slot already full says so', one[1] === 'PTO: Ahmed 1 day (Feb 12)' && one[3] === 'One more big break than the 3-2-1 plans for (2 of 1)', J(one));
  check('no PTO: weekends and holidays only, no request line', J(c.ptsAcceptLines_(Object.assign({}, br, { pto: {}, slot: '' }), names, {}, []).slice(1)) === J(['No PTO: the days off are weekends and holidays']));
  check('gone from the plan: said in amber', J(c.ptsAcceptLines_(null)) === J([{ t: 'That break isn’t in the plan any more', warn: true }]));
  const acc = fnSrc(PS, 'webPtoPlanAccept_');
  check('the route: a preview writes nothing and makes no event; the save returns the same lines', acc.indexOf('if (b.preview) return { ok: true, preview: true, lines: ptsAcceptPreview_(id, year, c) };') !== -1 && acc.indexOf('if (b.preview)') < acc.indexOf('veraLocked_(') && /lines: eventId \? acceptLines :/.test(acc));
  check('the calendar out of reach: the message says so in amber', /\[\{ t: 'The VERA calendar couldn’t be reached: it’s in the plan, but not on the calendar', warn: true \}\]\.concat\(acceptLines\.slice\(1\)\)/.test(acc));
}

console.log('\nchanging how VERA plans');
{
  const b = { year: 2027, picks: [{ id: 'a', label: 'Week in August', days: 9, pto: { ahmed: [1, 2, 3, 4, 5], victoria: [1, 2, 3, 4, 5] } }, { id: 'k', label: 'Kept', days: 4, pto: { ahmed: [1], victoria: [1] } }, { id: 'acc', label: 'Accepted one', status: 'accepted', days: 4, pto: { ahmed: [1], victoria: [1] } }] };
  const a = { year: 2027, picks: [{ id: 'k', label: 'Kept', days: 4, pto: { ahmed: [1], victoria: [1] } }, { id: 'm', label: 'MLK weekend', days: 3, pto: { ahmed: [1], victoria: [1] } }, { id: 'j', label: 'Juneteenth bridge', days: 4, pto: { ahmed: [1, 2], victoria: [1, 2] } }] };
  const l = c.ptsPlanDiffLines_(b, a, { ahmed: 'Ahmed', victoria: 'Victoria' });
  check('the card: added and dropped by name, PTO each, days off; accepted breaks aren’t “dropped”', J(l) === J(['The 2027 plan changes: 2 breaks added (MLK weekend, Juneteenth bridge), 1 dropped (Week in August)', 'PTO in the plan: Ahmed 7 → 4 days, Victoria 7 → 4 days', 'Days off from it: 17 → 11', 'Breaks you’ve already accepted stay as they are']), J(l));
  check('no change: it says the plan stays the same', J(c.ptsPlanDiffLines_(a, a, {})) === J(['The 2027 plan stays the same']));
  const set = fnSrc(PS, 'webPtoStrategySettings_');
  check('the route: a preview compares the plans and writes nothing; the save returns the lines', set.indexOf('if (b.preview) return { ok: true, preview: true, lines: diff };') !== -1 && set.indexOf('if (b.preview)') < set.indexOf("setConfigRow_('pto_strategy'") && /diff = ptsPlanDiffLines_\(ptsPlan_\(ptsInputs_\(y, today, ptsSettingsRead_\(\)\)\), ptsPlan_\(ptsInputs_\(y, today, clean\)\), names\);/.test(set) && /lines: diff \}\);/.test(set));
}

console.log('\nsetting last year’s carryover');
{
  const p = ctx(fnSrc(PY, 'ptoR1_') + '\n' + fnSrc(PY, 'ptoCloseLines_'));
  check('Ahmed: this year’s days and the carryover, and it’s final', J(p.ptoCloseLines_({ id: 'ahmed', name: 'Ahmed' }, 2027, 5, 7, 27)) === J(['Ahmed’s 2027 days: 27 → 29 (carryover 5 → 7)', 'Final from now on: VERA stops working out his 2026 close']));
  check('Victoria: her Dec 31 balance in hours follows', J(p.ptoCloseLines_({ id: 'victoria', name: 'Victoria' }, 2027, 3, 7, null)) === J(['Victoria’s carryover into 2027: 3 days → 7 days', 'Final from now on: VERA stops working out her 2026 close', 'Her Dec 31 balance follows: 7 days = 56 hours']));
  check('the same number: it says it stays', p.ptoCloseLines_({ id: 'ahmed', name: 'Ahmed' }, 2027, 5, 5, 27)[0] === 'Ahmed’s carryover stays 5 days');
  const cs = fnSrc(PY, 'webPtoCloseSet_');
  check('the route: a preview writes nothing; the save returns the lines', cs.indexOf('if (body.preview) return { ok: true, preview: true, lines: lines };') !== -1 && cs.indexOf('if (body.preview)') < cs.indexOf('setPTOConfigValue_(p.rollKey') && /return Object\.assign\(webPtoClose_\(\{\}\), \{ lines: lines \}\);/.test(cs));
}

console.log('\nthe screens');
{
  const blk = s => s.slice(s.indexOf('function PsPick('), s.indexOf('// ---- end PtoStrategyView ----'));
  check('the PTO planner is the same in both dashboards', blk(APP).length > 5000 && blk(APP) === blk(LITE));
  check('Accept asks first, with the card; Accept there saves', /onClick:function\(\)\{if\(apiUrl\)setAsk\(true\);else act\('pto_plan_accept'/.test(APP) && /h\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,body:\{action:'pto_plan_accept',id:c\.id,year:plan\.year\}\}\)/.test(APP) && /className:'ps-accept-go',style:PS_BTN_ON,disabled:busy,onClick:function\(\)\{setAsk\(false\);act\('pto_plan_accept'/.test(APP));
  check('every pick gets the address it previews with', (() => { const segs = blk(APP).split('h(PsPick,{').slice(1); return segs.length === 5 && segs.every(x => x.slice(0, x.indexOf(')')).indexOf('apiUrl:apiUrl,apiToken:apiToken') !== -1); })());
  check('a planning style asks first, with the card, before it re-plans', /onClick:function\(\)\{setPend\(k\);\}/.test(APP) && /h\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,body:\{action:'pto_strategy_settings',preset:pend,overrides:psKeepOverrides_\(st\),year:year\}\}\)/.test(APP) && !/onClick:function\(\)\{saveSettings\(k,psKeepOverrides_\(st\),false\);\}/.test(APP));
  check('the carryover shows its card while you type', /h\(SavePreview,\{apiUrl:apiUrl,apiToken:apiToken,body:\{action:'pto_close_set',person:p\.id,carry:v\}\}\)/.test(APP));
  check('the messages after use the save’s lines', /setMsg\(r&&r\.lines&&r\.lines\.length\?'Done: '\+sfLinesText_\(r\.lines\)\.join\('; '\)\+'\.':done\)/.test(APP) && /'Re-planned: '\+sfLinesText_\(d\.lines\)/.test(APP) && /'Saved: '\+sfLinesText_\(r\.lines\)/.test(APP));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
