// Screenshots of the setup window's page in Chromium (the real window uses Edge WebView2 - same
// engine) with the Windows side mocked: every screen, light and dark, at 100% and 150%, in every
// language the setup has (English, Arabic - right to left, Malayalam, Russian: PLAN-I18N A19).
// node tests/shots-setup.mjs   (installer/ui.html is made by `python3 installer/build.py --page`)
//   SETUP_LANGS=ar,ru node tests/shots-setup.mjs     only some languages
// Besides the pictures it checks: nothing sticks out of the 600 x 440 window or is cut off inside its
// button / line, the page's direction and language are the language's, and in a translated page no English
// word is left on a screen (what the page knows only from the host - paths, versions, the system's own
// "Access is denied." - is taken out first; the product name, PDF and Windows stay in Latin letters).
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
const OUT = resolve('tests/out/setup');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
let fails = 0;
const LANGS = (process.env.SETUP_LANGS || 'en,ar,ml,ru').split(',');
const USER_DIR = 'C:\\Users\\user\\AppData\\Local\\Programs\\PDF Editor';
const states = (lang) => ({
  fresh: { mode: 'install', lang, version: '0.4.0', existing: null, dirs: { user: USER_DIR, machine: 'C:\\Program Files\\PDF Editor' }, source: '\\\\fileserver\\Software\\PDF Editor', opts: { scope: 'user', dir: USER_DIR, desktop: true, openWith: true, source: '\\\\fileserver\\Software\\PDF Editor' } },
  update: { mode: 'install', lang, version: '0.4.1', existing: { version: '0.4.0', dir: USER_DIR, scope: 'user', source: '' }, dirs: { user: USER_DIR, machine: 'C:\\Program Files\\PDF Editor' }, source: '', opts: { scope: 'user', dir: USER_DIR, desktop: false, openWith: true, source: '' } },
  remove: { mode: 'uninstall', lang, version: '0.4.0', existing: { version: '0.4.0', dir: USER_DIR, scope: 'user' } },
});
// what is allowed to stay as it is on a translated screen: the values the host gives (the system's own
// error text, the folders the mock hands over) and the words that are never translated
const HOST_TEXT = [USER_DIR, 'C:\\Program Files\\PDF Editor', 'C:\\Windows\\PDF Editor', 'D:\\Apps\\PDF Editor', '\\\\fileserver\\Software\\PDF Editor', 'Access is denied.'];
const NEVER = new Set(['PDF', 'Editor', 'Windows']);
for (const lang of LANGS) {
  for (const scheme of ['light', 'dark']) {
    for (const scale of [1, 1.5]) {
      const ctx = await browser.newContext({ viewport: { width: 600, height: 440 }, deviceScaleFactor: scale, colorScheme: scheme });
      const shot = async (page, name) => { await page.waitForTimeout(260); await page.screenshot({ path: join(OUT, `${lang}-${scheme}-${scale}x-${name}.png`) }); };
      // a screen's checks: inside the window, nothing cut off, and (translated) no English left
      const check = async (page, key, name) => {
        const r = await page.evaluate(([host, never]) => {
          const view = document.querySelector('.view.on');
          const out = { outside: [], cut: [], english: [] };
          for (const el of view.querySelectorAll('*')) {
            const b = el.getBoundingClientRect();
            if (b.width && (b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5 || b.left < -0.5 || b.top < -0.5)) out.outside.push(el.id || el.className || el.tagName);
          }
          for (const el of view.querySelectorAll('.btn, h1, .lead, .k, .chk, .lab, .seg button, .hint, .note p')) {
            if (el.scrollWidth > el.clientWidth + 1) out.cut.push((el.id || el.className || el.tagName) + ': ' + el.textContent.trim().slice(0, 40));
          }
          if (document.documentElement.lang !== 'en') {
            let text = view.innerText + ' ' + document.title + ' ' + [...view.querySelectorAll('[title],[placeholder],input')].map((e) => (e.title || '') + ' ' + (e.placeholder || '')).join(' ');
            for (const h of host) text = text.split(h).join(' ');
            // the version labels ("v0.4.1") and numbers
            out.english = (text.match(/[A-Za-z]{3,}/g) || []).filter((w) => !never.includes(w));
          }
          return out;
        }, [HOST_TEXT, [...NEVER]]);
        const tag = `${lang} ${scheme} ${scale}x ${key}/${name}`;
        if (r.outside.length) { console.log(`FAIL ${tag}: outside the window:`, r.outside.slice(0, 5)); fails++; }
        if (r.cut.length) { console.log(`FAIL ${tag}: text cut off:`, r.cut.slice(0, 5)); fails++; }
        if (r.english.length) { console.log(`FAIL ${tag}: English left:`, [...new Set(r.english)].slice(0, 8)); fails++; }
      };
      for (const [key, st] of Object.entries(states(lang))) {
        const page = await ctx.newPage();
        page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
        await page.exposeFunction('__host', (o) => o);
        await page.addInitScript((st) => {
          window.__calls = [];
          window.__mock = (o) => {
            window.__calls.push(o);
            const reply = (v) => setTimeout(() => window.__r(o.id, v), 10);
            if (o.m === 'init') reply(st);
            // (the program's own texts come in the language it was started in: here the page's T() stands in for it)
            else if (o.m === 'check') reply(o.a[1] && o.a[1].includes('Windows') ? T('That folder needs admin rights. Choose another, or install for everyone.') : '');
            else if (o.m === 'browse') reply('');
            else if (o.m === 'install' || o.m === 'uninstall') reply(true);
          };
        }, st);
        await page.goto('file://' + resolve('installer/ui.html'));
        await page.waitForTimeout(300);
        // the page's language and direction
        const lg = await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir]);
        if (lg[0] !== lang || lg[1] !== (lang === 'ar' ? 'rtl' : 'ltr')) { console.log(`FAIL ${lang}: page lang/dir is`, lg); fails++; }
        const screen = async (name) => { await shot(page, name); await check(page, key, name); };
        if (key === 'fresh') {
          await screen('a-welcome');
          await page.click('#w-opts'); await screen('b-options');
          await page.click('#o-scope button[data-v="machine"]'); await screen('c-options-everyone');
          await page.fill('#o-dir', 'C:\\Windows\\PDF Editor'); await page.click('#o-scope button[data-v="user"]');
          await page.fill('#o-dir', 'C:\\Windows\\PDF Editor');
          await page.click('#o-go'); await screen('d-options-error');
          await page.fill('#o-dir', 'D:\\Apps\\PDF Editor');
          await page.click('#o-go'); await page.waitForTimeout(120);
          await page.evaluate(() => window.__ev('progress', { pct: 0.42, stage: 'Copying files' })); await screen('e-progress');
          const esc = await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return window.__calls.filter((c) => c.m === 'close').length; });
          if (esc) { console.log('FAIL Esc closed the window while installing'); fails++; }
          await page.evaluate(() => window.__ev('done', { ok: true })); await screen('f-done');
          await page.evaluate(() => window.__ev('done', { ok: false, err: 'Access is denied.' })); await screen('g-failed');
          await page.evaluate(() => window.__ev('done', { ok: false, running: true })); await screen('h-running');
          const inst = await page.evaluate(() => window.__calls.find((c) => c.m === 'install'));
          if (!inst || inst.a[0].dir !== 'D:\\Apps\\PDF Editor' || inst.a[0].scope !== 'user') { console.log('FAIL install options', JSON.stringify(inst)); fails++; }
        } else if (key === 'update') {
          await screen('i-update');
          await page.click('#w-opts'); await screen('j-update-options');
        } else {
          await screen('k-remove');
          await page.click('#r-data'); await page.click('#r-go');
          await page.evaluate(() => window.__ev('progress', { pct: 0.3, stage: 'Removing files' })); await screen('l-removing');
          await page.evaluate(() => window.__ev('done', { ok: true })); await screen('m-removed');
          const u = await page.evaluate(() => window.__calls.find((c) => c.m === 'uninstall'));
          if (!u || u.a[0] !== true) { console.log('FAIL uninstall call', JSON.stringify(u)); fails++; }
        }
        await page.close();
      }
      await ctx.close();
    }
  }
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'setup screens OK (' + LANGS.join(', ') + ')', OUT);
process.exit(fails ? 1 : 0);
