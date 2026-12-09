// A closed file reopens where it was left (page, spot, zoom). xvfb-run -a node tests/e2e-view.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, copyFileSync } from 'node:fs';
const TMP = resolve('tests/tmp-view');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const F = join(TMP, 'spec.pdf');
copyFileSync(process.env.VIEW_FILE || 'tests/data/long-spec.pdf', F);
rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-view'), { recursive: true, force: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
async function run(fn) {
  const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=view'] });
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
  for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc)); i++) await sleep(200);
  try { await fn(app, win); } finally { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); }
}
const open = async (app, win) => {
  await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0].webContents.send('app:open', [f]), F);
  for (let i = 0; i < 100 && !(await win.evaluate(() => window.__gcc.active()?.pages.length > 0)); i++) await sleep(100);
  await sleep(800);
};
const state = (win) => win.evaluate(() => { const v = window.__gcc.viewer(); const d = window.__gcc.active(); return { page: v.page(), z: +v.zoom().toFixed(3), fit: d.view.fit, a: d.view.anchor }; });
let before;
await run(async (app, win) => {
  await open(app, win);
  await win.evaluate(() => { window.__gcc.viewer().setZoom(2.2); });
  await sleep(500);
  await win.evaluate((pg) => window.__gcc.viewer().goTo(pg, [100, 300, 200, 400]), +(process.env.P1 || 36));
  await sleep(800);
  before = await state(win);
  await win.keyboard.press('Control+w');
  await sleep(800);
});
await run(async (app, win) => {
  await open(app, win);
  const after = await state(win);
  ok(after.page === before.page, `same page (${before.page + 1} -> ${after.page + 1})`);
  ok(Math.abs(after.z - before.z) < 0.01, `same zoom (${before.z} -> ${after.z})`);
  ok(Math.abs(after.a.y - before.a.y) < 2 && Math.abs(after.a.x - before.a.x) < 2, `same spot (${JSON.stringify(before.a)} -> ${JSON.stringify(after.a)})`);
  // fit-width files reopen fitted, at the page they were on
  await win.evaluate(() => window.__gcc.viewer().fit('width'));
  await sleep(500);
  await win.evaluate((pg) => window.__gcc.viewer().goTo(pg), +(process.env.P2 || 120));
  await sleep(600);
  before = await state(win);
  await win.keyboard.press('Control+w');
  await sleep(800);
});
await run(async (app, win) => {
  await open(app, win);
  const after = await state(win);
  ok(after.fit === 'width' && after.page === before.page, `fit width kept, page ${before.page + 1} -> ${after.page + 1}`);
  // a jump right after a fit that changes the zoom (a bookmark or search hit in the same moment): the jump
  // lands - the fit's zoom used to put back the page that was in view (0.12, found with 40 files combined)
  for (const [mode, pg] of [['page', 700], ['width', 1300], ['page', 5]]) {
    await win.evaluate(([m, p]) => { window.__gcc.viewer().fit(m); window.__gcc.viewer().goTo(p); }, [mode, pg]);
    await sleep(900);
    const s = await state(win);
    ok(s.page === pg && s.fit === mode, `fit ${mode} and a jump to page ${pg + 1} at once: on page ${s.page + 1}, fit ${s.fit}`);
  }
  // a zoom right after a fit (within two frames of it: a file just opened, a panel just shown): what was in
  // the middle stays there - the fit's late re-centring used to move the page to its left edge
  for (const at of [0, 1, 2]) {
    await win.evaluate(() => window.__gcc.viewer().fit('page'));
    await sleep(500);
    const r = await win.evaluate(async (frames) => {
      const v = window.__gcc.viewer(), el = document.querySelector('.pg').closest('.viewer') || document.querySelector('.viewer');
      const sc = [el, ...el.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.clientWidth > 300);
      v.fit('width');
      for (let i = 0; i < frames; i++) await new Promise((f) => requestAnimationFrame(f));
      v.setZoom(3);
      await new Promise((f) => setTimeout(f, 500));
      const p = [...document.querySelectorAll('.pg')].find((g) => g.getBoundingClientRect().bottom > sc.getBoundingClientRect().top + 50).getBoundingClientRect(), b = sc.getBoundingClientRect();
      return { mid: Math.round((b.left + sc.clientWidth / 2 - p.left) / p.width * 100), wide: p.width > sc.clientWidth * 1.3 };
    }, at);
    ok(r.wide && Math.abs(r.mid - 50) <= 2, `fit, then a zoom ${at} frames later: the middle of the page stays in the middle (${r.mid} %)`);
  }
});
process.exit(fails ? 1 : 0);
