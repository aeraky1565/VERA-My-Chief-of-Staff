// ============================================================
// VERA — LiteLayout.js
// Where each person's Lite screens sit: the "Lite Layout" tab in the VERA sheet.
// ============================================================
//
// Access · Lite decides WHETHER a screen shows; this tab decides WHERE. One tab, two sections:
//
//   Main tabs   Person | Main tab | Label | Icon | Order | Top row | Bottom bar
//   Screens     Person | Screen | Main tab | Group | Order | Label | Note
//
// Main tabs: Order sets the order (top row, All); Top row ticked puts the tab in a row of tabs
// along the top; Bottom bar is a slot from 1 to 4 (All is always the last button). Label and
// Icon rename a tab for that person.
// Screens: a screen ("shopping/cheat", "finances/budget", "health/eyes") sits under its Main
// tab, in its Group, by Order. Change Main tab or Group to move it; Label renames it. A screen
// with no row stays where it is. A person with no rows at all gets the standard layout.
//
// VERA makes the tab once (on the owner's sync or the nightly), filled with the standard
// layout for each person on Lite, so it's edited rather than typed. After that it's yours:
// VERA only reads it. whoami sends the person's layout to dashboard-lite, which applies it.
//
// Pure: liteLayoutParse_, liteLayoutFor_, liteLayoutSeed_. Reads and writes around them.
// ============================================================

var LITE_LAYOUT_TAB_ = 'Lite Layout';
var LL_MAIN_HEAD_ = ['Person', 'Main tab', 'Label', 'Icon', 'Order', 'Top row', 'Bottom bar'];
var LL_SCREEN_HEAD_ = ['Person', 'Screen', 'Main tab', 'Group', 'Order', 'Label', 'Note'];
var LL_ICONS_ = { overview: '🌅', chat: '💬', shopping: '🛒', home_front: '🏡', travel: '✈️', finances: '💰', family: '👪', health: '🩺', projects: '🏗️' };
var LL_BAR_ = { overview: 1, shopping: 2, chat: 3, travel: 4 };   // today's bottom bar

/** Pure: a cell as a whole number, or null. "slot 2" → 2. */
function llNum_(v) { var m = /-?\d+/.exec(String(v == null ? '' : v)); return m ? parseInt(m[0], 10) : null; }
function llTick_(v) { return v === true || String(v).trim().toUpperCase() === 'TRUE'; }
function llId_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }

/**
 * Pure: the tab's rows → { people: { <name lower>: { name, mains: [...], screens: [...] } }, problems: [] }.
 * A section starts at its header row (Person | Main tab … or Person | Screen …) and runs to the
 * next header; blank rows and section labels are skipped. Rows without a person or an id are noted.
 */
function liteLayoutParse_(values) {
  var out = { people: {}, problems: [] }, mode = '';
  var get = function(name) { var k = name.toLowerCase(); if (!out.people[k]) out.people[k] = { name: name, mains: [], screens: [] }; return out.people[k]; };
  (values || []).forEach(function(r, i) {
    var a = String(r[0] == null ? '' : r[0]).trim(), b = String(r[1] == null ? '' : r[1]).trim();
    if (a.toLowerCase() === 'person' && b.toLowerCase() === 'main tab') { mode = 'main'; return; }
    if (a.toLowerCase() === 'person' && b.toLowerCase() === 'screen') { mode = 'screen'; return; }
    if (!mode || (!a && !b)) return;
    if (!b && r.slice(2).every(function(x) { return x === '' || x == null || x === false; })) return;   // a section label
    if (!a || !b) { out.problems.push('Row ' + (i + 1) + ': needs a person and a ' + (mode === 'main' ? 'main tab' : 'screen')); return; }
    var p = get(a);
    if (mode === 'main') {
      var bar = llNum_(r[6]);
      p.mains.push({ id: llId_(b), label: String(r[2] || '').trim(), icon: String(r[3] || '').trim(), order: llNum_(r[4]),
        top: llTick_(r[5]), bar: bar && bar >= 1 && bar <= 4 ? bar : null });
    } else {
      var sc = llId_(b);
      if (!/^[a-z_]+\/[a-z_]+$/.test(sc)) { out.problems.push('Row ' + (i + 1) + ': "' + b + '" isn’t a screen (like shopping/cheat)'); return; }
      p.screens.push({ screen: sc, main: llId_(r[2]) || sc.split('/')[0], group: String(r[3] || '').trim(), order: llNum_(r[4]), label: String(r[5] || '').trim() });
    }
  });
  return out;
}

