const NR__ = require('fs').readFileSync(require('path').join(process.env.VERA_ROOT || require('path').join(__dirname, '..', '..'), 'NightlyRunner.js'), 'utf8');   // the night's one list (#256)
// The family Christmas lists, read by STRUCTURE (WishLists.js).
//
// The old reader took getParagraphs(), which returns every table cell as its own
// paragraph across every year: the dashboard showed a pile of words. These tests run
// the real file in a vm against invented docs laid out like the real ones — a year
// banner, a Wishlist with struck items, a gift table with ticked checklist boxes and
// blank template rows, and an old-format year with Cost, "Purchased - X" and a Total.
// Invented names and items only.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WL = read('WishLists.js'), WEB = read('WebApp.js'), CODE = read('Code.js'), README = read('README.md');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');

let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n))
                             : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

// ---- a fake DocumentApp body ------------------------------------------------
const T = { PARAGRAPH: 'P', LIST_ITEM: 'L', TABLE: 'T' };
const ATTR = { STRIKETHROUGH: 'STRIKE' };
function textEl(type, text, struck) {
  return {
    getType: () => type, getText: () => text,
    getAttributes: () => ({ STRIKE: struck ? true : null }),
    editAsText: () => ({ getText: () => text, isStrikethrough: () => (struck ? true : false) }),
  };
}
const P = (t, s) => textEl(T.PARAGRAPH, t, s);
const L = (t, s) => textEl(T.LIST_ITEM, t, s);
// A cell holding plain text, or a checklist box (ticked = its list item is struck).
const cell = c => {
  const kids = typeof c === 'string' ? [P(c)] : [L('', c.ticked)];
  return { getText: () => (typeof c === 'string' ? c : ''), getNumChildren: () => kids.length, getChild: k => kids[k] };
};
function TBL(rows) {
  return {
    getType: () => T.TABLE,
    asTable: () => ({
      getNumRows: () => rows.length,
      getRow: r => ({ getNumCells: () => rows[r].length, getCell: c => cell(rows[r][c]) }),
    }),
  };
}
const body = kids => ({ getNumChildren: () => kids.length, getChild: i => kids[i] });
const BOX = t => ({ ticked: !!t });

// Laid out like the real docs: title, then years newest first.
const DOC = body([
  P('Robin’s Christmas List'),
  TBL([['2026']]),
  P('Wishlist'),
  L(''),
  TBL([['Item', 'Purchaser', 'Purchased', 'Wrapped'], ['', '', BOX(1), BOX(1)], ['', '', BOX(0), BOX(0)]]),
  TBL([['2025']]),
  P(''),
  P('Wishlist'),
  L('Yoga Matt', true),
  L('Hiking Socks'),
  L('Ceramic Teapot'),
  P(''),
  TBL([
    ['Item', 'Purchaser', 'Purchased', 'Wrapped'],
    ['Yoga Mat', 'VV', BOX(1), BOX(0)],
    ['Hiking Socks', 'Stocking AE', BOX(0), BOX(0)],
    ['Board Game', 'VV/AE', BOX(1), BOX(1)],
    ['Candle', 'QX', BOX(0), BOX(0)],
    ['Scarf', 'Jordan', BOX(1), BOX(0)],
    ['', '', BOX(0), BOX(0)],
    ['', '', '', ''],
  ]),
  P('2019'),
  TBL([
    ['Item', 'Cost', 'Who is purchasing'],
    ['Teapot', '$30', 'Purchased - Vic'],
    ['Slippers', '$20', 'VV-wrapped'],
    ['Book', '$15', ''],
    ['Total', '$65', ''],
  ]),
  P('Ideas for next year'),
  L('Pottery class'),
  L('Plant stand'),
  P('Someone added a link here https://example.com/x'),
]);

function sandbox(over) {
  const S = Object.assign({
    DocumentApp: { ElementType: T, Attribute: ATTR, openById: () => ({ getBody: () => DOC }) },
    Logger: { log() {} }, JSON, Math, Date,
    getConfigValues: () => ({ wishlist_robin: 'DOC1', gift_initials_AE: 'Ahmed', gift_initials_VV: 'Victoria' }),
  }, over || {});
  vm.createContext(S);
  vm.runInContext(WL, S);
  return S;
}

// ============ blocks =========================================================
console.log('wishDocBlocks_: the doc as blocks, tables kept whole');
const S = sandbox();
S.doc = DOC;
const blocks = vm.runInContext('wishDocBlocks_(doc)', S);
check('a table stays ONE block, not a paragraph per cell (the old pile of words)',
      blocks.filter(b => b.t === 'table').length === 5 && blocks.every(b => b.t === 'table' || typeof b.text === 'string'));
