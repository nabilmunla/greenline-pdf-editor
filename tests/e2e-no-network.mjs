// The app asks the internet for nothing unasked (PLAN-I18N C3): a fresh profile in each interface language,
// on a PC without and with that language, a file open and a word typed in a text box, 20 seconds - every
// request is recorded and none is wanted. Two counters: a proxy in front of everything Chromium sends
// (its own fetches too - a spelling dictionary is asked for outside the window's session), which lets
// nothing out, and the session's webRequest. This copy has no update address and no report address: in a
// built copy the update check and the report sender are the only requests, as before.
// Windows: node tests/e2e-no-network.mjs (APPDATA, LOCALAPPDATA, USERPROFILE on a test folder) -
// Linux: xvfb-run -a node tests/e2e-no-network.mjs       LANGS=ru narrows it
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const WIN = process.platform === 'win32';
const TMP = resolve('tests/tmp-no-network');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, 595, 842], 0, {}, '0.9 0.9 0.9 RG 1 w 40 40 515 762 re S'));
const FILE = join(TMP, 'page.pdf');
writeFileSync(FILE, d0.saveToBuffer('').asUint8Array());

let seen = [];
const proxy = createServer((req, res) => { seen.push(req.method + ' ' + req.url); res.statusCode = 502; res.end(); });
proxy.on('connect', (req, sock) => { seen.push('CONNECT ' + req.url); sock.destroy(); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const PROXY = '127.0.0.1:' + proxy.address().port;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const WORD = { en: 'helo wrold ', ar: 'مرحبا ', ml: 'നമസ്കാരം ', ru: 'првиет мир ' };
const SYS = { en: ['en-US', 'en-US,en-GB'], ar: ['en-US', 'en-US,ar-AE'], ml: ['en-US', 'en-US,ml-IN'], ru: ['en-US', 'en-US,ru-RU'] };

async function run(lang, sys) {
  const name = 'nonet-' + lang + '-' + sys.replace(/\W/g, '');
  const { local } = freshProfile(name, { uiLang: lang });
  seen = [];
  const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=' + name, '--proxy-server=' + PROXY, '--proxy-bypass-list=<-loopback>', FILE], env: { ...process.env, PDFED_SYSTEM_LANGS: sys } });
  try {
    await app.evaluate(({ session }) => { globalThis.__req = []; session.defaultSession.webRequest.onBeforeRequest((d, cb) => { if (!/^(app|file|blob|data|devtools|chrome-extension):/.test(d.url)) globalThis.__req.push(d.url); cb({}); }); });
    const win = await app.firstWindow();
    const t0 = Date.now();
    win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
    await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
    await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
    await sleep(600);
    await win.evaluate(() => { window.__gcc.viewer().fit('page'); window.__gcc.ribbonTab('comment'); });
    await sleep(500);
    const cat = lang === 'en' ? {} : JSON.parse(readFileSync(`src/i18n/${lang}.json`, 'utf8'));
    await win.locator('.ribbon .rb', { hasText: cat['Text box'] || 'Text box' }).first().click();
    const b = await win.locator('.pg[data-page="0"]').boundingBox();
    await win.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.2); await win.mouse.down(); await win.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.3, { steps: 8 }); await win.mouse.up();
    await win.waitForSelector('.ed.rich', { timeout: 8000 });
    await win.keyboard.type(WORD[lang], { delay: 60 });
    ok((await win.locator('.ed.rich').textContent()).trim() === WORD[lang].trim(), `${lang} (${sys}): the word is typed`);
    while (Date.now() - t0 < 20000) await sleep(250);
    const web = await app.evaluate(() => globalThis.__req);
    const spell = await app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages());
    const dict = existsSync(join(local, 'session', 'Dictionaries')) ? readdirSync(join(local, 'session', 'Dictionaries')) : [];
    return { all: [...new Set([...seen, ...web])], spell, dict };
  } finally { await app.evaluate(({ app: x }) => x.exit(0)).catch(() => {}); await sleep(800); }
}

try {
  for (const lang of (process.env.LANGS || 'en,ar,ml,ru').split(',')) for (const sys of SYS[lang]) {
    const r = await run(lang, sys);
    // (Linux has no speller of its own: Chromium asks for its English dictionary there, as at 0.14.3 - written
    // down in PLAN-I18N section 10 for the owner. Anything else fails)
    const known = WIN || JSON.stringify(r.spell) !== '["en-US"]' ? [] : r.all.filter((u) => /^(CONNECT redirector\.gvt1\.com:443|https:\/\/redirector\.gvt1\.com\/edgedl\/chrome\/dict\/en-us-[\d-]+\.bdic)$/i.test(u));
    const rest = r.all.filter((u) => !known.includes(u));
    console.log(`  ${lang}, the PC has ${sys}: spelling ${JSON.stringify(r.spell)}, requests ${JSON.stringify(r.all)}`);
    if (known.length) console.log('  KNOWN (Linux, as at 0.14.3): Chromium asks for its English dictionary: ' + known.join(', '));
    ok(rest.length === 0, `${lang}, the PC has ${sys}: no request nobody asked for` + (rest.length ? ': ' + rest.join(', ') : ''));
    ok(!r.dict.length, `${lang}, the PC has ${sys}: no dictionary fetched into the profile`);
  }
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; }
proxy.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);