/** Pure: one person's layout ({ mains, screens }), or null when the tab has no rows for them. */
function liteLayoutFor_(parsed, name) {
  var p = parsed && parsed.people && parsed.people[String(name || '').toLowerCase()];
  return p && (p.mains.length || p.screens.length) ? { mains: p.mains, screens: p.screens } : null;
}

/**
 * Pure: the tab as VERA first writes it: both sections, with the standard layout for each name.
 * cat: Access · Lite's catalog (ids without "lite:": main tabs, then "lite_<tab>/<screen>").
 */
function liteLayoutSeed_(cat, names) {
  var mains = [], screens = [], n = {};
  (cat || []).forEach(function(c) {
    var id = String(c.id || '');
    if (id.indexOf('/') === -1) { mains.push({ id: id, label: c.area || id }); return; }
    var m = /^lite_([a-z_]+)\/([a-z_]+)$/.exec(id);
    if (!m) return;
    n[m[1]] = (n[m[1]] || 0) + 1;
    screens.push({ screen: m[1] + '/' + m[2], main: m[1], group: String(c.tab || '').split(' › ')[0], order: n[m[1]] });
  });
  var v = [['Main tabs', '', '', '', '', '', ''], LL_MAIN_HEAD_.slice()];
  (names || []).forEach(function(who) {
    mains.forEach(function(m, i) { v.push([who, m.id, m.label, LL_ICONS_[m.id] || '', i + 1, false, LL_BAR_[m.id] || '']); });
  });
  v.push(['', '', '', '', '', '', '']);
  v.push(['Screens', '', '', '', '', '', '']);
  v.push(LL_SCREEN_HEAD_.slice());
  (names || []).forEach(function(who) {
    screens.forEach(function(s) { v.push([who, s.screen, s.main, s.group, s.order, '', '']); });
  });
  return v;
}

// ---- the tab ------------------------------------------------------------------------------

function liteLayoutValues_() {
  var sh = getSpreadsheet().getSheetByName(LITE_LAYOUT_TAB_);
  if (!sh || sh.getLastRow() < 1) return [];
  return sh.getRange(1, 1, sh.getLastRow(), Math.max(7, sh.getLastColumn())).getValues();
}

/** One person's layout from the tab, or null (no tab, no rows, or it can't be read). */
function liteLayoutRead_(name) {
  try { return liteLayoutFor_(liteLayoutParse_(liteLayoutValues_()), name); } catch (e) { return null; }
}

/**
 * Makes the tab once, filled with the standard layout for everyone on Lite (not the owner).
 * cat: Access · Lite's catalog; people: the People record. Never rewrites a tab that exists.
 */
function liteLayoutEnsure_(cat, people) {
  var ss = getSpreadsheet();
  if (ss.getSheetByName(LITE_LAYOUT_TAB_) || !cat || !cat.length) return false;
  var names = (people || []).filter(function(p) { return !p.owner && peopleView_(p) === 'lite'; }).map(function(p) { return p.name; });
  var v = liteLayoutSeed_(cat, names), sh = ss.insertSheet(LITE_LAYOUT_TAB_);
  sh.getRange(1, 1, v.length, 7).setValues(v);
  try {
    var section = '';
    v.forEach(function(r, i) {
      if (r[0] === 'Person') { section = r[1]; sh.getRange(i + 1, 1, 1, 7).setBackground('#1a1a2e').setFontColor('#ffffff').setFontWeight('bold'); }
      else if (r[0] === 'Main tabs' || r[0] === 'Screens') sh.getRange(i + 1, 1, 1, 7).setFontWeight('bold').setFontSize(12);
      else if (r[0] && section === 'Main tab') sh.getRange(i + 1, 6).insertCheckboxes();
    });
    sh.setColumnWidths(1, 7, 120); sh.setColumnWidth(2, 170); sh.setTabColor('#8a94a6');
  } catch (e) {}
  try { veraLog_('liteLayout', 'System', 'Info', 'Made the Lite Layout tab with the standard layout for ' + (names.join(', ') || 'no one yet') + '.', 0); } catch (e) {}
  return true;
}
