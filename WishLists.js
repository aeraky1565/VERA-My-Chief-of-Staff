// ============================================================
// WishLists.js — the family Christmas wish-list docs, read as they are laid out
// ============================================================
//
// Each person's doc (Config: wishlist_<person> = <Doc ID>) is a stack of years,
// newest first. A year has:
//   · a banner — a one-cell table "2026", or a paragraph "2023" / "2020 Ange's List"
//   · a "Wishlist" bullet list — what they asked for; struck out = taken care of
//   · a gift table, Item | Purchaser | Purchased | Wrapped — the last two are
//     checklist boxes, and a ticked box shows as struck through
//   · older years: Item | Cost | Who is purchasing ("Purchased - Vic"), Total rows,
//     and "Ideas for next year"
//
// The old reader took getParagraphs(), which returns every table CELL as its own
// paragraph, across every year — so the dashboard showed a pile of words. This
// reads the document's structure instead. Two layers, so tests need no Google:
//   wishDocBlocks_(body)  Apps Script → plain blocks (the only DocumentApp code)
//   parseWishDoc_(blocks) blocks → { years: { 2026: { wishlist, gifts, ideas } } }
//
// The docs are never written to.

var WISH_INITIALS_PREFIX_   = 'gift_initials_';
var WISH_SEEDED_PROPERTY_   = 'WISHLIST_INITIALS_SEEDED';
var WISH_INITIALS_DEFAULTS_ = [['gift_initials_AE', 'Ahmed'], ['gift_initials_VV', 'Victoria']];
var WISH_OURS_              = ['Ahmed', 'Victoria'];
var WISH_FLAG_PREFIX_       = 'gift__';
var WISH_WRAP_DAY_          = 20;   // "not wrapped yet" from Dec 20
var WISH_LAST_DAY_          = 25;   // flags run Dec 1–25

// ============================================================
// THE DOCUMENT → PLAIN BLOCKS
// ============================================================

/** True when an element's text is struck through — how a ticked checklist box shows. */
function wishStruck_(el) {
  try {
    var attrs = el.getAttributes ? el.getAttributes() : null;
    if (attrs && attrs[DocumentApp.Attribute.STRIKETHROUGH] === true) return true;
  } catch (e) {}
  try {
    var t = el.editAsText();
    if (t.isStrikethrough() === true) return true;
    if (t.getText().length && t.isStrikethrough(0) === true) return true;
  } catch (e) {}
  return false;
}

/** The first hyperlink on an element's text ('' if none). A linked entry reads as its words in getText(). */
function wishLink_(el) {
  try { var u = el.getLinkUrl && el.getLinkUrl(); if (u) return String(u); } catch (e) {}
  try {
    var t = el.editAsText(), idx = t.getTextAttributeIndices ? t.getTextAttributeIndices() : [0];
    for (var i = 0; i < idx.length; i++) { var v = t.getLinkUrl(idx[i]); if (v) return String(v); }
  } catch (e) {}
  return '';
}

/**
 * The body as a list of blocks, in order:
 *   { t: 'p', text, list: bool, struck: bool }
 *   { t: 'table', rows: [[ { text, struck } ]] }
 * A cell is struck when any list item inside it is: that is a ticked checklist box.
 */
/**
 * Every tab of a doc as blocks, in order (child tabs too). Each tab starts with its title as
 * a plain line, so a tab named "2025" opens that year; getBody() alone reads the first tab only.
 */
function wishDocAllBlocks_(doc) {
  if (!doc || typeof doc.getTabs !== 'function') return wishDocBlocks_(doc.getBody());
  var out = [];
  (function walk(tabs) {
    (tabs || []).forEach(function(t) {
      out.push({ t: 'p', text: String(t.getTitle() || ''), list: false, struck: false });
      try { out = out.concat(wishDocBlocks_(t.asDocumentTab().getBody())); } catch (e) {}
      walk(typeof t.getChildTabs === 'function' ? t.getChildTabs() : []);
    });
  })(doc.getTabs());
  return out.length ? out : wishDocBlocks_(doc.getBody());
}

