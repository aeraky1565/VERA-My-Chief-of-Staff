const NR__ = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'NightlyRunner.js'), 'utf8');   // the night's one list (#256)
// #218 People & access. Pins:
//  - sign-in: the owner's shared token still works; a person's code works by its
//    fingerprint (typed in any case, with spaces), the code itself is never stored;
//    "Sign out everywhere" stops every code of theirs; a new code leaves the old ones;
//  - the Access tab: rows for every tab of both dashboards, a column per person
//    (new ones all ticked), an Opens on row, ticks never overwritten by a sync;
//  - whoami: the person, their view, first tab and hidden tabs; the owner can't hide
//    System or People & access from itself; People & access is the owner's;
//  - the owner-only endpoints, and Slack's own posts checked by its verification token;
//  - the dashboards: both hide unticked tabs through the shared menu, land on the
//    person's first tab, and a lite-view person is sent to the lite dashboard.
// Invented names and codes.
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const PEOPLE = read('People.js'), WEB = read('WebApp.js'), APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const fnSrc = (src, name) => { const a = src.indexOf('function ' + name + '('); if (a === -1) return ''; const m = /\)\s*\{/g; m.lastIndex = a; let d = 0, j = src.indexOf('{', m.exec(src).index); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(a, j + 1); };

function ctx(opts) {
  const o = opts || {};
  const props = Object.assign({}, o.props || {});
  let uuid = 0;
  const sheets = Object.assign({}, o.sheets || {});   // by name: the old Access tab, and Access · Full / Lite / Guest (#261)
  if (o.sheet) sheets.Access = o.sheet;
  const c = {
    String, Array, Object, JSON, Math, Number, isNaN, parseInt, Date, RegExp,
    Logger: { log: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => 'uuid-' + (++uuid),
    },
    getConfigValues: () => o.config || {},
    getWebToken_: () => props.VERA_WEB_TOKEN || '',
    veraLocked_: fn => fn(),
    getSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => { const sh = mkSheet([]); sh.__sheets = sheets; sh.__name = n; sheets[n] = sh; return sh; } }),
  };
  Object.keys(sheets).forEach(n => { sheets[n].__sheets = sheets; sheets[n].__name = n; });
  c.__props = props; c.__sheet = n => sheets[n || 'Access'] || null; c.__sheets = sheets;
  Object.assign(c, o.extra || {});
  vm.createContext(c);
  vm.runInContext(PEOPLE, c);
  return c;
}
function mkSheet(v) {
  const s = { v: v.map(r => r.slice()), boxes: null,
    getLastRow: () => s.v.length, getLastColumn: () => (s.v[0] || []).length,
    getRange: (r, col, nr, nc) => ({
      getValues: () => s.v.slice(r - 1, r - 1 + nr).map(x => x.slice(col - 1, col - 1 + nc)),
      setValues: vals => { vals.forEach((row, i) => { s.v[r - 1 + i] = s.v[r - 1 + i] || []; row.forEach((x, j) => { s.v[r - 1 + i][col - 1 + j] = x; }); }); },
      insertCheckboxes: () => { s.boxes = [r, col, nr, nc]; }, setFontWeight: () => {},
    }),
    setFrozenRows: () => {}, setFrozenColumns: () => {}, clearContents: () => { s.v = []; },
    setName: n => { if (s.__sheets) { delete s.__sheets[s.__name]; s.__sheets[n] = s; } s.__name = n; } };
  return s;
}
const run = (c, code) => vm.runInContext(code, c);
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