const gt = blocks.find(b => b.t === 'table' && b.rows.length > 3 && b.rows[1][0].text === 'Yoga Mat');
check('a ticked checklist box reads as struck', gt.rows[1][2].struck === true && gt.rows[1][3].struck === false, JSON.stringify(gt.rows[1]));
const wish = t => blocks.find(b => b.t === 'p' && b.text === t);
check('a struck wish reads as struck', wish('Yoga Matt').struck === true && wish('Hiking Socks').struck === false);

// ============ parse ==========================================================
console.log('\nparseWishDoc_: years, wishes, gifts, ideas');
S.blocks = blocks;
const doc = vm.runInContext('parseWishDoc_(blocks)', S);
check('every year found: 2026 (table banner), 2025, 2019 (paragraph banner)', Object.keys(doc.years).sort().join(',') === '2019,2025,2026', Object.keys(doc.years).join(','));
check('the title before the first year is ignored', !JSON.stringify(doc).includes('Robin’s Christmas List'));
const y25 = doc.years[2025];
check('the wishlist, with what’s taken care of', JSON.stringify(y25.wishlist.map(w => ({ text: w.text, done: w.done }))) === JSON.stringify([
  { text: 'Yoga Matt', done: true }, { text: 'Hiking Socks', done: false }, { text: 'Ceramic Teapot', done: false }]), JSON.stringify(y25.wishlist));
check('the gift table: blank template rows dropped', y25.gifts.length === 5, y25.gifts.map(g => g.item).join(','));
check('…ticked boxes read', y25.gifts[0].purchased && !y25.gifts[0].wrapped && y25.gifts[2].purchased && y25.gifts[2].wrapped && !y25.gifts[1].purchased);
check('2026 is only template: nothing in it', doc.years[2026].gifts.length === 0 && doc.years[2026].wishlist.length === 0, JSON.stringify(doc.years[2026]));
const y19 = doc.years[2019];
check('old format: "Purchased - Vic" is purchased, by Vic', y19.gifts[0].purchased && y19.gifts[0].purchaserRaw === 'Vic', JSON.stringify(y19.gifts[0]));
check('…"VV-wrapped" is purchased AND wrapped, by VV', y19.gifts[1].purchased && y19.gifts[1].wrapped && y19.gifts[1].purchaserRaw === 'VV', JSON.stringify(y19.gifts[1]));
check('…a blank one is neither', !y19.gifts[2].purchased && !y19.gifts[2].wrapped);
check('…and the Total row is not a gift', !y19.gifts.some(g => /total/i.test(g.item)));
check('ideas for next year, and nothing after them', JSON.stringify(y19.ideas) === '["Pottery class","Plant stand"]', JSON.stringify(y19.ideas));

console.log('\na wide year banner, and a doc in tabs');
{
  const cell = t => ({ text: t, struck: false });
  S.wide = [{ t: 'p', text: 'Mom Christmas List' }, { t: 'table', rows: [[cell('2026'), cell(''), cell(''), cell('')]] },
            { t: 'p', text: 'Wishlist' }, { t: 'p', text: 'Toaster', list: true },
            { t: 'table', rows: [['Item', 'Purchaser', 'Purchased', 'Wrapped'].map(cell), [cell('Toaster'), cell('VV'), { text: '', struck: true }, cell('')]] },
            { t: 'table', rows: [[cell('2025'), cell('')]] }, { t: 'p', text: 'Wishlist' }, { t: 'p', text: 'Mug', list: true }];
  const w = vm.runInContext('parseWishDoc_(wide)', S).years;
  check('a 1×4 banner (the year, then blank cells) opens its year', !!w[2026] && w[2026].wishlist[0].text === 'Toaster' && w[2026].gifts[0].item === 'Toaster' && w[2026].gifts[0].purchased, JSON.stringify(w));
  check('…and the next banner the next year', !!w[2025] && w[2025].wishlist[0].text === 'Mug' && !w[2026].wishlist.some(x => x.text === 'Mug'));
  S.notBanner = [{ t: 'table', rows: [[cell('2026'), cell('')]] }, { t: 'table', rows: [[cell('2024'), cell('note')]] }, { t: 'p', text: 'Wishlist' }, { t: 'p', text: 'Pen', list: true }];
  const nb = vm.runInContext('parseWishDoc_(notBanner)', S).years;
  check('a one-row table with text beside the year is not a banner', !nb[2024] && nb[2026].wishlist[0].text === 'Pen', JSON.stringify(nb));
  // A doc in tabs: getBody() is only the first tab.
  const tabDoc = (title, kids, body) => ({ getTitle: () => title, getChildTabs: () => kids || [], asDocumentTab: () => ({ getBody: () => body }) });
  const t26 = body([TBL([['2026', '', '', '']]), P('Wishlist'), L('Toaster'), TBL([['Item', 'Purchaser', 'Purchased', 'Wrapped'], ['Toaster', 'AE', BOX(0), BOX(0)]])]);
  const t25 = body([P('Wishlist'), L('Scarf'), TBL([['Item', 'Who is purchasing'], ['Scarf', 'Purchased - Vic']])]);
  const t24 = body([P('Wishlist'), L('Kettle')]);
  S.tabbed = { getBody: () => t26, getTabs: () => [tabDoc('2026', [], t26), tabDoc('2025', [tabDoc('2024', [], t24)], t25)] };
  S.tabBlocks = vm.runInContext('wishDocAllBlocks_(tabbed)', S);
  const ty = vm.runInContext('parseWishDoc_(tabBlocks)', S).years;
  check('every tab is read: 2026, 2025 and a child tab 2024', Object.keys(ty).sort().join(',') === '2024,2025,2026', Object.keys(ty).join(','));
  check('…a tab named for a year opens that year, with its own list and gifts', ty[2025].wishlist[0].text === 'Scarf' && ty[2025].gifts[0].purchased && ty[2024].wishlist[0].text === 'Kettle' && ty[2026].gifts[0].item === 'Toaster');
  S.plain = { getBody: () => DOC };
  check('a doc without tabs reads its body as before', vm.runInContext('wishDocAllBlocks_(plain)', S).length === blocks.length);
  check('the wish lists read every tab', /wishDocAllBlocks_\(DocumentApp\.openById\(entry\.docId\)\)/.test(WL));
}