function wishDocBlocks_(body) {
  var T = DocumentApp.ElementType, out = [];
  for (var i = 0; i < body.getNumChildren(); i++) {
    var el = body.getChild(i), type = el.getType();
    if (type === T.PARAGRAPH || type === T.LIST_ITEM) {
      out.push({ t: 'p', text: String(el.getText() || '').trim(), list: type === T.LIST_ITEM, struck: wishStruck_(el), url: wishLink_(el) });
    } else if (type === T.TABLE) {
      var tbl = el.asTable(), rows = [];
      for (var r = 0; r < tbl.getNumRows(); r++) {
        var row = tbl.getRow(r), cells = [];
        for (var c = 0; c < row.getNumCells(); c++) {
          var cell = row.getCell(c), struck = false, url = '';
          for (var k = 0; k < cell.getNumChildren(); k++) {
            var ch = cell.getChild(k);
            if (ch.getType() === T.LIST_ITEM && wishStruck_(ch)) struck = true;
            if (!url) url = wishLink_(ch);
          }
          cells.push({ text: String(cell.getText() || '').trim(), struck: struck, url: url });
        }
        rows.push(cells);
      }
      out.push({ t: 'table', rows: rows });
    }
  }
  return out;
}

// ============================================================
// TICKED CHECKBOXES — read from the doc's Markdown export
// ============================================================
//
// A ticked checklist box draws its line through the text, but that line is not a
// strikethrough: Apps Script and the Docs API return a ticked and an unticked item
// exactly alike. The doc's Markdown export does say which is which ("- [x] Shower seat"),
// so the ticks are read from there and laid over the blocks. Real strikethrough
// ("~~…~~", older years) still counts too.

