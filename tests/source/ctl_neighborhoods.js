// Negative controls for Home Front › Neighborhood (Neighborhoods.js, the Homes link, its routes, the nightly
// pass check, and NeighborhoodsView): revert ONE rule at a time and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_neighborhoods_out');

const FILES = ['HouseholdInfo.js', 'NeighborhoodAlerts.js', 'FlagsTasks.js', 'Neighborhoods.js', 'NeighborhoodWatcher.js', 'Neighborhood.js', 'Homes.js', 'Code.js', 'TripIdeas.js', 'WebApp.js', 'NightlyRunner.js', 'docs/app.js', 'docs/index.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const NG = 'Neighborhoods.js', HM = 'Homes.js', W = 'WebApp.js', A = 'docs/app.js', IX = 'docs/index.html';
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [IX]: swap(b[IX], from, to) });
const UI = 'test_neighborhoods_ui.js';

const CONTROLS = [
  ['"May 30" isn’t read', srv(NG, "if (m && mons.indexOf(m[1]) !== -1) return", "if (false) return")],
  ['the hangtags have no deadline', srv(NG, "add('Passes', 'Resident hangtags', c('nb_parking_passes'), { date: dl ? ngMonthDay_(dl) : '', starts: st });", "add('Passes', 'Resident hangtags', c('nb_parking_passes'), { date: '', starts: st });")],
  ['documents lose their links', srv(NG, "add('Documents', m[1].trim(), m[2] ? m[2].trim() : 'HOA copy', { link: m[3] });", "add('Documents', m[1].trim(), m[2] ? m[2].trim() : 'HOA copy');")],
  ['the Config lines stay', srv(NG, "if (/^nb_[a-z0-9_]+$/.test(k) || /^NEIGHBORHOOD: /.test(k)) { sh.deleteRow(i + 2); n++; }", "")],
  ['other Config lines go too', srv(NG, "if (/^nb_[a-z0-9_]+$/.test(k) || /^NEIGHBORHOOD: /.test(k))", "if (k)")],
  ['the main residence isn’t placed in it', srv(NG, "homes: main ? [main.id] : []", "homes: []")],
  ['bringing it in twice', srv(NG, "if (ngList_().length) return { ok: false, error: 'There’s already a neighborhood.' };", "")],
  ['the polling place shows everywhere', srv(NG, "return here || !(d.section === 'Around here' && NG_MAIN_ONLY_.test(d.label));", "return true;")],
  ['where you live isn’t first', srv(NG, "}).sort(function(a, b) { return (b.here ? 1 : 0) - (a.here ? 1 : 0); });", "});")],
  ['any section is kept', srv(NG, "return d && NG_SECTIONS_.indexOf(ngText_(d.section)) !== -1 && ngText_(d.label);", "return d && ngText_(d.label);")],
  ['the landlord isn’t named', srv(NG, "text: who ? 'Ask ' + who + ' for the new ' + what : 'Get the new ' + what", "text: 'Get the new ' + what")],
  ['the put-up Task comes any time', srv(NG, "if (ngAddDays_(deadline, -14) <= today) out.push(", "if (true) out.push(")],
  ['a pass Task is made every night', srv(NG, "if (rows.some(function(r) { return ngText_(r[6]).indexOf(t.tag) !== -1; })) return;", "")],
  ['removing leaves homes pointing at it', srv(NG, "if (r.ok) { try { hmHomes_().filter(function(h) { return h.neighborhood === id; }).forEach(function(h) { hmSetNeighborhood_(h.id, ''); }); } catch (e) {} }", "")],
  ['homes don’t carry the 📋 lines', srv(HM, "nbCheat: h.neighborhood && typeof ngCheatRows_ === 'function' ? ngCheatRows_(ngDetails_(h.neighborhood)) : []", "nbCheat: []")],
  ['the lite viewer can change a neighborhood', srv(W, "case 'ng_save':                    return jsonOut_(peopleOwnerOnly_() || webNgSave_(body));", "case 'ng_save':                    return jsonOut_(webNgSave_(body));")],
  ['the nightly pass check is gone', srv('NightlyRunner.js', "    S('ngCheckPasses_', 1, function() { ngCheckPasses_(); }),\n", "")],
  // part 2: HOA & flyers per neighborhood (test_hoa_neighborhoods.js)
  ['elsewhere, every HOA item is flagged', srv('NeighborhoodWatcher.js', "if (!t.here && ['warning', 'violation', 'notice'].indexOf(item.type) === -1) return;", ""), 'test_hoa_neighborhoods.js'],
  ['the flag keys don’t say which neighborhood', srv('NeighborhoodWatcher.js', "(t.here ? '' : t.ngId.toLowerCase().replace(/[^a-z0-9]+/g, '') + '_')", "''"), 'test_hoa_neighborhoods.js'],
  ['the extra pages aren’t scanned', srv('NeighborhoodWatcher.js', "var urls = [site].concat(String(n.scanPages || '').split(/[,\\s]+/))", "var urls = [site]"), 'test_hoa_neighborhoods.js'],
  ['where you live loses Config’s link', srv('NeighborhoodWatcher.js', "var site = n.hoaWebsite || (n.here ? cfgUrl : '');", "var site = n.hoaWebsite;"), 'test_hoa_neighborhoods.js'],
  ['the scan log doesn’t say which neighborhood', srv('NeighborhoodWatcher.js', "t.urls.join(' '), items.length, flags.length, '', t.ngId]", "t.urls.join(' '), items.length, flags.length, '']"), 'test_hoa_neighborhoods.js'],
  ['Scan now scans everyone', srv('NeighborhoodWatcher.js', "typeof ngId !== 'string' || !ngId || t.ngId === ngId", "true"), 'test_hoa_neighborhoods.js'],
  ['a flyer forgets its neighborhood', srv(W, "if (ngF) { nbEnsureCols_(sh);", "if (false) { nbEnsureCols_(sh);"), 'test_hoa_neighborhoods.js'],
  ['every neighborhood shows every flyer', ui("return !ng||v===ng.id||(!!ng.here&&!v);", "return true;"), UI],
  ['Scan now doesn’t say which', ui("Object.assign({action:'run_hoa_scan'},ng?{ng:ng.id}:{})", "{action:'run_hoa_scan'}"), UI],
  ['a new neighborhood opens on the last tab', ui("setCur('new');setTab('over');", "setCur('new');"), UI],
  // part 3: alerts (test_neighborhood_alerts.js)
  ['a moderate weather alert flags', srv('NeighborhoodAlerts.js', "if (!a || ['Extreme', 'Severe'].indexOf(a.severity) === -1) return;", "if (!a) return;"), 'test_neighborhood_alerts.js'],
  ['an updated weather alert gets a new line', srv('NeighborhoodAlerts.js', "'wx|' + place.id + '|' + naText_(a.event)", "'wx|' + place.id + '|' + naText_(a.expires) + naText_(a.event)"), 'test_neighborhood_alerts.js'],
  ['severe weather where you live isn’t urgent', srv('NeighborhoodAlerts.js', "urgency: a.severity === 'Extreme' || here ? 'High' : 'Medium'", "urgency: a.severity === 'Extreme' ? 'High' : 'Medium'"), 'test_neighborhood_alerts.js'],
  ['a boil-water email isn’t urgent', srv('NeighborhoodAlerts.js', "urgency: NA_URGENT_RE_.test(t.subject) ? 'High' : 'Medium'", "urgency: 'Medium'"), 'test_neighborhood_alerts.js'],
  ['every sentence on the hauler’s page flags', srv('NeighborhoodAlerts.js', "!NA_HAULER_RE_.test(s)", "false"), 'test_neighborhood_alerts.js'],
  ['What’s new mixes neighborhoods', srv('NeighborhoodAlerts.js', "return key.indexOf(NA_PREFIX_) === 0 ? key.split('|')[2] === ngId : hoaPre.test(key);", "return true;"), 'test_neighborhood_alerts.js'],
  ['weather switched off is still checked', srv('NeighborhoodAlerts.js', "if (s.weather) { var g", "if (true) { var g"), 'test_neighborhood_alerts.js'],
  ['past homes are checked', srv('NeighborhoodAlerts.js', "h.weather && h.kind !== 'past' && ", "h.weather && "), 'test_neighborhood_alerts.js'],
  ['homes outside a neighborhood get every alert', srv('NeighborhoodAlerts.js', ".filter(function(a) { return a.severity === 'Extreme' || /hurricane|tropical|flood|freeze|blizzard|ice storm|fire|smoke/i.test(a.event); })", ""), 'test_neighborhood_alerts.js'],
  ['a sender with quotes is searched', srv('NeighborhoodAlerts.js', "if (!sender || /[\"()]/.test(sender)) return [];", "if (!sender) return [];"), 'test_neighborhood_alerts.js'],
  ['NBALERT isn’t a known automatic flag', srv('FlagsTasks.js', "  { prefix: 'NBALERT|',", "  { prefix: 'NBALERT_OFF|',"), 'test_neighborhood_alerts.js'],
  ['the nightly alerts are gone', srv('NightlyRunner.js', "    S('naCheckAlerts_', 1, function() { naCheckAlerts_(); }),\n", ""), 'test_neighborhood_alerts.js'],
  ['no What’s new on the list', ui("return all.length?card('ng-news',", "return false?card('ng-news',"), UI],
  ['editing Alerts offers ones already set', ui("Object.keys(NG_ALERT_HINT_).filter(function(k){return !mine.some(function(p){return p[0].label===k;});})", "Object.keys(NG_ALERT_HINT_)"), UI],
  ['police and towing aren’t suggested for the fridge sheet', srv(NG, "c('nb_police_nonemergency'), { fridge: 'Nearby help', fridgeOrder: 1 });", "c('nb_police_nonemergency'));")],
  ['a private line with a box prints', srv(NG, "return (details || []).filter(function(d) { return d.fridge && !d.private; })", "return (details || []).filter(function(d) { return d.fridge; })")],
  ['the old Cheat Sheet flag decides again', srv(NG, "return (details || []).filter(function(d) { return d.fridge && !d.private; })", "return (details || []).filter(function(d) { return d.cheat && !d.private; })")],
  ['a profile save wipes the fridge columns', srv(NG, "typeof hhBox_ === 'function' ? hhBox_(d.fridge) : ngText_(d.fridge), Number(d.fridgeOrder) > 0", "'', 0 > 1")],
  ['📋 isn’t marked', ui("return line(i,(r.fridge?'📋 ':'')+r.label,", "return line(i,r.label,"), UI],
  ['the box dropdown does nothing', ui("onChange:function(ev){set('fridge',ev.target.value);}", "onChange:function(){}"), UI],
  ['the profile doesn’t send the box', ui("fridge:r.fridge||'',fridgeOrder:r.fridge?(r.fridgeOrder||''):''", "fridge:'',fridgeOrder:''"), UI],
  // the dashboard
  ['Neighborhood still opens the old screen', ui("React.createElement(NeighborhoodsView,{apiUrl:apiUrl,apiToken:apiToken})", "React.createElement(NeighborhoodWatchView,{apiUrl:apiUrl,apiToken:apiToken})"), UI],
  ['empty tabs show', ui("(t[2]&&rows.some(function(r){return t[2].indexOf(r.section)!==-1;}))", "!!t[2]"), UI],
  ['Make the profile goes nowhere', ui("post({action:'ng_import'}", "post({action:'ng_none'}"), UI],
];

const HAS_BROWSER = (() => {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true;
  try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; }
})();

let allBit = true;
CONTROLS.forEach(function(c) {
  const name = c[0];
  if (c[2] && !HAS_BROWSER) { console.log('\n=== CONTROL: ' + name + '  (skipped: no browser here)'); return; }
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
  const test = c[2] || 'test_neighborhoods.js';
  const r = cp.spawnSync('node', [test], { cwd: __dirname, encoding: 'utf8', env: Object.assign({}, process.env, { VERA_ROOT: OUT, VERA_PAGES_ROOT: OUT }) });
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