console.log('\ncolumns are read by label, never by position');
{
  S.moved = [{ t: 'table', rows: [['2025'].map(t => ({ text: t }))] },
             { t: 'table', rows: [['Wrapped', 'Purchased', 'Item', 'Purchaser'].map(t => ({ text: t })),
                                  [{ text: '', struck: true }, { text: '', struck: false }, { text: 'Lamp' }, { text: 'AE' }]] }];
  const g = vm.runInContext('parseWishDoc_(moved)', S).years[2025].gifts[0] || {};
  check('reordered columns: Lamp, by AE, wrapped but not purchased', g.item === 'Lamp' && g.purchaserRaw === 'AE' && g.wrapped && !g.purchased, JSON.stringify(g));
  S.headerless = [{ t: 'table', rows: [[{ text: '2025' }]] }, { t: 'table', rows: [[{ text: 'Notes' }], [{ text: 'call mum' }]] }];
  check('a table with no Item column is not a gift table', vm.runInContext('parseWishDoc_(headerless)', S).years[2025].gifts.length === 0);
}

// ============ purchasers =====================================================
console.log('\nwho is buying: initials through Config');
{
  S.cfg = { gift_initials_AE: 'Ahmed', GIFT_INITIALS_vv: 'Victoria', gift_initials_JD: '' };
  const map = vm.runInContext('wishInitialsMap_(cfg)', S);
  check('Config initials, any case; a blank row maps nothing', JSON.stringify(map) === '{"AE":"Ahmed","VV":"Victoria"}', JSON.stringify(map));
  S.map = map;
  const p = raw => { S.raw = raw; return vm.runInContext('wishPurchasers_(raw, map)', S); };
  check('"Stocking VV" → Victoria, a stocking, ours', JSON.stringify(p('Stocking VV')) === JSON.stringify({ names: ['Victoria'], stocking: true, ours: true, unmapped: [] }), JSON.stringify(p('Stocking VV')));
  check('"VV/AE" → both', p('VV/AE').names.join(',') === 'Victoria,Ahmed');
  check('"cv&kv" → unmapped initials kept as written, and reported', p('cv&kv').names.join(',') === 'cv,kv' && p('cv&kv').unmapped.join(',') === 'CV,KV' && !p('cv&kv').ours);
  check('names are names, not initials: "Ange and Vic", "Mom"', p('Ange and Vic').names.join(',') === 'Ange,Vic' && p('Ange and Vic').unmapped.length === 0 && p('Mom').unmapped.length === 0);
  check('"CV on behalf of Alex" → CV and Alex', p('CV on behalf of Alex').names.join(',') === 'CV,Alex');
}

