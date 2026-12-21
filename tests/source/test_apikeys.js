// API keys beyond the Script Properties form (its editor stops at 50). Pins:
//  - veraApiKey_ reads Script Properties first, then the one VERA_KEYS bundle; '' when neither;
//  - Settings › API keys lists which keys are set and where, with the last 4 only, never a value;
//  - saving checks the name and the key, writes the bundle and says what happened; removing takes
//    it out of the bundle (a Script Property stays put, and says so);
//  - the routes are owner only; flight status and voting read their keys through it, and voting
//    falls back to the Google Maps key (with a hint when Google refuses it);
//  - Settings › Linked files has the Career OS folder, and a folder checks out as openable.
// Invented keys only.
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = process.env.VERA_ROOT || path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SET = read('Settings.js'), VT = read('Voting.js'), FS_ = read('FlightStatus.js'), WEB = read('WebApp.js'), FEAT = read('Features.js'), APP = read('docs/app.js'), INDEX = read('docs/index.html');
let pass = 0, fail = 0;
const check = (n, c, d) => c ? (pass++, console.log('  ok   ' + n)) : (fail++, console.log('  FAIL ' + n + (d !== undefined ? '  — ' + d : '')));
const J = JSON.stringify;

const block = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('block moved: ' + from); return src.slice(a, b); };
const KEYS = block(SET, '// ---- API keys beyond the Script Properties form', '// ---- caches and histories');
function world(props) {
  const store = Object.assign({}, props || {});
  const c = { String, Number, Math, JSON, Date, Object, Array, RegExp, Logger: { log() {} }, store,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] == null ? null : store[k], setProperty: (k, v) => { store[k] = String(v); }, deleteProperty: k => { delete store[k]; } }) } };
  vm.createContext(c);
  vm.runInContext(KEYS, c);
  return c;
}

console.log('reading a key');
{
  const c = world({ AIRLABS_KEY: 'plain-key-1111', VERA_KEYS: J({ AIRLABS_KEY: 'bundle-key-2222', GOOGLE_CIVIC_KEY: 'civic-key-3333' }) });
  check('Script Properties wins', c.veraApiKey_('AIRLABS_KEY') === 'plain-key-1111');
  check('…otherwise the VERA_KEYS bundle', c.veraApiKey_('GOOGLE_CIVIC_KEY') === 'civic-key-3333');
  check('…otherwise nothing', c.veraApiKey_('NOPE') === '');
  const bad = world({ VERA_KEYS: '{not json' });
  check('a broken bundle reads as empty, never throws', bad.veraApiKey_('AIRLABS_KEY') === '');
}

console.log('\nchecking a pasted key');
{
  const c = world();
  check('blank, spaces, too short are refused', !!c.veraCleanKey_('').error && /no spaces/.test(c.veraCleanKey_('abc def ghi').error) && !!c.veraCleanKey_('short').error);
  check('a key is trimmed', c.veraCleanKey_('  abcdef123456 \n').value === 'abcdef123456');
}

