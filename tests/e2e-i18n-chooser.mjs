// The language chooser (PLAN-I18N 2.6, A17): shown while settings.uiLang does not exist - a card on
// the start screen, a bar when a file is open (the file opens as always, usable); chosen or dismissed
// -> never again; Settings changes it; a combine start never shows it; with a file open it offers a
// restart and the file comes back. Test profiles only show it with --lang-ask; PDFED_NO_RELAUNCH: the
// app quits for its restart and the test starts it again.   xvfb-run -a node tests/e2e-i18n-chooser.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import * as mupdf from 'mupdf';

const TMP = resolve('tests/tmp-i18n-chooser');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const FILE = join(TMP, 'Sample sheet.pdf');
{
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 760 Td (Sample sheet) Tj ET'));
  writeFileSync(FILE, d.saveToBuffer('compress').asUint8Array());
}
const profDir = (p) => join(process.env.HOME, '.config', 'PDF Editor', 'profile-' + p);
const settingsOf = (p) => { try { return JSON.parse(readFileSync(join(profDir(p), 'settings.json'), 'utf8')); } catch { return {}; } };
const fresh = (p) => rmSync(profDir(p), { recursive: true, force: true });

async function launch(profile, extra = [], env = {}) {
  const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=' + profile, ...extra], env: { ...process.env, PDFED_NO_RELAUNCH: '1', ...env } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc).catch(() => false)); i++) await sleep(200);
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
  await sleep(800);
  return { app, win };
}
const quit = (app) => app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
const chooser = (win, kind) => win.locator(`[data-lang-chooser="${kind}"]`).count();
/** clicks, then waits for the app to quit for its restart */
async function restartBy(app, click) {
  const closed = app.waitForEvent('close', { timeout: 30000 }).then(() => true).catch(() => false);
  await click();
  return closed;
}

// 1. a fresh install, no file: the card; "Keep English" -> written, and never again
fresh('ch1');
{
  const { app, win } = await launch('ch1', ['--lang-ask']);
  ok(await chooser(win, 'card') === 1, 'fresh profile: the card on the start screen');
  ok(await win.locator('[data-lang-chooser="card"] [data-lang]').count() === 4, 'the four languages, each in its own letters');
  ok(await win.locator('[data-lang-chooser="card"] .lang-ask').count() === 1, 'and the line to ask for another language');
  await win.locator('[data-lang-keep]').click();
  await sleep(500);
  ok(await chooser(win, 'card') === 0, 'Keep English: the card goes');
  ok(settingsOf('ch1').uiLang === 'en', 'Keep English: uiLang written');
  await quit(app);
}
{
  const { app, win } = await launch('ch1', ['--lang-ask']);
  ok(await chooser(win, 'card') === 0 && await chooser(win, 'bar') === 0, 'chosen -> never shown again');
  await quit(app);
}

// 2. a fresh install started with a file (double-click): it opens as always, usable, with the bar over
// it; choosing Russian offers a restart; the file comes back in Russian
fresh('ch2');
{
  const { app, win } = await launch('ch2', ['--lang-ask', FILE]);
  await win.waitForFunction(() => window.__gcc.active()?.pages.length > 0, null, { timeout: 30000 }).catch(() => {});
  ok(await win.evaluate(() => window.__gcc.active()?.pages.length) === 1, 'the file on the command line opens');
  ok(await chooser(win, 'bar') === 1 && await chooser(win, 'card') === 0, 'with the bar, not the card');
  await win.evaluate(() => window.__gcc.viewer().setZoom(1.5));
  ok(await win.evaluate(() => Math.abs(window.__gcc.viewer().zoom() - 1.5) < 0.01), 'the file is usable (zoom) with the bar there');
  await win.locator('[data-lang-chooser="bar"] [data-lang="ru"]').click();
  await sleep(500);
  ok(await chooser(win, 'restart') === 1, 'another language with a file open: restart offered');
  ok(settingsOf('ch2').uiLang === 'ru', 'the choice is written at once');
  const closed = await restartBy(app, () => win.locator('[data-lang-chooser="restart"] .btn.primary').click());
  ok(closed, 'Restart to apply: the app closes for its restart');
  const s = settingsOf('ch2');
  ok(Array.isArray(s.reopenAfterRestart) && s.reopenAfterRestart.some((p) => /Sample sheet\.pdf$/.test(p)), 'the open file is listed to come back');
}
{
  const { app, win } = await launch('ch2', ['--lang-ask']);
  ok(await win.evaluate(() => [document.documentElement.lang, window.gcc.lang].join()) === 'ru,ru', 'after the restart: Russian');
  await win.waitForFunction(() => window.__gcc.docs().length > 0, null, { timeout: 30000 }).catch(() => {});
  ok(await win.evaluate(() => window.__gcc.docs().map((d) => d.name).join()) === 'Sample sheet.pdf', 'the file came back');
  ok(await chooser(win, 'bar') === 0, 'and the chooser does not show again');
  await quit(app);
}