// ============ claims =========================================================
console.log('\nticked checkboxes, read from the doc\'s Markdown export (Victoria\'s real 2026 list)');
{
  const MD = fs.readFileSync(path.join(__dirname, 'fixture_wish_victoria.md'), 'utf8');
  S.md = MD;
  const ticks = vm.runInContext('wishMdTicks_(md)', S);
  check('the export\'s [x] items are the ticked ones: Shower seat, Ergonomic keyboard/mouse', ticks.lines['shower seat'] === true && ticks.lines['ergonomic keyboard/mouse'] === true && !ticks.lines['garlic press'] && !ticks.lines['new 4-slot toaster'], JSON.stringify(Object.keys(ticks.lines)));
  S.md3 = '- [x] Plain tick\n- [ ] Not ticked\n';
  const t3 = vm.runInContext('wishMdTicks_(md3)', S);
  check('a [x] item with no strike marks counts as ticked; [ ] does not', t3.lines['plain tick'] === true && !t3.lines['not ticked']);
  check('real strikethrough (~~…~~) in an older year counts too', ticks.lines['rebel cheese'] === true && ticks.lines['step stool'] === true && !ticks.lines['octopus claw hairclip']);
  // The blocks as Apps Script sees them: no strikethrough at all on the ticked lines.
  S.blocks = [{ t: 'table', rows: [[{ text: '2026', struck: false }, { text: '' }, { text: '' }, { text: '' }]] }, { t: 'p', text: 'Wishlist', list: false, struck: false }]
    .concat(['New 4-Slot Toaster', 'Stainless-steel strainer/collander', 'Garlic press', 'Shower seat', 'Ergonomic keyboard/mouse', 'Pie cutter', "Apple watch band (doesn't snag on stuff)"].map(t => ({ t: 'p', text: t, list: true, struck: false })))
    .concat([{ t: 'table', rows: [['Item', 'Purchaser', 'Purchased', 'Wrapped'].map(t => ({ text: t, struck: false })), ['Ergonomic keyboard/mouse', 'AE', '', ''].map(t => ({ text: t, struck: false }))] }]);
  vm.runInContext('wishApplyTicks_(blocks, wishMdTicks_(md))', S);
  const v = vm.runInContext('wishPersonView_("Victoria", blocks, { AE: "Ahmed" }, 2026)', S).sections[2026].wishlist, by = t => v.find(w => w.text.indexOf(t) === 0);
  check('Shower seat → bought', by('Shower seat').state === 'bought', JSON.stringify(by('Shower seat')));
  check('Ergonomic keyboard/mouse → claimed by Ahmed', by('Ergonomic').state === 'claimed' && !!by('Ergonomic').match && by('Ergonomic').match.names.join() === 'Ahmed');
  check('the other five → not claimed', v.filter(w => w.state === 'open').length === 5);
  S.md2 = '| Item | Purchaser | Purchased | Wrapped |\n| :---: | :---: | :---: | :---: |\n| Scarf | AE | [x] |  |\n| Mug | VV | ☑ | ✅ |\n';
  const t2 = vm.runInContext('wishMdTicks_(md2)', S);
  check('a ticked box in the gift table ([x], ☑, ✅) ticks Purchased / Wrapped by column', t2.cells.scarf.purchased === true && !t2.cells.scarf.wrapped && t2.cells.mug.purchased && t2.cells.mug.wrapped);
  S.blocks2 = [{ t: 'table', rows: [['Item', 'Purchaser', 'Purchased', 'Wrapped'].map(t => ({ text: t, struck: false })), ['Scarf', 'AE', '', ''].map(t => ({ text: t, struck: false }))] }];
  vm.runInContext('wishApplyTicks_(blocks2, wishMdTicks_(md2))', S);
  check('…and lands on that cell', S.blocks2[0].rows[1][2].struck === true && S.blocks2[0].rows[1][3].struck === false);
  check('no export (it failed) changes nothing', vm.runInContext('wishApplyTicks_([{ t: "p", text: "Shower seat", list: true, struck: false }], wishMdTicks_(""))[0].struck', S) === false);
  check('the endpoint reads the export for each doc', /var ticks = wishMergeTicks_\(wishMdTicks_\(wishDocMarkdown_\(entry\.docId\)\), / .test(WL) && /wishApplyTicks_\(wishDocAllBlocks_\(DocumentApp\.openById\(entry\.docId\)\), ticks\)/.test(WL));
}

console.log('\nwishes nobody has claimed');
{
  S.sec = { wishlist: [{ text: 'Yoga Matt', done: false }, { text: 'Hiking Socks', done: false }, { text: 'Ceramic Teapot', done: false }, { text: 'Earrings', done: true }],
            gifts: [{ item: 'Yoga Mat' }, { item: 'Wool hiking socks' }], ideas: [] };
  const w = vm.runInContext('wishMarkClaims_(sec)', S).wishlist;
  check('"Yoga Matt" is claimed by "Yoga Mat"', w[0].claimed === true);
  check('"Hiking Socks" by "Wool hiking socks"', w[1].claimed === true);
  check('"Ceramic Teapot" is NOT claimed', w[2].claimed === false);
  check('a struck wish counts as taken care of', w[3].claimed === true);
  check('states: in the table → claimed (with its row), struck and not in the table → bought, neither → open',
    w[0].state === 'claimed' && !!w[0].match && w[0].match.item === 'Yoga Mat' && w[1].state === 'claimed' && w[2].state === 'open' && !w[2].match && w[3].state === 'bought' && !w[3].match);
}
console.log('\nVictoria 2026: crossed out = bought; crossed out and in the table = claimed');
{
  S.sec = { wishlist: ['New 4-Slot Toaster', 'Stainless-steel strainer/collander', 'Garlic press', 'Shower seat', 'Ergonomic keyboard/mouse', 'Pie cutter', 'Apple watch band (doesn\'t snag on stuff)']
      .map(t => ({ text: t, done: t === 'Shower seat' || t === 'Ergonomic keyboard/mouse' })),
    gifts: [{ item: 'Ergonomic keyboard/mouse', purchaserRaw: 'AE', names: ['Ahmed'], purchased: false, wrapped: false }], ideas: [] };
  const w = vm.runInContext('wishMarkClaims_(sec)', S).wishlist, by = t => w.find(x => x.text.indexOf(t) === 0);
  check('Shower seat (crossed, not in the table) → bought', by('Shower seat').state === 'bought' && by('Shower seat').claimed);
  check('Ergonomic keyboard/mouse (crossed, in the table) → claimed by Ahmed, not yet bought', by('Ergonomic').state === 'claimed' && !!by('Ergonomic').match && by('Ergonomic').match.names.join() === 'Ahmed' && by('Ergonomic').match.purchased === false);
  check('the other five → open (not claimed)', w.filter(x => x.state === 'open').length === 5 && w.filter(x => !x.claimed).length === 5);
  S.sec = { wishlist: [{ text: 'Garlic press', done: false }], gifts: [{ item: 'Garlic press', names: ['Victoria'], purchased: true, wrapped: true }], ideas: [] };
  const g = vm.runInContext('wishMarkClaims_(sec)', S).wishlist[0];
  check('in the table but not crossed out yet → claimed, carrying bought and wrapped', g.state === 'claimed' && !!g.match && g.match.purchased && g.match.wrapped);
}

// ============ the year ======================================================
console.log('\nthe year VERA opens on');
{
  const up = iso => vm.runInContext('upcomingChristmasYear_(new Date(' + JSON.stringify(iso + 'T12:00:00') + '))', S);
  check('October 2026 → 2026', up('2026-10-18') === 2026);
  check('Dec 26–31 still → that Christmas (returns, wrapping up)', up('2026-12-28') === 2026);
  check('Jan 1 rolls over → 2027', up('2027-01-01') === 2027);
}

// ============ the endpoint ==================================================
console.log('\nget_wish_lists');
{
  // A clock fixed at `iso`; dates built from an argument behave normally.
  const at = iso => class extends Date { constructor(...a) { a.length ? super(...a) : super(iso); } };
  const r = vm.runInContext('webGetFamilyWishLists_()', sandbox({ Date: at('2025-10-18T12:00:00') }));
  const robin = r.people[0];
  check('one person, every year, newest first', robin.person === 'Robin' && robin.years.join(',') === '2026,2025,2019', JSON.stringify(robin.years));
  check('opens on the upcoming year (2025 here)', r.upcomingYear === 2025 && robin.notStarted === false);
  const g = robin.sections[2025].gifts;
  check('each gift says who is buying, by name', JSON.stringify(g[0].names) === '["Victoria"]' && g[1].stocking && g[1].ours && JSON.stringify(g[4].names) === '["Jordan"]' && !g[4].ours, JSON.stringify(g.map(x => x.names)));
  check('unmapped initials are listed for the setup note', JSON.stringify(r.unmappedInitials) === '["QX"]', JSON.stringify(r.unmappedInitials));
  check('the unclaimed wish is marked', robin.sections[2025].wishlist.filter(w => !w.claimed).map(w => w.text).join() === 'Ceramic Teapot');
  const r26 = vm.runInContext('webGetFamilyWishLists_()', sandbox({ Date: at('2026-10-18T12:00:00') }));
  check('2026 is only a template → "not started"', r26.upcomingYear === 2026 && r26.people[0].notStarted === true);
  const S3 = sandbox({ getConfigValues: () => ({}) });
  check('no wishlist_* rows → says how to add them', /No wishlist_\* keys/.test(vm.runInContext('webGetFamilyWishLists_()', S3).note));
  const S4 = sandbox({ DocumentApp: { ElementType: T, Attribute: ATTR, openById: () => { throw new Error('no access'); } } });
  const bad = vm.runInContext('webGetFamilyWishLists_()', S4).people[0];
  check('a doc that won’t open says so, per person', /Couldn’t open the doc: no access/.test(bad.error) && bad.notStarted);
}

// ============ flags ==========================================================
console.log('\nflags: our unbought gifts, Dec 1–25');
{
  S.people = [{ person: 'Robin', sections: { 2026: { gifts: [
    { item: 'Yoga Mat', names: ['Victoria'], ours: true, purchased: false, wrapped: false },
    { item: 'Board Game', names: ['Victoria', 'Ahmed'], ours: true, purchased: true, wrapped: false },
    { item: 'Board Game Two', names: ['Victoria'], ours: true, purchased: true, wrapped: true },
    { item: 'Scarf', names: ['Jordan'], ours: false, purchased: false, wrapped: false },
  ] } } }];
  const due = iso => { S.when = iso; return vm.runInContext('wishGiftFlagsDue_(people, new Date(when + "T12:00:00"))', S); };
  check('Nov 30: nothing', due('2026-11-30').length === 0);
  const d1 = due('2026-12-01');
  check('Dec 1: only ours, only unbought', d1.length === 1 && d1[0].flag === 'Not bought yet: Yoga Mat for Robin (Victoria).', JSON.stringify(d1.map(f => f.flag)));
  check('…with an exact key per gift', d1[0].key === 'gift__unbought__robin__2026__yoga-mat', d1[0].key);
  const d20 = due('2026-12-20');
  check('Dec 20: bought but not wrapped joins in, naming both of us', d20.length === 2 && d20[1].flag === 'Not wrapped yet: Board Game for Robin (Victoria and Ahmed).', JSON.stringify(d20.map(f => f.flag)));
  check('Dec 26: nothing (Christmas is over)', due('2026-12-26').length === 0);

  // The sheet side: raised once, closed when the box is ticked.
  const rows = [];
  const flagSheet = {
    getLastRow: () => rows.length + 1,
    getRange: (r, c, n, w) => ({
      getValues: () => rows.slice(r - 2, r - 2 + n).map(x => x.slice(c - 1, c - 1 + w)),
      setValue: v => { rows[r - 2][c - 1] = v; },
    }),
    appendRow: x => rows.push(x.slice()),
  };
  const S5 = sandbox({ colorCodeFlags() {} });
  vm.runInContext(CODE.slice(CODE.indexOf('function appendExactKeyFlags_('), CODE.indexOf('function resolveFlagsWithPrefix_(')) + (s => s.slice(s.indexOf('function flagDueCell_('), s.indexOf('function writeFlags(')))(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'Code.js'), 'utf8')), S5);
  S5.sheet = flagSheet; S5.due = d1;
  vm.runInContext('appendExactKeyFlags_(sheet, due, "2026-12-01")', S5);
  vm.runInContext('appendExactKeyFlags_(sheet, due, "2026-12-02")', S5);
  check('raised once, not every night', rows.length === 1);
  S5.keys = {};
  check('closed once it’s no longer due (the box got ticked)', vm.runInContext('wishResolveStale_(sheet, keys)', S5) === 1 && rows[0][8] === 'Yes');
  vm.runInContext('appendExactKeyFlags_(sheet, due, "2026-12-03")', S5);
  check('…and a closed one is not raised again', rows.length === 1);
  rows.push(['F', '', '', '', '', '', '', '', 'No', 'cd_maturity_x', '']);
  vm.runInContext('wishResolveStale_(sheet, keys)', S5);
  check('other flags are never touched', rows[1][8] === 'No');
}

