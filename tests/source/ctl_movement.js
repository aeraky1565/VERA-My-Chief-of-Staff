// Negative controls for test_movement.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_movement_out');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['Neighborhood.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const M = ['Movement.js'], W = ['WebApp.js'], LT = ['docs/dashboard-lite.html'], BOTH = FULL.concat(LT);
const CONTROLS = [
  ["a trip doesn’t skip", swapIn(M, "  if (trip) return 'trip';\n", "")],
  ["Ahmed’s PTO skips Victoria’s sessions", swapIn(M, "if (plan.who !== 'Victoria' && (off.pto", "if ((off.pto")],
  ["holidays don’t skip", swapIn(M, "  if ((off.holidays || {})[iso]) return 'holiday';\n", "")],
  ["anyone’s trip skips everyone", swapIn(M, "return plan.who === 'Both' || !w || w === 'both' || w === plan.who.toLowerCase();", "return true;")],
  ["the nightly re-adds what’s there", swapIn(M, "    if (g && mvText_(r.Note) === mvSig_(p, g)) { series[sk] = r; return; }\n", "")],
  ["the past is deleted too", swapIn(M, "    if (!first || first >= today) { ser.deleteEventSeries(); return; }", "    ser.deleteEventSeries(); return;")],
  ["an overlap isn’t flagged", swapIn(M, "        clash = mvClashWith_(cals, start, end, mine);", "        clash = '';")],
  ["an all-day event counts as an overlap", swapIn(M, "if (ev.isAllDayEvent() || mine[ev.getId()]) continue;", "if (mine[ev.getId()]) continue;")],
  ["Victoria’s sessions land in the gym log", swapIn(M, "var head = plan.who === 'Victoria' ? 'Exercises' : 'EXERCISE';", "var head = 'EXERCISE';")],
  ["Victoria edits Ahmed’s plan", swapIn(M, "function mvCanEdit_(plan, who, owner) { return !!owner || (!!plan && (plan.who === 'Both' || plan.who === who)); }", "function mvCanEdit_(plan, who, owner) { return true; }")],
  ["Victoria makes a plan for Ahmed", swapIn(M, "  if (!owner && plan.who === 'Ahmed') return { error: 'You can make plans for yourself or for both of you.' };\n", "")],
  ["two sessions on one day", swapIn(M, "    if (seen[c.day]) { plan.error = 'One session per day: ' + c.day + ' is there twice.'; return; }\n", "")],
  ["an edit keeps the old times", swapIn(M, "    if (g && mvText_(r.Note) === mvSig_(p, g)) { series[sk] = r; return; }", "    if (g) { series[sk] = r; return; }")],
  ["a series with an end date though the plan has none", swapIn(M, "  if (untilIso) { var p = untilIso.split('-');", "  untilIso = untilIso || '2027-12-31'; if (untilIso) { var p = untilIso.split('-');")],
  ["single events still made", swapIn(M, "      var made = veraCreateSeries_('movement', {", "      var made = veraCreateEvent_('movement', {")],
  ["days off not quieted", swapIn(M, "if (w.skip) { try { if (inst) inst.removeAllReminders(); }", "if (w.skip) { try { }")],
  ["a day off is deleted instead", swapIn(M, "if (w.skip) { try { if (inst) inst.removeAllReminders(); }", "if (w.skip) { try { if (inst) inst.deleteEvent(); }")],
  ["the switch-over leaves the old singles", swapIn(M, "    try { var ev = cal.getEventById(mvText_(r['Event ID'])); if (ev) ev.deleteEvent(); } catch (e) { Logger.log('mvFill_ switch-over: ' + e.message); }", "")],
  ["the switch-over said every night", swapIn(M, "  if (out.replaced && !veraStoreGet_('MV_SERIES_SWITCH')) {", "  if (out.replaced) {")],
  ["a Ramadan day isn't moved", swapIn(M, "        if (inst && (want === 'ramadan' || was === 'ramadan')) {", "        if (false) {")],
  ["reminders not put back", swapIn(M, "if (inst && /^(off|skip):/.test(was)) { try { inst.resetRemindersToDefault(); }", "if (false) { try { }")],
  ["a day off is flagged as an overlap", swapIn(M, "      add.push({ Key: w.key, 'Plan ID': p.id,", "      if (w.skip) { clash = mvClashWith_(cals, start, end, mine); }\n      add.push({ Key: w.key, 'Plan ID': p.id,")],
  ["Did you go? still on a day off", swapIn(['GymTracker.js'], "&& mvDayOff_(dateStr, 'Ahmed')) continue;", "&& false) continue;")],
  ["the evening check-in still on a day off", swapIn(['Reminders.js'], "  if (dayOff) {\n", "  if (false) {\n")],
  ["no repeat line on the card", swapIn(BOTH, "!pl.paused&&pl.repeats&&h('span',{className:'mv-dim mv-repeats'},pl.repeats),", "")],
  ["a new plan takes another’s id", swapIn(M, "plan.id = base; while (taken[plan.id]) plan.id = base + '_' + (++n);", "plan.id = base;")],
  ["import takes one-off workouts", swapIn(M, "if (ev.isAllDayEvent() || mine[ev.getId()] || !ev.isRecurringEvent()) return;", "if (ev.isAllDayEvent() || mine[ev.getId()]) return;")],
  ["ending repeats deletes the past", swapIn(M, "var t0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());", "var t0 = new Date(2000, 0, 1);")],
  ["a Slack note every night", swapIn(M, "    if (st.ym !== ym) {", "    if (true) {")],
  ["no save route", swapIn(W, "case 'movement_save':              return jsonOut_(webMovementSave_(body));", "case 'movement_saved':             return jsonOut_(webMovementSave_(body));")],
  ["no nightly step", swapIn(['NightlyRunner.js'], "    S('mvNightly_', 2, function() { return mvNightly_(); }),", "")],
  ["Ahmed’s plan is editable on lite", swapIn(BOTH, "pl.canEdit&&h('div',{className:'mv-row'}", "h('div',{className:'mv-row'}")],
  ["Victoria can pick Ahmed", swapIn(BOTH, "(owner?['Ahmed','Victoria','Both']:[data.who||'Victoria','Both'])", "['Ahmed','Victoria','Both']")],
  ["no offer to end the old repeats", swapIn(BOTH, "if(series&&series.length&&!f.id)setEndOld(series);", "")],
  ["no import on the full dashboard", swapIn(BOTH, "owner&&!form&&h('div',{className:'mv-card mv-import-card'}", "false&&h('div',{className:'mv-card mv-import-card'}")],
  ["lite’s block drifts", swapIn(LT, "'+ Add a day'", "'+ Add day'")],
  ["Movement follows the Fitness switch", swapIn(BOTH, "{id:'movement',label:'🏋️ Movement',featureKey:'movement'}", "{id:'movement',label:'🏋️ Movement',featureKey:'fitness'}")],
  ["Movement needs Fitness", swapIn(['Features.js'], "steps: ['mvNightly_'], screens: ['health/movement'] },", "steps: ['mvNightly_'], screens: ['health/movement'], needs: 'fitness' },")],
  ["Movement's switch doesn't stop the nightly step", swapIn(['Features.js'], "steps: ['mvNightly_'], screens: ['health/movement'] },", "screens: ['health/movement'] },")],
  ["Ahmed's plan on Joint Chaos by default", swapIn(M, "function mvShared_(plan) { return !plan || plan.who !== 'Ahmed' || !!plan.shared; }", "function mvShared_(plan) { return true; }")],
  ["the shared tick ignored", swapIn(M, "function mvShared_(plan) { return !plan || plan.who !== 'Ahmed' || !!plan.shared; }", "function mvShared_(plan) { return !plan || plan.who !== 'Ahmed'; }")],
  ["a Both plan on Ahmed's calendar", swapIn(M, "function mvShared_(plan) { return !plan || plan.who !== 'Ahmed' || !!plan.shared; }", "function mvShared_(plan) { return !!plan && !!plan.shared; }")],
  ["moving calendars leaves the old series", swapIn(M, "].concat(mvShared_(plan) ? [] : ['own'])); }", "]); }")],
  ["the shared tick not saved", swapIn(M, "Added: today, Shared: plan.shared ? 'Yes' : '',", "Added: today, Shared: '',")],
  ["no shared tick in the form", swapIn(BOTH, "f.who==='Ahmed'&&h('label',{className:'mv-check'},h('input',{type:'checkbox',className:'mv-shared'", "false&&h('label',{className:'mv-check'},h('input',{type:'checkbox',className:'mv-shared'")],
  ["days at the same time not combined", swapIn(M, "    var k = s.time + '|' + s.minutes;\n", "    var k = s.id;\n")],
  ["a combined event titled for one day", swapIn(M, "function mvGroupTitle_(plan, g) { return g.sessions.length === 1 ? mvTitle_(plan, g.sessions[0]) : mvTitle_(plan, { title: '' }); }", "function mvGroupTitle_(plan, g) { return mvTitle_(plan, g.sessions[0]); }")],
  ["a combined event with one day's exercises", swapIn(M, "  if (g.sessions.length === 1) return mvDesc_(plan, g.sessions[0]);\n  var lines", "  return mvDesc_(plan, g.sessions[0]);\n  var lines")],
  ["no Movement on lite", swapIn(LT, "sub === 'movement' ? <MovementView", "sub === 'movementx' ? <MovementView")],
  ["take-off mode is ignored", swapIn(M, "(p.offMode === 'remove' ? 'cut:' : 'off:') + w.skip", "'off:' + w.skip")],
  ["a day off isn't taken off", swapIn(M, "        try { if (inst) inst.deleteEvent(); } catch (e) { Logger.log('mvFill_ take off: ' + e.message); }\n", "")],
  ["a taken-off day never comes back", swapIn(M, "      } else if (/^cut:/.test(was)) {", "      } else if (false) {")],
  ["the setting isn't saved", swapIn(M, ", 'Days Off': plan.offMode === 'remove' ? 'Remove' : '' };", " };")],
  ["a put-back day outlives its series", swapIn(M, "      if (own && own !== mvText_(r['Event ID'])) {", "      if (false) {")],
  ["no take-off line in the message", swapIn(M, "  if (r.cut && r.cut.length) bits.push(", "  if (false) bits.push(")],
  ["the form has no keep/take-off choice", swapIn(BOTH, "[['keep','Keep them on the calendar, just quiet'],['remove','Take them off the calendar']]", "[['keep','Keep them on the calendar, just quiet']]")],
  ["an edit forgets the choice", swapIn(BOTH, "skip:pl.skip,offMode:pl.offMode||'keep',", "skip:pl.skip,")],
];
const T = 'test_movement.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name);
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