// 3. settings from 0.14.3 (no uiLang, other settings kept): shown once; "Later" keeps English for now
fresh('ch3');
mkdirSync(profDir('ch3'), { recursive: true });
writeFileSync(join(profDir('ch3'), 'settings.json'), JSON.stringify({ author: 'Site Engineer', theme: 'light', recent: [] }));
{
  const { app, win } = await launch('ch3', ['--lang-ask']);
  ok(await chooser(win, 'card') === 1, 'settings of 0.14.3: the chooser shows');
  ok(settingsOf('ch3').author === 'Site Engineer', 'the old settings are kept');
  await win.locator('[data-lang-keep]').click();
  await sleep(400);
  await quit(app);
}
{
  const { app, win } = await launch('ch3', ['--lang-ask']);
  ok(await chooser(win, 'card') === 0, 'settings of 0.14.3: shown once');
  // 4. Settings › Language changes it (no file open: the restart is at once)
  await win.evaluate(() => window.__gcc.dialog({ k: 'settings' }));
  await sleep(500);
  ok(await win.locator('.modal .lang-row [data-lang]').count() === 4, 'Settings has the Language row');
  ok(await win.locator('.modal .lang-row .lang-ask').count() === 1, 'with the line to ask for another language');
  const closed = await restartBy(app, () => win.locator('.modal .lang-row [data-lang="ar"]').click());
  ok(closed, 'Settings › Arabic with no file open: the app restarts at once');
  ok(settingsOf('ch3').uiLang === 'ar', 'Arabic written');
}
{
  const { app, win } = await launch('ch3', []);
  ok(await win.evaluate(() => [document.documentElement.lang, document.documentElement.dir].join()) === 'ar,rtl', 'after the restart: Arabic, right to left');
  await quit(app);
}

// 5. a combine start never shows it
fresh('ch5');
{
  const { app, win } = await launch('ch5', ['--lang-ask', '--combine', FILE]);
  await sleep(1500);
  ok(await chooser(win, 'card') === 0 && await chooser(win, 'bar') === 0, 'a combine start: no chooser');
  await quit(app);
}

// 6. a test profile without --lang-ask: never (the other suites' launches stay as they were)
fresh('ch6');
{
  const { app, win } = await launch('ch6', []);
  ok(await chooser(win, 'card') === 0, 'a test profile without --lang-ask: no chooser');
  await quit(app);
}

