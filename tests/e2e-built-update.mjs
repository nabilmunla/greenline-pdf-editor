// The real update of a built copy: the published older version, unpacked into a folder of its own
// (scripts/unpack-setup.py) and marked as installed there, finds the new release in a LOCAL feed, takes it with
// its own update helper, and comes back as the new version with its settings; then it goes back. Windows
// only (the helper is the Windows setup). Nothing is installed: run with APPDATA, LOCALAPPDATA and TEMP on a
// test folder and a stand-in reg.exe first on the PATH. The internet is a proxy that lets nothing out.
//   node tests/e2e-built-update.mjs <folder of the older copy> <folder of the new release (latest.json ...)>
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import * as mupdf from 'mupdf';
import { freshProfile } from './profile.mjs';

const [OLD, REL] = process.argv.slice(2).map((p) => resolve(p));
const EXE = join(OLD, 'PDF Editor.exe'), RES = join(OLD, 'resources');
const ver = (d) => { try { return JSON.parse(readFileSync(join(RES, d, 'package.json'), 'utf8')).version; } catch { return ''; } };
const FEED = JSON.parse(JSON.parse(readFileSync(join(REL, 'latest.json'), 'utf8')).signed);
const FROM = ver('app'), TO = FEED.version;
// (the start of the newest version's first note: a fixed word from one version's notes failed on the next)
const NOTE = String((FEED.notes || [])[0] || '').slice(0, 20);
const TMP = resolve('tests/tmp-built-update');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const d0 = new mupdf.PDFDocument();
d0.insertPage(-1, d0.addPage([0, 0, 595, 842], 0, {}, '0.2 g 100 700 200 40 re f'));
const F = ['one.pdf', 'two.pdf'].map((n) => { const f = join(TMP, n); writeFileSync(f, d0.saveToBuffer('').asUint8Array()); return f; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await sleep(250); } return null; };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; return c; };

// the local feed, and the way out that is none
const asked = [], out = [];
const feed = createServer((q, r) => { const n = decodeURIComponent(q.url.split('?')[0].slice(1)); asked.push(n); const f = join(REL, n); if (!/^[\w. -]+$/.test(n) || !existsSync(f)) { r.statusCode = 404; r.end(); return; } r.setHeader('content-length', statSync(f).size); createReadStream(f).pipe(r); });
await new Promise((r) => feed.listen(0, '127.0.0.1', r));
const proxy = createServer((q, r) => { out.push(q.url); r.statusCode = 502; r.end(); });
proxy.on('connect', (q, s) => { out.push(q.url); s.destroy(); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));

writeFileSync(join(OLD, 'install.json'), JSON.stringify({ scope: 'user', version: FROM, runtime: '', desktop: false, openWith: false, installed: new Date().toISOString() }));
writeFileSync(join(OLD, 'update.json'), JSON.stringify({ source: `http://127.0.0.1:${feed.address().port}/` }));
const { data } = freshProfile('built-upd', { author: 'A. Person', theme: 'dark' });
const launch = async (args = []) => {
  const app = await electron.launch({ executablePath: EXE, args: ['--no-sandbox', '--profile=built-upd', '--proxy-server=127.0.0.1:' + proxy.address().port, '--proxy-bypass-list=127.0.0.1', ...args], env: { ...process.env, PDFED_UPDATE_FIRST: '1500' }, timeout: 60000 });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
  await until(() => win.evaluate(() => !!window.__gcc), 20000);
  const q = win.locator('.modal', { hasText: 'Keep it on' }).first();
  if (await q.waitFor({ timeout: 5000 }).then(() => true, () => false)) { await q.locator('button', { hasText: 'Turn it off' }).click(); await sleep(400); }
  return { app, win };
};
const version = (app) => app.evaluate(({ app: a }) => a.getVersion());

