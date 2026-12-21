// Career: four equal tracks (FP&A, PMO, Transformation, Business partner).
// The new tracks get their own criteria and readiness verdict, an existing
// Career doc is topped up once, the job agent's Tracker labels and ROLE-MATCH
// tracks are read, and the dashboard offers all four wherever a track is chosen.
// Invented people, companies and figures only.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('docs/app.js'), INDEX = read('docs/index.html');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const { sandbox } = require('./career_fixtures.js')(read);
const run = (S, code) => vm.runInContext(code, S);

console.log('the four tracks');
{
  const S = sandbox();
  check('four tracks, in order', J(run(S, 'carTrackIds_()')) === J(['fpa', 'pmo', 'tx', 'bp']));
  check('…named Transformation and Business partner', run(S, 'carTrackName_("tx")') === 'Transformation' && run(S, 'carTrackName_("bp")') === 'Business partner');
  check('criteria groups are the core plus each track', J(run(S, 'carGroups_()')) === J(['core', 'fpa', 'pmo', 'tx', 'bp']));
  const starter = run(S, 'CAR_STARTER_CRITERIA_');
  const of = g => starter.filter(c => c[1] === g).map(c => c[0]);
  check('Transformation has its four criteria', J(of('tx')) === J(['tx-roadmap', 'tx-redesign', 'tx-change', 'tx-data']), J(of('tx')));
  check('Business partner has its four criteria', J(of('bp')) === J(['bp-commercial', 'bp-decision', 'bp-performance', 'bp-advisor']), J(of('bp')));
  check('every starter criterion belongs to a known group', starter.every(c => run(S, 'carGroups_()').indexOf(c[1]) !== -1));
}

console.log('\nan existing Career doc is topped up once');
{
  const S = sandbox();
  run(S, 'carMigrateV1_()');
  const sheet = () => run(S, 'getSpreadsheet().getSheetByName("Career Criteria")');
  const ids = () => run(S, 'carReadCriteria_()').map(c => c.id);
  // A doc migrated before the move: no Transformation or Business partner criteria yet.
  const sh = sheet();
  sh.rows = sh.rows.filter((r, i) => i === 0 || !/^(tx|bp)-/.test(String(r[0])));
  check('(setup) the old doc has 13 criteria', ids().length === 13, ids().length);
  const g = run(S, 'webGetCareer_()');
  check('the first read adds the 8 new starter criteria', ids().length === 21 && ids().indexOf('tx-roadmap') !== -1 && ids().indexOf('bp-advisor') !== -1, ids().length);
  check('…as starter criteria, active', run(S, 'carReadCriteria_()').filter(c => /^(tx|bp)-/.test(c.id)).every(c => c.source === 'starter' && c.active === true));
  check('a verdict for each of the four tracks', ['fpa', 'pmo', 'tx', 'bp'].every(t => g.readiness[t] && typeof g.readiness[t].pct === 'number'));
  check('the track list sent to the dashboard has four', g.tracks.length === 4);
  run(S, 'webGetCareer_()');
  check('a second read adds nothing', ids().length === 21);
  sh.rows = sh.rows.filter((r, i) => i === 0 || String(r[0]) !== 'bp-advisor');
  run(S, 'webGetCareer_()');
  check('a criterion deleted after the top-up stays deleted', ids().length === 20 && ids().indexOf('bp-advisor') === -1);
  check('the missing-starter rule is pure', J(run(S, 'carStarterMissing_(["core-people"])').map(c => c[0]).slice(0, 2)) === J(['core-exec', 'core-scope']));
}

console.log('\nthe job agent\'s Tracker labels');
{
  const S = sandbox();
  const t = v => run(S, 'carTrackOf_(' + J(v) + ')');
  check('Transformation → tx', t('Transformation') === 'tx');
  check('Business partner → bp', t('Business partner') === 'bp' && t('Finance business partner') === 'bp');
  check('FP&A and PMO still read', t('FP&A') === 'fpa' && t('PMO') === 'pmo');
  check('an old Both stays Both', t('Both') === 'both');
  check('a cell naming two tracks reads as the first', t('Business partner; PMO') === 'bp' && t('Transformation, FP&A') === 'tx');
  check('anything else is unassigned', t('Operations') === 'unassigned' && t('') === 'unassigned');
}

console.log('\nROLE-MATCH tracks');
{
  const S = sandbox();
  const m = v => run(S, 'carRoleMatchTrack_(' + J(v) + ')');
  check('one of the four ids is kept', m('tx') === 'tx' && m('bp') === 'bp' && m('fpa') === 'fpa');
  check('both and fpa,pmo stay both', m('both') === 'both' && m('fpa,pmo') === 'both' && m('pmo, fpa') === 'both');
  check('another list keeps its first track', m('bp,pmo') === 'bp' && m('tx, fpa, pmo') === 'tx');
  check('an unknown track is refused', m('ops') === '' && m('fpa,ops') === '' && m('') === '');
  const role = track => 'ROLE-MATCH v1 | 2026-10-23\n' + J({ dateFound: '2026-10-23', title: 'Director, Business Transformation', company: 'Invented Co',
    level: 'Director', track: track, score: { total: 80 }, jobLink: 'https://jobs.example/t' });
  const ok = run(S, 'carParseRoleMatch_(' + J(role('tx')) + ')');
  check('a Transformation ROLE-MATCH is accepted', ok.ok === true && ok.match.track === 'tx', J(ok));
  const bad = run(S, 'carParseRoleMatch_(' + J(role('ops')) + ')');
  check('an unknown track is refused, naming the four', bad.ok === false && /fpa, pmo, tx, bp/.test(bad.error), bad.error);
}

