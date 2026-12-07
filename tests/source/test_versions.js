// #261 / #262 Dashboard versions: Full, Lite, Guest. Pins:
//  - guests: a code that works through its end date, then ends (never the owner's); the guest's
//    name, dates, parts and extra jobs; End now and Renew; gone from the list 30 days after;
//  - one Access tab per version: the old tab split once (rows by prefix, ids without it, the owner
//    in every tab, each person in their own version's, every tick kept); a version change adds the
//    column to the new tab and keeps the old; rename reaches every tab; a guest's column follows
//    what they were set to see;
//  - whoami: the version, whether they can switch (owner only), the first page of the dashboard asking;
//  - the guest lock: a guest's code opens only the guest routes; an ended one only the "ended" page;
//  - the guest page: House (Wi-Fi, how things work, who to call; private lines never), Jobs (chores
//    marked For sitter + their own extras; ticks count, "Done by"), Stay (dates + the guest lines);
//    the owner's preview never ticks;
//  - the dashboards: one shared VeraVersions block, the redirects, the pill for the owner only,
//    People & access grouped, the For sitter tick on chores, and docs/guest.html.
// Invented names, codes and lines.
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PEOPLE = read('People.js'), GUEST = read('GuestPage.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html'), IDX = read('docs/index.html'), GHTML = read('docs/guest.html');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; const m = /\)\s*\{/g; m.lastIndex = a; let d = 0, j = src.indexOf('{', m.exec(src).index); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const TODAY = '2026-12-10';

function mkSheet(v) {
  const s = { v: v.map(r => r.slice()), boxes: null,
    getLastRow: () => s.v.length, getLastColumn: () => (s.v[0] || []).length,
    getRange: (r, col, nr, nc) => ({
      getValues: () => s.v.slice(r - 1, r - 1 + nr).map(x => x.slice(col - 1, col - 1 + nc)),
      setValues: vals => { vals.forEach((row, i) => { s.v[r - 1 + i] = s.v[r - 1 + i] || []; row.forEach((x, j) => { s.v[r - 1 + i][col - 1 + j] = x; }); }); },
      insertCheckboxes: () => { s.boxes = [r, col, nr, nc]; }, setFontWeight: () => {},
    }),
    getDataRange: () => ({ getValues: () => s.v.map(r => r.slice()) }),
    setFrozenRows: () => {}, setFrozenColumns: () => {}, clearContents: () => { s.v = []; },
    setName: n => { if (s.__sheets) { delete s.__sheets[s.__name]; s.__sheets[n] = s; } s.__name = n; } };
  return s;
}

function ctx(opts) {
  const o = opts || {};
  const props = Object.assign({}, o.props || {});
  const sheets = Object.assign({}, o.sheets || {});
  let uuid = 0;
  const logs = [], toggles = [];
  const c = {
    String, Array, Object, JSON, Math, Number, isNaN, parseInt, Date, RegExp,
    Logger: { log: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => 'uuid-' + (++uuid),
    },
    TABS: { CHORES: 'Chores' },
    getConfigValues: () => ({ owner_name: 'Sam' }),
    getWebToken_: () => props.VERA_WEB_TOKEN || '',
    veraLocked_: fn => fn(),
    veraLog_: (r, cat, st, m) => logs.push([r, st, m]),
    veraStoreGet_: () => null, veraStoreSet_: () => true,
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => { const sh = mkSheet([]); sh.__sheets = sheets; sh.__name = n; sheets[n] = sh; return sh; } }),
    getHouseholdInfoData_: () => ({ ok: true, sections: o.house || [] }),
    webToggleChore_: e => { toggles.push(e.parameter); return { ok: true, id: e.parameter.id, checked: e.parameter.checked === 'true', checkedBy: e.parameter.checked === 'true' ? c._veraWho_ && c._veraWho_.name : '' }; },
  };
  Object.keys(sheets).forEach(n => { sheets[n].__sheets = sheets; sheets[n].__name = n; });
  vm.createContext(c);
  vm.runInContext(PEOPLE, c);
  vm.runInContext(GUEST, c);
  vm.runInContext('peopleToday_ = function() { return "' + (o.today || TODAY) + '"; };', c);
  c.__props = props; c.__sheets = sheets; c.__logs = logs; c.__toggles = toggles;
  return c;
}
const run = (c, code) => vm.runInContext(code, c);
const rec = c => JSON.parse(c.__props.VERA_USER_TOKENS);
const OWNER = { VERA_WEB_TOKEN: 'owner-tok' };

