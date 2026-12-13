// Negative controls for test_household.js: break ONE rule at a time and confirm the test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_household');
const BASE = {};
fs.readdirSync(SRC_DIR).filter(f => f.endsWith('.js')).forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
['docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html'].forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });
const swapIn = (files, from, to) => b => { const out = {}; files.forEach(f => { if (b[f].indexOf(from) !== -1) out[f] = b[f].split(from).join(to); });
  if (!Object.keys(out).length) throw new Error('anchor moved: ' + from.slice(0, 70)); return out; };
const S = ['HouseholdInfo.js'], FULL = ['docs/app.js', 'docs/index.html'], ALL = FULL.concat(['docs/dashboard-lite.html']);
const CONTROLS = [
  ['#276 lite sections start open again', swapIn(['docs/dashboard-lite.html'], "const isOpen = openSections[section.section] === true;", "const isOpen = openSections[section.section] !== false;"), 'test_household_lite_ui.js'],
  ['#276 lite cards start open', swapIn(['docs/dashboard-lite.html'], "cOpen = !!openCards[ckey]", "cOpen = !openCards[ckey]"), 'test_household_lite_ui.js'],
  ['#276 lite shows the number unmasked', swapIn(['docs/dashboard-lite.html'], "(idShow ? c.id.value : maskValue(c.id.value))", "c.id.value"), 'test_household_lite_ui.js'],
  ['#276 sections start open again', swapIn(FULL, "closed=!q&&!openSec[s.section],", "closed=!q&&!!openSec[s.section],")],
  ['#276 a chip doesn’t open its section', swapIn(FULL, "setQ('');setOpenSec(function(p){var x=Object.assign({},p);x[name]=true;return x;});", "setQ('');")],
  ['#276 a search leaves sections folded', swapIn(FULL, "closed=!q&&!openSec[s.section],", "closed=!openSec[s.section],")],
  ['#276 only insurance shows as cards', swapIn(FULL, "ins=hhCarded_(s)&&!q,", "ins=/insur/i.test(s.section)&&!q,")],
  ['#276 cards start open', swapIn(FULL, "open=!!insOpen[key],", "open=!insOpen[key],")],
  ['#276 a card with no company line has no lead', swapIn(FULL, "if(!co){var lead=", "if(false){var lead=")],
  ['"No" reads as not set', swapIn(S, "  if (s === 'no' || s === 'false' || s === 'n') return false;\n", '')],
  ['a save without the switches clears them', swapIn(S, "  if (p === undefined || p === null || p === '') return prev;", "  if (p === undefined || p === null || p === '') return '';")],
  ['a gone line is written over', swapIn(S, "  if (rowNum > sheet.getLastRow()) return { ok: false, error: 'That line is gone; reload' };\n", '')],
  ['the new columns aren’t named on an old sheet', swapIn(S, "  if (head.some(function(x) { return !String(x).trim(); })) sheet.getRange(1, 7, 1, names.length).setValues([head.map(function(x, i) { return String(x).trim() || names[i]; })]);\n", '')],
  ['Starred is read from Emergency', swapIn(S, "      fav:       hhFlag_(row[8]) === true,", "      fav:       hhFlag_(row[7]) === true,")],
  ['Still right ✓ stamps every section', swapIn(S, "if (String(r[0]).trim() === section) { dates[i][0] = today; count++; }", "{ dates[i][0] = today; count++; }")],
  ['the route isn’t wired', swapIn(['WebApp.js'], "      case 'household_section_checked': return jsonOut_(webHouseholdSectionChecked_(e));", '')],
  ['the guide ignores the line’s own switch', swapIn(ALL, "return r&&(r.private===true||(r.private!==false&&hfGuideSensitive_(r.label)));", "return r&&hfGuideSensitive_(r.label);")],
  ['a line never set is shown in full', swapIn(ALL, "return r&&(r.private===true||(r.private!==false&&hfGuideSensitive_(r.label)));", "return r&&r.private===true;")],
  ['an impossible date is a countdown', swapIn(FULL, "if(isNaN(dt)||dt.getUTCMonth()!==+q[1]-1||dt.getUTCDate()!==+q[2])return '';", '')],
  ['search reads private values', swapIn(FULL, "[r.label,hhIsPrivate_(r)?'':r.value,r.notes,ss.subsection]", "[r.label,r.value,r.notes,ss.subsection]")],
  ['suggestions include what you have', swapIn(FULL, "return HH_SUGGEST_.filter(function(g){return !g.re.test(text);});", "return HH_SUGGEST_.slice();")],
  ['an ended contract still links', swapIn(FULL, "return (contracts||[]).filter(function(c){return !/terminated|cancel/i.test(String(c.status||''));}).filter(", "return (contracts||[]).filter(")],
  ['no emergency card', swapIn(FULL, "emer.length?h('div',{className:'hh-egrid'},emer.map(tile))", "false?h('div',{className:'hh-egrid'},emer.map(tile))")],
  ['the emergency card shows the starred lines', swapIn(FULL, "emer=hhStarred_({sections:hhForPerson_(secs,who,people)}),", "emer=hhFavs_({sections:hhForPerson_(secs,who,people)}),")],
  ['☆ changes the whole line', swapIn(FULL, "var f=fields(Object.assign({},r,{private:hhIsPrivate_(r),fav:!r.fav}));", "var f={fav:String(!r.fav)};")],
  ['insurance as a long list again', swapIn(FULL, "ins=hhCarded_(s)&&!q,", "ins=false,")],
  ['missing lines only at the bottom', swapIn(FULL, "adds=q?[]:inline(s.section);", "adds=[];")],
  ['copy copies the label', swapIn(FULL, "var copy=function(r){var t=String(r.value);", "var copy=function(r){var t=String(r.label);")],
  ['Save drops the 🚨', swapIn(FULL, "private:String(!!f.private),star:String(!!f.star),fav:String(!!f.fav),fridge:", "private:String(!!f.private),star:'false',fav:String(!!f.fav),fridge:")],
  ['Save drops the ⭐', swapIn(FULL, "private:String(!!f.private),star:String(!!f.star),fav:String(!!f.fav),fridge:", "private:String(!!f.private),star:String(!!f.star),fav:'false',fridge:")],
  ['the edit sheet loses the section', swapIn(FULL, "if(s)r=Object.assign({section:s.section,subsection:(ss&&ss.subsection)||''},r);", '')],
  ['the Contracts chip goes nowhere', swapIn(FULL, "if(onOpenTab)onOpenTab('finances','contracts');", '')],
  ['the sections in one column on a computer', swapIn(['docs/index.html'], ".hh-secs { display: block; columns: 3 340px; column-gap: 12px; }", ".hh-secs { display: block; }")],
  ['the emergency card and Starred stacked on a computer', swapIn(['docs/index.html'], ".hh-top { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);", ".hh-top { display: grid; grid-template-columns: minmax(0, 1fr);")],
  // #271 part 2: the print views (test_household_print.js)
  ['an empty line prints its label', swapIn(FULL, "'<div class=\"ln'+(l[1]?'':' gap')", "'<div class=\"ln'+''"), 'test_household_print.js'],
  ['the Wi-Fi code isn’t escaped', swapIn(FULL, "return String(x||'').replace(/([\\\\;,:\"])/g,'\\\\$1');", "return String(x||'');"), 'test_household_print.js'],
  ['no Welcome with a nickname', swapIn(FULL, "(m.nick?'Welcome to '+hhEsc_(m.nick):'🏡 Our home')", "'🏡 Our home'"), 'test_household_print.js'],
  ['the full copy prints without I understand', swapIn(FULL, "className:'btn btn-primary hh-full-go',disabled:!printAsk.ok,", "className:'btn btn-primary hh-full-go',disabled:false,"), 'test_household_print.js'],
  // the fridge sheet, from each line's box and place only (#fridge redesign)
  ['the fridge sheet shows a private value', swapIn(FULL, "return r.fridge===b&&(b==='Guest Wi-Fi'||!hhIsPrivate_(r));", "return r.fridge===b;"), 'test_household_print.js'],
  ['lines print without a box (all of them)', swapIn(FULL, "return r.fridge===b&&(b==='Guest Wi-Fi'||!hhIsPrivate_(r));", "return (!r.fridge||r.fridge===b)&&(b==='Guest Wi-Fi'||!hhIsPrivate_(r));"), 'test_household_print.js'],
  ['the order is ignored', swapIn(FULL, "return ((x.fridgeOrder||1e6)-(y.fridgeOrder||1e6))||(x.src-y.src)||(x.at-y.at);", "return (x.src-y.src)||(x.at-y.at);"), 'test_household_print.js'],
  ['the neighborhood wins a tie', swapIn(FULL, "||(x.src-y.src)||(x.at-y.at);", "||(y.src-x.src)||(x.at-y.at);"), 'test_household_print.js'],
  ['a line with no order goes first', swapIn(FULL, "(x.fridgeOrder||1e6)-(y.fridgeOrder||1e6)", "(x.fridgeOrder||0)-(y.fridgeOrder||0)"), 'test_household_print.js'],
  ['the neighborhood’s lines are left out', swapIn(FULL, ".concat((nb||[]).map(function(r,i){return Object.assign({},r,{src:1,at:i});}));", ";"), 'test_household_print.js'],
  ['the Wi-Fi password is the first line', swapIn(FULL, "{ssid:String(wf[0].value).trim(),pw:wf[1]?String(wf[1].value||'').trim():''", "{ssid:String(wf[0].value).trim(),pw:String(wf[0].value||'').trim()"), 'test_household_print.js'],
  ['the boxes are fixed sizes again', swapIn(FULL, ".grid{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:auto;gap:.14in}", ".grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:3.0in 2.9in 2.05in;gap:.14in}"), 'test_household_print.js'],
  ['no fitting to one page', swapIn(FULL, "while(pg.scrollHeight>pg.clientHeight+1&&k>0.76)", "while(false)"), 'test_household_print.js'],
  ['a value of several lines runs together', swapIn(FULL, "+hhFridgeLines_(l[1]||'–')+", "+hhFridgeVal_(l[1]||'–')+"), 'test_household_print.js'],
  ['Around the house in one column', swapIn(FULL, "(/wide/.test(cls)?'<div class=\"two\">'+body+'</div>':body)", "body"), 'test_household_print.js'],
  ['the editor doesn’t send the box', swapIn(FULL, "fridge:f.fridge||'',fridgeOrder:f.fridge&&f.fridgeOrder?String(f.fridgeOrder):''", "fridge:undefined,fridgeOrder:undefined")],
  ['a line doesn’t say where it prints', swapIn(FULL, "r.fridge&&h('span',{className:'hh-frchip'", "false&&h('span',{className:'hh-frchip'")],
  ['the server ignores the box', swapIn(S, "      fridge:    hhBox_(row[9]),", "      fridge:    '',")],
  ['any box name is taken', swapIn(S, "if (t && !hhBox_(t)) return { error:", "if (false) return { error:")],
  ['a save wipes the box', swapIn(S, "const fr    = hhFridgeParams_(e.parameter, prev[3], prev[4]);", "const fr    = hhFridgeParams_(e.parameter, '', '');")],
  ['no out-of-date notice', swapIn(FULL, "printedSig&&fridge&&printedSig!==hhFridgeSig_(fridge)&&", "false&&"), 'test_household_print.js'],
  ['the person filter shows everyone', swapIn(FULL, "return !m||people.indexOf(m[1])===-1||m[1]===who;", "return true;"), 'test_household_print.js'],
  ['a folded section still shows', swapIn(FULL, "!closed&&h('div',{className:'hh-sec-b'},", "h('div',{className:'hh-sec-b'},"), 'test_household_print.js'],
  ['Poison Control starts empty', swapIn(FULL, "label:g.label,value:g.value||'',notes:''", "label:g.label,value:'',notes:''"), 'test_household_print.js'],
];
const T = 'test_household.js';
let allBit = true;
const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
CONTROLS.forEach(([name, mut, test]) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  let patch; try { patch = mut(BASE); } catch (e) { console.log('\n=== CONTROL: ' + name + '\n  !! MUTATION THREW: ' + e.message); allBit = false; return; }
  const ui = Object.keys(patch).some(f => f.startsWith('docs/'));
  if (ui && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
  const files = Object.assign({}, BASE, patch);
  Object.keys(files).forEach(f => { const d = path.join(OUT, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, files[f]); });
  fs.readdirSync(path.join(SRC_DIR, 'docs')).forEach(f => { const s = path.join(SRC_DIR, 'docs', f), d = path.join(OUT, 'docs', f); if (!fs.existsSync(d) && fs.statSync(s).isFile()) fs.copyFileSync(s, d); });
  const r = cp.spawnSync('node', [test || T], { cwd: __dirname, encoding: 'utf8', timeout: 600000, env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_CTL_FAST: '1' }) });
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
