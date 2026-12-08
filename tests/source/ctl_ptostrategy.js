// Negative controls for #248: revert ONE rule at a time and confirm test_ptostrategy.js (or the
// browser test, test_ptostrategy_ui.js) catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_ptostrategy');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swap = (src, from, to) => { if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); return src.split(from).join(to); };
const S = 'PTOStrategy.js', NODE = 'test_ptostrategy.js', UI = 'test_ptostrategy_ui.js';
const one = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ 'docs/app.js': swap(b['docs/app.js'], from, to), 'docs/index.html': swap(b['docs/index.html'], from, to), 'docs/dashboard-lite.html': swap(b['docs/dashboard-lite.html'], from, to) });
const CONTROLS = [
  ['the email says "get N off" again', one(S, "' → <b>' + c.days + ' days off in a row</b>, '", "', get ' + c.days + ' off, '"), NODE],
  ['the email drops the span of days off', one(S, "ptsNiceDate_(c.start) + ' – ' + ptsNiceDate_(c.end) + ", ""), NODE],
  ['Upcoming Travel nested inside the Holidays card again', b => { const f = "h.label))))),(upcomingTravel||[]).length>0&&", t = "h.label)))),(upcomingTravel||[]).length>0&&", f2 = "React.createElement(DaysAway,{n:t.daysAway}))))));}", t2 = "React.createElement(DaysAway,{n:t.daysAway})))))));}";
    return { 'docs/app.js': swap(swap(b['docs/app.js'], f, t), f2, t2), 'docs/index.html': swap(swap(b['docs/index.html'], f, t), f2, t2) }; }, 'test_ptoyear_ui.js'],
  ['the lite Time off card asks for the default (next) year again', ui("else if(compact)q.year=new Date().getFullYear();", ";"), 'test_ptoyear_ui.js'],
  ['the lite Time off card starts folded', ui("return localStorage.getItem('vera_lite_timeoff_open')!=='0';", "return localStorage.getItem('vera_lite_timeoff_open')==='1';"), 'test_ptoyear_ui.js'],
  ['PTO Events open by default again', b => { const f = "try{return localStorage.getItem(storeKey)==='1';}catch(e){return false;}", t = "try{return localStorage.getItem(storeKey)!=='0';}catch(e){return true;}"; return { 'docs/app.js': swap(b['docs/app.js'], f, t), 'docs/index.html': swap(b['docs/index.html'], f, t) }; }, 'test_ptoyear_ui.js'],
  ['Ahmed is assumed the federal list again', one(S, "function ptsAssumedHolidays_(pid, y) { return ptsVerizonHolidays_(y); }", "function ptsAssumedHolidays_(pid, y) { return ptsFederalHolidays_(y); }"), NODE],
  ['Victoria back on the federal list', one(S, "function ptsAssumedHolidays_(pid, y) { return ptsVerizonHolidays_(y); }", "function ptsAssumedHolidays_(pid, y) { return pid === 'ahmed' ? ptsVerizonHolidays_(y) : ptsFederalHolidays_(y); }"), NODE],
  ['Verizon’s list loses the Friday after Thanksgiving', one(S, "  put(ptsAdd_(tg, 1), 'Day after Thanksgiving');\n", ''), NODE],
  ['New Year’s (V) not a holiday on the work calendar', one('PTO.js', "(raw['holiday_keywords'] || 'Day,Holiday,Floating,Closure,New Year')", "(raw['holiday_keywords'] || 'Day,Holiday,Floating,Closure')"), NODE],
  ['the work calendar’s holidays used again', one(S, "holidays: ptsAssumedHolidays_(p.id, year), assumed: assumed,", "holidays: Object.keys(got.holidays).length >= 3 ? got.holidays : ptsAssumedHolidays_(p.id, year), assumed: assumed,"), NODE],
  ['the plan announced from October again', one(S, "  return today >= t;\n}", "  return today >= t || String(today).slice(5, 7) >= '10';\n}"), NODE],
  ['a pay day counted as a holiday', one('PTO.js', "    if (/\\bpay[\\s-]?day\\b/.test(titleLower)) return false;\n", ''), 'test_ptosnapshot.js'],
  ['Saturday holidays not moved to Friday', one(S, "return w === 6 ? ptsAdd_(iso, -1) : w === 0 ? ptsAdd_(iso, 1) : iso;", "return w === 0 ? ptsAdd_(iso, 1) : iso;"), NODE],
  ['a break can start a day early for free', one(S, "    if (allOff(ptsAdd_(s, -1))) continue;                  // could start a day earlier for free\n", ''), NODE],
  ['breaks over a locked trip', one(S, "if (ptsInRanges_(s, e, p.busy) || ptsInRanges_(s, e, p.blackouts)) { ok = false; break; }", "if (ptsInRanges_(s, e, p.blackouts)) { ok = false; break; }"), NODE],
  ['no maxPto', one(S, "        if (days.length > maxPto) { ok = false; break; }\n", ''), NODE],
  ['January PTO counted in this year', one(S, "          if (d.slice(0, 4) !== year) { ok = false; break; }   // PTO next January belongs to next year's plan\n", ''), NODE],
  ['joint cost is the cheaper person', one(S, "pto[p.id] = days; any += days.length; worst = Math.max(worst, days.length);", "pto[p.id] = days; any += days.length; worst = worst ? Math.min(worst, days.length) : days.length;"), NODE],
  ['the buffer is spent', one(S, "    left[p.id] = total - (b.booked || 0) - reserved - buffer - keep;", "    left[p.id] = total - (b.booked || 0) - reserved - keep;"), NODE],
  ['pencilled trips not held', one(S, "    reserves.push(r);\n", ''), NODE],
  ['accepted breaks dropped', one(S, "    spend(c); chosen.push(c); ids[id] = true;\n    membersOf(c)", "    ids[id] = true;\n    membersOf(c)"), NODE],
  ['skipped breaks shown', one(S, "  if (st.skips === 'hidden') ordered = ordered.filter", "  if (false) ordered = ordered.filter"), NODE],
  ['no top-up (personal time and accruals lost)', one(S, "  if (st.mode !== 'all') people.forEach(function(p) {\n    var need = roll(p), guard = 0;", "  if (false) people.forEach(function(p) {\n    var need = roll(p), guard = 0;"), NODE],
  ['accruals never lost (no cap)', one(S, "    var l = Math.max(0, Math.min(a, before + a - cap));", "    var l = 0;"), NODE],
  ['personal time on the earliest days', one(S, "      var vacDates = dates.slice(0, Math.max(0, dates.length - personalUsed));", "      var vacDates = dates.slice(personalUsed);"), NODE],
  ['next January’s accrual ignored', one(S, "      b.lostNextJan = b.capCarry == null ? 0 : Math.max(0, b.rollsOver - b.capCarry);", "      b.lostNextJan = 0;"), NODE],
  ['a blank buffer becomes zero', one(S, "  var num = function(v, lo, hi) { if (v === '' || v === null || v === undefined) return null;", "  var num = function(v, lo, hi) {"), NODE],
  ['request flags ignore the long lead', one(S, "var lead = (days.length >= 5 ? st.leadWeeksLong : st.leadWeeks) * 7", "var lead = st.leadWeeks * 7"), NODE],
  ['request flags stay once it’s on the work calendar', one(S, "if (today < by || today > first || !pending(c, pid)) return;", "if (today < by || today > first) return;"), NODE],
  ['plan announced before the trigger', one(S, "  return today >= t;\n}", "  return true;\n}"), NODE],
  ['Accept twice makes two events', one(S, "    if (saved[id] && saved[id].status === 'accepted') return { ok: true, id: id, already: true };\n", ''), NODE],
  ['no Away mode on the day', one(S, "if (s.status === 'accepted' && s.away && s.start === today && typeof awaySet_ === 'function')", "if (false)"), NODE],
  ['an accepted break can be skipped', one(S, "    if (saved[id] && saved[id].status === 'accepted') return { ok: false, error: 'Remove it first; it’s accepted' };\n", ''), NODE],
  ['picks by value, not date', one(S, "  var picks = chosen.slice().sort(function(a, b) { return a.start < b.start ? -1 : 1; });", "  var picks = chosen.slice().sort(ptsRank_);"), NODE],
  ['the Victoria pill shows his breaks too', ui("function psShows_(c,f){return !f||f==='all'||c.who===f||(f!=='joint'&&c.who==='joint');}", "function psShows_(c,f){return true;}"), UI],
  ['the take-by steps never ticked', ui("(t.met?'✓ ':'✗ ')", "('✗ ')"), UI],
  ['Advanced sends every field', ui("var o={};Object.keys(dirty).forEach(function(k){", "var o={minRatio:st.minRatio};Object.keys(dirty).forEach(function(k){"), UI],
  ['lite shows Skip', ui("!compact&&h('button',{className:'ps-skip'", "h('button',{className:'ps-skip'"), UI],
  ['an accepted break has no request date', ui("h('div',null,'🏢 Request it at work by ',h('b',null,psNice_(psRequestBy_(c,st)))", "h('div',null,'🏢 Request it at work'"), UI],
  // The grid fills only days that cost PTO
  ['a trip’s weekend is filled again', ui("soft=(k==='l'||k==='p'||k==='w')&&psFree_(plan,iso);", "soft=false;"), NODE],
  ['holidays don’t count as free', ui("return w===0||w===6||(plan.people||[]).some(function(p){return!!(p.holidays||{})[iso];});}", "return w===0||w===6;}"), NODE],
  ['the outline isn’t explained', ui("'outline: a holiday during a trip (no PTO)'", "''"), NODE],
  // The current year: PTO taken and booked ahead
  ['every PTO day is booked ahead, none taken', one(S, "out[d] = d < today ? 't' : 'b';", "out[d] = 'b';"), NODE],
  ['weekends and holidays marked as PTO', one(S, "if (d.slice(0, 4) === String(year) && !ptsOff_(person, d)) out[d]", "if (d.slice(0, 4) === String(year)) out[d]"), NODE],
  ['this year back to the remaining balance (no taken / booked ahead)', one(S, "taken = v.usage.taken; ahead = v.usage.ahead; }", "}"), NODE],
  ['Together shows any PTO day', ui("(filter==='joint'?ppl.length>1&&x.ids.length===ppl.length:", "(filter==='joint'?true:"), UI],
  ['the past isn’t dimmed', ui("dim=past?{opacity:pt&&pt.s==='t'?0.9:0.38}:{}", "dim={}"), UI],
  ['Already booked still shown for this year', ui("[['Taken so far','taken',-1,true,false,true],['Booked ahead','ahead',-1,true,false,true]]:[['Already booked','booked',-1]]", "[['Already booked','booked',-1]]:[['Already booked','booked',-1]]"), UI],
  ['no balance line', ui("names.some(function(p){return (bud[p.id]||{}).balance!=null;})&&h('div',{className:'ps-balance'", "false&&h('div',{className:'ps-balance'"), UI],
  ['weekends marked in the year grid again', ui("for(var d=a;d<=b;d=psAdd_(d,1)){if(psWeekend_(d))continue;", "for(var d=a;d<=b;d=psAdd_(d,1)){"), UI],
  ['weekend PTO marked in the year grid again', ui("Object.keys(p.pto||{}).forEach(function(d){if(psWeekend_(d))return;var x=m[d]", "Object.keys(p.pto||{}).forEach(function(d){var x=m[d]"), UI],
];
let allBit = true;
// The dashboard controls drive a real browser. The CI job that runs controls has none (the
// browser job runs the screens themselves), so there they are skipped and said so; locally they run.
const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();
CONTROLS.forEach(([name, mut, test]) => {
  if (/_ui\.js$/.test(test) && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = (out.match(/^  FAIL .*$/gm) || []).length;
  console.log('\n=== CONTROL: ' + name + '  (' + test + ')');
  if (r.status !== 0 && !fails) { console.log('  !! CRASHED'); console.log(out.split('\n').slice(-6).join('\n')); allBit = false; return; }
  if (!fails) { console.log('  !! NOTHING BIT'); allBit = false; return; }
  console.log('  ' + fails + ' bit');
});
fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + (allBit ? 'ALL CONTROLS BIT' : 'SOME CONTROLS DID NOT BITE'));
process.exit(allBit ? 0 : 1);