console.log('\nSign-in: who is this?');
{
  const c = ctx({ props: { VERA_WEB_TOKEN: 'owner-shared-token' }, config: { owner_name: 'Sam' } });
  check('the shared token is the owner, named from Config owner_name', J(c.veraIdentify_('owner-shared-token')) === J({ name: 'Sam', owner: true, view: 'full' }));
  c.__props.VERA_USER_TOKENS = J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', owner: false, view: 'lite', hashes: [sha('ABCD-EFGH-JKMN-PQRS')] }] });
  check('a person’s code: by its fingerprint', J(c.veraIdentify_('ABCD-EFGH-JKMN-PQRS')) === J({ name: 'Robin', owner: false, view: 'lite' }) && J(run(c, '_veraWho_')) === J({ name: 'Robin', owner: false, view: 'lite' }));
  check('…typed in lower case or with spaces', c.veraIdentify_(' abcd-efgh-jkmn-pqrs ') !== null && c.veraIdentify_('ABCD-EFGH -JKMN-PQRS') !== null);
  check('a wrong code, or none: nobody', c.veraIdentify_('ABCD-EFGH-JKMN-PQRT') === null && c.veraIdentify_('') === null && run(c, '_veraWho_') === null);
  check('no shared token set: only codes work', ctx({}).veraIdentify_('') === null && run(ctx({}), 'peopleWho_("x", "", [], function(){ return "h"; })') === null);
  check('isAuthorized_ asks who it is, and keeps the old shared token working', /return !!veraIdentify_\(token\);/.test(fnSrc(WEB, 'isAuthorized_')) && !/=== token;/.test(fnSrc(WEB, 'isAuthorized_')));
}

console.log('\nCodes');
{
  const c = ctx();
  const code = run(c, 'peopleCodeFrom_([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,250])');
  check('four groups of four from letters and digits that can’t be confused', /^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){3}$/.test(code) && !/[01OIL]/.test(code), code);
  const a = c.peopleNewCode_(), b = c.peopleNewCode_();
  check('a new code each time', a !== b && /^[A-Z2-9-]{19}$/.test(a));
  check('names: required, short, letters, not taken', c.peopleNameProblem_('', []) !== '' && c.peopleNameProblem_('X'.repeat(31), []) !== '' && c.peopleNameProblem_('R0bin', []) !== '' && c.peopleNameProblem_('robin', [{ name: 'Robin' }]) === 'robin is already listed' && c.peopleNameProblem_('Robin O\'Neil-Lee', []) === '');
}

console.log('\nRename: the list and the Access column, together');
{
  const c = ctx({ props: { VERA_WEB_TOKEN: 'owner-shared-token' } });   // no owner_name: the owner was saved as "Owner"
  c.veraIdentify_('owner-shared-token');
  const robin = run(c, 'webPeopleAdd_({ name: "Robin", view: "lite" })');
  const rec = () => JSON.parse(c.__props.VERA_USER_TOKENS);
  const sh = c.__sheet();
  sh.v.push(['Today', 'Home', 'full:home', false, true]);   // the owner hid one tab
  check('the owner starts as "Owner", with a column of that name', rec().people[0].name === 'Owner' && J(sh.v[0].slice(3)) === J(['Owner', 'Robin']));
  const r = run(c, 'webPeopleRename_({ name: "Owner", to: " Ahmed " })');
  check('rename: the list says Ahmed', r.ok && r.name === 'Ahmed' && r.was === 'Owner' && rec().people[0].name === 'Ahmed' && rec().people[0].owner === true, J(r));
  check('…the Access column is relabelled, so its ticks stay theirs', J(sh.v[0].slice(3)) === J(['Ahmed', 'Robin']) && sh.v[1 + 0] && sh.v[sh.v.length - 1][3] === false);
  check('…the shared token now greets Ahmed', c.veraIdentify_('owner-shared-token').name === 'Ahmed' && run(c, 'webWhoami_()').name === 'Ahmed');
  check('…and what Ahmed sees is unchanged (still one tab hidden)', J(run(c, 'webWhoami_()').hidden) === J(['full:home']));
  check('…codes keep working', c.veraIdentify_(robin.code).name === 'Robin' && (c.veraIdentify_('owner-shared-token'), true));
  check('a taken or bad name is refused, nothing changed', run(c, 'webPeopleRename_({ name: "Ahmed", to: "robin" })').ok === false && run(c, 'webPeopleRename_({ name: "Ahmed", to: "A1" })').ok === false && rec().people[0].name === 'Ahmed' && sh.v[0][3] === 'Ahmed');
  check('no one by that name', run(c, 'webPeopleRename_({ name: "Nobody", to: "Kit" })').ok === false);
  check('a change of case only is allowed (it is still them)', run(c, 'webPeopleRename_({ name: "Robin", to: "ROBIN" })').ok && sh.v[0][4] === 'ROBIN' && rec().people[1].name === 'ROBIN');
  sh.v[0].push('Kit');   // a column typed by hand
  check('both an old and a new column there: refused, nothing changed', /already has a column named Kit/.test(run(c, 'webPeopleRename_({ name: "ROBIN", to: "Kit" })').error || '') && rec().people[1].name === 'ROBIN');
  check('pure: a hand-typed column is adopted when the old one is gone', J(c.accessRenamePlan_(['Area', 'Tab', 'Id', 'Kit'], 'Robin', 'Kit')) === J({ col: 0, error: '' }) && J(c.accessRenamePlan_(['Area', 'Tab', 'Id', 'A', 'Robin'], 'robin', 'Kit')) === J({ col: 5, error: '' }));
  c.veraIdentify_(robin.code);
  check('only the owner may rename', /owner/.test(run(c, 'webPeopleRename_({ name: "Ahmed", to: "Sam" })').error || '') && rec().people[0].name === 'Ahmed');
  check('the route', /case 'people_rename':\s+return jsonOut_\(webPeopleRename_\(body\)\);/.test(WEB));
}