// ============ wiring =========================================================
console.log('\nwiring');
check('get_wish_lists is served by the new reader', /case 'get_wish_lists':\s+return jsonOut_\(webGetFamilyWishLists_\(\)\);/.test(WEB) && !/function webGetFamilyWishLists_/.test(WEB));
check('the old paragraph reader is gone', !/\.getParagraphs\(/.test(WL));
check('the nightly steps run', /S\('seedWishListInitialsConfig_', \d, function\(\) \{ seedWishListInitialsConfig_\(\); \}\)/.test(NR__) && /S\('checkWishListGifts_', \d, function\(\) \{ checkWishListGifts_\(\); \}\)/.test(NR__));
check('the docs are never written to', !/\.(setText|appendParagraph|insert\w+|replaceText|clear)\(/.test(WL));
check('tbWishLists is in the README', /tbWishLists/.test(README));

const START = '// ---- WishListsView — SHARED VERBATIM', END = '// ---- /WishListsView ----';
const block = t => { const i = t.indexOf(START), j = t.indexOf(END); return i < 0 || j < 0 ? '' : t.slice(i, j + END.length); };
check('the view is one block, identical in both dashboards', block(APP).length > 2000 && block(APP) === block(LITE),
      block(APP) === block(LITE) ? '' : 'the two copies have drifted — paste the whole block across');
check('the full dashboard hands it the API settings, and no longer pre-loads every doc',
      /React\.createElement\(WishListsView,\{apiUrl:apiUrl,apiToken:apiToken\}\)/.test(APP) && !/loadWishListsData\(apiUrl,apiToken\);\}/.test(APP));
check('dashboard-lite has Wish Lists, under Family › Gifts', /\{ id: 'wishlists', label: '🎄 Wish Lists' \}/.test(LITE) && /activeTab === 'family' && !lay\('family'\) && familySub === 'wishlists' && <WishListsView apiUrl=\{apiUrl\} apiToken=\{apiToken\} \/>/.test(LITE));

console.log('\nA ticked box alone in a table cell (read from the HTML export)');
{
  // Shaped like Google's HTML export: a ticked checklist item's <li> is line-through.
  const td = inner => '<td colspan="1" rowspan="1" style="border-right-style:solid;padding:5pt">' + inner + '</td>';
  const p = t => '<p style="padding:0;margin:0"><span style="color:#000000;font-weight:500">' + t + '</span></p>';
  const box = on => '<ul style="padding:0;margin:0"><li style="padding:0;color:#000000;' + (on ? 'text-decoration:line-through;' : '') + 'font-size:11pt;height:11pt"><span style="text-decoration:none"></span></li></ul>';
  const HTML = '<html><body><table><tr>' + td(p('2026')) + td(p('')) + '</tr></table><ul><li style="text-decoration:line-through"><span>Ergonomic keyboard</span></li></ul>' +
    '<table><tr>' + td(p('Item')) + td(p('Purchaser')) + td(p('Purchased')) + td(p('Wrapped')) + '</tr>' +
    '<tr>' + td(p('Ergonomic keyboard/mouse')) + td(p('AE')) + td(box(true)) + td(box(false)) + '</tr>' +
    '<tr>' + td(p('Tea &amp; honey set')) + td(p('VV')) + td(box(true)) + td(box(true)) + '</tr>' +
    '<tr>' + td(p('Scarf')) + td(p('Ange')) + td(box(false)) + td(box(false)) + '</tr>' +
    '<tr>' + td(p('')) + td(p('')) + td(box(true)) + td(box(false)) + '</tr></table></body></html>';
  S.__html = HTML;
  const t = vm.runInContext('wishHtmlTicks_(__html)', S);
  check('Purchased ticked, Wrapped not', JSON.stringify(t.cells['ergonomic keyboard/mouse']) === JSON.stringify({ purchased: true }), JSON.stringify(t.cells));
  check('both ticked, with &amp; read as &', JSON.stringify(t.cells['tea & honey set']) === JSON.stringify({ purchased: true, wrapped: true }));
  check('no tick, no entry; a blank row is skipped; the banner table is not a gift table', !t.cells.scarf && !t.cells[''] && Object.keys(t.cells).length === 2, JSON.stringify(Object.keys(t.cells)));
  S.__merged = vm.runInContext('wishMergeTicks_({ lines: { a: true }, cells: { x: { wrapped: true } } }, wishHtmlTicks_(__html))', S);
  check('merged with the Markdown ticks', S.__merged.lines.a && S.__merged.cells.x.wrapped && S.__merged.cells['ergonomic keyboard/mouse'].purchased);
  S.tbl = [{ t: 'table', rows: [[{ text: '2026' }]] }, { t: 'p', text: 'Wishlist', list: false }, { t: 'p', text: 'Ergonomic keyboard/mouse', list: true, struck: true },
    { t: 'table', rows: [[{ text: 'Item' }, { text: 'Purchaser' }, { text: 'Purchased' }, { text: 'Wrapped' }], [{ text: 'Ergonomic keyboard/mouse' }, { text: 'AE' }, { text: '' }, { text: '' }]] }];
  const sec = vm.runInContext('wishPersonView_("V", wishApplyTicks_(tbl, wishHtmlTicks_(__html)), { AE: "Ahmed" }, 2026)', S).sections[2026];
  check('…so the wish reads bought by Ahmed, not wrapped', sec.wishlist[0].match.purchased === true && sec.wishlist[0].match.wrapped === false && sec.wishlist[0].match.names[0] === 'Ahmed', JSON.stringify(sec.wishlist[0].match));
  check('the endpoint reads the HTML export too', /wishHtmlTicks_\(wishDocExport_\(entry\.docId, 'text\/html'\)\)/.test(WL));
}

console.log('\nLinks in the doc');
{
  const L = (t, u) => JSON.stringify(vm.runInContext('wishLinkOf_(' + JSON.stringify(t) + ',' + JSON.stringify(u || '') + ')', S));
  check('a hyperlinked entry: its words, and the address', L('Cashmere scarf', 'https://www.nordstrom.com/s/cashmere') === JSON.stringify({ text: 'Cashmere scarf', url: 'https://www.nordstrom.com/s/cashmere', guessed: false }));
  check('a Markdown link: the words, not the brackets', L('[Le Creuset dutch oven](https://lecreuset.com/x)') === JSON.stringify({ text: 'Le Creuset dutch oven', url: 'https://lecreuset.com/x', guessed: false }));
  check('words then a pasted address: the address comes off the words', L('Golf rangefinder - https://www.rei.com/p/1') === JSON.stringify({ text: 'Golf rangefinder', url: 'https://www.rei.com/p/1', guessed: false }));
  check('only an address: named from it', L('https://www.amazon.com/LEGO-Creator-Medieval-Castle-31120/dp/B0BBSDNPQK') === JSON.stringify({ text: 'LEGO Creator Medieval Castle 31120', url: 'https://www.amazon.com/LEGO-Creator-Medieval-Castle-31120/dp/B0BBSDNPQK', guessed: true }));
  check('…a short link says so', JSON.parse(L('https://bit.ly/3kQ9xYz')).text === 'A link, no description' && JSON.parse(L('https://bit.ly/3kQ9xYz')).guessed === true);
  check('…a hyperlinked address as its own words is treated the same', JSON.parse(L('https://bit.ly/3kQ9xYz', 'https://bit.ly/3kQ9xYz')).text === 'A link, no description');
  check('plain words stay as they are', L('Wool socks') === JSON.stringify({ text: 'Wool socks', url: '', guessed: false }));
  check('a non-web link is dropped', JSON.parse(L('Socks', 'javascript:alert(1)')).url === '');
  S.linked = [{ t: 'table', rows: [[{ text: '2026' }]] }, { t: 'p', text: 'Wishlist', list: false },
    { t: 'p', text: 'Scarf', list: true, struck: false, url: 'https://www.nordstrom.com/s/cashmere-scarf' },
    { t: 'p', text: 'Dutch oven https://www.nordstrom.com/s/dutch-oven', list: true, struck: false },
    { t: 'p', text: 'Night light', list: true, struck: false },
    { t: 'table', rows: [[{ text: 'Item' }, { text: 'Purchaser' }, { text: 'Purchased' }, { text: 'Wrapped' }],
      [{ text: 'Cashmere scarf (grey)', url: 'https://www.nordstrom.com/s/cashmere-scarf' }, { text: 'VV' }, { text: 'x' }, { text: '' }],
      [{ text: 'Grey scarf' }, { text: 'Ange' }, { text: '' }, { text: '' }],
      [{ text: 'Fuzzy socks' }, { text: 'Stocking VV' }, { text: '' }, { text: '' }],
      [{ text: 'Lincoln biography' }, { text: '' }, { text: '' }, { text: '' }]] }];
  const v = vm.runInContext('wishPersonView_("Mom", linked, { VV: "Victoria" }, 2026)', S).sections[2026];
  check('the wish keeps its link', v.wishlist[0].url === 'https://www.nordstrom.com/s/cashmere-scarf' && v.wishlist[1].text === 'Dutch oven' && v.wishlist[1].url === 'https://www.nordstrom.com/s/dutch-oven');
  check('matching uses the words, not the address (two Nordstrom links are not the same gift)', v.wishlist[1].state === 'open', JSON.stringify(v.wishlist[1]));
  check('every gift row on a wish is kept: two people buying the scarf', v.wishlist[0].matches.length === 2 && v.wishlist[0].matches[0].names[0] === 'Victoria' && v.wishlist[0].matches[1].names[0] === 'Ange', JSON.stringify(v.wishlist[0].matches));
  check('…the first is still the match, with its link', v.wishlist[0].match.item === 'Cashmere scarf (grey)' && v.wishlist[0].match.url === 'https://www.nordstrom.com/s/cashmere-scarf' && v.wishlist[0].match.ours === true);
  check('gifts on a wish are marked; the others are not', v.gifts.map(g => g.forWish).join() === 'true,true,false,false', v.gifts.map(g => g.item + ':' + g.forWish).join());
  check('a gift with no purchaser has no names (needs a buyer)', v.gifts[3].names.length === 0 && v.gifts[3].purchaserRaw === '');
  check('each person carries their doc’s address for Open doc', /v\.docUrl = 'https:\/\/docs\.google\.com\/document\/d\/' \+ encodeURIComponent\(entry\.docId\) \+ '\/edit';/.test(WL));
  check('the block reader keeps a link on a paragraph and a cell', /url: wishLink_\(el\)/.test(WL) && /if \(!url\) url = wishLink_\(ch\);/.test(WL));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
