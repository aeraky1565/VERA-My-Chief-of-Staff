// Neighborhood alerts (NeighborhoodAlerts.js, #273 part 3): the settings from a profile's Alerts lines, NWS
// weather (Severe or Extreme only, an update replacing its line, urgent where you live), alert emails (urgent
// words → High), the hauler's service changes, What's new per neighborhood (its alerts and its HOA flags),
// the nightly run (every neighborhood, and extreme weather at homes outside one), the flag prefix, the routes
// and the nightly step. Every name and figure is invented.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const NA = read('NeighborhoodAlerts.js'), NG = read('Neighborhoods.js'), FT = read('FlagsTasks.js'), NR = read('NightlyRunner.js'), APP = read('docs/app.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const FETCHED = [], SEARCHED = [], UPSERT = [];
let NGS = [], HOMES = [], NWS = {};
const S = {
  Logger: { log() {} }, Session: { getScriptTimeZone: () => 'UTC' }, Utilities: { formatDate: () => '2026-12-10' },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'wkey' }) },
  geocodeLocation_: place => ({ lat: place.length, lon: -77 }),
  fetchTracked_: (src, url) => { FETCHED.push(url); if (/weather\.gov/.test(url)) { const lat = +url.match(/point=([\d.]+)/)[1]; return { getResponseCode: () => 200, getContentText: () => J({ features: (NWS[lat] || []).map(p => ({ properties: p })) }) }; }
    return { getResponseCode: () => 200, getContentText: () => '<p>Holiday schedule: no trash pickup on Christmas Day. Recycling will be collected Saturday. Have a great season.</p>' }; },
  GmailApp: { search: q => { SEARCHED.push(q); return /county/.test(q) ? [{ getId: () => 't1', getFirstMessageSubject: () => 'Boil-water advisory for Fairview', getLastMessageDate: () => new Date() }] : []; } },
  hoaText_: h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), hmCity_: a => a.split(',').slice(-2).join(',').trim(),
  webGetNeighborhoods_: () => ({ neighborhoods: NGS }), hmHomes_: () => HOMES,
  getSpreadsheet: () => ({ getSheetByName: n => n === 'Flags' ? {} : null }), TABS: { FLAGS: 'Flags' },
  upsertKeyedFlags_: (sh, prefix, source, wanted) => UPSERT.push({ prefix, source, wanted: JSON.parse(J(wanted)) }),
};
vm.createContext(S); vm.runInContext(NA, S);
const run = (expr, vars) => { Object.assign(S, vars || {}); return vm.runInContext(expr, S); };

console.log('\nsettings');
const D = [{ section: 'Alerts', label: 'Severe weather', value: 'on' }, { section: 'Alerts', label: 'County alerts', value: 'on', link: 'alerts@county.example' },
  { section: 'Alerts', label: 'Power outages', value: 'off', link: 'outage@power.example' }, { section: 'Alerts', label: 'Trash hauler', value: 'on', link: 'https://hauler.example/alerts' }];
check('from the Alerts lines: weather on, county sender, outages off, the hauler’s page', J(run('naSettings_(D)', { D })) === J({ weather: true, county: 'alerts@county.example', outage: '', hauler: 'https://hauler.example/alerts' }));
check('nothing set → nothing on', J(run('naSettings_([])')) === J({ weather: false, county: '', outage: '', hauler: '' }));

console.log('\nweather');
const A = [{ event: 'Winter Storm Warning', severity: 'Severe', headline: 'Winter Storm Warning until Fri 6 PM', expires: '2026-12-12T18:00:00-05:00' }, { event: 'Wind Advisory', severity: 'Moderate', headline: 'Breezy' }, { event: 'Hurricane Warning', severity: 'Extreme', headline: 'Hurricane' }];
let w = run('naWeatherWanted_(P, A, true)', { P: { id: 'N1', name: '' }, A });
check('only Severe or Extreme; keyed by event (an update replaces its line); High where you live', J(Object.keys(w)) === J(['NBALERT|wx|N1|winter_storm_warning', 'NBALERT|wx|N1|hurricane_warning']) && w['NBALERT|wx|N1|winter_storm_warning'].urgency === 'High' && /Until 2026-12-12 18:00/.test(w['NBALERT|wx|N1|winter_storm_warning'].reason));
w = run('naWeatherWanted_(P, A, false)', { P: { id: 'N2', name: 'Dune Way' } });
check('elsewhere: Severe is Medium, Extreme High; named with the neighborhood', w['NBALERT|wx|N2|winter_storm_warning'].urgency === 'Medium' && w['NBALERT|wx|N2|hurricane_warning'].urgency === 'High' && /· Dune Way$/.test(w['NBALERT|wx|N2|hurricane_warning'].flag));

console.log('\nemails and the hauler');
w = run('naMailWanted_(P, "county", T)', { P: { id: 'N1', name: '' }, T: [{ id: 't1', subject: 'Boil-water advisory for Fairview', date: '2026-12-09' }, { id: 't2', subject: 'Leaf collection starts Monday' }] });
check('alert emails: one flag each; urgent words make it High', w['NBALERT|county|N1|t1'].urgency === 'High' && w['NBALERT|county|N1|t2'].urgency === 'Medium' && /^📢 Boil-water/.test(w['NBALERT|county|N1|t1'].flag));
w = run('naHaulerWanted_(P, X)', { P: { id: 'N1', name: '' }, X: 'Holiday schedule: no trash pickup on Christmas Day. Recycling will be collected Saturday. Have a great season.' });
check('the hauler’s page: the service changes, not the rest', Object.keys(w).length === 1 && /no trash pickup on Christmas Day/.test(Object.values(w)[0].flag) && Object.keys(w)[0].indexOf('NBALERT|hauler|N1|') === 0);