console.log('\nThe owner’s endpoints');
{
  const c = ctx({ props: { VERA_WEB_TOKEN: 'owner-shared-token' }, config: { owner_name: 'Sam' } });
  c.veraIdentify_('owner-shared-token');
  const add = run(c, 'webPeopleAdd_({ name: "Robin", view: "lite" })');
  const rec = () => JSON.parse(c.__props.VERA_USER_TOKENS);
  check('add: a first code, shown once, stored only as its fingerprint', add.ok && /^[A-Z2-9-]{19}$/.test(add.code) && J(rec().people.map(p => p.name)) === J(['Sam', 'Robin'])
        && !c.__props.VERA_USER_TOKENS.includes(add.code) && rec().people[1].hashes[0] === sha(add.code), J(add));
  check('…and that code signs Robin in', J(c.veraIdentify_(add.code)) === J({ name: 'Robin', owner: false, view: 'lite' }));
  c.veraIdentify_('owner-shared-token');
  check('…with an Access column ticked everywhere', c.__sheet() && J(c.__sheet().v[0]) === J(['Area', 'Tab', 'Id', 'Sam', 'Robin']));
  check('a taken name is refused', run(c, 'webPeopleAdd_({ name: "robin" })').ok === false);
  const second = run(c, 'webPeopleNewCode_({ name: "Robin" })');
  check('a new code: both work', second.ok && c.veraIdentify_(second.code) && c.veraIdentify_(add.code) && (c.veraIdentify_('owner-shared-token'), true));
  check('the view switch', run(c, 'webPeopleSetView_({ name: "Robin", view: "full" })').ok && rec().people[1].view === 'full' && run(c, 'webPeopleSetView_({ name: "Robin", view: "tv" })').ok === false);
  const out = run(c, 'webPeopleSignOut_({ name: "Robin" })');
  check('sign out everywhere: every code stops', out.ok && out.signedOut === 2 && c.veraIdentify_(add.code) === null && c.veraIdentify_(second.code) === null);
  c.veraIdentify_('owner-shared-token');
  const list = run(c, 'webPeopleList_()');
  check('the list: name, owner, view, codes, last seen, tab count', list.ok && J(list.people.map(p => [p.name, p.owner, p.view, p.codes])) === J([['Sam', true, 'full', 0], ['Robin', false, 'full', 0]]));
  const third = run(c, 'webPeopleNewCode_({ name: "Robin" })');
  c.veraIdentify_(third.code);
  check('Robin isn’t the owner: none of it is allowed', ['webPeopleList_()', 'webPeopleAdd_({ name: "Kit" })', 'webPeopleNewCode_({ name: "Sam" })', 'webPeopleSignOut_({ name: "Sam" })', 'webPeopleSetView_({ name: "Sam", view: "lite" })', 'webAccessSync_({ catalog: [] })']
        .every(x => { const r = run(c, x); return r.ok === false && /owner/.test(r.error); }));
  check('the routes', /case 'whoami':\s+return jsonOut_\(webWhoami_\(e\)\);/.test(WEB) && /case 'people_list':\s+return jsonOut_\(webPeopleList_\(\)\);/.test(WEB)
        && ['people_add', 'people_code', 'people_signout', 'people_view', 'access_sync'].every(a => new RegExp("case '" + a + "':\\s+return jsonOut_\\(web\\w+_\\(body\\)\\);").test(WEB)));
}

