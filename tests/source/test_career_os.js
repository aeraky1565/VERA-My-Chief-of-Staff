// Career OS link (#308, CareerOs.js). Pins:
//  - the Career OS folder comes from Settings › Linked files (a folder link or id); off without it;
//  - the Outbox doc's CAREER-OS v1 blocks parse into items (win, ladder, network, intent), with clear
//    refusals; an item decided once never comes back;
//  - Accept puts each kind into VERA through the usual writers and says so; Decline writes nothing;
//  - the snapshot doc is rewritten in place on Saturdays and on "Write snapshot now", with every
//    section, the four tracks and the Outbox decisions;
//  - the weekend memo line shows only when a session is due, with ideas and strategy when they are;
//  - the routes are owner only, the nightly step is the Career feature's, and Exchange lists the items.
// Invented people, companies and figures only.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const COS = read('CareerOs.js'), WEB = read('WebApp.js'), NR = read('NightlyRunner.js'), FEAT = read('Features.js'), WP = read('WeekendPlanner.js'), CAR = read('Career.js'),
      APP = read('docs/app.js'), INDEX = read('docs/index.html');
const { sandbox } = require('./career_fixtures.js')(read);
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;
const run = (S, code) => vm.runInContext(code, S);
const FOLDER = 'F'.repeat(28);

