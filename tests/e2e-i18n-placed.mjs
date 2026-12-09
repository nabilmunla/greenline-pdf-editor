// PLAN-I18N D3: a control that stands for a place on the PAGE (the nine squares, the three header and footer
// boxes) is the same in every language: the square at the bottom left of the screen is the bottom left of the
// page, the box at the left is the left of the page - also in a window that runs right to left. A choice is
// read from where the control IS on the screen (getBoundingClientRect), not from its place in the list, and
// the text is read back from the marked page. Run in Arabic, in the pseudo right-to-left (xr) and in English.
// xvfb-run -a node tests/e2e-i18n-placed.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const TMP = resolve('tests/tmp-i18n-placed');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const W = 595, H = 842;
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, W, H], 0, {}, ''));
const FILE = join(TMP, 'page.pdf');
writeFileSync(FILE, d0.saveToBuffer('').asUint8Array());
const ar = JSON.parse(readFileSync('src/i18n/ar.json', 'utf8'));
// a stamp of the user's own: plain letters, so that its place can be read back as text in any language
const STAMP = { id: 'u1', name: 'Placed', design: { lines: [{ text: 'STAMPX', size: 18, bold: true }], color: [0, 0, 0], border: 'none' } };
const NINE = ['Top left', 'Top centre', 'Top right', 'Middle left', 'Centre', 'Middle right', 'Bottom left', 'Bottom centre', 'Bottom right'];
const CODES = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; return c; };

async function run(lang) {
  console.log('--- ' + lang);
  freshProfile('i18n-placed-' + lang, { stamps: [STAMP] });
  const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-placed-' + lang, '--lang=' + lang, FILE], env: { ...process.env, PDFED_NO_RELAUNCH: '1' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
  await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
  try {
    await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
    await sleep(800);
    await win.evaluate(() => window.__gcc.dialog(null));
    await win.evaluate(() => window.__gcc.dialog({ k: 'marks', batch: false }));
    await win.waitForSelector('.modal .marks .mbox');
    await sleep(400);
    const box = (i) => win.locator('.modal .marks .mbox').nth(i); // header, footer, numbers, bates, watermark, stamp, pages
    /** the controls of a row as they are on the screen, left to right: [{ i: its place in the list, x }] */
    const onScreen = (loc) => loc.evaluateAll((els) => els.map((e, i) => ({ i, x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y })).sort((a, b) => a.x - b.x));
    /** the square at (col, row) of the screen: 0 = left / top, 2 = right / bottom */
    async function square(pickIdx, col, row) {
      const r = await win.locator('.modal .pospick').nth(pickIdx).locator('button').evaluateAll((els) => els.map((e, k) => { const q = e.getBoundingClientRect(); return { k, x: Math.round(q.x), y: Math.round(q.y) }; }));
      const xs = [...new Set(r.map((a) => a.x))].sort((a, b) => a - b), ys = [...new Set(r.map((a) => a.y))].sort((a, b) => a - b);
      return r.find((a) => a.x === xs[col] && a.y === ys[row]).k;
    }
    const pick = async (pickIdx, col, row) => { await win.locator('.modal .pospick').nth(pickIdx).locator('button').nth(await square(pickIdx, col, row)).click(); };
    await win.screenshot({ path: join(TMP, lang + '-before.png') });

    // the squares' tooltips are words, in the order of the squares on the screen
    const tips = await win.locator('.modal .pospick').first().locator('button').evaluateAll((els) => els.map((e) => { const q = e.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), title: e.title, aria: e.getAttribute('aria-label') }; }));
    const xs = [...new Set(tips.map((a) => a.x))].sort((a, b) => a - b), ys = [...new Set(tips.map((a) => a.y))].sort((a, b) => a - b);
    const tipAt = (col, row) => tips.find((a) => a.x === xs[col] && a.y === ys[row]);
    const want = (n) => (lang === 'en' ? NINE[n] : lang === 'ar' ? ar[NINE[n]] && (n === 4 ? ar['place on the page␟Centre'] : ar[NINE[n]]) : null);
    const shownTips = NINE.map((_, n) => tipAt(n % 3, Math.floor(n / 3)));
    ok(shownTips.every((a) => a && a.title && !CODES.includes(a.title) && a.aria === a.title), `${lang}: the nine squares' tooltips are words, also as aria-label: ${shownTips.map((a) => a.title).join(' / ')}`);
    if (want(0)) ok(shownTips.every((a, n) => a.title === want(n)), `${lang}: and each is the text of its place (top left, ... bottom right, in the order of the screen)`);

    // header: the box at the left on the screen; footer: the box at the right on the screen
    const hdr = await onScreen(box(0).locator('input'));
    await box(0).locator('input').nth(hdr[0].i).fill('HEADL');
    const ftrRow = box(1).locator('.hrow').first().locator('input'); // (the second row has the size and margin)
    const ftr = await onScreen(ftrRow);
    await ftrRow.nth(ftr[2].i).fill('FOOTR');
    // page numbers at the bottom left of the screen, Bates numbers at the top right, the stamp at the middle right
    await box(2).locator('input.input').first().fill('NUMB');
    await pick(0, 0, 2);
    await box(3).locator('input[type=checkbox]').check();
    await box(3).locator('input.input').first().fill('BT');
    await pick(1, 2, 0);
    await box(5).locator('select').selectOption('u1');
    await pick(2, 2, 1);
    await win.screenshot({ path: join(TMP, lang + '-filled.png') });
    await win.locator('.modal .btn.primary').click();
    await win.waitForFunction(() => !document.querySelector('.modal .marks'), null, { timeout: 30000 });
    await sleep(1500);
    const c = await win.evaluate(async () => { const x = await window.__gcc.active().chars(0); return { text: x.text, box: Array.from(x.box) }; });
    /** where a word is on the page: [x0, y0, x1, y1] from the boxes of its letters (y down) */
    const at = (w) => {
      const i = c.text.indexOf(w);
      if (i < 0) return null;
      const bs = Array.from({ length: w.length }, (_, k) => c.box.slice((i + k) * 4, (i + k) * 4 + 4));
      return [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
    };
    const fmt = (r) => (r ? r.map((v) => v.toFixed(0)).join(' ') : 'not on the page');
    const third = (r) => (r ? [Math.floor(((r[0] + r[2]) / 2) / (W / 3)), Math.floor(((r[1] + r[3]) / 2) / (H / 3))] : null); // [column, row] of the ninth, 0 = left / top
    const is = (w, col, row, what) => { const r = at(w); const t = third(r); ok(!!t && t[0] === col && t[1] === row, `${lang}: ${what} lands in the ${['left', 'middle', 'right'][col]} ${['top', 'middle', 'bottom'][row]} ninth of the page (${fmt(r)})`); };
    is('HEADL', 0, 0, 'the header box at the left of the screen');
    is('FOOTR', 2, 2, 'the footer box at the right of the screen');
    is('NUMB', 0, 2, 'the page number at the bottom left of the screen');
    is('BT000001', 2, 0, 'the Bates number at the top right of the screen');
    is('STAMPX', 2, 1, 'the stamp at the middle right of the screen');
    await win.screenshot({ path: join(TMP, lang + '-page.png') });
  } catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; await win.screenshot({ path: join(TMP, lang + '-fail.png') }).catch(() => {}); }
  await app.evaluate(({ app: x }) => x.exit(0)).catch(() => {});
  await sleep(500);
}
for (const lang of (process.env.LANGS || 'ar,xr,en').split(',')) await run(lang);
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
