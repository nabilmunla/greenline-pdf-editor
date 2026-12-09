// The stamps window in an Arabic interface (PLAN-I18N B14; every stamp is in tests/i18n-stamps.test.ts): the
// ready-made stamps say the interface language's words, the switch to English is remembered, the box a
// stamp is placed in has the size the engine draws. xvfb-run -a node tests/e2e-i18n-stamps.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const TMP = resolve('tests/tmp-i18n-stamps');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, 595, 842], 0, {}, ''));
const FILE = join(TMP, 'page.pdf');
writeFileSync(FILE, d0.saveToBuffer('').asUint8Array());
const PROFILE = freshProfile('i18n-stamps', { uiLang: 'ar' }).data;
const ar = JSON.parse(readFileSync('src/i18n/ar.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-stamps', FILE] });
const win = await app.firstWindow();
win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
await sleep(600);
const E = (fn, a) => win.evaluate(fn, a);
await E(() => window.__gcc.viewer().fit('page'));
await sleep(500);
const open = async () => { await E(() => window.__gcc.dialog({ k: 'stamps' })); await win.waitForSelector('.modal .sgrid .scard'); await sleep(300); };
const first = () => win.locator('.modal .sgrid .scard svg text').first().textContent();
const on = () => win.locator('.modal .stamp-words .seg button.on').textContent();
async function put(y) {
  await win.locator('.modal .sgrid .scard').first().click();
  await sleep(300);
  const b = await win.locator('.pg[data-page="0"]').boundingBox();
  await win.mouse.click(b.x + b.width * 0.5, b.y + b.height * y);
  await sleep(1200);
  return E(async () => { const a = (await window.__gcc.active().annots(0)).filter((x) => x.type === 'Stamp'); return a.map((x) => ({ rect: x.rect, subject: x.subject })); });
}
try {
  await open();
  ok(await on() === ar.Arabic && (await win.locator('.modal .stamp-words .seg button').first().textContent()) === ar.Arabic, 'the switch: the interface language first and chosen: ' + await on());
  ok(await first() === ar.APPROVED, 'the ready-made stamps show its words: ' + await first());
  await win.screenshot({ path: join(TMP, 'ar.png') });
  let a = await put(0.3);
  ok(a.length === 1, 'placed');
  // (a stamp whose size was guessed wrongly hung below the place clicked)
  const r = a[0].rect;
  ok(Math.abs((r[1] + r[3]) / 2 - 842 * 0.3) < 2 && Math.abs((r[0] + r[2]) / 2 - 595 / 2) < 2, 'it sits where it was clicked: ' + r.map((v) => v.toFixed(1)).join(' '));
  await open();
  await win.locator('.modal .stamp-words .seg button', { hasText: ar.English }).click();
  await sleep(300);
  ok(await first() === 'APPROVED', 'English chosen: ' + await first());
  a = await put(0.6);
  ok(a.length === 2, 'placed too');
  await open();
  ok(await on() === ar.English && await first() === 'APPROVED', 'the choice is remembered');
  ok(JSON.parse(readFileSync(join(PROFILE, 'settings.json'), 'utf8')).stampWords === 'en', 'in the settings');
  await win.keyboard.press('Escape');
  await win.screenshot({ path: join(TMP, 'page.png') });
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; await win.screenshot({ path: join(TMP, 'fail.png') }).catch(() => {}); }
await app.evaluate(({ app: x }) => x.exit(0)).catch(() => {});
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);