console.log('\nThe Access tab');
{
  const c = ctx();
  c.cat = [{ id: 'full:home', area: 'Home', tab: '(main tab)' }, { id: 'full:travel/aria', area: 'Travel', tab: 'Plan › aria' }];
  const p1 = run(c, 'accessSyncPlan_([], cat, ["Sam", "Robin"])');
  check('a new tab: headers, the Opens on row, a row per tab, all ticked', J(p1.values) === J([['Area', 'Tab', 'Id', 'Sam', 'Robin'], ['Opens on', '(their first tab)', 'opens_on', '', ''], ['Home', '(main tab)', 'full:home', true, true], ['Travel', 'Plan › aria', 'full:travel/aria', true, true]]) && p1.addedRows === 2, J(p1.values));
  c.v = p1.values; c.v[3][4] = false; c.v[1][4] = 'overview';
  c.cat2 = c.cat.concat([{ id: 'lite:overview', area: 'Today', tab: '(main tab)' }]);
  const p2 = run(c, 'accessSyncPlan_(v, cat2, ["Sam", "Robin", "Kit"])');
  check('a sync keeps every tick, adds the new tab ticked and the new person ticked', p2.values[3][4] === false && p2.values[1][4] === 'overview' && J(p2.values[4]) === J(['Today', '(main tab)', 'lite:overview', true, true, true]) && p2.values[3][5] === true && J(p2.addedCols) === J(['Kit']) && p2.addedRows === 1, J(p2.values));
  check('…and adds nothing when nothing is new', run(c, 'accessSyncPlan_(v, cat, ["Sam", "Robin"])').addedRows === 0);
  const a = run(c, 'accessFor_(v, "robin", false)');
  check('what Robin sees: the unticked tab hidden, and the first tab', J(a.hidden) === J(['full:travel/aria']) && a.opensOn === 'overview', J(a));
  c.v2 = [['Area', 'Tab', 'Id', 'Sam'], ['Opens on', '', 'opens_on', ''], ['System', '(main tab)', 'full:system', false], ['System', 'Settings › people', 'full:system/people', 'FALSE'], ['Flags', '(main tab)', 'full:flags', 'FALSE']];
  check('the owner can’t hide System or People & access from itself (FALSE as text counts)', J(run(c, 'accessFor_(v2, "Sam", true)').hidden) === J(['full:flags']));
  check('no column for them: nothing hidden', run(c, 'accessFor_(v, "Nobody", false)').hidden.length === 0);
  check('the count for the panel', J(run(c, 'accessCounts_(v, "Robin")')) === J({ visible: 1, total: 2 }));
  // whoami, end to end
  const sh = mkSheet([['Area', 'Tab', 'Id', 'Sam', 'Robin'], ['Opens on', '', 'opens_on', 'home', 'overview'], ['Home', '(main tab)', 'full:home', true, true], ['Flags', '(main tab)', 'full:flags', true, false]]);
  const w = ctx({ props: { VERA_WEB_TOKEN: 'tok', VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', view: 'lite', hashes: [sha('ROBN-ROBN-ROBN-ROBN')] }] }) }, sheet: sh });
  w.veraIdentify_('robn robn robn robn'.replace(/ /g, '-'));
  const me = run(w, 'webWhoami_()');
  check('whoami: who, the view, the first tab, and the hidden tabs (People & access is the owner’s)', me.ok && me.name === 'Robin' && me.view === 'lite' && me.owner === false && me.opensOn === 'overview' && J(me.hidden) === J(['full:flags', 'full:system/people']), J(me));
  check('…and records when they were last seen', !!JSON.parse(w.__props.VERA_USER_TOKENS).people[1].lastSeen);
  w.veraIdentify_('tok');
  const sync = run(w, 'webAccessSync_({ catalog: [{ id: "full:life/goals", area: "Life", tab: "Grow › goals" }, { id: "bad id!", area: "x" }] })');
  const full = w.__sheet('Access · Full');
  // Rows follow the dashboard's catalog; rows it doesn't list (home, flags here) stay, at the end.
  check('the owner’s first sync splits the old tab (#261): Access · Full has the full rows, ids without "full:", and the owner’s column only (Robin is on Lite)',
        sync.ok && sync.split === true && !!full && J(full.v.map(r => r[2])) === J(['Id', 'opens_on', 'life/goals', 'home', 'flags']) && J(full.v[0].slice(3)) === J(['Sam']) && full.v[1][3] === 'home', J(full && full.v));
  check('…a malformed id is dropped; the new row is ticked; the checkboxes go on the person cells only', sync.addedRows === 1 && full.v[2][3] === true && J(full.boxes) === J([3, 4, 3, 1]), J(full.boxes));
  check('…Access · Lite keeps Robin’s first page; the old tab is kept as "Access (old)"', w.__sheet('Access · Lite').v[0][4] === 'Robin' && w.__sheet('Access · Lite').v[1][4] === 'overview' && !w.__sheet('Access') && w.__sheet('Access (old)') === sh);
}

console.log('\nThe Access tab fills without the dashboard');
{
  const store = {}, logs = [], saves = [];
  const extra = { veraStoreGet_: k => (k in store ? store[k] : null), veraStoreSet_: (k, v) => { saves.push(k); store[k] = String(v); return true; },
                  veraLog_: (r, c, s, m) => logs.push([r, s, m]) };
  const owner = { VERA_WEB_TOKEN: 'tok', VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }] }) };
  // An Access tab that exists but has nothing in it (what the sheet showed).
  const empty = mkSheet([]);
  const a = ctx({ props: owner, sheet: empty, extra });
  a.veraIdentify_('tok');
  check('no list saved yet: the nightly run does nothing, and says why', /open the full dashboard once/.test(J(run(a, 'accessNightlySync_()'))) && empty.v.length === 0);
  const cat = [{ id: 'full:home', area: 'Home', tab: '(main tab)' }, { id: 'full:flags', area: 'Flags', tab: '(main tab)' }, { id: 'lite:overview', area: 'Overview', tab: '(main tab)' }];
  const r = run(a, 'webAccessSync_(' + J({ catalog: cat.concat([{ id: 'Bad!' }]) }) + ')');
  const af = () => a.__sheet('Access · Full'), al = () => a.__sheet('Access · Lite');
  check('an empty-but-present tab: the per-version tabs get the header, the Opens on row and a row per page', r.ok && r.addedRows === 3 && J(af().v[0]) === J(['Area', 'Tab', 'Id', 'Sam']) && af().v[1][2] === 'opens_on' && J(af().v.slice(2).map(x => x[2])) === J(['home', 'flags']) && J(al().v.slice(2).map(x => x[2])) === J(['overview']), J([af().v, al().v]));
  check('…and the dashboard’s list is saved (well-formed entries only)', J(JSON.parse(store.ACCESS_CATALOG || '[]').map(x => x.id)) === J(['full:home', 'full:flags', 'lite:overview']));
  const saved = saves.length;
  run(a, 'webAccessSync_(' + J({ catalog: cat }) + ')');
  check('the same list again is not re-saved', saved === 1 && saves.length === 1, J(saves));
  // A new person, then the nightly run, with nobody opening the dashboard.
  a.__props.VERA_USER_TOKENS = J({ people: [{ name: 'Sam', owner: true, view: 'full', hashes: [] }, { name: 'Robin', view: 'lite', hashes: [] }] });
  const n = run(a, 'accessNightlySync_()');
  check('the nightly run adds a new person’s column to their version’s tab, ticked everywhere', n.ok && J(n.addedCols) === J(['Robin']) && al().v[0][4] === 'Robin' && al().v.slice(2).every(x => x[4] === true) && af().v[0].length === 4, J(al().v));
  const quiet = run(a, 'accessNightlySync_()');
  check('…and nothing on a night with nothing new', quiet.ok && quiet.addedRows === 0 && quiet.addedCols.length === 0);
  // A write that fails says so, in the System Log and the reply.
  const broken = mkSheet([]); broken.getRange = () => { throw new Error('protected range'); };
  const b = ctx({ props: owner, sheets: { 'Access · Full': broken }, extra });
  b.veraIdentify_('tok');
  const f = run(b, 'webAccessSync_(' + J({ catalog: cat }) + ')');
  check('a write that fails is reported, and logged as a Warning', f.ok === false && /couldn’t be written: protected range/.test(f.error) && logs.some(x => x[0] === 'accessSync' && x[1] === 'Warning'), J(f));
  check('the People panel is told whether the tab is empty and whether a list is saved', J(run(a, 'webPeopleList_()').access) === J({ rows: 3, listSaved: true, split: true }) && J(run(ctx({ props: owner, extra: { veraStoreGet_: () => null } }), 'veraIdentify_("tok"), webPeopleList_()').access) === J({ rows: 0, listSaved: false, split: false }));
  check('not the owner: no sync', (() => { const p = ctx({ props: Object.assign({}, owner, { VERA_USER_TOKENS: J({ people: [{ name: 'Sam', owner: true, hashes: [] }, { name: 'Robin', view: 'lite', hashes: [sha('ROBN-ROBN-ROBN-ROBN')] }] }) }), extra }); p.veraIdentify_('ROBN-ROBN-ROBN-ROBN'); return run(p, 'webAccessSync_({ catalog: [] })').ok === false; })());
  check('the nightly run calls it', /S\('accessNightlySync_', \d, function\(\) \{ accessNightlySync_\(\); \}\)/.test(NR__));
  check('the People panel syncs when it opens, and offers “Fill it now” on an empty tab', /React\.useEffect\(function\(\)\{apiPost\(apiUrl,apiToken,syncBody\(\)\)\.catch\(function\(\)\{\}\)\.then\(load\);\},\[apiUrl,apiToken\]\);/.test(APP) && /className:"pp-access-empty"/.test(APP) && /'Fill it now'/.test(APP));
}

