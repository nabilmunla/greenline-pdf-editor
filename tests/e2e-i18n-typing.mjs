// Typing Malayalam (and Arabic) in a text box on a PC without such a font (PLAN-I18N B3): the app's own
// font draws it while typing and in the file, the font list puts the fonts that have the letters
// first, and the saved file carries the font. Made-up texts. xvfb-run -a node tests/e2e-i18n-typing.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const TMP = resolve('tests/tmp-i18n-typing');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, 595, 842], 0, {}, '0.9 0.9 0.9 RG 1 w 40 40 515 762 re S'));
const FILE = join(TMP, 'page.pdf');
writeFileSync(FILE, d0.saveToBuffer('').asUint8Array());
freshProfile('i18n-typing');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; return c; };
const ML = 'പദ്ധതി രേഖ സ്ത്ര';
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-typing', FILE] });
const win = await app.firstWindow();
win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
await win.setViewportSize({ width: 1500, height: 1000 }).catch(() => {});
await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
await sleep(800);
await win.evaluate(() => window.__gcc.viewer().fit('page'));
await sleep(600);
const E = (fn, a) => win.evaluate(fn, a);
const at = async (x, y) => { const b = await win.locator('.pg[data-page="0"]').boundingBox(); const k = b.width / 595; return [b.x + x * k, b.y + y * k]; };
async function box(y, text) {
  await win.locator('.rtab', { hasText: 'Comment' }).click();
  await win.locator('.ribbon .rb', { hasText: 'Text box' }).first().click();
  const p = await at(100, y), q = await at(400, y + 50);
  await win.mouse.move(...p); await win.mouse.down(); await win.mouse.move(...q, { steps: 10 }); await win.mouse.up();
  await win.waitForSelector('.ed.rich', { timeout: 8000 });
  await win.keyboard.insertText(text);
  await sleep(400);
}
const groups = async () => {
  await win.locator('.edbar .barpick[title="Font"]').click();
  await sleep(300);
  const g = await E(() => [...document.querySelectorAll('.edpop > div')].map((d) => ({ name: d.querySelector('.edpop-h')?.textContent, fonts: [...d.querySelectorAll('button')].map((b) => b.textContent) })));
  await win.screenshot({ path: join(TMP, 'list.png') });
  return g;
};

try {
  await box(120, ML);
  ok(await E(() => [...document.fonts].some((f) => f.family.includes('Noto Sans Malayalam') && f.status === 'loaded')), 'the typing box draws Malayalam in the app\'s own font');
  const typed = await E(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.ed.rich')); return r.getBoundingClientRect().width / document.querySelector('.pg[data-page="0"]').getBoundingClientRect().width * 595; });
  let g = await groups();
  ok(g[0].name === 'With the letters typed' && g[0].fonts.includes('Noto Sans Malayalam') && !g[0].fonts.includes('Noto Sans Arabic'), 'the font list starts with the fonts that have the letters: ' + JSON.stringify(g[0]));
  ok(g.slice(1).every((x) => !x.fonts.includes('Noto Sans Malayalam')), 'and lists them once');
  await win.locator('.edpop button', { hasText: 'Noto Sans Malayalam' }).click();
  await sleep(300);
  await win.locator('.edbar .done').click();
  await sleep(1200);
  await win.screenshot({ path: join(TMP, 'done.png') });
  await box(300, 'plain words');
  g = await groups();
  ok(g[0].name === 'In every PDF program', 'plain English: the list as it was');
  await win.keyboard.press('Escape');
  await sleep(200);
  await win.locator('.edbar .done').click();
  await sleep(800);
  const out = join(TMP, 'saved.pdf');
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, out);
  await win.keyboard.press('Control+Shift+S');
  for (let i = 0; i < 60; i++) { await sleep(250); try { if (readFileSync(out).length) break; } catch { /* not yet */ } }
  await sleep(500);
  const d = new mupdf.PDFDocument(readFileSync(out));
  const free = d.loadPage(0).getAnnotations().filter((a) => a.getType() === 'FreeText').find((a) => a.getContents() === ML);
  ok(free, 'the saved file has the text');
  const names = [];
  for (let i = 1; i < d.countObjects(); i++) { const x = d.newIndirect(i).resolve(); if (x.isDictionary() && x.get('Type').isName() && x.get('Type').asName() === 'FontDescriptor' && x.get('FontFile2').isStream()) names.push(x.get('FontName').asName()); }
  ok(names.some((n) => /NotoSansMalayalam/.test(n)), 'the saved file carries the font: ' + names.join(', '));
  let none = 0, w0 = 1e9, w1 = 0;
  const dev = new mupdf.Device({ fillText(text, ctm) { text.walk({ showGlyph(f, m, gid, uni, wmode, bidi) { if (gid === 0) none++; void ctm; const x = m[4]; if (/Malayalam/.test(f.getName())) { w0 = Math.min(w0, x); w1 = Math.max(w1, x + f.advanceGlyph(gid) * Math.abs(m[0])); } } }); } });
  d.loadPage(0).run(dev, mupdf.Matrix.identity);
  dev.close();
  ok(none === 0, 'no missing glyph drawn');
  ok(Math.abs((w1 - w0) - typed) < typed * 0.04, `as wide in the file as while typing (${(w1 - w0).toFixed(1)} / ${typed.toFixed(1)} pt)`);
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; } finally { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);