console.log('\neverything else that takes a track');
{
  const S = sandbox();
  run(S, 'carMigrateV1_()');
  const sc = g => run(S, 'webCareerSaveCriterion_({ criterion: { group: ' + J(g) + ', name: "Invented criterion" } })');
  check('a Business partner criterion can be added', sc('bp').ok === true);
  check('an unknown group is still refused', sc('ops').ok === false);
  const kept = run(S, 'carCleanSuggestions_({ suggestions: [{ group: "tx", name: "Invented recurring ask" }, { group: "ops", name: "Nope" }] }, [])');
  check('a suggested Transformation criterion is kept, an unknown group dropped', kept.length === 1 && kept[0].group === 'tx');
  check('the suggestion prompt names all four tracks', /tx \(Transformation\)/.test(run(S, 'carSuggestPrompt_([], [])')) && /bp \(Business partner\)/.test(run(S, 'carSuggestPrompt_([], [])')));
  check('a title is guessed onto the new tracks', run(S, 'carInferTrack_("Finance Transformation Lead")') === 'tx' &&
        run(S, 'carInferTrack_("Senior Finance Business Partner")') === 'bp' && run(S, 'carInferTrack_("Director, FP&A")') === 'fpa');
  const brand = run(S, 'carCleanBrand_({ positioning: { core: "a", tx: "b", bp: "c", evil: "d" } })');
  check('Brand keeps a positioning line per track', brand.positioning.tx === 'b' && brand.positioning.bp === 'c' && brand.positioning.evil === undefined);
  check('…and starts with one per track', J(Object.keys(run(S, 'carBrandDefaults_()').positioning)) === J(['core', 'fpa', 'pmo', 'tx', 'bp']));
  const brief = run(S, 'carParsePiesBrief_(' + J('PIES-BRIEF v1 | 2026-10\n' + J({ accomplishments: [],
    internalCalibration: [{ level: 'AD', function: 'Transformation', track: 'tx', score: 70 }, { level: 'AD', function: 'Ops', track: 'ops' }] })) + ')');
  check('a PIES calibration line on a new track is kept, an unknown one dropped', brief.ok && brief.brief.internalCalibration.length === 1 && brief.brief.internalCalibration[0].track === 'tx');
  const ctx = run(S, 'carBuildMatcherContext_({ tracks: CAR_TRACKS_, ladder: [], constraints: {}, readiness: {}, evidence: [], staticProfile: "", today: new Date(2026, 9, 23) })');
  check('MATCHER-CONTEXT asks for one of the four tracks', /ONE track/.test(ctx) && /"track":"fpa\|pmo\|tx\|bp"/.test(ctx), ctx.slice(-600));
  check('…and reads each track\'s readiness', /- Transformation: not assessed/.test(ctx) && /- Business partner: not assessed/.test(ctx));
}

console.log('\nthe dashboard');
{
  [['app.js', APP], ['index.html', INDEX]].forEach(([n, src]) => {
    check(n + ': the four tracks are listed once and reused', /var CAR_TRACK_OPTS=\[\['fpa','FP&A'\],\['pmo','Program & Project Management'\],\['tx','Transformation'\],\['bp','Business partner'\]\];/.test(src));
    check(n + ': short names for the new tracks', /var CAR_TRACK_SHORT=\{fpa:'FP&A',pmo:'PMO',tx:'Transformation',bp:'Business partner'\};/.test(src));
    check(n + ': the rung and intent forms offer all four', src.indexOf("sel('track',[['','None (history)']].concat(CAR_TRACK_OPTS))") !== -1 && src.indexOf("[['','All tracks']].concat(CAR_TRACK_OPTS).map(") !== -1);
    check(n + ': criteria are grouped by every track', src.indexOf("var groups=[['core','Core']].concat(Object.keys(CAR_TRACK_SHORT)") !== -1);
    check(n + ': the Pipeline filter has every track', src.indexOf("[['all','All']].concat(Object.keys(CAR_TRACK_SHORT)") !== -1);
    check(n + ': a contact can help with any of the four', src.indexOf('"Helps with (none = all tracks)"),CAR_TRACK_OPTS.map(') !== -1);
    check(n + ': Brand has a positioning box per track', src.indexOf("CAR_TRACK_OPTS.map(function(o){return carH(React.Fragment,{key:o[0]},carField(o[1],area(f.positioning[o[0]]") !== -1);
    check(n + ': a credential can support the new tracks', src.indexOf("var CAR_CRED_TRACKS=['FP&A','Program & Project Management','Transformation','Business partner'];") !== -1);
    check(n + ': a suggested contact keeps a new track', src.indexOf("tracks:['fpa','pmo','tx','bp'].indexOf(m.track)!==-1?[m.track]:[]") !== -1);
    check(n + ': no "Both tracks" label is left', src.indexOf('Both tracks') === -1 && src.indexOf('none = both tracks') === -1);
  });
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