console.log('\nGuests: a code that ends after a date');
{
  const c = ctx();
  const ppl = [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Sitter', view: 'guest', guestEnds: '2026-12-23', hashes: [sha('GUES-TGUE-STGU-ESTG')] }, { name: 'Boss', owner: true, view: 'guest', hashes: [sha('BOSS-BOSS-BOSS-BOSS')] }];
  const who = (t, day) => run(c, 'peopleWho_(' + J(t) + ', "owner-tok", ' + J(ppl) + ', function(x){ return "' + '"+x; }, "Sam", ' + J(day) + ')');
  const h = (code, day) => c.peopleWho_(code, 'owner-tok', ppl, x => sha(x), 'Sam', day);
  check('a guest’s code works through the end date', J(h('GUES-TGUE-STGU-ESTG', '2026-12-23')) === J({ name: 'Sitter', owner: false, view: 'guest', ended: false }));
  check('…and the day after, it is ended (the guest page can say so)', h('gues tgue stgu estg'.replace(/ /g, '-'), '2026-12-24').ended === true);
  check('the owner is never a guest, whatever the record says', J(h('BOSS-BOSS-BOSS-BOSS', TODAY)) === J({ name: 'Boss', owner: true, view: 'full' }) && c.peopleView_({ owner: true, view: 'guest' }) === 'full');
  check('a version that isn’t full, lite or guest is full', c.peopleView_({ view: 'tv' }) === 'full' && c.peopleView_({ view: 'lite' }) === 'lite' && c.peopleView_({ view: 'guest' }) === 'guest');
  check('no end date never ends; a guest kept 30 days after the end, then gone', !c.peopleGuestEnded_({ guestEnds: '' }, TODAY)
        && !c.peopleGuestGone_({ view: 'guest', guestEnds: '2026-11-10' }, TODAY) && c.peopleGuestGone_({ view: 'guest', guestEnds: '2026-11-09' }, TODAY) && !c.peopleGuestGone_({ view: 'lite', guestEnds: '2026-01-01' }, TODAY));
  check('a guest’s name may be a label: digits and dashes', c.peopleGuestNameProblem_('Sitter – Dec trip', []) === '' && c.peopleGuestNameProblem_('Mum 2', []) === '' && c.peopleGuestNameProblem_('sitter – dec trip', [{ name: 'Sitter – Dec trip' }]) !== '' && c.peopleGuestNameProblem_('<b>', []) !== '' && c.peopleGuestNameProblem_('', []) !== '');
  check('what a guest sees: house, jobs, stay only (none picked: house)', J(c.peopleGuestSees_(['stay', 'jobs', 'money'])) === J(['jobs', 'stay']) && J(c.peopleGuestSees_([])) === J(['house']));
  check('extra jobs: trimmed, at most 20, a tick kept when the text stays', J(c.peopleGuestJobs_([' Parcel ', '', 'Plants'], [{ text: 'parcel', done: true, doneAt: 'x' }]).map(j => [j.id, j.text, j.done])) === J([['gj1', 'Parcel', true], ['gj2', 'Plants', false]]) && c.peopleGuestJobs_(new Array(30).fill('x')).length === 20);
  void who;
}

console.log('\nThe owner adds, edits, ends and renews a guest');
{
  const c = ctx({ props: Object.assign({ VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', view: 'lite', hashes: [sha('ROBN-ROBN-ROBN-ROBN')] }] }) }, OWNER) });
  c.veraIdentify_('owner-tok');
  const add = run(c, 'webPeopleAddGuest_({ name: "Sitter – Dec trip", from: "2026-12-14", ends: "2026-12-23", sees: ["house", "jobs"], jobs: ["Take in the parcel on Thu"] })');
  const g = rec(c).people[2];
  check('added: a code, kept for the link; dates, parts and the extra job saved', add.ok && /^[A-Z2-9-]{19}$/.test(add.code) && g.guestCode === add.code && g.hashes[0] === sha(add.code) && g.guestFrom === '2026-12-14' && g.guestEnds === '2026-12-23' && J(g.guestSees) === J(['house', 'jobs']) && g.guestJobs[0].text === 'Take in the parcel on Thu', J(g));
  check('…and the code signs them in as a guest', J(c.veraIdentify_(add.code)) === J({ name: 'Sitter – Dec trip', owner: false, view: 'guest', ended: false }));
  const gt = c.__sheets['Access · Guest'];
  check('…with a column in Access · Guest following their parts (Stay unticked)', !!gt && gt.v[0][3] === 'Sam' && gt.v[0][4] === 'Sitter – Dec trip' && J(gt.v.slice(2).map(r => [r[2], r[4]])) === J([['house', true], ['house/wifi', true], ['house/how', true], ['house/call', true], ['jobs', true], ['stay', false]]), J(gt && gt.v));
  check('a guest can’t add anyone', run(c, 'webPeopleAddGuest_({ name: "Kit", ends: "2026-12-30" })').ok === false);
  c.veraIdentify_('owner-tok');
  check('an end date already passed, none, or a stay that starts after it ends: refused',
        /already passed/.test(run(c, 'webPeopleAddGuest_({ name: "Kit", ends: "2026-12-01" })').error) && /stops working/.test(run(c, 'webPeopleAddGuest_({ name: "Kit" })').error) && /starts after/.test(run(c, 'webPeopleAddGuest_({ name: "Kit", from: "2026-12-30", ends: "2026-12-20" })').error));
  check('a taken name is refused', /already listed/.test(run(c, 'webPeopleAddGuest_({ name: "robin", ends: "2026-12-30" })').error));
  const up = run(c, 'webPeopleGuestUpdate_({ name: "Sitter – Dec trip", sees: ["house", "jobs", "stay"], jobs: ["Take in the parcel on Thu", "Water the fern"] })');
  check('edit: parts and jobs change; the code doesn’t; Access · Guest follows', up.ok && J(up.guest.sees) === J(['house', 'jobs', 'stay']) && J(up.guest.jobs) === J(['Take in the parcel on Thu', 'Water the fern']) && rec(c).people[2].guestCode === add.code && gt.v[gt.v.length - 1][4] === true, J(up));
  const end = run(c, 'webPeopleEnd_({ name: "Sitter – Dec trip" })');
  check('End now: the code ended yesterday, so it stops at once', end.ok && end.guest.ended === true && rec(c).people[2].guestEnds === '2026-12-09' && c.veraIdentify_(add.code).ended === true);
  c.veraIdentify_('owner-tok');
  const renew = run(c, 'webPeopleGuestUpdate_({ name: "Sitter – Dec trip", ends: "2026-12-31" })');
  check('Renew: a new end date brings the same code back', renew.ok && renew.guest.ended === false && c.veraIdentify_(add.code).ended === false);
  c.veraIdentify_('owner-tok');
  check('only guests can be ended or edited as guests; a guest can’t be moved to Full or Lite', run(c, 'webPeopleEnd_({ name: "Robin" })').ok === false && run(c, 'webPeopleGuestUpdate_({ name: "Sam", ends: "2026-12-31" })').ok === false && /stays a guest/.test(run(c, 'webPeopleSetView_({ name: "Sitter – Dec trip", view: "full" })').error));
  const list = run(c, 'webPeopleList_()');
  const gl = list.people.filter(p => p.view === 'guest')[0];
  check('the list: a guest with dates, parts, jobs, ended or not, and the code for the link', gl && gl.from === '2026-12-14' && gl.ends === '2026-12-31' && gl.ended === false && J(gl.sees) === J(['house', 'jobs', 'stay']) && gl.code === add.code, J(gl));
  check('…people on Full or Lite never carry a code', list.people.filter(p => p.view !== 'guest').every(p => !('code' in p)));
  const nc = run(c, 'webPeopleNewCode_({ name: "Sitter – Dec trip" })');
  check('a new code for a guest: the link carries the new one', nc.ok && rec(c).people[2].guestCode === nc.code);
  run(c, 'webPeopleSignOut_({ name: "Sitter – Dec trip" })');
  check('sign out everywhere: no code to send either', rec(c).people[2].guestCode === '' && c.veraIdentify_(nc.code) === null);
  check('the routes', /case 'people_add_guest':\s+return jsonOut_\(webPeopleAddGuest_\(body\)\);/.test(WEB) && /case 'people_guest_update':\s+return jsonOut_\(webPeopleGuestUpdate_\(body\)\);/.test(WEB) && /case 'people_end':\s+return jsonOut_\(webPeopleEnd_\(body\)\);/.test(WEB)
        && /case 'guest_home':\s+return jsonOut_\(webGuestHome_\(e\)\);/.test(WEB) && /case 'guest_tick':\s+return jsonOut_\(webGuestTick_\(e\)\);/.test(WEB));
}

console.log('\nOne Access tab per version');
{
  const c = ctx();
  const old = [['Area', 'Tab', 'Id', 'Sam', 'Robin', 'Kit', 'Typed'], ['Opens on', '', 'opens_on', 'home', 'overview', 'flags', ''],
    ['Home', '(main tab)', 'full:home', true, true, true, true], ['Flags', '(main tab)', 'full:flags', false, false, true, true],
    ['Today', '(main tab)', 'lite:overview', true, false, true, true], ['Money', 'Paperwork › tax', 'lite:finances/tax', true, true, false, false]];
  const ppl = [{ name: 'Sam', owner: true, view: 'full' }, { name: 'Robin', view: 'lite' }, { name: 'Kit', view: 'full' }];
  const sp = run(c, 'accessSplitPlan_(' + J(old) + ', ' + J(ppl) + ')');
  check('split: Full has the full rows without "full:", the owner, Full people and a hand-typed column', J(sp.full) === J([['Area', 'Tab', 'Id', 'Sam', 'Kit', 'Typed'], ['Opens on', '', 'opens_on', 'home', 'flags', ''], ['Home', '(main tab)', 'home', true, true, true], ['Flags', '(main tab)', 'flags', false, true, true]]), J(sp.full));
  check('…Lite has the lite rows, the owner and Lite people; every tick kept', J(sp.lite) === J([['Area', 'Tab', 'Id', 'Sam', 'Robin', 'Typed'], ['Opens on', '', 'opens_on', 'home', 'overview', ''], ['Today', '(main tab)', 'overview', true, false, true], ['Money', 'Paperwork › tax', 'finances/tax', true, true, false]]), J(sp.lite));
  check('an empty old tab splits into nothing', J(run(c, 'accessSplitPlan_([], [])')) === J({ full: [], lite: [] }));
  check('what a person sees from a version’s tab: ids come back with the version, as the dashboards name them', J(c.accessFor_(sp.lite, 'Robin', false, 'lite')) === J({ hidden: ['lite:overview'], opensOn: 'overview' }) && J(c.accessFor_(sp.full, 'Sam', true, 'full').hidden) === J(['full:flags']));
  check('…the owner still can’t hide System from itself on a per-version tab', c.accessFor_([['Area', 'Tab', 'Id', 'Sam'], ['Opens on', '', 'opens_on', ''], ['System', '', 'system', false], ['System', '', 'system/people', false]], 'Sam', true, 'full').hidden.length === 0);
  check('the catalog for one version, and who has a column there', J(c.accessCatalogFor_([{ id: 'full:home', area: 'H', tab: 't' }, { id: 'lite:overview', area: 'T', tab: 't' }], 'lite')) === J([{ id: 'overview', area: 'T', tab: 't' }]) && J(c.accessNamesFor_(ppl.concat([{ name: 'G', view: 'guest' }]), 'full')) === J(['Sam', 'Kit']) && J(c.accessNamesFor_(ppl.concat([{ name: 'G', view: 'guest' }]), 'guest')) === J(['Sam', 'G']));
  check('dropping a gone guest’s column', J(c.accessDropCols_([['Area', 'Tab', 'Id', 'Sam', 'Gone'], ['x', 'y', 'house', true, false]], ['gone'])) === J([['Area', 'Tab', 'Id', 'Sam'], ['x', 'y', 'house', true]]));

  // End to end: the old tab, a sync, a version change, a rename, whoami.
  const legacy = mkSheet(old);
  const e = ctx({ props: Object.assign({ VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', view: 'lite', hashes: [sha('ROBN-ROBN-ROBN-ROBN')] }, { name: 'Kit', view: 'full', hashes: [sha('KITT-KITT-KITT-KITT')] }] }) }, OWNER), sheets: { Access: legacy } });
  e.veraIdentify_('ROBN-ROBN-ROBN-ROBN');
  const before = run(e, 'webWhoami_({ parameter: { dash: "lite" } })');
  check('before the split, whoami reads the old tab as it always did', J(before.hidden) === J(['full:flags', 'lite:overview', 'full:system/people']) && before.opensOn === 'overview' && before.canSwitch === false, J(before));
  e.veraIdentify_('owner-tok');
  check('before the split, the owner’s whoami says so (accessSplit false), so the dashboard syncs whatever its daily stamp says', run(e, 'webWhoami_({ parameter: { dash: "full" } })').accessSplit === false);
  const s1 = run(e, 'webAccessSync_({ catalog: [{ id: "full:home", area: "Home", tab: "(main tab)" }, { id: "full:life", area: "Life", tab: "(main tab)" }, { id: "lite:overview", area: "Today", tab: "(main tab)" }] })');
  const F = () => e.__sheets['Access · Full'], L = () => e.__sheets['Access · Lite'];
  check('the first sync splits once and renames the old tab "Access (old)"', s1.ok && s1.split === true && !!F() && !!L() && e.__sheets['Access (old)'] === legacy && !e.__sheets.Access && e.__logs.some(l => /split into Access · Full and Access · Lite/.test(l[2])));
  // Rows follow the catalog's order (home, life), so the new page sits right after Home.
  const lifeRow = F().v.filter(r => r[2] === 'life')[0];
  check('…then adds the new page to its version’s tab, ticked', !!lifeRow && F().v.indexOf(lifeRow) === F().v.map(r => r[2]).indexOf('home') + 1 && lifeRow.slice(3).every(x => x === true) && s1.addedRows === 1, J(F().v.map(r => r[2])));
  check('…and a second sync doesn’t split again', run(e, 'webAccessSync_({ catalog: [] })').split === false);
  e.veraIdentify_('ROBN-ROBN-ROBN-ROBN');
  const after = run(e, 'webWhoami_({ parameter: { dash: "lite" } })');
  check('after: Robin sees the same as before (ticks kept), from Access · Lite', J(after.hidden) === J(['lite:overview', 'full:system/people']) && after.opensOn === 'overview', J(after));
  e.veraIdentify_('owner-tok');
  const me = run(e, 'webWhoami_({ parameter: { dash: "lite" } })');
  check('…after it, true; and nobody else is told', run(e, 'webWhoami_({ parameter: {} })').accessSplit === true && (e.veraIdentify_('ROBN-ROBN-ROBN-ROBN'), !('accessSplit' in run(e, 'webWhoami_({ parameter: {} })'))) && (e.veraIdentify_('owner-tok'), true));
  check('the full dashboard syncs when the sheet isn’t split yet, even if it already synced today', /if\(last!==today\|\|d\.accessSplit===false\)\{apiPost\(apiUrl,apiToken,\{action:'access_sync',/.test(APP));
  check('the owner: can switch; the first page is the one of the dashboard asking', me.canSwitch === true && me.opensOn === 'home' && run(e, 'webWhoami_({ parameter: {} })').opensOn === 'home' && L().v[1][3] === 'home');
  run(e, 'webPeopleSetView_({ name: "Robin", view: "full" })');
  check('moving Robin to Full adds her column to Access · Full, all ticked; her Lite column stays', F().v[0].indexOf('Robin') > 2 && F().v.slice(2).every(r => r[F().v[0].indexOf('Robin')] === true) && L().v[0].indexOf('Robin') > 2 && L().v[2][L().v[0].indexOf('Robin')] === false);
  const rn = run(e, 'webPeopleRename_({ name: "Robin", to: "Robyn" })');
  check('rename reaches every tab with their column', rn.ok && F().v[0].indexOf('Robyn') > 2 && L().v[0].indexOf('Robyn') > 2 && F().v[0].indexOf('Robin') === -1);
  F().v[0].push('Kitty');
  check('…and refuses when a tab already has both the old and the new name, changing nothing', /Access · Full tab already has a column named Kitty/.test(run(e, 'webPeopleRename_({ name: "Kit", to: "Kitty" })').error || '') && rec(e).people.some(p => p.name === 'Kit'));
  check('the panel counts each person against their own version’s tab', (() => { const l = run(e, 'webPeopleList_()'); const k = l.people.filter(p => p.name === 'Kit')[0]; return l.access.split === true && k.total === 3; })());
}

console.log('\nThe nightly run: guests gone for good');
{
  const gt = mkSheet([['Area', 'Tab', 'Id', 'Sam', 'Old guest', 'New guest'], ['Opens on', '', 'opens_on', '', '', ''], ['House', '', 'house', true, true, true]]);
  const c = ctx({ props: Object.assign({ VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Old guest', view: 'guest', guestEnds: '2026-11-01', hashes: ['x'] }, { name: 'New guest', view: 'guest', guestEnds: '2026-12-01', hashes: ['y'] }] }) }, OWNER), sheets: { 'Access · Guest': gt, 'Access · Full': mkSheet([['Area', 'Tab', 'Id', 'Sam'], ['Opens on', '', 'opens_on', '']]) } });
  c.veraIdentify_('owner-tok');
  const r = run(c, 'accessSyncWith_([], "nightly")');
  check('a guest ended more than 30 days ago leaves the list and Access · Guest; one ended 9 days ago stays (Renew)', r.ok && J(r.removedGuests) === J(['Old guest']) && J(rec(c).people.map(p => p.name)) === J(['Sam', 'New guest']) && J(gt.v[0]) === J(['Area', 'Tab', 'Id', 'Sam', 'New guest']), J(gt.v));
}

console.log('\nThe guest lock');
{
  const c = ctx();
  const g = { name: 'S', owner: false, view: 'guest', ended: false }, gEnd = Object.assign({}, g, { ended: true });
  check('a guest: only the guest routes', c.guestGate_(g, 'guest_home') === '' && c.guestGate_(g, 'guest_tick') === '' && c.guestGate_(g, 'whoami') === '' && /only open the guest page/.test(c.guestGate_(g, 'flags')) && c.guestGate_(g, 'people_list') !== '' && c.guestGate_(g, 'chat') !== '' && c.guestGate_(g, '') !== '');
  check('an ended guest: only the page that says so', c.guestGate_(gEnd, 'guest_home') === '' && /ended/.test(c.guestGate_(gEnd, 'guest_tick')) && /ended/.test(c.guestGate_(gEnd, 'whoami')));
  check('everyone else is untouched', c.guestGate_({ name: 'Sam', owner: true, view: 'full' }, 'people_list') === '' && c.guestGate_({ name: 'R', view: 'lite' }, 'flags') === '' && c.guestGate_(null, 'x') === '');
  check('doGet and doPost check it right after the sign-in, before any route', /if \(!isAuthorized_\(e\)\) return errOut_\('Unauthorized', 401\);\s+const action = \(e\.parameter && e\.parameter\.action\) \|\| 'status';\s+const guestNo = guestGate_\(_veraWho_, action\);[^\n]*\n\s+if \(guestNo\) return errOut_\(guestNo, 403\);/.test(fnSrc(WEB, 'doGet'))
        && /if \(!isAuthorized_\(e\)\) return errOut_\('Unauthorized', 401\);\s+const action = body && body\.action;\s+const guestNo = guestGate_\(_veraWho_, action\);[^\n]*\n\s+if \(guestNo\) return errOut_\(guestNo, 403\);/.test(fnSrc(WEB, 'doPost')));
}

console.log('\nThe guest page');
{
  const HOUSE = [
    { section: 'Internet', subsections: [{ subsection: '', rows: [{ label: 'Network', value: 'HomeNet' }, { label: 'Password', value: 'hunter22' }] }] },
    { section: 'House', subsections: [{ subsection: 'Heating', rows: [{ label: 'Thermostat', value: 'Hall, set to 68', notes: 'Eco at night' }, { label: 'Alarm PIN', value: '4321' }, { label: 'Spare key', value: 'With the neighbour', private: true }] }] },
    { section: 'Emergency contacts', subsections: [{ subsection: '', rows: [{ label: 'Vet', value: '555 010 2030' }] }] },
    { section: 'Insurance', subsections: [{ subsection: '', rows: [{ label: 'Home policy', value: 'ABC-123', private: false }] }] },
    { section: 'Guests', subsections: [{ subsection: '', rows: [{ label: 'Room', value: 'Upstairs, left' }, { label: 'Parking', value: 'Driveway, right side' }] }] },
    { section: 'Utilities', subsections: [{ subsection: '', rows: [{ label: 'Water shutoff', value: 'Basement', star: true }, { label: 'Account number', value: '99887766' }] }] }];
  const c = ctx({ house: HOUSE });
  const h = c.guestHouse_(HOUSE);
  check('Wi-Fi: the network lines, password included (a sitter needs it)', J(h.wifi.map(l => l.label)) === J(['Network', 'Password']));
  check('how things work: the practical lines; a PIN, a line marked private and money sections never', J(h.how.map(l => l.label)) === J(['Thermostat']) && !J(h).includes('4321') && !J(h).includes('With the neighbour') && !J(h).includes('ABC-123') && !J(h).includes('99887766'));
  check('who to call: contact sections and ⭐ emergency lines', J(h.call.map(l => l.label)) === J(['Vet', 'Water shutoff']));
  check('stay: the guest lines (room, parking)', J(c.guestStay_(HOUSE).map(l => l.label)) === J(['Room', 'Parking']));
  const chores = [{ ID: 'ch1', Chore: 'Feed the cat', Cadence: 'Daily', Checked: true, 'Checked By': 'Sam', 'For Sitter': true }, { ID: 'ch2', Chore: 'Pay the bills', Cadence: 'Monthly', Checked: false, 'For Sitter': '' }, { ID: 'ch3', Chore: 'Water plants', Cadence: 'Weekly', Checked: false, 'For Sitter': 'TRUE' }];
  check('jobs: chores marked For sitter, then their own extras', J(c.guestJobs_(chores, [{ id: 'gj1', text: 'Parcel', done: false }])) === J([{ id: 'ch1', text: 'Feed the cat', when: 'Daily', done: true, by: 'Sam', mine: false }, { id: 'ch3', text: 'Water plants', when: 'Weekly', done: false, by: '', mine: false }, { id: 'gj1', text: 'Parcel', when: '', done: false, by: '', mine: true }]));
  check('what shows: both the parts set and Access · Guest must allow it', J(c.guestShows_(['guest:house/wifi'], ['house', 'jobs'])) === J({ house: true, wifi: false, how: true, call: true, jobs: true, stay: false }) && c.guestShows_(['guest:house'], ['house']).how === false);

  // End to end, with the sheet.
  const choreSheet = mkSheet([['ID', 'Chore', 'Cadence', 'Sort', 'Checked', 'Checked At', 'Added Date', 'Last Done', 'Due By', 'Owner', 'Checked By', 'For Sitter']].concat(chores.map(x => [x.ID, x.Chore, x.Cadence, 1, x.Checked, '', '', '', '', 'Either', x['Checked By'] || '', x['For Sitter']])));
  const e = ctx({ house: HOUSE, props: Object.assign({ VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', view: 'lite', hashes: [sha('ROBN-ROBN-ROBN-ROBN')] }] }) }, OWNER), sheets: { Chores: choreSheet } });
  e.veraIdentify_('owner-tok');
  const add = run(e, 'webPeopleAddGuest_({ name: "Jo", from: "2026-12-14", ends: "2026-12-23", sees: ["house", "jobs"], jobs: ["Take in the parcel"] })');
  e.veraIdentify_(add.code);
  const page = run(e, 'webGuestHome_({ parameter: {} })');
  check('the guest’s page: their dates, and only the parts they see (no Stay sent at all)', page.ok && page.name === 'Jo' && page.from === '2026-12-14' && page.ends === '2026-12-23' && page.preview === false && page.shows.stay === false && !('stay' in page) && page.house.wifi.length === 2 && page.jobs.length === 3, J(page));
  const t1 = run(e, 'webGuestTick_({ parameter: { id: "gj1", done: "true" } })');
  check('ticking their own job saves it on them', t1.ok && rec(e).people[2].guestJobs[0].done === true);
  const t2 = run(e, 'webGuestTick_({ parameter: { id: "ch3", done: "true" } })');
  check('ticking a sitter chore ticks the chore, as them ("Done by Jo")', t2.ok && t2.by === 'Jo' && J(e.__toggles.slice(-1)[0]) === J({ id: 'ch3', checked: 'true' }));
  check('a chore not marked For sitter can’t be ticked by a guest', /isn’t one of your jobs/.test(run(e, 'webGuestTick_({ parameter: { id: "ch2", done: "true" } })').error) && e.__toggles.length === 1);
  e.__sheets['Access · Guest'].v.forEach((r, i) => { if (r[2] === 'jobs') e.__sheets['Access · Guest'].v[i][4] = false; });
  check('Jobs unticked in Access · Guest: not shown, and no ticks', !('jobs' in run(e, 'webGuestHome_({ parameter: {} })')) && /aren’t on your page/.test(run(e, 'webGuestTick_({ parameter: { id: "gj1", done: "false" } })').error));
  e.veraIdentify_('owner-tok');
  const pv = run(e, 'webGuestHome_({ parameter: { as: "Jo" } })');
  check('the owner’s preview: exactly that guest’s page, marked as a preview', pv.ok && pv.preview === true && pv.name === 'Jo' && J(pv.shows) === J(page.shows && Object.assign({}, page.shows, { jobs: false })));
  check('…and a preview never ticks', /Previewing/.test(run(e, 'webGuestTick_({ parameter: { id: "gj1", done: "true" } })').error));
  check('…a name that isn’t a guest: says so', /No guest by that name/.test(run(e, 'webGuestHome_({ parameter: { as: "Robin" } })').error));
  e.veraIdentify_('ROBN-ROBN-ROBN-ROBN');
  check('a Lite person can’t preview a guest', run(e, 'webGuestHome_({ parameter: { as: "Jo" } })').ok === false);
  e.veraIdentify_('owner-tok'); run(e, 'webPeopleEnd_({ name: "Jo" })');
  e.veraIdentify_(add.code);
  const ended = run(e, 'webGuestHome_({ parameter: {} })');
  check('ended: the page says so, and nothing else is sent', ended.ok && ended.ended === true && !('house' in ended) && !('jobs' in ended) && ended.owner === 'Sam');
  check('the Chores route saves the For sitter tick', /if \(p\.sitter != null && p\.sitter !== ''\) sheet\.getRange\(i \+ 1, chCol_\(sheet, 'For Sitter'\) \+ 1\)\.setValue\(String\(p\.sitter\) === 'true'\);/.test(fnSrc(WEB, 'webUpdateChore_')));
}

console.log('\nThe dashboards');
{
  const block = s => { const a = s.indexOf('// ---- VeraVersions'), b = s.indexOf('// ---- /VeraVersions ----'); return a === -1 || b === -1 ? '' : s.slice(a, b); };
  check('the version switch is one block, the same in both dashboards', block(APP) !== '' && block(APP) === block(LITE) && IDX.includes(block(APP)));
  const v = vm.createContext({ localStorage: { _: {}, getItem(k) { return k in this._ ? this._[k] : null; }, setItem(k, x) { this._[k] = String(x); } }, window: { location: { replace(u) { v.__went = u; } } } });
  vm.runInContext(block(APP), v);
  const T = (who, dash, pref) => v.veraVersionTarget_(who, dash, pref);
  check('where each person goes: Lite people to Lite, Full people to Full, guests to the guest page; quietly',
        T({ view: 'lite' }, 'full') === 'lite' && T({ view: 'full' }, 'lite') === 'full' && T({ view: 'lite' }, 'lite') === '' && T({ view: 'guest' }, 'full') === 'guest' && T({ view: 'guest' }, 'lite') === 'guest' && T({ ok: false }, 'full') === '');
  check('the owner stays where they are, except Full sends them to Lite when Lite is their home on this device', T({ owner: true, view: 'full' }, 'lite', 'full') === '' && T({ owner: true, view: 'full' }, 'full', 'full') === '' && T({ owner: true, view: 'full' }, 'full', 'lite') === 'lite');
  v.localStorage.setItem('vera_token_lite', 'VICTORIA');
  v.veraGo_('lite', 'OWNER');
  check('switching carries the sign-in only where there is none (never over another person’s)', v.localStorage.getItem('vera_token_lite') === 'VICTORIA' && v.__went === 'dashboard-lite.html');
  v.veraGo_('full', 'OWNER');
  check('…and carries it where there is none', v.localStorage.getItem('vera_token') === 'OWNER' && v.__went === 'index.html');
  check('the full dashboard asks whoami as Full and goes where it says', /apiGet\(apiUrl,apiToken,\{action:'whoami',dash:'full'\},\{noRetry:true\}\)/.test(APP) && /const goTo=veraVersionTarget_\(d,'full',veraHomePref_\(\)\);if\(goTo\)\{veraGo_\(goTo,apiToken\);return;\}/.test(APP));
  check('lite asks as Lite and goes where it says (a Full person, a guest)', /apiGet\(apiUrl, apiToken, \{ action: 'whoami', dash: 'lite' \}, \{ noRetry: true \}\)/.test(LITE) && /const goTo = veraVersionTarget_\(d, 'lite', veraHomePref_\(\)\);\s+if \(goTo\) \{ veraGo_\(goTo, apiToken\); return; \}/.test(LITE));
  check('the pill shows only for someone who can switch, in both headers', /who&&who\.canSwitch&&React\.createElement\(VersionPill,\{dash:'full',apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP) && /\{who && who\.canSwitch && <VersionPill dash="lite" apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>\}/.test(LITE));
  check('People & access: grouped Full, Lite, Guests, with Add a guest', /grp\('full','Full dashboard'/.test(APP) && /grp\('lite','Lite dashboard'/.test(APP) && /'Guests · '\+guests\.length/.test(APP) && /"＋ Add a guest"/.test(APP) && /function PpGuestForm\(/.test(APP) && /function PpGuest\(/.test(APP));
  check('chores: the 🧳 For sitter tick saves through update_chore', /function chSitter_\(c\)/.test(APP) && /action:'update_chore',id,sitter:String\(on\)/.test(APP) && /onUpdateSitter:onUpdateChoreSitter/.test(APP));
  // The guest page's own helpers.
  const gs = (GHTML.match(/<script>([\s\S]*?)<\/script>/) || [])[1] || '';
  const pure = gs.slice(0, gs.indexOf('var Q = new URLSearchParams'));
  const g = vm.createContext({ Date, String, RegExp, decodeURIComponent });
  vm.runInContext(pure, g);
  check('guest.html reads the link’s #u=…&c=…', J(g.gpParseHash_('#u=' + encodeURIComponent('https://script.test/exec?x=1') + '&c=ABCD-EFGH')) === J({ url: 'https://script.test/exec?x=1', code: 'ABCD-EFGH' }) && J(g.gpParseHash_('')) === J({ url: '', code: '' }) && J(g.gpParseHash_('#c=%E0%A4%A')) === J({ url: '', code: '' }));
  check('…a phone number becomes a tel: link; anything else doesn’t', g.gpPhone_('555 010 2030') === '5550102030' && g.gpPhone_('+1 (555) 010-2030') === '+15550102030' && g.gpPhone_('Basement') === '' && g.gpPhone_('12') === '');
  check('…the line under the greeting: a sitter thanks, a visitor welcome', /minding the house until/.test(g.gpLead_({ ends: '2026-12-23', shows: { jobs: true } })) && /^Welcome! Everything for your stay, until/.test(g.gpLead_({ ends: '2026-12-23', shows: { jobs: false } })));
  check('…it drops the code from the address bar, keeps it on the device under its own key, and the preview uses the owner’s own sign-in',
        /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/.test(GHTML) && /var GP_KEY = 'vera_token_guest'/.test(GHTML) && /token = load\(FROM === 'lite' \? 'vera_token_lite' : 'vera_token'\)/.test(GHTML));
  check('…no search engine, no referrer', /<meta name="robots" content="noindex, nofollow">/.test(GHTML) && /<meta name="referrer" content="no-referrer">/.test(GHTML));
  check('the guest link is built from the dashboard’s own folder', (() => { const s = APP.slice(APP.indexOf('function ppGuestLink_('), APP.indexOf('\n', APP.indexOf('function ppGuestLink_('))); const x = vm.createContext({ encodeURIComponent, String }); vm.runInContext(s, x); return x.ppGuestLink_('https://me.github.io/vera/index.html?_r=1#x', 'https://script.test/exec', 'AB CD') === 'https://me.github.io/vera/guest.html#u=https%3A%2F%2Fscript.test%2Fexec&c=AB%20CD'; })());
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
