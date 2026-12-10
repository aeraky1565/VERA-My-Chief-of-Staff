// Negative controls for WILLA homes (WillaHomes.js, #272: the reader, the year's figures, upkeep, the alerts,
// the wiring and the dashboard tabs): revert ONE rule at a time and confirm a test catches it.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const REPO = path.join(__dirname, '..', '..');
const SRC_DIR = process.env.VERA_ROOT || REPO;
const OUT = path.join(__dirname, 'ctl_willa_homes_out');

const FILES = ['WillaHomes.js', 'NetWorth.js', 'WebApp.js', 'NightlyRunner.js', 'FlagsTasks.js', 'Notify.js', 'Features.js', 'docs/app.js', 'docs/index.html', 'docs/dashboard-lite.html', 'docs/react.min.js', 'docs/react-dom.min.js'];
const BASE = {};
FILES.forEach(f => { BASE[f] = fs.readFileSync(path.join(SRC_DIR, f), 'utf8'); });

const swap = (src, from, to) => {
  if (src.indexOf(from) === -1) throw new Error('anchor moved: ' + from.slice(0, 70));
  return src.split(from).join(to);
};
const WH = 'WillaHomes.js', A = 'docs/app.js', IX = 'docs/index.html';
const srv = (f, from, to) => b => ({ [f]: swap(b[f], from, to) });
const ui = (from, to) => b => ({ [A]: swap(b[A], from, to), [IX]: swap(b[IX], from, to) });
const UI = 'test_willa_homes_ui.js';

const CONTROLS = [
  ['blocks read by position, not label', srv(WH, "var c = nwCol_(grid[r], lbl); if (c === -1) ok = false;", "var c = spec.need.indexOf(lbl);")],
  ['a block runs past its blank row', srv(WH, "if (!row.some(function(x) { return whText_(x) !== ''; })) break;", "if (!row.some(function(x) { return whText_(x) !== ''; })) continue;")],
  ['rent counted for the whole year', srv(WH, "var rentMonths = whMonthsIn_(year, rentedSince, thisMonth)", "var rentMonths = 12")],
  ['rent counted before it was rented', srv(WH, "var rentMonths = whMonthsIn_(year, rentedSince, thisMonth)", "var rentMonths = whMonthsIn_(year, '', thisMonth)")],
  ['management fee left out', srv(WH, "mgmt = Math.round(rent * mg) * rentMonths;", "mgmt = 0;")],
  ['expenses typed negative count as income', srv(WH, "function whCost_(v) { var n = nwNumber_(v); return n === null ? null : Math.abs(n); }", "function whCost_(v) { return nwNumber_(v); }")],
  ['last year’s expenses count this year', srv(WH, "if (+d.slice(0, 4) !== year) return;", "")],
  ['renovations counted in cash flow before renovations', srv(WH, "if (/^renovation$/i.test(t)) reno += amt; else exp += amt;", "if (/^renovation$/i.test(t)) reno += amt; exp += amt;")],
  ['no value → equity is minus the loan', srv(WH, "equity: value === null || value === 0 ? null : value - (bal || 0),", "equity: (value || 0) - (bal || 0),")],
  ['a done renovation still warns', srv(WH, "warn: going && used !== null && used >= WH_RENO_WARN_", "warn: used !== null && used >= WH_RENO_WARN_")],
  ['warns at 50%', srv(WH, "var WH_RENO_WARN_ = 0.9;", "var WH_RENO_WARN_ = 0.5;")],
  ['upkeep from before moving in counts', srv(WH, "if (since && d < since) return;", "")],
  ['Victoria can read the money', srv(WH, "var deny = peopleOwnerOnly_(); if (deny) return deny;", "")],
  ['rate reset flagged a year out', srv(WH, "var WH_RATE_DAYS_ = 90;", "var WH_RATE_DAYS_ = 400;")],
  ['rate reset never High', srv(WH, "urgency: d <= 30 ? 'High' : 'Medium'", "urgency: 'Medium'")],
  ['the lease notice ignores the notice period', srv(WH, "var noticeOn = new Date(hmUtc_(c.end) - days * 86400000)", "var noticeOn = new Date(hmUtc_(c.end))")],
  ['your own lease posts too', srv(WH, ".filter(function(h) { return h.kind === 'rental'; })", "")],
  ['a lease posts again', srv(WH, "return out.filter(function(p) { return !actNowWas_(posted, p.key); });\n}\n\n/** Pure: the Tax Documents", "return out;\n}\n\n/** Pure: the Tax Documents")],
  ['Schedule E every month', srv(WH, "if (todayIso.slice(5, 7) !== '01') return [];", "")],
  ['Schedule E added twice', srv(WH, "return !(docs || []).some(function(d) {", "return true || !(docs || []).some(function(d) {")],
  ['WILLA written to', srv(WH, "out[name] = sh ? { grid: sh.getDataRange().getValues(), gid: sh.getSheetId() } : null;", "if (sh) sh.appendRow(['read']); out[name] = sh ? { grid: sh.getDataRange().getValues(), gid: sh.getSheetId() } : null;")],
  ['the route is gone', srv('WebApp.js', "case 'willa_homes':", "case 'willa_homes_off':")],
  ['the nightly step is gone', srv('NightlyRunner.js', "\n    S('whCheckHomes_', 3, function() { whCheckHomes_(); }),", "")],
  ['WILLAHOME isn’t a known flag', srv('FlagsTasks.js', "{ prefix: 'WILLAHOME|',", "{ prefix: 'WILLAHOME_OFF|',")],
  ['the lease act-now source is gone', srv('Notify.js', "return whLeasePicks_(hmHomes_(), hmContracts_(), today, posted,", "return [] || whLeasePicks_(hmHomes_(), hmContracts_(), today, posted,")],
  // the dashboard
  ['Money shows on every home', ui("WM&&hm.kind==='rental'?[['money','💰 Money']]:[]", "WM?[['money','💰 Money']]:[]"), UI],
  ['Upkeep shows on a rented main residence', ui("WM&&hm.kind==='main'&&owned?[['upkeep','🔧 Upkeep']]:[]", "WM&&hm.kind==='main'?[['upkeep','🔧 Upkeep']]:[]"), UI],
  ['WILLA read on every open', ui("var load=function(){return apiGet(props.apiUrl,props.apiToken,{action:'homes'})", "var load=function(){apiGet(props.apiUrl,props.apiToken,{action:'willa_homes'});return apiGet(props.apiUrl,props.apiToken,{action:'homes'})"), UI],
  ['the 90% warning isn’t shown', ui("className:'wh-reno'+(r.warn?' wh-reno-warn':'')", "className:'wh-reno'"), UI],
  ['Log an expense goes nowhere', ui("h('a',{className:'wh-log',href:d.links.rentals", "h('a',{className:'wh-log',href:'#'"), UI],
  ['Rentals doesn’t say the tab is missing', ui("if(props.need==='rentals'&&!d.hasRentals||props.need==='ours'&&!d.hasOurs)", "if(false)"), UI],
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
  const test = c[2] || 'test_willa_homes.js';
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