console.log('\nWhat’s new');
const F = [['F1', '2026-12-09', 'HOA', '[HOA] Board meeting', 'Jan 12', 'Medium', 'No', '', 'No', 'hoa_meeting_board_meeting'],
  ['F2', '2026-12-10', 'Neighborhood', '🌀 Winter Storm Warning', 'until Fri', 'High', 'No', '', 'No', 'NBALERT|wx|N1|winter_storm_warning'],
  ['F3', '2026-12-10', 'Neighborhood', '🗑️ Trash service · Dune Way', '', 'Medium', 'No', '', 'No', 'NBALERT|hauler|N2|abc'],
  ['F4', '2026-12-08', 'HOA', '[HOA · Dune Way] New bike rule', '', 'Medium', 'No', '', 'No', 'hoa_n2_notice_new_bike_rule'],
  ['F5', '2026-12-01', 'HOA', '[HOA] Old', '', 'Low', 'No', '', 'Yes', 'hoa_event_old']];
check('where you live: its alerts and its HOA flags (not another neighborhood’s), newest first; resolved ones gone', J(run('naNews_("N1", true, F)', { F }).map(n => n.flag)) === J(['🌀 Winter Storm Warning', '[HOA] Board meeting']));
check('elsewhere: its own', J(run('naNews_("N2", false, F)', { F }).map(n => n.flag)) === J(['🗑️ Trash service · Dune Way', '[HOA · Dune Way] New bike rule']));
check('each neighborhood carries its What’s new', /news: typeof naNews_ === 'function' \? naNews_\(n\.id, here, flags\) : \[\]/.test(NG));

console.log('\nthe nightly run');
NGS = [{ id: 'N1', name: 'Oakwood', here: true, area: 'Fairview, VA', details: D }, { id: 'N2', name: 'Dune Way', here: false, area: 'Seaside, NC', details: [{ section: 'Alerts', label: 'Severe weather', value: 'off' }] }];
HOMES = [{ id: 'H3', name: 'Cabin', kind: 'second', weather: true, neighborhood: '', address: '1 Ridge Rd, Hill, NC' }, { id: 'H4', name: 'Old flat', kind: 'past', weather: true, address: '2 X St, Y, VA' }];
NWS = { 12: A, 13: [] };
NWS[('Seaside, NC').length] = [{ event: 'Hurricane Warning', severity: 'Extreme', headline: 'Off, so never read' }];   // Dune Way, weather off
NWS[('Y, VA').length] = [{ event: 'Hurricane Warning', severity: 'Extreme', headline: 'A past home' }];   // the old flat
NWS[('Hill, NC').length] = [{ event: 'Flood Warning', severity: 'Severe', headline: 'River flooding' }, { event: 'Heat Advisory', severity: 'Severe', headline: 'Hot' }];
const r = run('naCheckAlerts_()');
const ks = Object.keys(UPSERT[UPSERT.length - 1].wanted);
check('every switched-on alert where it’s on: weather, the county email, the hauler; Dune Way’s weather is off', ks.includes('NBALERT|wx|N1|winter_storm_warning') && ks.includes('NBALERT|county|N1|t1') && ks.some(k => k.indexOf('NBALERT|hauler|N1|') === 0) && !ks.some(k => /\|N2\|/.test(k)), J(ks));
check('…homes outside a neighborhood with extreme weather alerts on: only the extreme kinds (a flood, not a heat advisory); past homes never', ks.includes('NBALERT|wx|home-H3|flood_warning') && !ks.includes('NBALERT|wx|home-H3|heat_advisory') && !ks.some(k => /H4/.test(k)), J(ks));
check('…the NWS is asked by point, the county’s emails by sender for the last 2 days, the outage sender not at all (off)', FETCHED.some(u => /api\.weather\.gov\/alerts\/active\?point=12\.0000,-77\.0000/.test(u)) && J(SEARCHED) === J(['from:(alerts@county.example) newer_than:2d']));
check('…one upsert under NBALERT|, so the ones that are over close', UPSERT[UPSERT.length - 1].prefix === 'NBALERT|' && UPSERT[UPSERT.length - 1].source === 'Neighborhood' && r.flags === ks.length);
const before = SEARCHED.length;
check('a sender with quotes or brackets is never searched', J(run('naMail_(X)', { X: 'a") OR ("b' })) === '[]' && SEARCHED.length === before);
check('…weather switched off is never fetched', !FETCHED.some(u => /point=11\.0000/.test(u)));

console.log('\nwiring');
check('NBALERT| is a known automatic flag with what clears it', /\{ prefix: 'NBALERT\|',\s+clears: 'Clears once the alert is over/.test(FT));
check('alerts run nightly after the passes', /S\('ngCheckPasses_', 1, function\(\) \{ ngCheckPasses_\(\); \}\),\s*S\('naCheckAlerts_', 1, function\(\) \{ naCheckAlerts_\(\); \}\),/.test(NR));
check('the profile has an Alerts tab, and What’s new at the top of the list', /\['alerts','Alerts',\['Alerts'\]\]\];/.test(APP) && /What’s new across your neighborhoods/.test(APP));
check('the first profile starts with severe weather on and the hauler’s page', /add\('Alerts', 'Severe weather', 'on'\);/.test(NG) && /add\('Alerts', 'Trash hauler', 'on', \{ link: c\('nb_trash_alerts_url'\) \}\)/.test(NG));
check('no real names', !/Ahmed|Eraky|L[a-z]{3}le R[a-z]{2}er|l[a-z]mha/i.test(NA));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
