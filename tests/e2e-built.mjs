// A built copy as its users get it (PLAN-I18N section 10, finding 12): the files of the new languages are in
// it, it draws, Malayalam typed in the built-in font is drawn and saved with the app's own font (on Windows a
// miss would be hidden by a Windows font - so the saved file is looked at, not the screen), a Malayalam scan is
// read, the language card shows once, and it asks the internet for nothing but its update check and what it
// asks about first. Nothing is installed: the copy is unpacked from the setup (scripts/unpack-setup.py) or the
// AppImage, and runs with its own profile; everything Chromium sends goes to a proxy that lets nothing out.
//   node tests/e2e-built.mjs <folder of the unpacked copy>
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const WIN = process.platform === 'win32';
const DIR = resolve(process.argv[2] || '');
const EXE = WIN ? join(DIR, 'PDF Editor.exe') : join(DIR, readdirSync(DIR).find((f) => /^(greenline-)?pdf-editor$/.test(f)) || 'pdf-editor');
const APP = join(DIR, 'resources', 'app');
const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'));
const PUBLIC = !!pkg.brand;
const TMP = resolve('tests/tmp-built');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
console.log(`${pkg.displayName || pkg.productName} ${pkg.version}, the ${PUBLIC ? 'public' : 'company'} copy`);

// ---------------------------------------------------------------- what is in it
const assets = readdirSync(join(APP, 'dist', 'assets'));
for (const f of ['NotoSansArabic-Regular', 'NotoSansArabic-Bold', 'NotoSansMalayalam-Regular', 'NotoSansMalayalam-Bold']) ok(assets.some((a) => new RegExp(`^${f}-[\\w-]{8}\\.ttf$`).test(a)), 'in the copy: ' + f);
for (const l of ['eng', 'ara', 'mal', 'rus']) ok(existsSync(join(APP, 'dist', 'ocr', 'lang', l + '.traineddata.gz')), 'in the copy: scan-reading data ' + l);
for (const l of ['ar', 'ml', 'ru']) ok(Object.keys(JSON.parse(readFileSync(join(APP, 'dist', 'i18n', l + '.json'), 'utf8'))).length > 2000, 'in the copy: the texts in ' + l);
const notices = readFileSync(join(APP, 'dist', 'THIRD-PARTY-NOTICES.txt'), 'utf8');
ok(/Noto Sans Malayalam/.test(notices) && /Malayalam, Russian/.test(notices), 'in the copy: the notices name the fonts and the scan data');

// ---------------------------------------------------------------- a blank page, and a scan in Malayalam
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, 595, 842], 0, {}, '0.2 g 100 700 200 40 re f'));
const FILE = join(TMP, 'page.pdf');
writeFileSync(FILE, d0.saveToBuffer('').asUint8Array());
const LINES = ['കോൺക്രീറ്റ് പാളികളായി ഒഴിക്കണം,', 'ഓരോ പാളിയും നന്നായി ഉറപ്പിക്കണം.', 'എല്ലാ അളവുകളും സ്ഥലത്ത് പരിശോധിക്കണം.', 'എണ്ണയും തുരുമ്പും പാടില്ല.'];
execFileSync(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'), 'tests/i18n-make-typed.ts', JSON.stringify([{ file: join(TMP, 'typed.pdf'), lines: LINES }])], { stdio: 'ignore' });
const px = mupdf.Document.openDocument(readFileSync(join(TMP, 'typed.pdf')), 'application/pdf').loadPage(0).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceGray, false);
const ds = new mupdf.PDFDocument();
ds.insertPage(-1, ds.addPage([0, 0, 595, 842], 0, { XObject: { I: ds.addImage(new mupdf.Image(px)) } }, 'q 595 0 0 842 0 0 cm /I Do Q'));
const SCAN = join(TMP, 'scan.pdf');
writeFileSync(SCAN, ds.saveToBuffer('compress').asUint8Array());

