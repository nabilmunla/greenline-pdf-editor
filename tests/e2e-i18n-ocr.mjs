// Scans in Russian and Malayalam read by the app (PLAN-I18N B9): made-up pages drawn at 300 dpi with the
// bundled fonts, read through "Make searchable", the words compared one by one; a page mixed with English;
// the tick boxes for the languages and what they remember; an English scan is read as before.
// xvfb-run -a node tests/e2e-i18n-ocr.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as mupdf from 'mupdf';

/** words that must be exact, of those on the page (measured, then only raised) */
// (2 Dec 2026: Russian 100 %, with English 100 %; Malayalam 94.6 %, with English 92.6 %)
// (9 Dec 2026, PLAN-I18N section 15, question 11: Russian 95 % for 0.15.0 - D1 moved the made-up page's letters,
// 96.8 % since; in 0.15.1 the suite reads a fixed picture and the bar goes back up)
const WANT = { rus: 0.95, mal: 0.91, rusMixed: 0.97, malMixed: 0.88 };
const RU = ['Перед началом работ подрядчик проверяет', 'размеры проёмов и отметки на месте.', 'Бетонная смесь укладывается слоями', 'толщиной не более тридцати сантиметров.', 'Арматура должна быть чистой, без масла', 'и отслаивающейся ржавчины. Защитный слой', 'бетона указан на чертежах каждого этажа.', 'Гидроизоляция подвала выполняется в два', 'слоя, швы проклеиваются и проверяются', 'водой в течение суток. Все изменения', 'согласуются с инженером письменно,', 'а копия письма хранится на площадке.'];
const ML = ['പണി തുടങ്ങുന്നതിന് മുമ്പ് കരാറുകാരൻ', 'എല്ലാ അളവുകളും സ്ഥലത്ത് പരിശോധിക്കണം.', 'കോൺക്രീറ്റ് പാളികളായി ഒഴിക്കണം,', 'ഓരോ പാളിയും നന്നായി ഉറപ്പിക്കണം.', 'കമ്പികൾ വൃത്തിയുള്ളതായിരിക്കണം,', 'എണ്ണയും തുരുമ്പും പാടില്ല.', 'ഭിത്തിയുടെ കനം വരയിൽ കാണിച്ചിട്ടുണ്ട്.', 'മേൽക്കൂരയിൽ വെള്ളം കെട്ടിനിൽക്കരുത്.', 'എല്ലാ മാറ്റങ്ങളും എഞ്ചിനീയറുടെ', 'രേഖാമൂലമുള്ള അനുമതിയോടെ മാത്രം.', 'കത്തിന്റെ പകർപ്പ് സ്ഥലത്ത് സൂക്ഷിക്കുക.'];
const EN = ['The contractor shall check all levels', 'before the concrete is poured on site.', 'Keep a copy of every letter in the office.'];
const PAGES = { rus: RU, mal: ML, rusMixed: [...EN, ...RU.slice(0, 8)], malMixed: [...EN, ...ML.slice(0, 8)], eng: [...EN, 'Doors and windows follow the schedule.', 'Paint the walls in two coats.'] };

const TMP = resolve('tests/tmp-i18n-ocr');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const files = Object.keys(PAGES).map((k) => ({ k, file: join(TMP, k + '-typed.pdf'), lines: PAGES[k] }));
execFileSync('npx', ['tsx', 'tests/i18n-make-typed.ts', JSON.stringify(files)], { stdio: 'inherit' });
// each page as a scan: a grey picture at 300 dpi
for (const f of files) {
  const px = mupdf.Document.openDocument(readFileSync(f.file), 'application/pdf').loadPage(0).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceGray, false);
  const d = new mupdf.PDFDocument();
  const im = d.addImage(new mupdf.Image(px));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { XObject: { I: im } }, 'q 595 0 0 842 0 0 cm /I Do Q'));
  writeFileSync((f.scan = join(TMP, f.k + '.pdf')), d.saveToBuffer('compress').asUint8Array());
}
const PROFILE = join(process.env.HOME, '.config', 'PDF Editor', 'profile-i18n-ocr');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const words = (s) => s.split(/\s+/).map((w) => w.normalize('NFC').replace(/^[.,:;"'«»]+|[.,:;"'«»]+$/g, '')).filter(Boolean);
/** the words of the page read back exactly, in order (longest common run of words) */
function exact(want, got) {
  const a = words(want), b = words(got);
  const t = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
  return t[a.length][b.length] / a.length;
}
let app, win;
const E = (fn, a) => win.evaluate(fn, a);
async function start(file, lang, settings) {
  if (settings !== undefined) { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); mkdirSync(PROFILE, { recursive: true }); writeFileSync(join(PROFILE, 'settings.json'), JSON.stringify({ uiLang: lang, ...settings })); }
  app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-ocr', '--lang=' + lang, file] });
  win = await app.firstWindow();
  win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
  await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
  await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
  await sleep(600);
}
const stop = async () => { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); await sleep(1200); };
const openOcr = async () => { await E(() => window.__gcc.actions?.ocr?.()); if (!(await win.locator('.modal [data-ocr-langs]').count())) { await win.locator('.rtab').nth(7).click(); await win.locator('.ribbon .rb').first().click(); } await win.waitForSelector('.modal [data-ocr-langs]', { timeout: 8000 }); };
const ticked = (where = '.modal') => E((w) => [...document.querySelectorAll(w + ' [data-ocr-langs] input')].filter((i) => i.checked).map((i) => i.value).join('+'), where);
/** read the page in front with the languages ticked; its text, through the app's own search text */
async function read() {
  await win.locator('.modal .btn.primary').click();
  await win.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 300000, polling: 200 });
  await sleep(1200);
  return E(async () => (await window.__gcc.active().chars(0)).text);
}