console.log('\nSlack’s posts');
{
  const c = ctx();
  check('the token is found in an event body, an interaction payload, a slash command or the raw body',
        c.slackPostToken_({}, { token: 'S1' }) === 'S1' && c.slackPostToken_({ parameter: { payload: J({ token: 'S2' }) } }, null) === 'S2'
        && c.slackPostToken_({ parameter: { token: 'S3', command: '/vera' } }, null) === 'S3'
        && c.slackPostToken_({ parameter: {}, postData: { contents: 'payload=' + encodeURIComponent(J({ token: 'S4' })) } }, null) === 'S4'
        && c.slackPostToken_({ parameter: {}, postData: { contents: 'command=%2Fvera&token=S5' } }, null) === 'S5');
  check('no SLACK_VERIFICATION_TOKEN yet: allowed, as before', c.slackPostOk_({}, { token: 'anything' }) === true);
  const s = ctx({ props: { SLACK_VERIFICATION_TOKEN: 'S1' } });
  check('set: Slack’s must match', s.slackPostOk_({}, { token: 'S1' }) === true && s.slackPostOk_({}, { token: 'nope' }) === false && s.slackPostOk_({ parameter: {} }, null) === false);
  const dp = fnSrc(WEB, 'doPost');
  check('doPost checks Slack’s form posts and events before handling them', /if \(!slackPostOk_\(e, null\)\) return errOut_\('Unauthorized', 401\);\s*return handleSlackFormPost_\(e\);/.test(dp)
        && /body\.type === 'url_verification'\)\) \{\s*if \(!slackPostOk_\(e, body\)\) return errOut_\('Unauthorized', 401\);/.test(dp));
  check('…and the dashboard’s posts still need a sign-in', /\/\/ VERA dashboard actions require auth\s*if \(!isAuthorized_\(e\)\) return errOut_\('Unauthorized', 401\);/.test(dp));
}