try {
  console.log(`  from ${FROM} to ${TO}`);
  let { app, win } = await launch();
  ok(await version(app) === FROM, 'the older copy runs: ' + FROM);
  await win.locator('.upcard', { hasText: TO + ' is available' }).waitFor({ timeout: 20000 });
  ok(true, `it finds ${TO} in the local feed by itself, and its signature is the publisher's`);
  await win.locator('.upcard .up-wn').click().catch(() => {});
  ok((await win.locator('.upcard').innerText()).includes(NOTE), 'the card shows what is new: ' + NOTE);
  await win.locator('.upcard button', { hasText: /^Update/ }).first().click();
  const s = await until(async () => { const x = await win.evaluate(() => window.gcc.updateGet()); return ['ready', 'error'].includes(x.state) ? x : null; }, 60000);
  ok(s && s.state === 'ready', 'downloaded and its checksum checked: ' + (s && (s.state + ' ' + (s.err || ''))));
  await win.locator('.upcard button', { hasText: 'When I close it' }).click();
  await sleep(500);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close())).catch(() => {});
  ok(!!(await until(() => ver('app') === TO && existsSync(join(RES, 'app.old')), 90000)), `closed: its own helper put ${TO} in place`);
  ok(ver('app.old') === FROM, 'the version before is kept: ' + ver('app.old'));
  ok(JSON.parse(readFileSync(join(OLD, 'install.json'), 'utf8')).version === TO, 'install.json says ' + TO);
  await sleep(2500);
  // the new version, with two files on its command line
  ({ app, win } = await launch(['--lang-ask', ...F]));
  ok(await version(app) === TO, 'it starts as ' + TO);
  ok(!!(await until(() => win.evaluate(() => window.__gcc.docs().length === 2 && window.__gcc.docs().every((d) => d.pages.length === 1)), 20000)), 'two files open');
  ok(await win.locator('[data-lang-chooser="bar"] [data-lang]').count() === 4, 'the language bar over the open files, with its four languages');
  ok(!!(await until(() => win.locator('.upcard', { hasText: 'Updated to ' + TO }).count(), 8000)), `"Updated to ${TO}" is shown`);
  const set = JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'));
  ok(set.author === 'A. Person' && set.theme === 'dark', 'the settings are kept');
  await win.locator('[data-lang-chooser] [data-lang="ar"]').click();
  await win.locator('[data-lang-chooser="restart"]').waitFor({ timeout: 5000 });
  ok(JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).uiLang === 'ar', 'Arabic chosen: a restart is offered, the files stay open');
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  await sleep(1500);
  ({ app, win } = await launch(['--lang-ask', F[0]]));
  ok(await win.evaluate(() => document.documentElement.dir) === 'rtl' && await win.locator('[data-lang-chooser]').count() === 0, 'the next start is in Arabic, and the question does not come again');
  const snap = await win.evaluate(() => window.gcc.updateGet());
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  await sleep(1500);
  // and back (the helper called as Settings > Go back calls it, but for the start of the app after: that one
  // would run without this test's proxy)
  spawnSync(join(OLD, 'PDF Editor Setup.exe'), ['--rollback', '--dir', OLD, '--wait', '0'], { timeout: 90000 });
  ok(ver('app') === FROM, 'going back puts ' + FROM + ' in place again (offered in Settings: ' + (snap.previous || snap.back || JSON.stringify(Object.keys(snap))) + ')');
  ok(asked.every((n) => ['latest.json', `app-v${TO}.zip`].includes(n)), 'asked of the local feed: ' + [...new Set(asked)].join(', '));
  console.log('  tried to reach the internet: ' + ([...new Set(out.map((u) => u.replace(/^\w+:\/\//, '').split(/[:/]/)[0]))].filter((h) => h === 'github.com').join(', ') || 'nothing known') + (out.some((u) => !/github\.com/.test(u)) ? `, ${new Set(out.filter((u) => !/github\.com/.test(u))).size} other address(es)` : ''));
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; }
feed.close(); proxy.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);