try {
  for (const l of ['eng', 'ara', 'mal', 'rus']) ok(existsSync(`dist/ocr/lang/${l}.traineddata.gz`), `the built app has the data: ${l}`);
  for (const [k, ui, pre] of [['rus', 'ru', 'eng+ara+rus'], ['mal', 'ml', 'eng+ara+mal']]) {
    await start(files.find((f) => f.k === k).scan, ui, {});
    await openOcr();
    ok(await ticked() === pre, `interface ${ui}: ticked to begin with: ${await ticked()}`);
    const got = await read();
    writeFileSync(join(TMP, k + '.txt'), got);
    const share = exact(PAGES[k].join(' '), got);
    ok(share >= WANT[k], `${k}: ${(share * 100).toFixed(1)} % of the words exact (want ${WANT[k] * 100} %)`);
    // and Find finds a word of it
    const w = k === 'rus' ? 'арматура' : 'കോൺക്രീറ്റ്';
    const hits = await E(async (q) => (await window.__gcc.engines.renderers[0].call('find', [window.__gcc.active().id, q, 0, 1, false, false])).length, w);
    ok(hits === 1, `Find finds "${w}" in the read page (${hits})`);
    await stop();
    await start(files.find((f) => f.k === k + 'Mixed').scan, ui, {});
    await openOcr();
    const mix = await read();
    writeFileSync(join(TMP, k + 'Mixed.txt'), mix);
    const own = exact(PAGES[k + 'Mixed'].slice(EN.length).join(' '), mix), en = exact(EN.join(' '), mix);
    ok(own >= WANT[k + 'Mixed'] && en >= 0.9, `${k} with English: ${(own * 100).toFixed(1)} % of its words, ${(en * 100).toFixed(1)} % of the English ones`);
    await stop();
  }
  // an old setting still loads; the choice is remembered; at least one language stays ticked
  await start(files.find((f) => f.k === 'eng').scan, 'en', { ocrLang: 'eng' });
  await openOcr();
  ok(await ticked() === 'eng', 'a setting of an earlier version (English only) still loads: ' + await ticked());
  await win.locator('.modal [data-ocr-langs] input[value="eng"]').click();
  ok(await ticked() === 'eng', 'the last language cannot be unticked');
  const engOnly = await read();
  ok(exact(PAGES.eng.join(' '), engOnly) >= 0.95, `an English scan, English only: ${(exact(PAGES.eng.join(' '), engOnly) * 100).toFixed(1)} %`);
  await openOcr();
  await win.locator('.modal [data-ocr-langs] input[value="rus"]').click();
  ok(await ticked() === 'eng+rus', 'two ticked: ' + await ticked());
  await win.keyboard.press('Escape');
  await sleep(600);
  await stop();
  await sleep(500);
  await start(files.find((f) => f.k === 'eng').scan, 'en');
  await openOcr();
  ok(await ticked() === 'eng+rus', 'remembered: ' + await ticked());
  await stop();
  await start(files.find((f) => f.k === 'eng').scan, 'en', { ocrLang: 'eng+deu' });
  await openOcr();
  ok(await ticked() === 'eng+ara', 'a setting it does not know: the default, English + Arabic: ' + await ticked());
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; await win?.screenshot({ path: join(TMP, 'fail.png') }).catch(() => {}); }
await stop();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);