// A fake Drive: the linked folder, with career-os/ inside it (unless noOs), holding plain files.
function drive(opts) {
  opts = opts || {};
  let seq = 0, clock = 1;
  const files = {};
  const mkFolder = (name, id) => {
    const f = { id: id || ('P' + (++seq) + 'y'.repeat(24)), name, files: [], folders: [],
      getName: () => name,
      getFilesByName: n => { const l = f.files.filter(x => x.getName() === n); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
      getFiles: () => { const l = f.files.slice(); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
      getFoldersByName: n => { const l = f.folders.filter(x => x.name === n); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
      createFolder: n => { const c = mkFolder(n); f.folders.push(c); return c; },
      createFile: (n, content, mime) => { const x = mkFile(n, content, mime); f.files.push(x); return x; } };
    return f;
  };
  const mkFile = (name, content, mime) => {
    const id = 'D' + (++seq) + 'x'.repeat(24), st = { content: content || '', mime, updated: clock++, writes: 0 };
    const file = { st, getId: () => id, getName: () => name, getUrl: () => 'https://drive.example/' + id, isTrashed: () => false,
      getLastUpdated: () => new Date(st.updated), setContent: c => { st.content = c; st.updated = clock++; st.writes++; },
      getBlob: () => ({ getDataAsString: () => st.content }) };
    files[id] = file;
    return file;
  };
  const folder = mkFolder(opts.rootName || 'Career OS', FOLDER);
  const os = opts.noOs ? null : (opts.rootName === 'career-os' ? folder : folder.createFolder('career-os'));
  const DriveApp = {
    getFolderById: id => { if (id !== FOLDER) throw new Error('no access'); return folder; },
    getFileById: id => { if (!files[id]) throw new Error('no file'); return files[id]; } };
  const addOutbox = text => { const box = os.folders.find(x => x.name === 'outbox') || os.createFolder('outbox'); return box.createFile('outbox.md', text, 'text/markdown'); };
  const addMap = text => { const box = os.folders.find(x => x.name === 'outbox') || os.createFolder('outbox'); return box.createFile('map.md', text, 'text/markdown'); };
  const snapshots = () => { const inp = os && os.folders.find(x => x.name === 'inputs'); return inp ? inp.files.filter(f => f.getName() === 'vera-snapshot.md') : []; };
  return { DriveApp, folder, os, files, addOutbox, addMap, snapshots };
}
function world(cfg, d) {
  const fmt = (dt, tz, f) => { const p = n => String(n).padStart(2, '0');
    if (f === 'yyyy-MM') return dt.getFullYear() + '-' + p(dt.getMonth() + 1);
    if (f === 'yyyy-MM-dd') return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
    if (f === 'yyyy-MM-dd HH:mm') return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate()) + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
    if (f === 'u') return String(dt.getDay() === 0 ? 7 : dt.getDay());
    throw new Error('unknown format ' + f); };
  const S = sandbox({ getConfigValues: () => cfg || {}, Utilities: { formatDate: fmt }, DriveApp: d.DriveApp,
    featureOn_: () => true, recordApiHealth_: () => {} });
  vm.runInContext(COS, S);
  run(S, 'carMigrateV1_()');
  return S;
}
const OUTBOX = (date, items) => 'CAREER-OS v1 | ' + date + '\n' + J({ items });

console.log('reading the Outbox');
{
  const d = drive(), S = world({}, d);
  check('a folder link or id; anything else is no folder', run(S, 'cosFolderIdFrom_("https://drive.google.com/drive/folders/' + FOLDER + '?usp=sharing")') === FOLDER &&
        run(S, 'cosFolderIdFrom_("' + FOLDER + '")') === FOLDER && run(S, 'cosFolderIdFrom_("not a link")') === '');
  const text = 'Notes Claude keeps above the blocks.\n' +
    OUTBOX('2027-01-03', [{ id: 'w1', kind: 'win', statement: 'Drafted variance commentary with AI', scale: '25 min vs 2 h', criterion: 'Data & AI enablement' },
      { id: 'l1', kind: 'ladder', title: 'Director, Finance Transformation', track: 'tx', moveType: 'external' },
      { id: 'n1', kind: 'network', name: 'Priya Example', nextIntent: 'Coffee about the pricing review' },
      { kind: 'intent', text: 'Publish a 4-quarter automation roadmap', track: 'tx' },
      { id: 'x1', kind: 'gossip', text: 'nope' }, { id: 'w2', kind: 'win' }, { id: 'w1', kind: 'win', statement: 'dupe' }]) + '\n\n' +
    'CAREER-OS v2 | 2027-01-17\n{}\n' + 'CAREER-OS v1 | Jan 31\n{}\n' + 'CAREER-OS v1 | 2027-1-31\n{}\n' + 'CAREER-OS v1 | 2027-02-14\n{ not json';
  S.T = text;
  const p = run(S, 'cosParseOutbox_(T)');
  check('a block’s items come through with their kind and date', p.blocks.length === 1 && J(p.blocks[0].items.map(i => i.kind)) === J(['win', 'ladder', 'network', 'intent']) && p.blocks[0].items.every(i => i.date === '2027-01-03'), J(p.blocks));
  check('an item without an id gets one from its block and place', p.blocks[0].items[3].id === '2027-01-03-4');
  check('an unknown kind, a win without a statement, v2, a bad header, a bad date and bad JSON are each refused, by name', p.errors.length === 6 && /unknown kind "gossip"/.test(p.errors[0]) && /a win needs a statement/.test(p.errors[1]) &&
        /v2 isn’t supported/.test(p.errors[2]) && /first line isn’t "CAREER-OS v1 \| YYYY-MM-DD"/.test(p.errors[3]) && /"2027-1-31" needs a YYYY-MM-DD date/.test(p.errors[4]) && /doesn’t parse/.test(p.errors[5]), J(p.errors));
  check('the same id twice: the first counts', p.blocks[0].items.filter(i => i.id === 'w1').length === 1 && p.blocks[0].items[0].statement === 'Drafted variance commentary with AI');
  S.X = { kind: 'ladder', title: 'Some role', track: 'ops', moveType: 'sideways' };
  const lc = run(S, 'cosCleanItem_(X, "a")').item;
  check('an unknown track or move type is dropped, not trusted', lc.track === '' && lc.moveType === '');
  check('pending leaves out what was decided', J(run(S, 'cosPending_(' + J(p.blocks) + ', [{id:"w1"},{id:"n1"}])').map(i => i.id)) === J(['l1', '2027-01-03-4']));
}

console.log('\nthe weekend memo line');
{
  const d = drive(), S = world({}, d);
  const m = (sun, last) => run(S, 'cosMemoLine_(' + J(sun) + ',' + J(last || '') + ')');
  check('no session yet: due', m('2027-01-10') === 'Career: Sunday session due (fortnight review).');
  check('a session 7 days ago: nothing', m('2027-01-10', '2027-01-03') === '');
  check('12 days or more: due', m('2027-01-17', '2027-01-03') === 'Career: Sunday session due (fortnight review).');
  check('the first Sunday of a month adds ideas', m('2027-02-07', '2027-01-24') === 'Career: Sunday session due (fortnight review + ideas).');
  check('the last two weeks of a quarter add strategy', m('2027-03-21', '2027-03-07') === 'Career: Sunday session due (fortnight review + strategy).' && m('2027-03-14', '2026-12-01').indexOf('strategy') === -1);
  check('a bad date: nothing', m('soon') === '');
  check('the memo shows it in both the text and the email', /memoExtras\.career = cosMemoLineFor_\(Utilities\.formatDate\(wpSun, Session\.getScriptTimeZone\(\), 'yyyy-MM-dd'\)\)/.test(WP) &&
        /if \(extras\.career\) \{ parts\.push\(''\); parts\.push\('🧭 ' \+ extras\.career\); \}/.test(WP) && /if \(extras\.career\) rows\.push\('<tr><td class="wk-career"[^\n]*escapeHtmlWknd_\(extras\.career\)/.test(WP));
}

console.log('\nnightly, the snapshot, and Exchange');
{
  const d = drive(), off = world({}, d);
  check('no folder: off, nothing read or written', run(off, 'carCareerOs_(new Date(2027, 0, 9, 23))') === 'off' && d.snapshots().length === 0 && d.os.folders.length === 0);
  const S = world({ career_os_folder: 'https://drive.google.com/drive/folders/' + FOLDER }, d);
  run(S, 'webCareerSaveContact_({ contact: { name: "Priya Example", role: "peer", tracks: ["bp"], lastTouch: "2026-12-14" } })');
  run(S, 'webCareerSaveEvidence_({ evidence: { statement: "Automated 9 of 14 reports", month: "2026-12" } })');
  d.addOutbox(OUTBOX('2027-01-03', [{ id: 'w1', kind: 'win', statement: 'Drafted variance commentary with AI, saving $40k a year', scale: '25 min vs 2 h', criterion: 'Data & AI enablement' },
    { id: 'l1', kind: 'ladder', title: 'Director, Finance Transformation', track: 'tx', moveType: 'external' },
    { id: 'n1', kind: 'network', name: 'priya example', nextIntent: 'Coffee about the pricing review' },
    { id: 'n2', kind: 'network', name: 'Sam Newperson', nextIntent: 'Ask about their BU review', track: 'bp' },
    { id: 'i1', kind: 'intent', text: 'Publish a 4-quarter automation roadmap', track: 'tx' }, { id: 'w9', kind: 'win', statement: 'Not this one' },
    { id: 'Project Bluefin note', kind: 'intent', text: 'Mentor one analyst' }]));
  let r = run(S, 'carCareerOs_(new Date(2027, 0, 8, 23))');
  check('a Friday night reads the Outbox and writes no snapshot', r === 'outbox: 7 to review' && d.snapshots().length === 0, r);
  let g = run(S, 'webGetCareer_()').careerOs;
  check('Exchange gets the items, each with a line of text', g.configured && g.pending.length === 7 && g.pending[0].text === 'Drafted variance commentary with AI, saving $40k a year | 25 min vs 2 h' && g.lastBlock === '2027-01-03');
  check('…with figures marked for a check before accepting', g.pending[0].marks.some(m => m.kind === 'figure' && /\$40k/.test(m.text)), J(g.pending[0].marks));
  check('…and its id, type and date are never marked', !g.pending.some(it => it.marks.some(m => /2027|win|ladder|Bluefin/.test(m.text))));
  r = run(S, 'webCareerOsDecide_({ id: "w1", accept: true })');
  const ev = run(S, 'carReadEvidence_()').find(e => /variance commentary/.test(e.statement));
  check('Accept a win: into Evidence under its criterion, from Career OS', r.ok && r.message === 'Added to Evidence under Data & AI enablement.' && ev && J(ev.criterionIds) === J(['tx-data']) && ev.source === 'Career OS' && ev.month === '2027-01', r.message);
  r = run(S, 'webCareerOsDecide_({ id: "l1", accept: true })');
  const rung = run(S, 'carReadLadder_()').find(x => x.title === 'Director, Finance Transformation');
  check('Accept a ladder step: a future rung on its track', r.ok && /Added “Director, Finance Transformation” to the ladder/.test(r.message) && rung && rung.track === 'tx' && rung.status === 'future' && rung.moveType === 'external');
  r = run(S, 'webCareerOsDecide_({ id: "n1", accept: true })');
  const pri = run(S, 'carReadContacts_()').find(c => c.name === 'Priya Example');
  check('Accept a network touch for someone known: their next intent, the rest kept', r.ok && r.message === 'Next intent saved for Priya Example.' && pri.nextIntent === 'Coffee about the pricing review' && J(pri.tracks) === J(['bp']) && pri.lastTouch === '2026-12-14');
  r = run(S, 'webCareerOsDecide_({ id: "n2", accept: true })');
  check('…for someone new: added to Network', r.ok && r.message === 'Added Sam Newperson to Network.' && run(S, 'carReadContacts_()').some(c => c.name === 'Sam Newperson' && c.tracks[0] === 'bp'));
  r = run(S, 'webCareerOsDecide_({ id: "i1", accept: true })');
  check('Accept an intent: active, on its track, this quarter', r.ok && r.message === 'Intent added for Transformation.' && run(S, 'carReadIntents_()').some(i => i.text === 'Publish a 4-quarter automation roadmap' && i.track === 'tx' && i.status === 'active'));
  const before = run(S, 'carReadEvidence_()').length;
  r = run(S, 'webCareerOsDecide_({ id: "w9", accept: false })');
  check('Decline writes nothing to VERA and says so', r.ok && /Declined/.test(r.message) && run(S, 'carReadEvidence_()').length === before);
  check('a decided item can’t be decided again', /no longer waiting/.test(run(S, 'webCareerOsDecide_({ id: "w1", accept: true })').error));
  run(S, 'webCareerOsDecide_({ id: "Project Bluefin note", accept: false })');
  check('every decision is in the Exchange log', run(S, 'carReadExchangeLog_()').filter(l => l.payload === 'CAREER-OS').length === 7);
  run(S, 'carCareerOs_(new Date(2027, 0, 8, 23))');
  check('the next night’s read doesn’t bring them back', run(S, 'webGetCareer_()').careerOs.pending.length === 0);
  r = run(S, 'carCareerOs_(new Date(2027, 0, 9, 23))');
  const snaps = () => d.snapshots();
  const textOf = () => snaps()[0].st.content;
  const heads = () => textOf().split('\n').filter(l => /^## /.test(l)).map(l => l.slice(3));
  check('Saturday night writes career-os/inputs/vera-snapshot.md, as Markdown', /snapshot written/.test(r) && snaps().length === 1 && snaps()[0].st.mime === 'text/markdown' && /^# VERA Career snapshot\n\n## How to read this\n- Written by VERA/.test(textOf()), r);
  check('…with every section', J(heads()) === J(['How to read this', 'North star and ladder', 'Readiness per track', 'Evidence, last 3 months', 'Package', 'Network', 'TESS jobs, last 14 days', 'TESS jobs by title, last 90 days', 'Latest from PIES (sanitized)', 'Outbox decisions']), J(heads()));
  check('…the four tracks, readiness for each, the new rung and the network', /Four equal tracks: FP&A, Program & Project Management, Transformation, Business partner\./.test(textOf()) &&
        /Business partner: .*Commercial insight/.test(textOf()) && /future: Director, Finance Transformation · Transformation · external/.test(textOf()) && /Priya Example .*last touch 2026-12-14 · next: Coffee/.test(textOf()), textOf().slice(0, 900));
  check('…TESS not linked is said, not hidden', /TESS isn’t linked\./.test(textOf()));
  check('…and the decisions, so Claude won’t ask again', /accepted · win · Drafted variance commentary/.test(textOf()) && /declined · win · Not this one \(id w9\)/.test(textOf()));
  run(S, 'webCareerSaveEvidence_({ evidence: { statement: "Ran the January close review", month: "2027-01" } })');
  r = run(S, 'webCareerOsSnapshot_()');
  check('“Write snapshot now” rewrites the same file and says so', r.ok && r.message === 'Snapshot written to Drive (10 sections).' && snaps().length === 1 && snaps()[0].st.writes === 1 && /- 2027-01 · Ran the January close review/.test(textOf()), J(r));
  check('…and Exchange shows when and how it was written', run(S, 'webGetCareer_()').careerOs.snapshot.by === 'button');
  const W = world({ career_os_folder: 'G'.repeat(28) }, drive());
  check('a folder VERA can’t open says so', /can’t open the Career OS folder/.test(run(W, 'webCareerOsSnapshot_()').error));
  const nd = drive({ noOs: true }), N = world({ career_os_folder: FOLDER }, nd);
  check('no career-os folder inside: the snapshot says so, and the Outbox isn’t read', /no career-os folder inside the Career OS folder/.test(run(N, 'webCareerOsSnapshot_()').error) && run(N, 'cosReadOutbox_()').read === false);
  const kd = drive({ rootName: 'career-os' }), K = world({ career_os_folder: FOLDER }, kd);
  kd.addOutbox(OUTBOX('2027-01-03', [{ id: 'w1', kind: 'win', statement: 'Shipped it' }]));
  check('linking the career-os folder itself works too', run(K, 'webCareerOsSnapshot_()').ok && kd.snapshots().length === 1 && run(K, 'cosReadOutbox_()').pending === 1);
}

console.log('\njobs by title, for the map');
{
  const S = world({}, drive());
  S.R = [
    { title: 'Director, Finance Transformation', track: 'tx', salaryRange: '$165,000 - $180,000', status: 'Saved' },
    { title: 'Director, Finance Transformation (Remote)', track: 'tx', salaryRange: '$170k–$190k', status: 'Applied' },
    { title: 'director,  finance transformation', track: 'tx', salaryRange: '', status: 'Passed' },
    { title: 'Transformation Lead', track: 'tx', salaryRange: '$150k', status: 'New' },
    { title: 'Associate Director, FP&A', track: 'fpa', salaryRange: 'not stated', status: 'Interviewing' },
    { title: '', track: 'fpa', status: 'New' }];
  const L = run(S, 'cosJobsByTitle_(R)');
  check('the same title is one line, ignoring case, spacing and (notes)', L.filter(l => /Director, Finance Transformation/i.test(l)).length === 1, J(L));
  check('…with the count, the pay range across them, saved and applied', L.indexOf('Transformation · Director, Finance Transformation: 3 found, $165k–$190k, 1 saved, 1 applied') !== -1, J(L));
  check('one pay figure shows once; no pay shows no range; Interviewing counts as applied', L.indexOf('Transformation · Transformation Lead: 1 found, $150k') !== -1 && L.indexOf('FP&A · Associate Director, FP&A: 1 found, 1 applied') !== -1, J(L));
  check('tracks in order, most-found title first, a blank title skipped', J(L) === J(['FP&A · Associate Director, FP&A: 1 found, 1 applied', 'Transformation · Director, Finance Transformation: 3 found, $165k–$190k, 1 saved, 1 applied', 'Transformation · Transformation Lead: 1 found, $150k']), J(L));
  S.M = Array.from({ length: 18 }, (_, i) => ({ title: 'Role ' + i, track: 'pmo', status: 'New' }));
  const M = run(S, 'cosJobsByTitle_(M)');
  check('at most 15 titles a track, and the rest are counted', M.length === 16 && M[15] === 'Program & Project Management: 3 more titles not listed.', J(M.slice(-2)));
  S.D = { tracks: [], ladder: [], jobs90: [], jobsNote: 'TESS isn’t linked.' };
  check('no jobs: the section says why', run(S, 'cosSnapshotSections_(D)').find(x => x.h === 'TESS jobs by title, last 90 days').lines[0] === 'TESS isn’t linked.');
}

console.log('\nthe Career OS map');
{
  const S = world({}, drive());
  const MAP = (date, stations) => '# Career map\n\nnotes\n\nCAREER-MAP v1 | ' + date + '\n' + J({ stations });
  S.T = 'CAREER-MAP v1 | 2026-11-01\n' + J({ stations: [{ track: 'fpa', title: 'Old role' }] }) + '\n\n' + MAP('2026-12-23', [
    { track: 'fpa', title: 'VP, FP&A', move: 'external', payLo: '$260k', payHi: 320000, criteria: ['People leadership', 'core-direction'], why: 'Where the line tops out.' },
    { track: 'tx', title: 'Transformation Director · fintech', stretch: true, industry: 'Fintech', move: 'sideways' },
    { track: 'ops', title: 'Head of Ops' }, { title: '' }, { track: 'fpa', title: 'vp, fp&a' }]);
  const p = run(S, 'cosParseMap_(T)');
  check('the newest block counts, dated', p.date === '2026-12-23' && !p.stations.some(x => x.title === 'Old role'));
  check('a station keeps its fields; the level comes from the title; pay parses from text', J(p.stations[0]) === J({ id: 'os-1', track: 'fpa', title: 'VP, FP&A', level: 'VP', move: 'external', stretch: false, industry: '', payLo: 260000, payHi: 320000, criteria: ['People leadership', 'core-direction'], payBasis: '', rubric: [], why: 'Where the line tops out.' }), J(p.stations[0]));
  check('a stretch keeps its industry; an unknown move becomes external', p.stations[1].stretch === true && p.stations[1].industry === 'Fintech' && p.stations[1].move === 'external');
  check('an unknown track and a missing title are refused by name; the same title twice counts once', p.stations.length === 2 && p.errors.length === 2 && /needs a track/.test(p.errors[0]) && /needs a title/.test(p.errors[1]), J(p.errors));
  check('v2 and a bad date are refused', /v2 isn’t supported/.test(run(S, 'cosParseMap_("CAREER-MAP v2 | 2027-01-01\\n{}")').errors[0]) && /needs a YYYY-MM-DD date/.test(run(S, 'cosParseMap_("CAREER-MAP v1 | soon\\n{}")').errors[0]));
  check('no block: no stations, no errors', J(run(S, 'cosParseMap_("# Career map")')) === J({ date: '', stations: [], errors: [] }));
  const d = drive(), M = world({ career_os_folder: FOLDER }, d);
  d.addMap(MAP('2026-12-23', [{ track: 'bp', title: 'BU CFO', criteria: ['Commercial insight'], why: 'Where the partner track leads.' }]));
  check('the nightly run reads career-os/outbox/map.md', /map: 1 station\(s\)/.test(run(M, 'carCareerOs_(new Date(2027, 0, 8, 23))')));
  const v = run(M, 'webGetCareer_()').careerOs.map || { stations: [] };
  check('…and the career view carries it', v.date === '2026-12-23' && (v.stations || []).length === 1 && (v.stations[0] || {}).title === 'BU CFO');
  check('Write snapshot now reads the map too, and says so', /Career map: 1 role read\./.test(run(M, 'webCareerOsSnapshot_()').message));
}

console.log('\nrubric, focus and calibration');
{
  const S = world({}, drive());
  S.T = 'CAREER-MAP v1 | 2027-01-01\n' + J({ focus: { month: '2027-01', items: [{ trend: 'AI in the forecast cycle', chase: 'One AI win in planning', evidence: '7 of 18 postings' }, { trend: '' }], sources: [{ name: 'Newsletter A', url: 'https://example.com/a' }, { name: 'Bad link', url: 'javascript:alert(1)' }] },
    stations: [{ track: 'fpa', title: 'VP, FP&A', payLo: 260000, payHi: 320000, payBasis: 'DC area base, Dec 2026', rubric: [{ name: 'Board-level reporting', from: 'industry standard', grade: 'GAP' }, { name: 'AI-assisted forecasting', grade: 'great' }, { from: 'no name' }] }] });
  const p = run(S, 'cosParseMap_(T)');
  S.L = 'CAREER-MAP v1 | 2027-01-01\n' + J({ focus: { items: [{ trend: 'T', evidence: 'e'.repeat(450) }] }, stations: [{ track: 'fpa', title: 'R', payBasis: 'b'.repeat(250) }] });
  const lp = run(S, 'cosParseMap_(L)');
  check('long text survives: focus evidence to 400, pay basis to 200', !!lp.focus && lp.focus.items[0].evidence.length === 400 && (lp.stations[0] || {}).payBasis.length === 200);
  S.W = { kind: 'criterion', action: 'retire', name: 'X', why: 'w'.repeat(700) };
  check('a proposal keeps up to 600 characters of reasons', (run(S, 'cosCleanItem_(W, "w")').item || { why: '' }).why.length === 600);
  check('a station keeps its pay basis and its own rubric; a bad grade is no grade; a nameless row is dropped', p.stations[0].payBasis === 'DC area base, Dec 2026' && J(p.stations[0].rubric) === J([{ name: 'Board-level reporting', from: 'industry standard', grade: 'gap', note: '' }, { name: 'AI-assisted forecasting', from: '', grade: '', note: '' }]), J(p.stations[0].rubric));
  check('the focus: month, trends with what to chase, sources (only web links kept)', !!p.focus && p.focus.month === '2027-01' && p.focus.items.length === 1 && p.focus.items[0].chase === 'One AI win in planning' && J(p.focus.sources) === J([{ name: 'Newsletter A', url: 'https://example.com/a' }, { name: 'Bad link', url: '' }]), J(p.focus));
  S.C = [{ kind: 'criterion', action: 'add', name: 'AI-assisted forecasting', group: 'fpa', meaning: 'Uses AI in the plan and forecast', why: '7 of 18 postings' },
    { kind: 'criterion', action: 'add', name: 'X', group: 'ops' }, { kind: 'criterion', action: 'promote', name: 'X' }, { kind: 'criterion', action: 'reword', name: 'X' },
    { kind: 'grade', criterion: 'Executive visibility', to: 'proven', evidence: 'Presented at steering' }, { kind: 'grade', criterion: 'X', to: 'great' }];
  const cl = run(S, 'C.map(function(x, i) { return cosCleanItem_(x, "c" + i); })');
  check('a criterion change and a grade change come through', cl[0].item && cl[0].item.group === 'fpa' && cl[4].item && cl[4].item.to === 'proven');
  check('…and bad ones are refused by name', /needs a group/.test(cl[1].error) && /needs an action/.test(cl[2].error) && /needs a new name or meaning/.test(cl[3].error) && /needs "to"/.test(cl[5].error), J(cl.map(c => c.error)));
  check('each reads as one line in Exchange', run(S, 'cosItemText_(C[0])') === 'Add “AI-assisted forecasting” to FP&A: Uses AI in the plan and forecast | Why: 7 of 18 postings' && run(S, 'cosItemText_(C[4])') === 'Executive visibility → proven | Evidence: Presented at steering');

  // The monthly calibration can only add files: outbox-<anything>.md and map-<YYYY-MM>.md are read too.
  const d = drive(), M = world({ career_os_folder: FOLDER }, d);
  d.addOutbox('# Outbox\n\n' + OUTBOX('2027-01-03', [{ id: 'w1', kind: 'win', statement: 'Shipped it' }]));
  const box = d.os.folders.find(x => x.name === 'outbox');
  box.createFile('outbox-2027-01-calibration.md', OUTBOX('2027-01-01', [{ id: 'k1', kind: 'criterion', action: 'add', name: 'AI-assisted forecasting', group: 'fpa', meaning: 'Uses AI in the plan and forecast' },
    { id: 'g1', kind: 'grade', criterion: 'Executive visibility', to: 'proven', evidence: 'Presented at steering' }, { id: 'k2', kind: 'criterion', action: 'retire', name: 'Benefits realisation' }]), 'text/markdown');
  box.createFile('notes.md', OUTBOX('2027-01-02', [{ id: 'zz', kind: 'win', statement: 'not read' }]), 'text/markdown');
  d.addMap('CAREER-MAP v1 | 2026-12-23\n' + J({ stations: [{ track: 'fpa', title: 'Old map role' }] }));
  box.createFile('map-2027-01.md', 'CAREER-MAP v1 | 2027-01-01\n' + J({ stations: [{ track: 'bp', title: 'BU CFO' }], focus: { month: '2027-01', items: [{ trend: 'T' }] } }), 'text/markdown');
  run(M, 'carCareerOs_(new Date(2027, 0, 8, 23))');
  const g = run(M, 'webGetCareer_()').careerOs;
  check('the Outbox reads outbox.md and every outbox-*.md, nothing else', J(g.pending.map(i => i.id).sort()) === J(['g1', 'k1', 'k2', 'w1']), J(g.pending.map(i => i.id)) + ' ' + J(g.errors));
  check('the newest map file counts, with its focus', !!g.map && g.map.date === '2027-01-01' && (g.map.stations[0] || {}).title === 'BU CFO' && !!g.map.focus && g.map.focus.items[0].trend === 'T');
  let r = run(M, 'webCareerOsDecide_({ id: "k1", accept: true })');
  const added = run(M, 'carReadCriteria_()').find(c => c.name === 'AI-assisted forecasting');
  check('Accept a new criterion: it’s in Readiness, in its group, from the Career OS', r.ok && /Added “AI-assisted forecasting” to FP&A in Readiness\./.test(r.message) && added && added.group === 'fpa' && added.active !== false, J(r));
  r = run(M, 'webCareerOsDecide_({ id: "g1", accept: true })');
  const ev = run(M, 'carReadCriteria_()').find(c => c.name === 'Executive visibility');
  check('Accept a grade: an override with the evidence, which you can clear', r.ok && /Executive visibility set to proven in Readiness/.test(r.message) && ev && ev.statusOverride === 'proven' && /Career OS: Presented at steering/.test(ev.overrideNote || ''), J(ev));
  r = run(M, 'webCareerOsDecide_({ id: "k2", accept: true })');
  check('Accept a retirement: the criterion is no longer active', r.ok && run(M, 'carReadCriteria_()').find(c => c.name === 'Benefits realisation').active === false, J(r));
}

console.log('\nwiring');
{
  check('the routes are owner only', /case 'career_os_decide':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webCareerOsDecide_\(body\)\);/.test(WEB) && /case 'career_os_snapshot':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webCareerOsSnapshot_\(\)\);/.test(WEB));
  check('a nightly step, and it’s the Career feature’s', /S\('carCareerOs_', 3, function\(\) \{ return carCareerOs_\(\); \}\)/.test(NR) && /'carCareerFlags_', 'carCareerOs_'\], notif: \['career_cert_expiry'\]/.test(FEAT));
  check('CAREER-OS is a payload, and Exchange lists it in How it connects', /careerOs: 'CAREER-OS' \}/.test(CAR) && APP.indexOf("what:'CAREER-OS v1 (wins, ladder steps, network touches, intents)'") !== -1);
  check('the Career OS folder parses as a linked file', /t\.match\(\/\\\/folders\\\/\(\[A-Za-z0-9_-\]\{20,\}\)\/\)/.test(FEAT));
  check('GET career carries the Career OS view', /careerOs: typeof cosView_ === 'function' \? cosView_\(\) : \{ configured: false \}/.test(CAR));
  check('both built files have the Exchange box', [APP, INDEX].every(s => s.indexOf('function CarOsBox({cos,busy,onDecide,onSnapshot})') !== -1 && s.indexOf('carH(CarOsBox,{cos:cos,busy:b,onDecide:osDecide,onSnapshot:osSnapshot})') !== -1 && s.indexOf('function CarPasteFlow(') !== -1));
}

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nCareer › Exchange › From Career OS @' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      window.__posts = []; window.__reloads = 0;
      window.apiPost = async (u, t, b) => { window.__posts.push(b); return b.action === 'career_os_snapshot' ? { ok: true, message: 'Snapshot written to Drive (9 sections).' } : { ok: true, message: b.accept ? 'Added to Evidence under Data & AI enablement.' : 'Declined. The next snapshot tells Claude, so it won’t ask again.' }; };
      const data = { exchange: { log: [], overdue: { brief: {}, intents: {} } }, careerOs: { configured: true, snapshot: { at: '2027-01-09 23:00', by: 'saturday' }, lastBlock: '2027-01-03', errors: [],
        pending: [{ id: 'w1', kind: 'win', date: '2027-01-03', text: 'Drafted variance commentary with AI, saving $40k a year', marks: [{ kind: 'figure', text: '$40k' }] },
                  { id: 'n1', kind: 'network', date: '2027-01-03', text: 'Priya Example: Coffee about the pricing review', marks: [] }] } };
      document.body.innerHTML = '<div id="t" style="padding:0 16px"></div><div id="u" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('t')).render(React.createElement(CarExchange, { data, busy: false, apiUrl: 'x', apiToken: 't', onReload: async () => { window.__reloads++; } }));
      ReactDOM.createRoot(document.getElementById('u')).render(React.createElement(CarOsBox, { cos: { configured: false }, busy: false, onDecide() {}, onSnapshot() {} }));
    });
    await page.waitForTimeout(300);
    const box = await page.$eval('#t .car-os', n => n.innerText);
    const order = await page.$$eval('#t section', ns => ns.map(n => n.getAttribute('aria-label') || (n.querySelector('h3') || {}).textContent));
    check('two bridges in order: PIES, then Career OS, then the outside role and the log', J(order) === J(['PIES', 'Career OS', 'A role found outside the job alerts', 'Exchange log']), J(order));
    const steps = sel => page.$$eval(sel + ' .car-step h4', ns => ns.map(n => n.textContent));
    check('PIES steps in the order you do them', J(await steps('#t .car-ex-pies')) === J(['Paste this month’s PIES-BRIEF', 'Check and import', 'Copy VERA-INTENTS to PIES']));
    check('Career OS steps in order, VERA’s own steps marked as automatic', J(await steps('#t .car-os')) === J(['VERA writes the snapshot', 'Run a session', 'VERA reads the Outbox', 'From Career OS: 2 to review']) &&
          J(await page.$$eval('#t .car-os .car-step-n', ns => ns.map(n => n.classList.contains('auto')))) === J([true, false, true, false]));
    check('…naming the two files in career-os/', /career-os\/inputs\/vera-snapshot\.md/.test(box) && /career-os\/outbox\/outbox\.md/.test(box));
    check('each paste box has its own Preview', await page.$$eval('#t textarea#car-paste, #t textarea#car-paste-role', ns => ns.length) === 2);
    check('the box says how many are waiting, when the snapshot was written, and the last session', /From Career OS: 2 to review/.test(box) && /Snapshot: 2027-01-09 23:00 \(Saturday\)/.test(box) && /last Sunday session: 2027-01-03/.test(box), box.slice(0, 200));
    check('each item shows its kind, date and text, and what to check', J(await page.$$eval('#t .car-os-item', ns => ns.map(n => n.dataset.kind))) === J(['win', 'network']) && /Win → Evidence/.test(box) && /Check before accepting: \$40k/.test(box));
    await page.click('#t .car-os-item[data-kind="win"] .car-os-accept'); await page.waitForTimeout(150);
    check('Accept sends the item and says what happened', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'career_os_decide', id: 'w1', accept: true }) && /Added to Evidence under Data & AI enablement\./.test(await page.evaluate(() => document.body.innerText)) && await page.evaluate(() => window.__reloads) === 1);
    await page.click('#t .car-os-item[data-kind="network"] .car-os-decline'); await page.waitForTimeout(150);
    check('Decline sends accept: false and says so', J((await page.evaluate(() => window.__posts)).pop()) === J({ action: 'career_os_decide', id: 'n1', accept: false }) && /Declined\./.test(await page.evaluate(() => document.body.innerText)));
    await page.click('#t .car-os-snap'); await page.waitForTimeout(150);
    check('Write snapshot now asks the server and says it’s done', (await page.evaluate(() => window.__posts)).pop().action === 'career_os_snapshot' && /Snapshot written to Drive/.test(await page.evaluate(() => document.body.innerText)));
    check('without a folder it says where to set one', /Set the Career OS folder in Settings › Linked files/.test(await page.$eval('#u .car-os', n => n.innerText)));
    check('no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