// ---- A26 (PLAN-I18N 9): small hardening
// (a) two windows, files open in the other one: choosing on a start screen offers the restart, not at once
fresh('ch7');
{
  const { app, win } = await launch('ch7', ['--lang-ask', FILE]);
  await win.waitForFunction(() => window.__gcc.active()?.pages.length > 0, null, { timeout: 30000 }).catch(() => {});
  await sleep(500);
  // (a second window on its start screen, made as the app makes its windows)
  const before = app.windows().length;
  await app.evaluate(({ BrowserWindow }, dir) => { const w = new BrowserWindow({ width: 1200, height: 800, webPreferences: { preload: dir + '/electron/preload.cjs', contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: ['--gcc-lang=en'] } }); void w.loadURL('app://gcc/index.html'); }, resolve('.'));
  let w2 = null;
  for (let i = 0; i < 40 && !w2; i++) { await sleep(250); const ws = app.windows(); if (ws.length > before) w2 = ws[ws.length - 1]; }
  if (!w2) ok(false, '(a) a second window could be opened');
  else {
    for (let i = 0; i < 60 && !(await w2.evaluate(() => !!window.__gcc).catch(() => false)); i++) await sleep(200);
    await sleep(1000);
    ok(await w2.locator('[data-lang-chooser="card"]').count() === 1, '(a) the second window on its start screen shows the card');
    await w2.locator('[data-lang-chooser="card"] [data-lang="ru"]').click();
    await sleep(1000);
    ok(await w2.locator('[data-lang-chooser="restart"]').count() === 1, '(a) files open in the other window: Restart to apply / Later, not a restart at once');
    // (d) a choice made: the bar goes in the other window too
    ok(await win.locator('[data-lang-chooser="bar"]').count() === 0, '(d) after a choice the bar is gone in every window');
  }
  await quit(app);
}
// (b) the settings file cannot be written: said, and the Settings row goes back to the language in use
fresh('ch8');
mkdirSync(profDir('ch8'), { recursive: true });
writeFileSync(join(profDir('ch8'), 'settings.json'), JSON.stringify({ uiLang: 'en' }));
{
  const { app, win } = await launch('ch8', []);
  await win.evaluate(() => window.__gcc.dialog({ k: 'settings' }));
  await sleep(500);
  chmodSync(join(profDir('ch8'), 'settings.json'), 0o444);
  chmodSync(profDir('ch8'), 0o555);
  await win.locator('.modal .lang-row [data-lang="ar"]').click();
  await sleep(2000);
  chmodSync(profDir('ch8'), 0o755);
  chmodSync(join(profDir('ch8'), 'settings.json'), 0o644);
  ok(await win.locator('.modal .lang-row .lang-err').count() === 1, '(b) settings not saved: a message in the Language row');
  ok(await win.locator('.modal .lang-row [data-lang="en"].on').count() === 1, '(b) and the row shows the language in use again');
  await quit(app);
}
// (c) a catalog missing or damaged: the window runs English, left to right, with one log line
fresh('ch9');
{
  const bad = join(TMP, 'i18n-bad');
  mkdirSync(join(bad, 'i18n'), { recursive: true });
  writeFileSync(join(bad, 'i18n', 'ar.json'), '{ "Save": "x", broken');
  const { app, win } = await launch('ch9', ['--lang=ar'], { PDFED_I18N_DIR: bad });
  ok(await win.evaluate(() => [document.documentElement.lang, document.documentElement.dir].join()) === 'en,ltr', '(c) a damaged catalog: English, left to right');
  await quit(app);
  const log = existsSync(join(profDir('ch9'), 'logs', 'app.log')) ? readFileSync(join(profDir('ch9'), 'logs', 'app.log'), 'utf8') : '';
  ok((log.match(/i18n/g) || []).length === 1, '(c) one log line about it: ' + (log.match(/.*i18n.*/g) || []).join(' | ').slice(0, 160));
}
// (e) right to left the tab strip scrolls the same way with the wheel; the catalog is read once, quickly
fresh('ch10');
{
  const many = [];
  for (let i = 0; i < 30; i++) { const f = join(TMP, `Sheet ${String(i + 1).padStart(2, '0')} with a long name.pdf`); writeFileSync(f, readFileSync(FILE)); many.push(f); }
  const { app, win } = await launch('ch10', ['--lang=ar']);
  const ms = await win.evaluate(() => window.gcc.i18nMs);
  ok(typeof ms === 'number' && ms < 50, `the catalog is read once, in ${ms} ms (under 50)`);
  await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0].webContents.send('app:open', f), many);
  await win.waitForFunction(() => window.__gcc.docs().length >= 30, null, { timeout: 60000 }).catch(() => {});
  await sleep(800);
  const box = await win.locator('.dtabs-scroll').boundingBox();
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const geo = await win.evaluate(() => { const s = document.querySelector('.dtabs-scroll'); return [s.scrollWidth, s.clientWidth, getComputedStyle(s).direction]; });
  console.log('   tab strip', JSON.stringify(geo));
  // (from the strip's start: right to left that is the right-hand end)
  await win.evaluate(() => { document.querySelector('.dtabs-scroll').scrollLeft = 0; });
  await sleep(200);
  const s0 = await win.evaluate(() => document.querySelector('.dtabs-scroll').scrollLeft);
  await win.mouse.wheel(0, 300);
  await sleep(400);
  const s1 = await win.evaluate(() => document.querySelector('.dtabs-scroll').scrollLeft);
  ok(Math.abs(s1) > Math.abs(s0) + 50, `(e) the wheel moves the tab strip right to left too (${s0} -> ${s1})`);
  await quit(app);
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
void existsSync;