console.log('\nSettings › API keys');
{
  const c = world({ AIRLABS_KEY: 'plain-key-1111' });
  let g = c.webApiKeys_();
  check('both keys are listed with what they’re for', g.ok && J(g.keys.map(k => k.name)) === J(['AIRLABS_KEY', 'GOOGLE_CIVIC_KEY']) && /Flight status/.test(g.keys[0].label));
  check('a set key shows where and its last 4 only', g.keys[0].set && g.keys[0].where === 'script' && g.keys[0].ends === '1111' && J(g).indexOf('plain-key') === -1);
  check('an unset key says so', g.keys[1].set === false && g.keys[1].ends === '');
  check('an unknown key name is refused', c.webApiKeySave_({ name: 'CLAUDE_API_KEY', value: 'abcdef123456' }).ok === false);
  check('a bad key is refused with the reason', /Paste the key/.test(c.webApiKeySave_({ name: 'GOOGLE_CIVIC_KEY', value: ' ' }).error));
  let r = c.webApiKeySave_({ name: 'GOOGLE_CIVIC_KEY', value: 'civic-new-9876' });
  check('saving writes the bundle and says so, with the last 4', r.ok && r.message === 'Saved GOOGLE_CIVIC_KEY (ends …9876).' && JSON.parse(c.store.VERA_KEYS).GOOGLE_CIVIC_KEY === 'civic-new-9876', r.message);
  check('…the value never comes back in the message or the list', r.message.indexOf('civic-new') === -1 && J(c.webApiKeys_()).indexOf('civic-new') === -1);
  check('…no new Script Property is added beyond VERA_KEYS', J(Object.keys(c.store).sort()) === J(['AIRLABS_KEY', 'VERA_KEYS']));
  r = c.webApiKeySave_({ name: 'AIRLABS_KEY', value: 'airlabs-new-5555' });
  check('saving one that Script Properties also has says which is used', r.ok && /Script Properties also has one, and that one is used/.test(r.message));
  check('removing one only in Script Properties says where to remove it', /remove it there/.test(world({ AIRLABS_KEY: 'x-key-12345' }).webApiKeyRemove_({ name: 'AIRLABS_KEY' }).error));
  r = c.webApiKeyRemove_({ name: 'GOOGLE_CIVIC_KEY' });
  check('removing takes it out of the bundle and says so', r.ok && r.message === 'Removed GOOGLE_CIVIC_KEY.' && !JSON.parse(c.store.VERA_KEYS).GOOGLE_CIVIC_KEY);
  c.webApiKeyRemove_({ name: 'AIRLABS_KEY' });
  check('…and the bundle property goes when it’s empty', c.store.VERA_KEYS === undefined && c.store.AIRLABS_KEY === 'plain-key-1111');
}

console.log('\nwho reads keys this way');
{
  check('the routes are owner only', /case 'api_keys':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webApiKeys_\(\)\);/.test(WEB) &&
        /case 'api_key_save':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webApiKeySave_\(body\)\);/.test(WEB) && /case 'api_key_remove':\s+return jsonOut_\(peopleOwnerOnly_\(\) \|\| webApiKeyRemove_\(body\)\);/.test(WEB));
  check('Airlabs reads its key through veraApiKey_', /function getAirlabsKey_\(\) \{ return typeof veraApiKey_ === 'function' \? veraApiKey_\('AIRLABS_KEY'\)/.test(FS_));
  const v = props => { const store = props; const c = { String, Object, JSON, PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] == null ? null : store[k] }) } };
    vm.createContext(c); vm.runInContext(KEYS + block(VT, '/** The Civic key:', 'function vtLoad_('), c); return c; };
  const a = v({ GOOGLE_STATIC_MAPS_API_KEY: 'maps-key-4444' });
  check('voting uses the Google Maps key when there’s no Civic key', a.vtKey_() === 'maps-key-4444' && a.vtKeyIsMaps_() === true);
  const b = v({ GOOGLE_STATIC_MAPS_API_KEY: 'maps-key-4444', VERA_KEYS: J({ GOOGLE_CIVIC_KEY: 'civic-key-3333' }) });
  check('…and its own key when there is one', b.vtKey_() === 'civic-key-3333' && b.vtKeyIsMaps_() === false);
  check('…with a hint when Google refuses the Maps key', /code === 403 && vtKeyIsMaps_\(\) \? ': turn on the Civic Information API for your Google Maps key in Google Cloud'/.test(VT));
  check('the Features page says where the keys go', /GOOGLE_CIVIC_KEY in Settings › API keys/.test(FEAT) && /AIRLABS_KEY, in Settings › API keys/.test(FEAT));
  check('a Drive folder checks out as openable (Career OS folder)', /DriveApp\.getFolderById\(id\); out\[k\] = \{ ok: true, name: d\.getName\(\) \+ ' \(folder\)'/.test(FEAT) && /'career_os_folder'/.test(FEAT));
}

