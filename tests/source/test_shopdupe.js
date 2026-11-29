// Shopping list (Shopping.js addShoppingItem_): one of each per store. Adding something already on
// that store's tab adds nothing; if the existing one is ticked off it's unticked instead. Other
// stores' tabs don't count. Every add path goes through addShoppingItem_ (dashboard, Chat, Notes,
// pantry restock, home items, recipes, learned stores).
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { return fs.readFileSync(path.join(REPO, f), 'utf8'); } };
const SH = read('Shopping.js');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));

// A fake doc: tabs of list items, each { text, struck }.
let TABS;
function item(it) {
  return { getType: () => 'L', asListItem: () => ({ getText: () => it.text, editAsText: () => ({
    isStrikethrough: () => it.struck ? true : null, setStrikethrough: (a, b, v) => { it.struck = v; } }) }) };
}
function tab(id, title, items) {
  return { getId: () => id, getTitle: () => title, asDocumentTab: () => ({ getBody: () => ({
    getNumChildren: () => items.length, getChild: i => item(items[i]),
    appendListItem: t => { items.push({ text: t, struck: false }); return { setGlyphType() {} }; } }) }) };
}
const S = { DocumentApp: { openById: () => ({ getTabs: () => TABS.map(t => tab(t.id, t.title, t.items)) }), ElementType: { LIST_ITEM: 'L' }, GlyphType: { BULLET: 'B' } },
  Logger: { log() {} }, veraSettingId_: () => 'doc' };
vm.createContext(S); vm.runInContext(SH, S);
const reset = () => { TABS = [
  { id: 'w', title: 'Wegmans', items: [{ text: 'Milk', struck: true }, { text: 'Eggs', struck: false }, { text: '🤖 Bananas (est. ~Dec 2)', struck: false }] },
  { id: 't', title: "Trader Joe's", items: [{ text: 'Coffee', struck: false }] }]; };
const W = () => TABS[0].items, add = (tab, t) => vm.runInContext('addShoppingItem_(' + JSON.stringify(tab) + ',' + JSON.stringify(t) + ')', S);

console.log('\nthe match');
check('case, punctuation, spacing, a count and a plural don\'t make a new item', ['milk', 'Milk.', ' MILK ', '2 milk', 'milk x2'].every(t => S.shopDupKey_(t) === 'milk') && S.shopDupKey_('Eggs') === S.shopDupKey_('egg'));
check('VERA\'s restock line matches the plain name', S.shopDupKey_('🤖 Bananas (est. ~Dec 2)') === S.shopDupKey_('bananas'));
check('different things stay different', S.shopDupKey_('Oat milk') !== S.shopDupKey_('Milk') && S.shopDupKey_('Glass') !== S.shopDupKey_('Gla'));

console.log('\nadding');
reset();
let r = add('w', 'milk');
check('Milk is ticked off on Wegmans: adding "milk" unticks it, nothing new added', r.duplicate && r.reopened && W().length === 3 && W()[0].struck === false && r.text === 'Milk', JSON.stringify(r));
r = add('w', 'Eggs');
check('Eggs is already open: nothing changes', r.duplicate && !r.reopened && W().length === 3 && W()[1].struck === false);
r = add('w', 'bananas');
check('the restock line counts as already there', r.duplicate && W().length === 3);
r = add('w', 'Bread');
check('something new is added', !r.duplicate && W().length === 4 && W()[3].text === 'Bread');
r = add('t', 'Milk');
check('another store\'s tab is its own list: Milk is added to Trader Joe\'s', !r.duplicate && TABS[1].items.length === 2 && W().length === 4);

console.log('\nwiring');
const callers = ['WebApp.js', 'Notes.js', 'Pantry.js', 'HomeFront.js', 'Chat.js', 'Learning.js'].filter(f => /addShoppingItem_\(/.test(read(f)));
check('every add path goes through addShoppingItem_ (dashboard, Notes, pantry, home, Chat, learned stores)', callers.length === 6, callers.join());
check('nothing else appends to the shopping doc', !/appendListItem/.test(SH.replace(/function addShoppingItem_[\s\S]*?\n}\n/, '')));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
