// Find in Arabic, Malayalam and Russian in the running app (PLAN-I18N B8; every rule is in
// tests/i18n-find.test.ts): this file, all open files and Find & mark for redaction give the same hits,
// and the hit is drawn over the word. Made-up texts. xvfb-run -a node tests/e2e-i18n-find.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const TMP = resolve('tests/tmp-i18n-find');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const A = join(TMP, 'one.pdf'), B = join(TMP, 'two.pdf');
execFileSync('npx', ['tsx', 'tests/i18n-make-typed.ts', JSON.stringify([
  { file: A, lines: ['عقد توريد المواد', 'بِسْمِ اللَّهِ الرَّحْمٰنِ', 'لا إلا الأعمال', 'അവൻ കാൽ രേഖ', 'Ведомость объёмов работ', 'Plain words'] },
  { file: B, lines: ['جدول الاعمال', 'അവന്\u200d വന്നു', 'ВЕДОМОСТЬ РАБОТ'] },
])], { stdio: 'inherit' });
rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-i18n-find'), { recursive: true, force: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const until = async (fn, ms, what) => { const t = Date.now(); for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out: ' + what); await sleep(120); } };
const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-find', A, B] });
const win = await app.firstWindow();
win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
await win.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
const E = (fn, a) => win.evaluate(fn, a);
const status = () => win.locator('.cm-tools .faint').textContent();
const search = async (q) => { await win.locator('.search-in').fill(''); await win.locator('.search-in').fill(q); await win.locator('.cm-tools .btn.primary').click(); await sleep(300); await until(async () => /found/.test(await status()) && !/Searching/.test(await status()), 20000, 'search ' + q); return Number(/(\d+) found/.exec(await status())[1]); };
const TERMS = [['الاعمال', 1, 2], ['بسم الله', 1, 1], ['توريد', 1, 1], ['അവൻ', 1, 2], ['കാൽ', 1, 1], ['ведомость', 1, 2], ['ОБЪЁМОВ', 1, 1], ['plain', 1, 1]];
try {
  await until(() => E(() => window.__gcc?.docs().length === 2 && window.__gcc.docs().every((d) => d.pages.length)), 40000, 'two files');
  await win.locator('.dtab', { hasText: 'one' }).click();
  await sleep(500);
  await win.locator('.rail-btn[title^="Search"]').click();
  for (const [q, n] of TERMS) { const got = await search(q); ok(got === n, `this file: "${q}" ${got} (want ${n})`); }
  // the mark of the last Malayalam word is over its ink: the dark pixels of the line inside it
  await search('കാൽ');
  await win.screenshot({ path: join(TMP, 'hit.png') });
  const r = await E(() => { const h = document.querySelector('.pg[data-page="0"] rect.hit')?.getBoundingClientRect(), p = document.querySelector('.pg[data-page="0"]').getBoundingClientRect(); return h && [(h.left - p.left) / p.width * 595, (h.right - p.left) / p.width * 595, (h.top - p.top) / p.height * 842]; });
  ok(r && r[0] > 95 && r[1] < 190 && r[1] - r[0] > 20 && Math.abs(r[2] - 250) < 20, 'the mark is over the second word of the fourth line: ' + JSON.stringify(r));
  await win.locator('.seg.scope button', { hasText: 'All open files' }).click();
  for (const [q, , n] of TERMS) { const got = await search(q); ok(got === n, `all open files: "${q}" ${got} (want ${n})`); }
  // Find & mark for redaction: the same hits on the file in front
  await win.locator('.rtab', { hasText: 'Edit' }).click();
  await win.locator('.ribbon .rb', { hasText: 'Find & mark' }).first().click();
  await win.waitForSelector('.modal textarea', { timeout: 8000 });
  await win.locator('.modal textarea').fill(TERMS.map((t) => t[0]).join('\n'));
  await win.locator('.modal .btn.primary').click();
  await until(() => win.locator('.modal .hint').textContent(), 15000, 'found');
  const want = TERMS.reduce((s, t) => s + t[1], 0);
  ok((await win.locator('.modal').textContent()).includes(`Found ${want} on 1 page`), 'Find & mark for redaction finds the same: ' + await win.locator('.modal .hint').first().textContent());
} catch (e) { console.log('FAIL ' + (e.stack || e)); fails++; await win.screenshot({ path: join(TMP, 'fail.png') }).catch(() => {}); } finally { await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}); }
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);