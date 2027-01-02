// Negative controls for test_weekendopentime.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_weekendopentime_out');
const NAMES = ['WeekendOpenTime.js', 'WeekendPlanner.js', 'PTOStrategy.js'];
const BASE = {}; NAMES.forEach(n => { BASE[n] = fs.readFileSync(path.join(SRC_DIR, n), 'utf8'); });
const swap = (file, from, to) => b => { if (b[file].indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70)); const o = {}; o[file] = b[file].split(from).join(to); return o; };
const D = 'WeekendOpenTime.js', P = 'WeekendPlanner.js';
const CONTROLS = [
  ['fallback window not labelled', swap(D, "text: wotWxText_(p) + fb, part: p", "text: wotWxText_(p), part: p")],
  ['fallback tile not labelled', swap(D, "if (w.basis === 'home-fallback') sub = (sub ? sub + ' · ' : '') + 'home’s weather';", "")],
  ['an evening plan blocks the afternoon', swap(D, "return a < P.to && b > P.from;", "return a < P.to + 6 && b > P.from;")],
  ['a travel day gets a window', swap(D, "    if (d.travel) return;\n", "")],
  ['all-day events block the day', b => { const o = swap(D, "return !e.isAllDay && String(e.start || '').slice(0, 10) === d.iso;", "return String(e.start || '').slice(0, 10) === d.iso;")(b); return swap(D, "if (a == null) return false;", "if (a == null) return true;")(o); }],
  ['window weather is the whole day’s', swap(D, "(day.parts[w.part] || day.parts.day)", "day.parts.day")],
  ['more than 2 ideas per window', swap(D, "(rw.ideas || []).slice(0, 2)", "(rw.ideas || [])")],
  ['“book by” without an event', swap(D, "var book = ev ? String(i.bookBy || '').trim().slice(0, 40) : '';", "var book = String(i.bookBy || '').trim().slice(0, 40);")],
  ['ideas for windows that don’t exist', swap(D, "var w = keys[String(rw && rw.key || '')]; if (!w) return;", "var w = keys[String(rw && rw.key || '')] || { key: String(rw && rw.key || '') };")],
  ['any birthday counts, not just favorites', swap(D, "if (!/birthday/i.test(d.label || '') || !wotIsFav_(d.person, favNames)) return;", "if (!/birthday/i.test(d.label || '')) return;")],
  ['Tasks due later count', swap(D, "if (!t.dueDate || isNaN(n) || n < 0 || n > 7) return;", "if (!t.dueDate || isNaN(n) || n < 0) return;")],
  ['no cap on Don’t miss', swap(D, "return out.slice(0, WOT_MAX_MISS_);", "return out;")],
  ['a birthday twice', swap(D, "if (seen[key]) return; seen[key] = 1;", "")],
  ['subject without the weekend first', swap(D, "  return '📅 ' + lead + tail;", "  return '📅 ' + tail.replace(/^ · /, '');")],
  ['VERA’s own events count as plans', swap(D, "var evs = (g.events || []).filter(function(e) { return !/^\\s*✦/.test(String(e.title || '')); });", "var evs = (g.events || []);")],
  ['recurring Tasks count', swap(D, "    if (String(t.recurring || '').trim()) return;\n", "")],
  ['the AI isn’t told the place wins', swap(D, "'• Each idea is IN THAT WINDOW’S PLACE.", "'• Each idea.")],
  ['home windows don’t say home', swap(D, "(w.city ? ' in ' + w.city + ' (away)' : home ? ' at home in ' + home : ' at home')", "(w.city ? ' in ' + w.city : '')")],
  ['no header band', swap(D, "h.push('<div style=\"background:' + NAVY + ';padding:18px 18px 16px;color:#ffffff\">');", "h.push('<div style=\"padding:18px\">');")],
  ['no sunset', swap(D, "  if (m.sunset) h.push(", "  if (false) h.push(")],
  ['small type again', swap(D, "font-size:17px;font-weight:700;line-height:1.3", "font-size:14px;font-weight:700;line-height:1.3")],
  ['no Add to calendar', swap(D, "'&nbsp;&nbsp;&nbsp;&nbsp;' + a(i.cal, '＋ Add to calendar').replace(' →</a>', '</a>')", "''")],
  ['calendar link at the wrong hours', swap(D, "pm: ['1300', '1700']", "pm: ['0900', '1200']")],
  ['nearby repeats an idea', swap(D, "if (!ev || used[k] || out.length >= 2", "if (!ev || out.length >= 2")],
  ['nearby shown when empty', swap(D, "  if (m.nearby.length) {\n    h.push(h2('Also happening nearby'));", "  {\n    h.push(h2('Also happening nearby'));")],
  ['sunset in the wrong time', swap(D, "var d = new Date((Number(unix) + Number(offset || 0)) * 1000)", "var d = new Date(Number(unix) * 1000)")],
  ['no Already on', swap(D, "if (m.alreadyOn.length) { L.push('', 'ALREADY ON'); m.alreadyOn.forEach(function(x) { L.push(x); }); }", "")],
  ['no trip-city fallback', swap(P, "if (!hit.coords) { var named = wotTripCity_(trip.label);", "if (false) { var named = wotTripCity_(trip.label);")],
  ['the old prose memo is still sent', swap(P, "var memoSubject = wotM.subject, description = wotM.text;", "var memoSubject = wotM.subject, description = 'Weekend Memo — prose';")],
  ['the AI asked even with no open time', swap(P, "var claudeResult = wotOpen.length ? wotCallAi_(prompt) :", "var claudeResult = true ? wotCallAi_(prompt) :")],
  ['the Career OS line dropped', swap(P, "extraMiss: wotExtra,", "")],
];
let allBit = true;
CONTROLS.forEach(([name, mut]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  const r = cp.spawnSync('node', ['test_weekendopentime.js'], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT }) });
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
