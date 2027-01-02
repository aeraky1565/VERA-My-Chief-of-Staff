// Negative controls for test_employers.js: break ONE rule of Career › Employer profiles and
// confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_employers_out');
const FILES = ['Employers.js', 'PTOStrategy.js', 'WebApp.js', 'NightlyRunner.js', 'FamilyPlanning.js', 'Career.js', 'Neighborhood.js', 'FlagsTasks.js', 'docs/app.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const T = 'test_employers.js', E = 'Employers.js';
const CONTROLS = [
  ['a Sunday holiday not moved to Monday', E, "if (w === 0) out[ptsAdd_(iso, 1)] = true; else if (w !== 6) out[iso] = true;", "out[iso] = true;"],
  ['a Saturday holiday taken on Friday', E, "if (w === 0) out[ptsAdd_(iso, 1)] = true; else if (w !== 6) out[iso] = true;", "if (w === 0) out[ptsAdd_(iso, 1)] = true; else if (w === 6) out[ptsAdd_(iso, -1)] = true; else out[iso] = true;"],
  ['no weekend or holiday move', E, "var step = rule === 'after' ? 1 : -1, d = iso;", "var step = rule === 'after' ? 1 : -1, d = iso; return d;"],
  ['“after” ignored', E, "var step = rule === 'after' ? 1 : -1", "var step = -1"],
  ['every 2 weeks not counted back before the anchor', E, "var k = Math.floor(ptsDays_(d, from) / gap);", "var k = Math.max(0, Math.floor(ptsDays_(d, from) / gap));"],
  ['a date past the month’s end not clamped', E, "ptsYmd_(y, m, Math.min(Number(v), last))", "ptsYmd_(y, m, Number(v))"],
  ['“last” read as a number', E, "  var s = empText_(v).toLowerCase();\n  if (s === 'last'", "  var s = empText_(v).toLowerCase().replace(/(st|nd|rd|th)$/, '');\n  if (s === 'last'"],
  ['the same date twice allowed', E, "if (s.schedule === 'semimonthly' && empDayOf_(s.pay1) === empDayOf_(s.pay2)) return", "if (false) return"],
  ['past Pay Days deleted', E, "    if (d < today) { if (oldCal === cal) keep[d] = ev[d]; return; }", ""],
  ['past Pay Days forgotten (made again every night)', E, "if (d < today) { if (oldCal === cal) keep[d] = ev[d]; return; }", "if (d < today) { return; }"],
  ['history before upcoming', E, "add = missing.filter(function(d) { return d >= today; }).sort().concat(missing.filter(function(d) { return d < today; }).sort().reverse());", "add = missing.sort();"],
  ['no nightly cap', E, "plan.add.slice(0, EMP_MAX_ADDS_).forEach", "plan.add.forEach"],
  ['a Jan 1 payday counts toward its own year', E, "return d.slice(5) === '01-01' ? { y: y - 1, m: 12 } : { y: y, m: m };", "return { y: y, m: m };"],
  ['history starts before the first paycheck', E, "if (e.schedule === 'biweekly' && ptsIsIso_(e.payFrom) && e.payFrom > f) f = e.payFrom;", ""],
  ['no history: upcoming only', E, "  var from = empFrom_(e, today), to = ptsAdd_(today, EMP_AHEAD_DAYS_);", "  var from = today, to = ptsAdd_(today, EMP_AHEAD_DAYS_);"],
  ['the alert left on', E, "try { if (r.event && r.event.removeAllReminders) r.event.removeAllReminders(); } catch (er) {}", ""],
  ['no word about the rest of the history', E, "(out.res.later ? '; ' + out.res.later + ' earlier ones go on over the next nights.' : '.')", "'.'"],
  ['the details lose the year count', E, "'\\nPaycheck ' + c.nYear + ' of ' + c.ofYear + ' in ' + c.year +", "'' +"],
  ['a 60-date limit on the schedule', E, "for (var n = 0; n < 1000 && d <= to; n++, d = ptsAdd_(d, gap))", "for (var n = 0; n < 60 && d <= to; n++, d = ptsAdd_(d, gap))"],
  ['a changed calendar not noticed', E, "if (oldCal !== cal || !want[d])", "if (!want[d])"],
  ['every CONFIG field rewritten', E, "if (v !== have) out.push", "out.push"],
  ['the office-days goal not written', E, "veraStateSet_('WORKDAYS', { WD_USUAL: st.WD_USUAL || 'none', WD_GOAL: String(g) });", ""],
  ['no word when there’s no calendar', E, ": out.res.status === 'no-calendar' ? ' Paydays saved; none on a calendar until you pick '", ": out.res.status === 'no-calendar' ? ' Saved, pick '"],
  ['a missing calendar not flagged amber', E, "bad: !!(out.res && out.res.status === 'not-found')", "bad: false"],
  ['a new job doesn’t end the old one', E, "prevActive.ended = endOld;", ""],
  ['a new job needs no start date', E, "if (!base && e.kind === 'Employer' && empActive_(list, e.person, today) && !e.started) return", "if (false) return"],
  ['pending settings never applied', E, "var said = empApplyCfg_(p, act.saved.values || {});", "var said = [];"],
  ['the old job keeps no copy', E, "if (prev) { prev.saved = { values: empSnapshot_(p) };", "if (false) { prev.saved = { values: empSnapshot_(p) };"],
  ['a side hustle gets paydays', E, "if (e.kind === 'Side hustle') { e.schedule = '';", "if (false) { e.schedule = '';"],
  ['removing keeps the events', E, "if (ev) { ev.deleteEvent(); removed++; } } catch (err) { Logger.log('webEmployerDelete_", "if (ev) { removed++; } } catch (err) { Logger.log('webEmployerDelete_"],
  ['links lose their kind', E, "kind: m ? m[1].toLowerCase() : ''", "kind: ''"],
  ['the event doesn’t name the company', E, "title: '💵 Pay Day · ' + e.company", "title: '💵 Payday'"],
  ['anyone can save', 'WebApp.js', "return jsonOut_(peopleOwnerOnly_() || webEmployerSave_(body));", "return jsonOut_(webEmployerSave_(body));"],
  ['no nightly top-up', 'NightlyRunner.js', "S('empNightly_', 3, function() { empNightly_(); })", "S('empNightlyX_', 3, function() { })"],
  ['Family Planning ignores the profile', 'FamilyPlanning.js', "var id = empLeaveLinkId_(p); if (id)", "var id = ''; if (id)"],
  ['Career ignores the active employer', 'Career.js', "var company = String(activeEmployer || '').trim() || (cur && cur.company) || '';", "var company = (cur && cur.company) || '';"],
  ['no color setting for Pay Days', 'Neighborhood.js', "{ k: 'paydays', l: 'Pay days (Employer profiles)', d: '9' }", "{ k: 'payday', l: 'Pay days', d: '9' }"],
  ['Pay Days not Blueberry', 'Neighborhood.js', "{ k: 'paydays', l: 'Pay days (Employer profiles)', d: '9' }", "{ k: 'paydays', l: 'Pay days (Employer profiles)', d: '10' }"],
  ['the Resources picker drops the employer', 'docs/app.js', "tags:empTagsWith(form.tags,form.emp,form.kind)});delete submitForm.emp;", "tags:form.tags});delete submitForm.emp;"],
  ['a kind tag left after unlinking', 'docs/app.js', "if(emp&&kind)extra.push('kind:'+kind);", "if(kind)extra.push('kind:'+kind);"],
  ['the current rung not marked reached', 'Career.js', "if (cur) { cur.status = 'reached'; cur.end = cur.end || plan.endYm || ''; }", "if (cur) { cur.end = cur.end || plan.endYm || ''; }"],
  ['close is not the default', 'Career.js', "var c = ch[r.id] || 'close';", "var c = ch[r.id] || 'target';"],
  ['a kept target keeps its company', 'Career.js', "else if (c === 'target') { r.moveType = 'external'; r.company = ''; }", "else if (c === 'target') { r.moveType = 'external'; }"],
  ['another company’s rungs closed too', 'Career.js', "return co ? !!old && co === old : r.moveType !== 'external';", "return co ? true : r.moveType !== 'external';"],
  ['no-company rungs ignored', 'Career.js', "return co ? !!old && co === old : r.moveType !== 'external';", "return co ? !!old && co === old : r.moveType === 'internal';"],
  ['a closed rung forgets whose it was', 'Career.js', "if (!String(r.company || '').trim()) r.company = String(plan.oldCompany || '').trim();", ""],
  ['the new job on no track', 'Career.js', "track: cur ? cur.track : '', status: 'current'", "track: '', status: 'current'"],
  ['a later start written now', 'Career.js', "if (start && start > today && b.employerId && typeof empSetPendingLadder_ === 'function') {", "if (false) {"],
  ['closed not a status', 'Career.js', "var CAR_RUNG_STATUSES_        = ['reached', 'current', 'next', 'future', 'closed'];", "var CAR_RUNG_STATUSES_        = ['reached', 'current', 'next', 'future'];"],
  ['the career data hides the employer', 'Career.js', "employer: typeof empActiveCompany_ === 'function' ? empActiveCompany_('Ahmed') : '',", "employer: '',"],
  ['anyone can switch the ladder', 'WebApp.js', "return jsonOut_(peopleOwnerOnly_() || webCareerLadderSwitch_(body));", "return jsonOut_(webCareerLadderSwitch_(body));"],
  ['the pending switch never written', E, "if (act.saved.ladder && typeof carApplyLadderSwitch_ === 'function') {", "if (false) {"],
  ['a flag even when it matches', E, "if (!a || !c || a === c) return out;", "if (!a || !c) return out;"],
  ['the flag kind unknown', 'FlagsTasks.js', "{ prefix: 'LADDER|',", "{ prefix: 'LADDERX|',"],
  ['closed rungs always on the map', 'docs/app.js', "(r.status==='next'||r.status==='future'||(past&&r.status==='closed'))", "(r.status==='next'||r.status==='future'||r.status==='closed')"],
  ['the map doesn’t name the company', 'docs/app.js', "var coName=data.employer||(cur&&cur.company)||'';", "var coName='';"],
  ['closed rungs in the Ladder list', 'docs/app.js', "var reached=ladder.filter(function(r){return r.status==='reached'||r.status==='closed';});", "var reached=ladder.filter(function(r){return r.status==='reached';});"],
].map(c => [c[0], b => ({ [c[1]]: swap(b[c[1]], c[2], c[3]) }), T]);

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0], test = c[2];
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch;
  try { patch = c[1](BASE); }
  catch (e) { console.log('\n=== CONTROL: ' + name); console.log('  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  const changed = [];
  Object.keys(files).forEach(f => {
    if (files[f] !== BASE[f]) changed.push(f);
    const dest = path.join(OUT, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, files[f]);
  });
  const env = Object.assign({}, process.env, { VERA_ROOT: OUT });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).map(s => s.replace(/^  FAIL /, '').trim().split('  — ')[0]);
  const crashed = r.status !== 0 && fails.length === 0;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (!changed.length) { console.log('  !! MUTATION DID NOT APPLY — vacuous'); allBit = false; return; }
  if (crashed)         { console.log('  !! CRASHED with no clean assertion failure'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails.length)   { console.log('  !! NOTHING BIT (patched: ' + changed.join(', ') + ')'); allBit = false; return; }
  console.log('  ' + fails.length + ' bit:');
  fails.slice(0, 3).forEach(f => console.log('    - ' + f));
  if (fails.length > 3) console.log('    … and ' + (fails.length - 3) + ' more');
});

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