/** Pure: a line's text for matching — no Markdown marks, no case, single spaces. */
function wishMdNorm_(s) {
  return String(s || '').replace(/\\(.)/g, '$1').replace(/~~|\*\*|__|`/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Pure: a Markdown table cell that shows a tick: [x], ☑, ✅, ✓, ✔ or struck-through text. */
function wishMdCellTicked_(c) {
  return /\[x\]|☑|✅|✓|✔/i.test(c) || /~~.+~~/.test(c);
}

/**
 * Pure: Markdown → { lines: {norm: true} for each ticked or struck list item,
 *                    cells: {itemNorm: {headerNorm: true}} for each ticked table cell }.
 */
function wishMdTicks_(md) {
  var out = { lines: {}, cells: {} }, header = null;
  String(md || '').split(/\r?\n/).forEach(function(line) {
    var li = /^\s*[-*+]\s+(\[([ xX])\]\s*)?(.*)$/.exec(line);
    if (li) {
      header = null;
      var text = li[3].replace(/\s+$/, '');
      if ((li[2] && li[2].toLowerCase() === 'x') || /^~~.*~~$/.test(text.replace(/\*\*/g, '').trim())) out.lines[wishMdNorm_(text)] = true;
      return;
    }
    if (!/^\s*\|/.test(line)) { header = null; return; }
    var cells = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function(c) { return c.trim(); });
    if (cells.every(function(c) { return /^:?-{2,}:?$/.test(c) || c === ''; })) return;   // the |---| line
    if (!header) { header = cells.map(wishMdNorm_); return; }
    var item = wishMdNorm_(cells[0]);
    if (!item) return;
    cells.forEach(function(c, i) {
      if (i && wishMdCellTicked_(c) && header[i]) { (out.cells[item] = out.cells[item] || {})[header[i]] = true; }
    });
  });
  return out;
}

/** Pure: marks each ticked list item and table cell as struck in the blocks. Returns the blocks. */
function wishApplyTicks_(blocks, ticks) {
  if (!ticks) return blocks;
  var header = null;
  (blocks || []).forEach(function(b) {
    if (b.t === 'p') { if (b.list && ticks.lines[wishMdNorm_(b.text)]) b.struck = true; return; }
    if (b.t !== 'table' || !b.rows.length) return;
    header = b.rows[0].map(function(c) { return wishMdNorm_(c && c.text); });
    b.rows.slice(1).forEach(function(row) {
      var hit = ticks.cells[wishMdNorm_(row[0] && row[0].text)];
      if (!hit) return;
      row.forEach(function(c, i) { if (i && c && hit[header[i]]) c.struck = true; });
    });
  });
  return blocks;
}

/** The doc as Markdown (Drive export), or '' if it can't be had. */
function wishDocMarkdown_(docId) { return wishDocExport_(docId, 'text/markdown'); }

/** The doc exported as `mime` through Drive, or '' if it can't be had. */
function wishDocExport_(docId, mime) {
  try {
    var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(docId) + '/export?mimeType=' + encodeURIComponent(mime),
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    return r.getResponseCode() === 200 ? r.getContentText() : '';
  } catch (e) { Logger.log('wishDocExport_ ' + mime + ' (non-fatal): ' + e.message); return ''; }
}

// A TICKED BOX ALONE IN A TABLE CELL. The gift table's Purchased and Wrapped columns hold a
// checkbox with no text. The Docs API returns a ticked and an unticked one identically, and the
// Markdown export drops a checkbox inside a cell altogether, so neither can see the tick. The
// HTML export can: a ticked item's <li> carries text-decoration:line-through.

/** Pure: HTML → { lines: {}, cells: {itemNorm: {headerNorm: true}} } for each ticked table cell. */
function wishHtmlTicks_(html) {
  var out = { lines: {}, cells: {} };
  var text = function(h) {
    return wishMdNorm_(String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
      .replace(/&#39;|&rsquo;|&#8217;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, function(m, n) { return String.fromCharCode(Number(n)); }));
  };
  var ticked = function(h) { return /<li\b[^>]*text-decoration:\s*line-through/i.test(h) || /<span\b[^>]*text-decoration:\s*line-through[^>]*>[^<]*\S[^<]*</i.test(h); };
  String(html || '').split(/<table\b/i).slice(1).forEach(function(tbl) {
    tbl = tbl.split(/<\/table>/i)[0];
    var header = null;
    tbl.split(/<tr\b/i).slice(1).forEach(function(tr) {
      var cells = tr.split(/<td\b/i).slice(1).map(function(c) { return c.slice(c.indexOf('>') + 1); });   // past the <td …> attributes
      if (!cells.length) return;
      if (!header) { header = cells.map(text); return; }
      var item = text(cells[0]);
      if (!item) return;
      cells.forEach(function(c, i) { if (i && header[i] && ticked(c)) (out.cells[item] = out.cells[item] || {})[header[i]] = true; });
    });
  });
  return out;
}

/** Pure: two tick sets as one (a tick in either counts). */
function wishMergeTicks_(a, b) {
  var out = { lines: {}, cells: {} };
  [a, b].forEach(function(t) {
    if (!t) return;
    Object.keys(t.lines || {}).forEach(function(k) { out.lines[k] = true; });
    Object.keys(t.cells || {}).forEach(function(k) { Object.keys(t.cells[k]).forEach(function(h) { (out.cells[k] = out.cells[k] || {})[h] = true; }); });
  });
  return out;
}

// ============================================================
// LINKS  (pure)
// ============================================================
//
// An entry can be a hyperlink (its words come through as text, the address as url), a
// Markdown link "[words](https://…)", or a pasted address with or without words beside it.
// What is shown and matched is always the words; with none at all, a name is made from the
// page address the way shops write it (/LEGO-Creator-Medieval-Castle-31120/dp/B0B… →
// "LEGO Creator Medieval Castle 31120"), or "A link, no description" for a short link.

var WISH_URL_RE_ = /(https?:\/\/[^\s)\]]+)/;

/** Pure: a name from a page address, '' when the address says nothing. */
function wishSlugName_(url) {
  var path = String(url || '').replace(/^https?:\/\/[^\/]+/i, '').replace(/[?#].*$/, '');
  var best = '';
  path.split('/').forEach(function(seg) {
    var x = seg; try { x = decodeURIComponent(seg); } catch (e) {}
    x = x.replace(/\.(html?|aspx?|php)$/i, '');
    if (!/[-_+]/.test(x) || (x.match(/[a-z]{3,}/gi) || []).length < 2) return;
    if (x.length > best.length) best = x;
  });
  return best ? best.replace(/[-_+]+/g, ' ').replace(/\b[a-z]/g, function(c) { return c.toUpperCase(); }).trim() : '';
}

/** Pure: (text, url) → { text, url, guessed } — the words to show and match, and the link. */
function wishLinkOf_(text, url) {
  var t = String(text || '').trim(), u = String(url || '').trim();
  var md = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/.exec(t);
  if (md) { t = t.replace(md[0], md[1]).trim(); u = u || md[2]; }
  var bare = WISH_URL_RE_.exec(t);
  if (bare) { u = u || bare[1]; t = t.replace(bare[1], '').replace(/\s+[-–:]?\s*$/, '').replace(/^\s*[-–:]\s*/, '').trim(); }
  if (!/^https?:\/\//i.test(u)) u = '';
  if (t) return { text: t, url: u, guessed: false };
  if (!u) return { text: '', url: '', guessed: false };
  return { text: wishSlugName_(u) || 'A link, no description', url: u, guessed: true };
}

// ============================================================
// PLAIN BLOCKS → YEARS  (pure)
// ============================================================

/** "2026", "2020 Ange's Christmas List" → 2026 / 2020; anything else → 0. */
function wishYearOf_(text) {
  var m = /^\s*\*{0,2}\s*((?:19|20)\d\d)\b/.exec(String(text || ''));
  return m && String(text).trim().length <= 60 ? Number(m[1]) : 0;
}

/** Index of the first header cell matching re, or -1. Columns are found by label. */
function wishCol_(header, re) {
  for (var i = 0; i < header.length; i++) if (re.test(header[i])) return i;
  return -1;
}

/**
 * A gift table's rows. Columns by header label — never by position:
 *   Item · Purchaser or "Who is purchasing" · Purchased · Wrapped (Cost is ignored).
 * Blank template rows and Total rows are dropped. Old-format "Purchased - Vic" /
 * "VV-wrapped" carry the state in the purchaser text.
 */
function wishParseGiftTable_(rows) {
  var header = rows[0].map(function(c) { return String(c.text || '').replace(/\*/g, '').trim().toLowerCase(); });
  var cItem = wishCol_(header, /^item/);
  if (cItem === -1) return null;
  var cWho  = wishCol_(header, /purchaser|who is purchasing|^who\b/);
  var cBuy  = wishCol_(header, /^purchased/);
  var cWrap = wishCol_(header, /^wrapped/);
  var gifts = [];
  rows.slice(1).forEach(function(row) {
    var cell = function(i) { return i >= 0 && row[i] ? row[i] : { text: '', struck: false }; };
    var lk = wishLinkOf_(cell(cItem).text.replace(/\s+/g, ' '), cell(cItem).url);
    var item = lk.text;
    if (!item || /^total\b/i.test(item)) return;
    var who = cell(cWho).text.replace(/\s+/g, ' ').trim();
    var ticked = function(c) { return c.struck || /^(yes|y|x|✓|✔|done)$/i.test(c.text); };
    var purchased = ticked(cell(cBuy)), wrapped = ticked(cell(cWrap));
    // Old format: the state lives in the purchaser text.
    if (/\bwrapped\b/i.test(who)) { wrapped = true; purchased = true; }
    if (/\bpurchased\b/i.test(who)) purchased = true;
    who = who.replace(/\b(purchased|wrapped)\b/ig, ' ').replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')
             .replace(/\s*[\-–—]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    gifts.push({ item: item, url: lk.url, guessed: lk.guessed, purchaserRaw: who, purchased: purchased, wrapped: wrapped });
  });
  return gifts;
}

/**
 * The whole doc, by year. Anything before the first year banner (the doc's title)
 * is ignored. Lists count only under a "Wishlist" or "Ideas for next year" heading.
 */
function parseWishDoc_(blocks) {
  var years = {}, cur = null, mode = null;
  var section = function(y) {
    if (!years[y]) years[y] = { wishlist: [], gifts: [], ideas: [] };
    return years[y];
  };
  (blocks || []).forEach(function(b) {
    if (b.t === 'table') {
      // A year banner: one row, the year in its first cell, any other cells blank (a 1×4 banner too).
      if (b.rows.length === 1 && b.rows[0].length && wishYearOf_(b.rows[0][0].text) &&
          b.rows[0].slice(1).every(function(c) { return !String((c && c.text) || '').trim(); })) {
        cur = section(wishYearOf_(b.rows[0][0].text)); mode = null; return;
      }
      if (!cur || !b.rows.length) return;
      var gifts = wishParseGiftTable_(b.rows);
      if (gifts) cur.gifts = cur.gifts.concat(gifts);
      mode = null;
      return;
    }
    var text = String(b.text || '').replace(/\*/g, '').trim();
    if (!b.list) {
      if (!text) return;   // blank lines never end a list
      var y = wishYearOf_(text);
      if (y) { cur = section(y); mode = null; return; }
      mode = /^wish\s*list\b/i.test(text) ? 'wish' : /^ideas\b/i.test(text) ? 'ideas' : null;
      return;
    }
    if (!cur || !text) return;
    var lk = wishLinkOf_(text, b.url);
    if (mode === 'wish')  cur.wishlist.push({ text: lk.text, url: lk.url, guessed: lk.guessed, done: !!b.struck });
    if (mode === 'ideas') cur.ideas.push(lk.text);
  });
  return { years: years };
}

// ============================================================
// WHO IS BUYING — initials mapped through Config  (pure)
// ============================================================

/** { AE: 'Ahmed', VV: 'Victoria', … } from Config rows gift_initials_<XX>. */
function wishInitialsMap_(cfg) {
  var map = {};
  Object.keys(cfg || {}).forEach(function(k) {
    if (k.toLowerCase().indexOf(WISH_INITIALS_PREFIX_) !== 0) return;
    var v = String(cfg[k] || '').trim();
    if (v) map[k.slice(WISH_INITIALS_PREFIX_.length).trim().toUpperCase()] = v;
  });
  return map;
}

/** Looks like initials, not a name: "VV", "AE", "cv" — but not "Mom" or "Vic". */
function wishLooksLikeInitials_(tok) {
  return /^[A-Z]{2,3}$/.test(tok) || /^[a-z]{2}$/.test(tok);
}

/**
 * "Stocking VV" → { names: ['Victoria'], stocking: true, ours: true }
 * "VV/AE", "CV&KV", "Ange and Vic", "CV on behalf of Alex" all split into people.
 * Initials map through Config; anything unmapped is kept exactly as written.
 */
function wishPurchasers_(raw, initials) {
  var stocking = /\bstocking\b/i.test(raw);
  var toks = String(raw || '').replace(/\bstocking\b/ig, ' ').replace(/\bon behalf of\b/ig, ' ')
    .split(/[\/&,+]|\band\b|\s+/i).map(function(t) { return t.trim(); }).filter(Boolean);
  var names = [], unmapped = [];
  toks.forEach(function(t) {
    var mapped = initials[t.toUpperCase()];
    var name = mapped || t;
    if (!mapped && wishLooksLikeInitials_(t)) unmapped.push(t.toUpperCase());
    if (names.indexOf(name) === -1) names.push(name);
  });
  var ours = names.some(function(n) { return WISH_OURS_.indexOf(n) !== -1; });
  return { names: names, stocking: stocking, ours: ours, unmapped: unmapped };
}

// ============================================================
// WISHES NOBODY HAS CLAIMED  (pure)
// ============================================================

var WISH_STOP_ = { the: 1, and: 1, for: 1, with: 1, from: 1, new: 1, likes: 1, like: 1, some: 1, any: 1 };

function wishWords_(s) {
  return (String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []).filter(function(w) { return !WISH_STOP_[w]; });
}

/** "Yoga Matt" and "Yoga Mat" share a word: one word starts with the other. */
function wishMatches_(a, b) {
  var wa = wishWords_(a), wb = wishWords_(b);
  return wa.some(function(x) {
    return wb.some(function(y) { return x === y || x.indexOf(y) === 0 || y.indexOf(x) === 0; });
  });
}

/**
 * Each wish's state, from the strikethrough and the year's gift table:
 *   in the table (crossed out or not) → 'claimed' — someone took it; the table row says who
 *                                        and whether it's bought and wrapped (w.match)
 *   crossed out, not in the table     → 'bought'  — someone got it outside the table
 *   neither                           → 'open'    — not claimed
 * claimed is true for all but open.
 */
function wishMarkClaims_(sec) {
  var view = function(g) { return { item: g.item, url: g.url || '', names: g.names || [], purchaserRaw: g.purchaserRaw, purchased: !!g.purchased, wrapped: !!g.wrapped, stocking: !!g.stocking, ours: !!g.ours }; };
  sec.gifts.forEach(function(g) { g.forWish = false; });
  sec.wishlist.forEach(function(w) {
    // Every gift row that answers the wish: two is a double-up (two people buying it).
    var gs = sec.gifts.filter(function(x) { return wishMatches_(w.text, x.item); });
    gs.forEach(function(x) { x.forWish = true; });
    var g = gs[0];
    w.state = g ? 'claimed' : w.done ? 'bought' : 'open';
    w.match = g ? view(g) : null;
    w.matches = gs.map(view);
    w.claimed = w.state !== 'open';
  });
  return sec;
}

// ============================================================
// THE YEAR VERA OPENS ON
// ============================================================

/**
 * The upcoming Christmas. It rolls over on Jan 1 — Dec 26–31 still belong to the
 * Christmas just gone (returns, wrapping up) — so it is simply the calendar year.
 */
function upcomingChristmasYear_(today) {
  return (today || new Date()).getFullYear();
}

/** A section with nothing in it reads the same as no section: not started. */
function wishNotStarted_(sec) {
  return !sec || (!sec.wishlist.length && !sec.gifts.length && !sec.ideas.length);
}

// ============================================================
// ENDPOINT  (action get_wish_lists)
// ============================================================

/** The wishlist_<person> Config rows, as [{ person, docId }]. */
function wishListEntries_(cfg) {
  var out = [];
  Object.keys(cfg || {}).forEach(function(k) {
    var key = k.toLowerCase(), val = String(cfg[k] || '').trim();
    if (key.indexOf('wishlist_') !== 0 || !val) return;
    var person = key.replace('wishlist_', '').split('_').map(function(w) {
      return w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
    }).join(' ').trim();
    out.push({ person: person, docId: val });
  });
  return out;
}

/** One person's doc, shaped for the dashboard. Pure apart from the blocks passed in. */
function wishPersonView_(person, blocks, initials, upcoming) {
  var parsed = parseWishDoc_(blocks), unmapped = {};
  var years = Object.keys(parsed.years).map(Number).sort(function(a, b) { return b - a; });
  var sections = {};
  years.forEach(function(y) {
    var sec = parsed.years[y];
    sec.gifts.forEach(function(g) {
      var p = wishPurchasers_(g.purchaserRaw, initials);
      g.names = p.names; g.stocking = p.stocking; g.ours = p.ours;
      p.unmapped.forEach(function(u) { unmapped[u] = true; });
    });
    sections[y] = wishMarkClaims_(sec);
  });
  return {
    person: person, years: years, sections: sections, error: null,
    notStarted: wishNotStarted_(sections[upcoming]),
    unmapped: Object.keys(unmapped).sort(),
  };
}

function webGetFamilyWishLists_() {
  var cfg = getConfigValues();
  var entries = wishListEntries_(cfg);
  var upcoming = upcomingChristmasYear_(new Date());
  if (!entries.length) {
    return { ok: true, upcomingYear: upcoming, people: [], note: 'No wishlist_* keys found in Config tab.' };
  }
  var initials = wishInitialsMap_(cfg), unmapped = {};
  var people = entries.map(function(entry) {
    try {
      var ticks = wishMergeTicks_(wishMdTicks_(wishDocMarkdown_(entry.docId)), wishHtmlTicks_(wishDocExport_(entry.docId, 'text/html')));
      var blocks = wishApplyTicks_(wishDocAllBlocks_(DocumentApp.openById(entry.docId)), ticks);
      var v = wishPersonView_(entry.person, blocks, initials, upcoming);
      v.docUrl = 'https://docs.google.com/document/d/' + encodeURIComponent(entry.docId) + '/edit';   // "Open doc ↗" on their card
      v.unmapped.forEach(function(u) { unmapped[u] = true; });
      return v;
    } catch (err) {
      return { person: entry.person, docUrl: 'https://docs.google.com/document/d/' + encodeURIComponent(entry.docId) + '/edit', years: [], sections: {}, notStarted: true, unmapped: [],
               error: 'Couldn’t open the doc: ' + err.message };
    }
  });
  return { ok: true, upcomingYear: upcoming, people: people, unmappedInitials: Object.keys(unmapped).sort() };
}

// ============================================================
// CONFIG — the two initials VERA knows, written once
// ============================================================

/**
 * Adds gift_initials_AE = Ahmed and gift_initials_VV = Victoria to Config, once.
 * Never overwrites a row that's there. Everyone else's initials are yours to add.
 */
function seedWishListInitialsConfig_() {
  var props = PropertiesService.getScriptProperties();
  if (veraOnceGet_(WISH_SEEDED_PROPERTY_)) return 0;
  var sheet = getSpreadsheet().getSheetByName(TABS.CONFIG);
  if (!sheet) return 0;
  var existing = {};
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().forEach(function(r) {
      existing[String(r[0] || '').trim().toLowerCase()] = true;
    });
  }
  var added = 0;
  WISH_INITIALS_DEFAULTS_.forEach(function(pair) {
    if (existing[pair[0].toLowerCase()]) return;
    sheet.appendRow(pair);
    added++;
  });
  veraOnceSet_(WISH_SEEDED_PROPERTY_, new Date().toISOString());
  _configCache_ = null;
  Logger.log('seedWishListInitialsConfig_: added ' + added + ' initials row(s).');
  return added;
}

// ============================================================
// FLAGS — our unbought (and, from Dec 20, unwrapped) gifts, Dec 1–25
// ============================================================

function wishSlug_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/** Inside the window, the flags that should be open now. Pure. */
function wishGiftFlagsDue_(people, today, days) {
  var m = today.getMonth() + 1, d = today.getDate();
  // Config wishlist_flags_until / wishlist_wrap_day (Feature Flags › Family wish lists, #254), else Dec 25 / Dec 20.
  var lastDay = days && days.last >= 1 && days.last <= 31 ? days.last : WISH_LAST_DAY_, wrapDay = days && days.wrap >= 1 && days.wrap <= 31 ? days.wrap : WISH_WRAP_DAY_;
  if (m !== 12 || d > lastDay) return [];
  var year = upcomingChristmasYear_(today), due = [];
  (people || []).forEach(function(p) {
    var sec = p.sections && p.sections[year];
    if (!sec) return;
    sec.gifts.forEach(function(g) {
      if (!g.ours) return;
      var who = g.names.filter(function(n) { return WISH_OURS_.indexOf(n) !== -1; }).join(' and ');
      var stage = !g.purchased ? 'unbought' : (!g.wrapped && d >= wrapDay) ? 'unwrapped' : '';
      if (!stage) return;
      due.push({
        source:  'Gifts',
        flag:    (stage === 'unbought' ? 'Not bought yet: ' : 'Not wrapped yet: ') + g.item + ' for ' + p.person + ' (' + who + ').',
        reason:  'From ' + p.person + '’s ' + year + ' Christmas list.',
        urgency: 'Medium',
        key:     [WISH_FLAG_PREFIX_ + stage, wishSlug_(p.person), year, wishSlug_(g.item)].join('__'),
      });
    });
  });
  return due;
}

/** Closes open gift flags that are no longer due — the box got ticked, or the row went. */
function wishResolveStale_(flagSheet, dueKeys) {
  var lastRow = flagSheet.getLastRow();
  if (lastRow < 2) return 0;
  var rows = flagSheet.getRange(2, 9, lastRow - 1, 2).getValues();   // Resolved, Key
  var n = 0;
  for (var i = 0; i < rows.length; i++) {
    var key = String(rows[i][1] || '').trim();
    if (key.indexOf(WISH_FLAG_PREFIX_) !== 0 || dueKeys[key]) continue;
    if (String(rows[i][0] || '').trim().toLowerCase() === 'yes') continue;
    flagSheet.getRange(i + 2, 9).setValue('Yes');
    n++;
  }
  return n;
}

/** Nightly. Raises each due flag once (exact keys) and closes the ones that aren't. */
function checkWishListGifts_() {
  var today = new Date();
  var flagSheet = getSpreadsheet().getSheetByName(TABS.FLAGS);
  if (!flagSheet) return;
  var due = [];
  var wcfg = {}; try { wcfg = getConfigValues() || {}; } catch (e) {}
  var days = { last: parseInt(wcfg.wishlist_flags_until, 10), wrap: parseInt(wcfg.wishlist_wrap_day, 10) };
  if (today.getMonth() === 11 && today.getDate() <= (days.last >= 1 && days.last <= 31 ? days.last : WISH_LAST_DAY_)) {
    due = wishGiftFlagsDue_(webGetFamilyWishLists_().people, today, days);
  }
  var dueKeys = {};
  due.forEach(function(f) { dueKeys[f.key] = true; });
  var dateStr = Utilities.formatDate(today, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var written = due.length ? appendExactKeyFlags_(flagSheet, due, dateStr) : 0;
  var closed = wishResolveStale_(flagSheet, dueKeys);
  Logger.log('checkWishListGifts_: ' + written + ' raised, ' + closed + ' closed, ' + due.length + ' due.');
}