console.log('\nthe dashboard');
[['app.js', APP], ['index.html', INDEX]].forEach(([n, src]) => {
  check(n + ': an API keys group with the keys card', src.indexOf("{g:'API keys',e:'🔑'") !== -1 && src.indexOf("if(i.type==='apikeys')return h(CfApiKeys,") !== -1);
  check(n + ': the key box is a password field, and the value is only sent on Save', /h\('input',\{type:'password',autoComplete:'off',className:'cf-apiin'/.test(src) && /act\('api_key_save',k\.name,d\)/.test(src));
  check(n + ': the Career OS folder is a linked file', src.indexOf("{id:'career_os',l:'Career OS folder',type:'file',key:'career_os_folder'") !== -1);
});

const HAS_BROWSER = (() => { if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) return true; try { return fs.existsSync(require('playwright').chromium.executablePath()); } catch (e) { return false; } })();
(async () => {
  if (!HAS_BROWSER) { console.log('\n(the screen: skipped, no browser here)\n\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
  const { chromium } = require('playwright');
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const width of (process.env.VERA_CTL_FAST ? [390] : [390, 1280])) {
    console.log('\nSettings › API keys @' + width);
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('file://' + path.resolve(ROOT, 'docs/index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      window.__posts = []; let saved = false;
      window.apiGet = async (u, t, p) => {
        if (p.action === 'get_config_rows') return { ok: true, rows: [] };
        if (p.action === 'feature_flags') return { ok: true, features: [] };
        if (p.action === 'config_files') return { ok: true, files: {} };
        if (p.action === 'config_calendars') return { ok: true, calendars: [] };
        if (p.action === 'api_keys') return { ok: true, keys: [
          { name: 'AIRLABS_KEY', label: 'Flight status (Airlabs, first choice)', help: 'airlabs.co', set: saved, where: saved ? 'settings' : '', ends: saved ? '5555' : '' },
          { name: 'GOOGLE_CIVIC_KEY', label: 'Voting', help: 'Optional', set: true, where: 'script', ends: '3333' }] };
        return { ok: true }; };
      window.apiPost = async (u, t, b) => { window.__posts.push(b); if (b.action === 'api_key_save') { saved = true; return { ok: true, message: 'Saved AIRLABS_KEY (ends …5555).' }; } return { ok: true, message: 'Removed.' }; };
      document.body.innerHTML = '<div id="t" style="padding:0 16px"></div>';
      ReactDOM.createRoot(document.getElementById('t')).render(React.createElement(SysConfigPanel, { apiUrl: 'x', apiToken: 't', go() {} }));
    });
    await page.waitForTimeout(400);
    const states = await page.$$eval('.cf-apikey', ns => ns.map(n => [n.dataset.key, n.querySelector('.cf-apistate').textContent]));
    check('each key shows set or not, and where', J(states) === J([['AIRLABS_KEY', '● not set'], ['GOOGLE_CIVIC_KEY', '● set · ends …3333 (Script Properties)']]), J(states));
    check('Save waits for a key', await page.$eval('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apisave', b => b.disabled));
    await page.fill('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apiin', 'airlabs-new-5555');
    await page.click('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apisave'); await page.waitForTimeout(250);
    const sent = (await page.evaluate(() => window.__posts)).pop();
    check('Save sends the name and key', sent && sent.action === 'api_key_save' && sent.name === 'AIRLABS_KEY' && sent.value === 'airlabs-new-5555', J(sent));
    check('…says what happened, clears the box and shows it set', /Saved AIRLABS_KEY \(ends …5555\)/.test(await page.evaluate(() => document.body.innerText)) &&
          await page.$eval('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apiin', n => n.value) === '' && /set · ends …5555/.test(await page.$eval('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apistate', n => n.textContent)));
    check('a key in Script Properties has no Remove; one saved here does', !(await page.$('.cf-apikey[data-key="GOOGLE_CIVIC_KEY"] .cf-apiremove')) && !!(await page.$('.cf-apikey[data-key="AIRLABS_KEY"] .cf-apiremove')));
    check('no sideways scroll, no page errors', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1) && !errs.length, errs.join(' | '));
    await page.close();
  }
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL crashed: ' + e.message); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
