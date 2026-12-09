// 14.3: Rotate pages - choose the pages (as in Print) and the way; one Ctrl+Z puts them all back.
// xvfb-run -a node tests/e2e-rotate-dlg.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import * as mupdf from 'mupdf';

const TMP = resolve('tests/tmp-rotate-dlg');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const d = new mupdf.PDFDocument();
for (let p = 0; p < 6; p++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
const FILE = join(TMP, 'six.pdf');
writeFileSync(FILE, d.saveToBuffer('').asUint8Array());
rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-rotdlg'), { recursive: true, force: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; return c; };
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=rotdlg', FILE] });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
await win.waitForFunction(() => window.__gcc?.active()?.pages.length === 6, null, { timeout: 60000 });
await sleep(1200);
const off = win.locator('.modal button', { hasText: 'Turn it off' });
if (await off.count()) { await off.first().click(); await sleep(300); }
const rots = () => win.evaluate(() => window.__gcc.active().pages.map((p) => p.rot ?? p.rotate ?? 0));
const open = async () => { await win.locator('.rtab', { hasText: /^Organize$/ }).click(); await win.locator('button', { hasText: 'Rotate…' }).first().click(); await win.locator('.modal .rotate-dlg').waitFor(); };
const dlg = win.locator('.modal');
ok(JSON.stringify(await rots()) === '[0,0,0,0,0,0]', 'six upright pages: ' + JSON.stringify(await rots()));
await open();
await dlg.locator('.seg button', { hasText: /^All 6$/ }).click();
await dlg.locator('select').selectOption('even');
await dlg.locator('.seg button', { hasText: '90° right' }).click();
ok(/Rotate 3 pages/.test(await dlg.locator('.btn.primary').innerText()), 'Even of all: the button says 3 pages');
await dlg.locator('.btn.primary').click();
await sleep(1500);
ok(JSON.stringify(await rots()) === '[0,90,0,90,0,90]', 'pages 2, 4, 6 turned right: ' + JSON.stringify(await rots()));
await win.keyboard.press('Control+z');
await sleep(1500);
ok(JSON.stringify(await rots()) === '[0,0,0,0,0,0]', 'one Ctrl+Z puts all three back: ' + JSON.stringify(await rots()));
await open();
await dlg.locator('.seg button', { hasText: 'Pages…' }).click();
await dlg.locator('input.input').fill('1-2');
await dlg.locator('.seg button', { hasText: '180°' }).click();
await dlg.locator('.btn.primary').click();
await sleep(1500);
ok(JSON.stringify(await rots()) === '[180,180,0,0,0,0]', '"1-2" turned 180°: ' + JSON.stringify(await rots()));
await open();
await dlg.locator('.seg button', { hasText: 'Pages…' }).click();
await dlg.locator('input.input').fill('9');
ok(await dlg.locator('.btn.primary').isDisabled() && /None of those pages/.test(await dlg.locator('.hint').innerText()), 'pages that are not there: the button is off and the dialog says why');
await win.keyboard.press('Escape');

// C9 (0.15.0): Home's Rotate… opens the same window; the old quick turn is the button and then Enter
const key = async (want, what) => { await sleep(1200); ok(JSON.stringify(await rots()) === want, what + ': ' + JSON.stringify(await rots())); };
const undoAll = async () => { for (let i = 0; i < 12 && (await rots()).some(Boolean); i++) { await win.keyboard.press('Control+z'); await sleep(700); } };
const tab = (name) => win.locator('.rtab', { hasText: new RegExp('^' + name + '$') }).click();
const shown = () => win.evaluate(() => { const m = document.querySelector('.modal .rotate-dlg'); return m ? [...m.querySelectorAll('.seg button.on')].map((b) => b.textContent).join(' | ') : 'no window'; });
/** a thumbnail clicked - its page brought up first: the panel draws only those in view */
const thumb = async (i, opts) => { await win.evaluate((k) => window.__gcc.viewer().goTo(k), i); await sleep(500); await win.locator(`.thumb[data-page="${i}"]`).click(opts); await sleep(200); };
const btn = (cmd) => win.locator(`.ribbon [data-cmd="${cmd}"]`);
await undoAll();
await tab('Organize');
const tip = await btn('Rotate…').getAttribute('title');
await tab('Home');
ok(await btn('Rotate…').count() === 1 && await btn('Rotate').count() === 0, 'Home: the button is Rotate…');
const homeTip = await btn('Rotate…').count() ? await btn('Rotate…').getAttribute('title') : '';
ok(homeTip === tip && /which way/.test(tip), 'with the tooltip of the Organize one: ' + homeTip);
for (const from of ['Home', 'Organize']) {
  const press = async () => { await tab(from); await btn('Rotate…').or(btn('Rotate')).first().click(); await sleep(500); };
  // nothing selected: the page on screen
  await win.evaluate(() => window.__gcc.viewer().goTo(2));
  await sleep(500);
  await press();
  ok((await shown()) === 'This page | 90° right', `${from}: no page selected - opens on This page, 90° right: ${await shown()}`);
  ok((await rots()).every((r) => r === 0), `${from}: nothing turned yet: ${JSON.stringify(await rots())}`);
  await win.keyboard.press('Enter');
  await key('[0,0,90,0,0,0]', `${from}: Enter turns this page right`);
  ok((await shown()) === 'no window', `${from}: and the window closes`);
  await undoAll();
  // another way chosen once is not kept: the next time Enter is 90° right again
  await press();
  await dlg.locator('.seg button', { hasText: '180°' }).click().catch(() => {});
  await dlg.locator('.btn.primary').click().catch(() => {});
  await sleep(1200);
  await undoAll();
  await press();
  ok((await shown()) === 'This page | 90° right', `${from}: after a 180° turn it opens on 90° right again: ${await shown()}`);
  await win.keyboard.press('Escape');
  // pages selected in the Pages panel: those
  await thumb(3);
  await thumb(4, { modifiers: ['Control'] });
  await press();
  ok((await shown()) === 'Selected 2 | 90° right', `${from}: two pages selected - opens on Selected: ${await shown()}`);
  await win.keyboard.press('Enter');
  await key('[0,0,0,90,90,0]', `${from}: Enter turns the two`);
  await undoAll();
  // one page selected, another one on screen: the selected one, as the button always did
  await thumb(0);
  await win.evaluate(() => window.__gcc.viewer().goTo(5));
  await sleep(500);
  await press();
  ok((await shown()) === 'Selected 1 | 90° right', `${from}: one page selected - opens on Selected: ${await shown()}`);
  await win.keyboard.press('Enter');
  await key('[90,0,0,0,0,0]', `${from}: Enter turns the selected page, not the one on screen`);
  await undoAll();
  await thumb(0, { modifiers: ['Control'] }); // (nothing selected again)
}
// Find a tool: the window's button on both tabs, none that turns at once; its Enter opens the window and does not answer it too
await win.keyboard.press('Alt+q');
await win.keyboard.type('rotate', { delay: 20 });
await sleep(400);
const found = await win.evaluate(() => [...document.querySelectorAll('.tsearch-row')].map((r) => (r.querySelector('.nm')?.textContent || '') + ' @ ' + (r.querySelector('.wh')?.textContent || '')));
ok(found[0] === 'Rotate @ Home › Pages' && found[1] === 'Rotate @ Organize › Pages', 'Find a tool, "rotate": ' + found.slice(0, 3).join(' | '));
await win.keyboard.press('Enter');
await key('[0,0,0,0,0,0]', 'Enter there opens the window, nothing turned');
ok(/90° right/.test(await shown()), 'the window is open: ' + await shown());
await win.keyboard.press('Escape');
// the other buttons turn at once, as before
await tab('Organize');
await win.evaluate(() => window.__gcc.viewer().goTo(1));
await sleep(500);
await btn('Rotate right').click();
await key('[0,90,0,0,0,0]', 'Organize: Rotate right turns at once');
await btn('Rotate left').click();
await key('[0,0,0,0,0,0]', 'Organize: Rotate left turns at once');
await thumb(1, { button: 'right' });
await win.locator('.cmenu button', { hasText: /^Rotate page right$/ }).click();
await key('[0,90,0,0,0,0]', 'the right-click menu in the Pages panel turns at once');
await win.locator('.pg[data-page="1"]').click({ button: 'right', position: { x: 60, y: 60 } });
await win.locator('.cmenu button', { hasText: /^Rotate page left$/ }).click();
await key('[0,0,0,0,0,0]', 'the right-click menu on the page turns at once');
await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
rmSync(TMP, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
