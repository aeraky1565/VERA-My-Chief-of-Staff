// #278 / #293 medium fits: each save says its one effect elsewhere, in words. The sentences live in
// one place (sfFx_ in the SaveFeedback block, word for word in both dashboards); forms show the line
// under the button, one-tap saves say it in the toast. Pins every sentence and every call site.
// Invented names and dates.
const fs = require('fs'), vm = require('vm'), path = require('path');
const REPO = path.join(__dirname, '..', '..');
const ROOT = process.env.VERA_ROOT || REPO;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const APP = read('docs/app.js'), LITE = read('docs/dashboard-lite.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const blk = s => { const a = s.indexOf('// ---- SaveFeedback (#293, #278)'), b = s.indexOf('// ---- /SaveFeedback ----'); return a === -1 || b === -1 ? '' : s.slice(a, b); };

console.log('\nthe sentences');
const c = { String, Number, Math, Date, Object, Array, RegExp, JSON, window: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: function() {}, setTimeout, clearTimeout };
vm.createContext(c); vm.runInContext(blk(APP), c);
const F = (k, d) => c.sfFx_(k, d);
check('days read as "Tue Jan 5"', c.sfDay_('2027-01-05') === 'Tue Jan 5' && c.sfDay_('soon') === 'soon');
check('an unknown kind says nothing, a broken one too', F('nope', {}) === '' && F('flagTask', null).length > 0);
const cases = [
  ['flagTask', { text: 'Gutter quote expires', due: '2026-12-26' }, /^✅ Task added: “Gutter quote expires”, due Sat Dec 26\. The flag resolves when you tick it\.$/],
  ['flagTask', { existing: true }, /already has a Task/],
  ['flagKeep', { as: 'note' }, /^📝 Saved in Notes\. The flag is resolved\.$/],
  ['flagKeep', { as: 'idea', existing: true }, /^💡 Already in Ideas\. The flag is resolved\.$/],
  ['flagMute', { topic: 'Oil change' }, /Muted “Oil change”\. VERA won’t raise it again; unmute it under Muted topics at the bottom of Flags\./],
  ['taskReopen', { task: 'Clean the dryer vent', flagged: true, upkeep: true }, /^↩ Reopened: “Clean the dryer vent”\. Its flag stays resolved\. The upkeep job’s last-done date isn’t undone\.$/],
  ['taskRepeat', { recurring: 'Weekly', next: '2027-01-04' }, /^🔁 Now repeats weekly\. Next due Mon Jan 4\.$/],
  ['noteBack', { date: '2027-01-05', task: true }, /comes back in Notes on Tue Jan 5, with a Task due that day\./],
  ['noteBack', {}, /No longer set to come back/],
  ['ideaPromote', { idea: 'Try a pottery class' }, /a Task “Try a pottery class” is in your list\. The idea is marked promoted\./],
  ['tripAgenda', { what: 'Harbor cruise', trip: 'Lisbon' }, /Added “Harbor cruise” to the Lisbon itinerary and the trip calendar\./],
  ['tripListMove', { item: 'Sunscreen', to: 'packing' }, /Moved “Sunscreen” to the packing list\./],
  ['outfits', { n: 3 }, /3 packing items added for the outfits\./],
  ['tripBudget', { n: 1 }, /1 budget line added from the itinerary\./],
  ['aria', {}, /A flag comes when fares are back, and “book now” picks land in Ahead › Decisions\./],
  ['perkUsed', { perk: 'Ride credit', next: '2027-01-01' }, /Marked used: Ride credit\. It resets Fri Jan 1, on your calendar\./],
  ['purchaseOption', { option: 'Model B', goal: 'New laptop', amount: '$1,200' }, /Chose Model B\. The New laptop savings goal now aims for \$1,200\./],
  ['ptoBuffer', { who: 'Victoria', left: 2 }, /Buffer day used \(Victoria\): 2 buffer days left/],
  ['ptoRemove', { label: 'Long weekend', cal: true }, /Removed “Long weekend” and its days on the VERA calendar\./],
  ['upkeepStarter', { added: 4 }, /4 jobs added/],
  ['upkeepDone', { job: 'Water plants' }, /^✓ Done: Water plants\. The next one is set\.$/],
  ['upkeepDone', { job: 'Gutters', next: '2027-04-01' }, /Next due Thu Apr 1\./],
  ['contractAction', { task: 'Get quotes', due: '2027-01-05', cleared: 1 }, /A Task “Get quotes” due Tue Jan 5 is in your list\. 1 flag cleared\./],
  ['neighborhood', { what: 'flyer', title: 'Block party', date: '2027-05-01' }, /On Joint Chaos: “Block party”, Sat May 1\./],
  ['neighborhood', { what: 'hoa' }, /Morning alerts use it from tomorrow/],
  ['cooked', { meal: 'Koshari', leftovers: 2 }, /Cooked: Koshari\. Meal plan updated; 2 leftovers to On Hand\./],
  ['madeExtra', { n: 1 }, /1 item to On Hand\. VERA flags it when it needs eating\./],
  ['pantryStaple', { item: 'Rice', on: true }, /Rice is a staple: VERA restocks it automatically from now on\./],
  ['pantryStaple', { item: 'Rice', on: false }, /Rice is no longer restocked automatically\./],
  ['visit', { type: 'Dentist', who: 'Ahmed', next: '2027-06-01' }, /Logged: Dentist \(Ahmed\)\. It’s on the calendar, and the next one is due Tue Jun 1\./],
  ['giftState', { state: 'given', idea: 'Scarf', person: 'Sam' }, /Marked given: “Scarf” for Sam\. It’s in their history and won’t be suggested again\./],
  ['gymBackfill', { n: 5 }, /5 visits read from your calendar/],
  ['notifChannel', { alert: 'High flags', channel: '#act-now' }, /Saved: High flags now goes to #act-now\./],
  ['notifChannel', { alert: 'Movement', channel: 'off' }, /Movement now is off/],
  ['aiSwitch', { provider: 'Backup' }, /Now using Backup\. A Slack note confirms it/],
  ['calendars', { read: 'Mine', write: 'Joint Chaos' }, /VERA reads Mine and writes to Joint Chaos/],
  ['perkPurge', { n: 3 }, /3 past perk reminders deleted from the calendar/],
];
cases.forEach(([k, d, re]) => check(k + ': ' + re.source.slice(0, 50), re.test(F(k, d)), F(k, d)));
check('perk resets: monthly, quarterly, half-year, year', c.sfPerkNext_('Monthly', new Date(2026, 11, 24)) === '2027-01-01' && c.sfPerkNext_('Monthly', new Date(2026, 4, 9)) === '2026-06-01' && c.sfPerkNext_('Quarterly', new Date(2026, 4, 2)) === '2026-07-01'
  && c.sfPerkNext_('Semiannual', new Date(2026, 2, 2)) === '2026-07-01' && c.sfPerkNext_('Annual', new Date(2026, 2, 2)) === '2027-01-01');
check('the perk toggle unmarks a perk used this period', /^Unmarked: Ride credit\.$/.test(c.sfPerkSay_({ perk: 'Ride credit', lastUsed: '2026-12' }, '2026-12')) && /Marked used: Ride credit/.test(c.sfPerkSay_({ perk: 'Ride credit', lastUsed: '' }, '2026-12')));
check('the two dashboards share the block word for word', blk(APP).length > 2000 && blk(APP) === blk(LITE));

console.log('\nthe saves that say it');
const sites = [
  // [name, regex, where: 'app' | 'both']
  ['Flag ＋ Task', /showToast\(sfFx_\('flagTask',\{text:flag\.flag,due:flag\.due,existing:r\.existing\}\)\)/, 'app'],
  ['clash ＋ Task', /flag_to_task:sfFx_\('flagTask',\{text:extra&&extra\.task/, 'app'],
  ['Keep as idea or note', /showToast\(sfFx_\('flagKeep',\{as:note\?'note':'idea',existing:r\.existing\}\)\)/, 'app'],
  ['Don’t raise again', /flag_mute:sfFx_\('flagMute'/, 'app'],
  ['Reopen a task', /'reopen_task',\{id:t\.id\}\);showToast\(sfFx_\('taskReopen',\{task:t\.task,flagged:!!t\.flagged,upkeep:/, 'app'],
  ['Make it repeat', /how==='apply'\?sfFx_\('taskRepeat',\{recurring:r\.recurring,next:r\.dueDate\|\|task\.dueDate\}\)/, 'app'],
  ['Make it repeat (Learning)', /sfSay_\(\{msg:how==='apply'\?sfFx_\('taskRepeat',\{recurring:r\.recurring,next:r\.dueDate\}\)/, 'app'],
  ['Note › Bring back: toast', /if\(what==='back'\)sfSay_\(\{msg:sfFx_\('noteBack'/, 'app'],
  ['Note › Bring back: the line under Set, once the date changes', /back&&back!==\(n\.backOn\|\|''\)&&h\('div',\{className:'nq-back-fx'[^\n]*h\(SaveEffects,\{lines:\[sfFx_\('noteBack',\{date:back,task:backTask\}\)\]\}\)/, 'app'],
  ['Idea › Promote', /showToast\(sfFx_\('ideaPromote',\{idea:ideaText\}\)\)/, 'app'],
  ['Accept a recommendation', /showToast\(sfFx_\('tripAgenda',\{what:rec\.title/, 'app'],
  ['Trip list → Agenda', /var m=sfFx_\('tripListMove',\{item:it\.item,to:'agenda'\}\);setNote\(m\);sfSay_\(\{msg:m\}\);/, 'both'],
  ['Trip list → packing', /var m=sfFx_\('tripListMove',\{item:d\.item,to:'packing'\}\)/, 'both'],
  ['Outfits', /var m=sfFx_\('outfits',\{n:r\.added\}\)/, 'both'],
  ['Budget from the itinerary', /sfSay_\(\{msg:d\.count\?sfFx_\('tripBudget',\{n:d\.count\}\)/, 'both'],
  ['ARIA request', /aria_request_save',ideaId:i\.id,optionId:o\.id\},function\(\)\{sfSay_\(\{msg:sfFx_\('aria'\)\}\)/, 'both'],
  ['Card perk used', /sfSay_\(\{msg:sfPerkSay_\(pk,/, 'app'],
  ['Card perk used (lite)', /sfSay_\(\{ msg: sfPerkSay_\(pk,/, 'lite'],
  ['Purchase option', /sfSay_\(\{msg:sfFx_\('purchaseOption',\{option:o\.name/, 'both'],
  ['Buffer trigger', /showToast\(sfFx_\('ptoBuffer',\{left:data\.remaining\}\)\)/, 'app'],
  ['Remove a PTO plan', /act\('pto_plan_remove',\{id:c\.id\},sfFx_\('ptoRemove',\{label:c\.label,cal:c\.status==='accepted'\}\)\)/, 'both'],
  ['Upkeep starter list', /flash\(r\.added\?sfFx_\('upkeepStarter',\{added:r\.added\}\)/, 'both'],
  ['Upkeep ✓ Done (home)', /flash\(sfFx_\('upkeepDone',\{job:u\.chore\}\)\+' Its Task is ticked\.'\)/, 'both'],
  ['Upkeep ✓ Done (chores)', /merge\(\[r\.chore\]\);sfSay_\(\{msg:sfFx_\('upkeepDone',\{job:c\.Chore\}\)\}\)/, 'both'],
  ['HOA link', /say\(sfFx_\('neighborhood',\{what:'hoa'\}\)\)/, 'app'],
  ['HOA link (lite), failure shown', /showToast\(sfFx_\('neighborhood', \{ what: 'hoa' \}\)\); \}\)\s*\.catch\(function\(e\) \{ sfSay_\(\{ bad: true/, 'lite'],
  ['Flyer → calendar (lite)', /showToast\(sfFx_\('neighborhood', \{ what: 'flyer', title: flyer\.Title, date: flyer\.Date \}\)\)/, 'lite'],
  ['Meal cooked', /status\('Cooked',sfFx_\('cooked',\{meal:m\.mealName\}\)\)/, 'both'],
  ['Made extra', /run\('made_extra',\{\},extra\?'No longer marked as made extra\.':sfFx_\('madeExtra'/, 'both'],
  ['…and a failed meal change says so', /\.catch\(function\(err\)\{sfSay_\(\{bad:true,msg:'Didn’t save: '\+\(\(err&&err\.message\)\|\|'no answer'\)\+'\. Nothing changed\.'\}\);\}\)\.then\(function\(\)\{setBusy\(false\);\}\);\}/, 'both'],
  ['Pantry staple', /sfSay_\(\{msg:sfFx_\('pantryStaple',\{item:i\.name\|\|i\.normalized,on:on\}\)\}\)/, 'both'],
  ['Log a visit', /var m=sfFx_\('visit',\{type:a\.type,who:a\.person,next:r\.nextDue\}\);setMsg\(m\);sfSay_\(\{msg:m\}\);/, 'app'],
  ['Gift bought', /sfSay_\(\{msg:sfFx_\('giftState',\{state:'bought',idea:gi\.Idea,person:gi\.Person\}\)\}\)/, 'app'],
  ['Gift given', /sfSay_\(\{msg:sfFx_\('giftState',\{state:'given',idea:gi\.Idea,person:gi\.Person\}\)\}\)/, 'app'],
  ['Notification channel', /set_notif_channel',key:n\.key,channel:v\},function\(\)\{patch\(n\.key,\{channel:prev\}\);\},sfFx_\('notifChannel'/, 'app'],
  ['Notification delivery', /set_notif_delivery',key:n\.key,value:v\},function\(\)\{[^}]*\}\);\},sfFx_\('notifChannel'/, 'app'],
  ['…said only after it saved', /apiGet\(apiUrl,apiToken,params\)\.then\(function\(r\)\{if\(r&&r\.ok===false\)throw new Error\(r\.error\|\|'refused'\);if\(said\)sfSay_\(\{msg:said\}\);\}\)/, 'app'],
  ['AI provider switch', /msg\+' A Slack note confirms it; switch back here any time\.';setSaid\(m\);sfSay_\(\{msg:m\}\);/, 'app'],
  ['Calendars grid', /'✓ '\+c\.l\+' \('\+c\.s\+'\): '\+\(e\.target\.checked\?'VERA now reads ':'VERA stops reading '\)\+cal\+' for it\.'/, 'app'],
];
sites.forEach(([n, re, where]) => {
  const inApp = re.test(APP), inLite = re.test(LITE);
  check(n + (where === 'both' ? ' (both dashboards)' : where === 'lite' ? ' (lite)' : ''), where === 'both' ? inApp && inLite : where === 'lite' ? inLite : inApp);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