console.log('\nThe dashboards');
{
  const shared = s => { const a = s.indexOf('// ---- VeraTileNav'), b = s.indexOf('// ---- /VeraTileNav ----'); return s.slice(a, b); };
  check('the menu code that hides tabs is the same in both dashboards', shared(APP) === shared(LITE) && /function veraCan_\(id\)/.test(shared(APP)));
  check('…a hidden subtab leaves its menu, and an open one moves to the first allowed', /return by\[id\]&&veraCan_\(name\+'\/'\+id\);/.test(shared(APP)) && /if\(subHidden&&groups\[0\]&&!props\.none\)props\.onPick\(groups\[0\]\.tabs\[0\]\.id\);/.test(shared(APP)));
  check('…and the catalog the owner sends covers both dashboards', /veraAccessCatalog_\('full',VERA_MAIN_TABS\)\.concat\(veraAccessCatalog_\('lite',VERA_LITE_MAIN_TABS\)\)/.test(APP));
  check('full: the main tabs filtered, the first tab, and a lite-view person sent to lite', /VERA_MAIN_TABS\.map\(t=>t\.id\)\.filter\(tab=>veraCan_\(tab\)\)\.map\(tab=>/.test(APP)
        && /const goTo=veraVersionTarget_\(d,'full',veraHomePref_\(\)\);if\(goTo\)\{veraGo_\(goTo,apiToken\);return;\}/.test(APP) && /who\.opensOn&&ok\.indexOf\(who\.opensOn\)!==-1\)\{setActiveTab\(who\.opensOn\)/.test(APP));
  // Lite's bottom bar and All screen (no top tab bar any more) open only what veraCan_ allows.
  check('lite: the main tabs filtered and the first tab', /tab === 'settings' \|\| tab === 'all'\) return true;\n\s+if \(!veraCan_\(tab\)\) return false;/.test(LITE)
        && /const items = liteBarItems_\(plan\)\.filter\(b => liteCanOpen_\(b\.id, b\.sub\)\);/.test(LITE) && /: liteCanOpen_\(it\[2\], it\[3\]\)\);/.test(LITE) && /VERA_ACCESS = \{ dash: 'lite', hidden: hid \};/.test(LITE) && /if \(who\.opensOn && ok\.indexOf\(who\.opensOn\) !== -1\) \{ setActiveTabRaw\(who\.opensOn\)/.test(LITE));
  check('the lists the catalog uses match the real tab bars', (() => {
    const lite = (LITE.match(/const TOP_TABS = \[([\s\S]*?)\];/) || [])[1] || '';
    const liteIds = (lite.match(/id: '([a-z_]+)'/g) || []).map(x => x.slice(5, -1));
    const cat = (APP.match(/var VERA_LITE_MAIN_TABS=\[(.*?)\];/) || [])[1] || '';
    return J(liteIds) === J((cat.match(/id:'([a-z_]+)'/g) || []).map(x => x.slice(4, -1)));
  })());
  check('System › Settings › People & access', /\{id:'people',label:'👥 People & access'\}/.test(APP) && /cur==='people'&&h\(SysPeople,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP) && /items:\['notifications','trip_emails','config','ai','flags','feature_map','people'\]/.test(APP));
  check('sign-in asks for a code, and no token prefix is shown any more', /"Your sign-in code"/.test(APP) && /Your sign-in code/.test(LITE) && !/vera-b479/.test(APP) && !/vera-b479/.test(LITE));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