// ---------------------------------------------------------------- nothing gets out
const seen = [];
const proxy = createServer((q, r) => { seen.push(q.method + ' ' + q.url); r.statusCode = 502; r.end(); });
proxy.on('connect', (q, s) => { seen.push('CONNECT ' + q.url); s.destroy(); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const launch = (profile, args = []) => electron.launch({ executablePath: EXE, args: ['--no-sandbox', '--profile=' + profile, '--proxy-server=127.0.0.1:' + proxy.address().port, '--proxy-bypass-list=<-loopback>', ...args], timeout: 60000 });
/** the user counter's first question (the public copy): a test copy must not be counted */
const noCount = async (win) => { const q = win.locator('.modal', { hasText: 'Keep it on' }).first(); if (await q.waitFor({ timeout: 6000 }).then(() => true, () => false)) { await q.locator('button', { hasText: 'Turn it off' }).click(); await sleep(500); return true; } return false; };

let app;
try {
  freshProfile('built', { uiLang: 'en' });
  app = await launch('built', [FILE]);
  let win = await app.firstWindow();
  win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
  await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
  ok(await app.evaluate(({ app: a }) => a.getVersion()) === pkg.version, 'it starts, version ' + pkg.version);
  const asked = await noCount(win);
  ok(asked === PUBLIC, PUBLIC ? 'it asks about the user counter first (turned off here)' : 'the company copy counts nobody');
  await app.evaluate(({ BrowserWindow }) => { const b = BrowserWindow.getAllWindows()[0]; b.unmaximize(); b.setContentSize(1500, 950); });
  await sleep(600);
  await win.evaluate(() => { window.__gcc.viewer().fit('page'); window.__gcc.ribbonTab('comment'); });
  await sleep(700);
  const ink = await win.evaluate(() => { let n = 0; for (const c of document.querySelectorAll('.pg[data-page="0"] canvas')) { if (c.width * c.height < 4) continue; const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < p.length; i += 16) if (p[i + 3] > 200 && p[i] < 120) n++; } return n; });
  ok(ink > 300, 'the page is drawn');
  // Malayalam typed with the built-in font chosen (Helvetica): the letters come from the copy's own font
  await win.locator('.ribbon .rb', { hasText: 'Text box' }).first().click();
  const b = await win.locator('.pg[data-page="0"]').boundingBox();
  await win.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.4); await win.mouse.down(); await win.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.5, { steps: 8 }); await win.mouse.up();
  await win.waitForSelector('.ed.rich', { timeout: 8000 });
  await win.keyboard.insertText('പദ്ധതി രേഖ');
  await sleep(400);
  await win.locator('.edbar .barpick[title="Font"]').click();
  await sleep(500);
  const list = await win.evaluate(() => [...document.querySelectorAll('.edpop button')].map((x) => x.textContent));
  ok(list.includes('Noto Sans Malayalam') && list.includes('Noto Sans Arabic'), 'the font list has the copy\'s own fonts');
  await win.keyboard.press('Escape');
  await win.locator('.edbar .done').click();
  await sleep(1000);
  const OUT = join(TMP, 'out.pdf');
  await win.evaluate((p) => window.__gcc.active().save(p), OUT);
  await sleep(600);
  const s = new mupdf.PDFDocument(readFileSync(OUT)), names = new Set();
  for (const a of s.loadPage(0).getAnnotations()) if (a.getType() === 'FreeText') a.getObject().get('AP', 'N', 'Resources', 'Font').forEach((v) => names.add(v.get('BaseFont').asName()));
  ok([...names].some((n) => /\+NotoSansMalayalam-Regular$/.test(n)) && ![...names].some((n) => /nirmala|kartika/i.test(n)), 'the saved file has the copy\'s own Malayalam font: ' + [...names].join(', '));
  let none = 0, drawn = 0;
  const dev = new mupdf.Device({ fillText(t) { t.walk({ showGlyph(_f, _m, g) { drawn++; if (!g) none++; } }); } });
  s.loadPage(0).run(dev, mupdf.Matrix.identity); dev.close();
  ok(drawn > 5 && none === 0, 'and no letter is missing');
  // a Malayalam scan
  await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0].webContents.send('app:open', [f]), SCAN);
  await win.waitForFunction(() => /scan/.test(window.__gcc.active()?.name || ''), null, { timeout: 20000 });
  await sleep(800);
  await win.evaluate(() => window.__gcc.ribbonTab('ocr'));
  await win.locator('.ribbon [data-ocr-langs] input[value="mal"]').setChecked(true);
  await win.locator('.ribbon .rb').first().click();
  await win.locator('.modal .btn.primary').click();
  await win.waitForFunction(() => !document.querySelector('.modal'), null, { timeout: 120000, polling: 200 });
  await sleep(1000);
  const hits = await win.evaluate(async () => (await window.__gcc.engines.renderers[0].call('find', [window.__gcc.active().id, 'കോൺക്രീറ്റ്', 0, 1, false, false])).length);
  ok(hits === 1, 'a Malayalam scan is read, and Find finds a word of it');
  await sleep(6000);
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  await sleep(1500);
  // the language card, once, on a copy that has never been asked
  freshProfile('built-ask');
  app = await launch('built-ask', ['--lang-ask']);
  win = await app.firstWindow();
  await noCount(win);
  ok(await win.locator('[data-lang-chooser="card"] [data-lang]').count() === 4, 'first start: the language card with its four languages');
  await win.locator('[data-lang-chooser] [data-lang-keep]').click();
  await sleep(800);
  ok(await win.locator('[data-lang-chooser]').count() === 0, 'answered: it goes');
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  await sleep(1500);
  // Arabic: the window right to left, the page not
  freshProfile('built-ar', { uiLang: 'ar' });
  app = await launch('built-ar', [FILE]);
  win = await app.firstWindow();
  await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 1, null, { timeout: 60000 });
  ok(await win.evaluate(() => document.documentElement.dir === 'rtl' && getComputedStyle(document.querySelector('.viewer')).direction === 'ltr'), 'Arabic: the window runs right to left, the page does not');
  await sleep(1500);
  await win.screenshot({ path: join(TMP, 'ar.png') });
  const web = [...new Set(seen.map((u) => u.replace(/^CONNECT |^\w+ https?:\/\//, '').split(/[:/]/)[0]))];
  const allowed = (h) => (PUBLIC && h === 'github.com') || (!WIN && h === 'redirector.gvt1.com');
  ok(web.every(allowed), `asked for on the internet: ${web.filter(allowed).join(', ') || 'nothing'}` + (web.every(allowed) ? '' : ` and ${web.filter((h) => !allowed(h)).length} more`));
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; try { await (await app.firstWindow()).screenshot({ path: join(TMP, 'fail.png') }); } catch { /* gone */ } }
await app?.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
proxy.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);