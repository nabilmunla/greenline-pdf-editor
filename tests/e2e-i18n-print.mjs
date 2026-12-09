// Printing per script (PLAN-I18N B11): a made-up PDF with one page per script gets its text drawn
// in the app as FreeText markups (one per page), then is printed with "Save as PDF" and the printed
// file is read back with mupdf: each printed page must carry the drawn letters (spaces ignored) and no
// U+FFFD, and the hidden-window print of that file must give the same pages. Made-up texts only.
// xvfb-run -a -s "-screen 0 2000x1200x24" node tests/e2e-i18n-print.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as mupdf from 'mupdf';

const TMP = resolve('tests/tmp-i18n-print');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;

// made-up texts, copied from tests/i18n-texts.ts (TEXTS)
const TEXTS = {
  ar: { plain: 'عقد توريد المواد', mixed: 'عقد رقم 2024/15 PDF للمشروع' },
  ml: { plain: 'പദ്ധതി രേഖ' },
  ru: { plain: 'Ведомость объёмов работ' },
};

// one page per script
const PAGES = [
  { name: 'Arabic', text: TEXTS.ar.plain },
  { name: 'Arabic mixed', text: TEXTS.ar.mixed },
  { name: 'Russian', text: TEXTS.ru.plain },
  { name: 'Malayalam', text: TEXTS.ml.plain },
];

// the blank PDF the app opens: one empty A4 page per line
const F = join(TMP, 'blank-per-script.pdf');
const blank = new mupdf.PDFDocument();
for (let i = 0; i < PAGES.length; i++) blank.insertPage(-1, blank.addPage([0, 0, 595, 842], 0, {}, ''));
writeFileSync(F, blank.saveToBuffer('compress').asUint8Array());

rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-i18n-print'), { recursive: true, force: true });
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-print', F] });
const win = await app.firstWindow();
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { fails++; void win.screenshot({ path: join(TMP, `fail-${fails}.png`) }).catch(() => {}); } return c; };
win.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await win.setViewportSize({ width: 1500, height: 1000 }).catch(() => {});
await win.waitForFunction((n) => window.__gcc?.active()?.pages.length >= n, PAGES.length, { timeout: 60000 });
await sleep(1000);

// draw each script's text on its own page
for (let i = 0; i < PAGES.length; i++) {
  const made = await win.evaluate(([p, t]) => window.__gcc.active().create(p, { type: 'FreeText', rect: [80, 120, 520, 170], contents: t, fontSize: 16 }).then(() => true, (e) => String(e)), [i, PAGES[i].text]);
  ok(made === true, `drawn on page ${i + 1} (${PAGES[i].name}): ${made === true ? PAGES[i].text : made}`);
  await sleep(500);
}

// print: the same panel and "Save as PDF" as tests/e2e-print.mjs (markups are printed, no flatten)
await win.keyboard.press('Control+p');
await win.waitForSelector('.printdlg', { timeout: 5000 }).catch(() => {});
ok(await win.locator('.printdlg').count() === 1, 'Ctrl+P opens the print panel');
await sleep(1500);
await win.locator('.printdlg .seg button', { hasText: 'As they are' }).click();
await sleep(500);
const out = join(TMP, 'printed.pdf');
await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, out);
await win.locator('.printdlg button', { hasText: 'Save as PDF' }).click();
for (let i = 0; i < 150 && !existsSync(out); i++) await sleep(100);
await sleep(500);
ok(existsSync(out), 'Save as PDF wrote the file');

// (the printed page has the drawn page's text: every word of it, each whole, and every letter once. A line
// mixing directions is read from a printed file's text layer in that reader's own run order - the order of
// the runs is the reader's, not something printing changed)
const letters = (s) => [...s.replace(/\s+/g, '')].sort().join('');
const same = (a, b) => b.split(/\s+/).every((w) => a.replace(/\s+/g, '').includes(w)) && letters(a).includes(letters(b)) || a.replace(/\s+/g, '').includes(b.replace(/\s+/g, ''));
if (existsSync(out)) {
  const d = mupdf.Document.openDocument(readFileSync(out), 'application/pdf');
  ok(d.countPages() === PAGES.length, `printed file has ${PAGES.length} pages (${d.countPages()})`);
  for (let i = 0; i < Math.min(PAGES.length, d.countPages()); i++) {
    const txt = d.loadPage(i).toStructuredText('').asText();
    ok(!txt.includes('�'), `${PAGES[i].name}: printed page has no U+FFFD`);
    ok(same(txt, PAGES[i].text), `${PAGES[i].name}: printed page reads back the drawn text "${PAGES[i].text}"`);
  }

  // the printed file again, in a hidden window (as the Print button does)
  const pdf = await app.evaluate(async ({ BrowserWindow }, f) => {
    const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { plugins: true, sandbox: true } });
    await w.loadURL('file://' + f);
    await new Promise((r) => setTimeout(r, 1500));
    const b = await w.webContents.printToPDF({ landscape: true, pageSize: 'A3', margins: { marginType: 'none' } });
    w.destroy();
    return Array.from(b);
  }, out).catch((e) => { console.log('printToPDF', e.message); return null; });
  if (pdf) {
    const d2 = mupdf.Document.openDocument(new Uint8Array(pdf), 'application/pdf');
    ok(d2.countPages() === PAGES.length, `hidden window prints the PDF (${d2.countPages()} pages)`);
    for (let i = 0; i < Math.min(PAGES.length, d2.countPages()); i++) {
      const txt = d2.loadPage(i).toStructuredText('').asText();
      ok(!txt.includes('�') && same(txt, PAGES[i].text), `${PAGES[i].name}: hidden-window print reads back the drawn text`);
    }
  } else ok(false, 'hidden window print');
} else {
  ok(false, 'printed file read back (no file)');
}

await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
