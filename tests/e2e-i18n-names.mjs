// File names in Arabic, Russian and Malayalam through every path (PLAN-I18N B12): open by argument,
// tabs (cut between letter groups, never inside one), window title, recent list, Save as, extract,
// recovery copies (two names, two copies). Made-up names only. xvfb-run -a node tests/e2e-i18n-names.mjs
import { _electron as electron } from 'playwright';
import { resolve, join, basename } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';

const TMP = resolve('tests/tmp-i18n-names');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(join(TMP, 'out'), { recursive: true });
const PROFILE = join(process.env.HOME, '.config', 'PDF Editor', 'profile-i18n-names');
rmSync(PROFILE, { recursive: true, force: true });

// a name cut after a letter and before its mark (a vowel sign, a diacritic) is the bad cut: the
// 8th character from the end (".pdf" and three more) is the mark
const LONG = {
  ml: 'പദ്ധതി രേഖ പ്രവൃത്തി കാതിര.pdf',
  ar: 'مشروع الإنشاءات الرئيسية كَتبة.pdf',
  ru: 'Ведомость объёмов работ этап е́тап.pdf',
};
const PAIR = ['عقد ١.pdf', 'عقد ٢.pdf'];
const MAIN = ['عقد توريد.pdf', 'جدول الكميات.pdf', 'Ведомость объёмов.pdf', 'Смета работ.pdf', 'പദ്ധതി രേഖ.pdf'];
const NAMES = [...MAIN, ...PAIR, ...Object.values(LONG)];
const files = NAMES.map((n, i) => {
  const f = join(TMP, n);
  const d = new mupdf.PDFDocument();
  for (let p = 0; p < 3; p++) d.insertPage(-1, d.addPage([0, 0, 400 + i * 10, 500], 0, {}, '0 G 1 w 10 10 m 100 ' + (100 + p * 20) + ' l S'));
  writeFileSync(f, d.saveToBuffer('').asUint8Array());
  return f;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const until = async (f, ms, what) => { const t0 = Date.now(); for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() - t0 > ms) { console.log('FAIL timeout: ' + what); fails++; return null; } await sleep(150); } };
const launch = (args) => electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=i18n-names', ...args] });

try {
  // ---- 1. open by argument
  let app = await launch(files);
  let win = await app.firstWindow();
  win.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await win.setViewportSize({ width: 1700, height: 950 }).catch(() => {});
  await app.evaluate(({ dialog }) => {
    globalThis.__save = []; globalThis.__saveOpts = [];
    dialog.showSaveDialog = async (_w, o) => { globalThis.__saveOpts.push(o); const f = globalThis.__save.shift(); return f ? { canceled: false, filePath: f } : { canceled: true }; };
    dialog.showMessageBox = async () => ({ response: 0 });
  });
  const E = (fn, a) => win.evaluate(fn, a);
  const names = () => E(() => (window.__gcc ? window.__gcc.docs().map((d) => d.name) : []));
  await until(async () => (await names()).length === NAMES.length, 60000, 'all files open');
  await sleep(1200);
  const got = await names();
  ok(JSON.stringify([...got].sort()) === JSON.stringify([...NAMES].sort()), 'files given on the command line open under their own names: ' + got.join(' | '));
  const pages = await E(() => window.__gcc.docs().map((d) => d.pages.length));
  ok(pages.length === NAMES.length && pages.every((n) => n === 3), 'every file read (3 pages each): ' + pages.join(','));
  const tabTexts = await win.locator('.dtab').allTextContents();
  ok(NAMES.every((n) => tabTexts.some((t) => t.includes(n))), 'every tab shows its whole name');

  // ---- 2. tabs: a long name is cut between letter groups, never inside one
  for (const [k, n] of Object.entries(LONG)) {
    const r = await E((name) => {
      const tab = [...document.querySelectorAll('.dtab')].find((el) => (el.textContent || '').includes(name));
      const h = tab && tab.querySelector('.nm.split .h'), t = tab && tab.querySelector('.nm.split .t');
      if (!h || !t) return { split: false };
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      const bounds = new Set([...seg.segment(name)].map((s) => s.index));
      return { split: true, whole: h.textContent + t.textContent === name, at: h.textContent.length, onBoundary: bounds.has(h.textContent.length), tailStart: (t.textContent || '').codePointAt(0).toString(16) };
    }, n);
    ok(r.split && r.whole && r.onBoundary, `tab of the ${k} name cut at a letter-group boundary (cut at ${r.at}, tail starts U+${r.tailStart})`);
  }

  // ---- 3. window title
  for (const n of [MAIN[3], MAIN[4], MAIN[0]]) {
    await win.locator('.dtab', { hasText: n }).first().click();
    const title = await until(async () => { const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()); return t.includes(n) ? t : null; }, 8000, 'title of ' + n);
    ok(!!title, 'window title holds the name: ' + title);
  }

  // ---- 4. recent list (settings)
  const recent = await until(async () => { const s = await E(() => window.gcc.settings()); const r = (s.recent || []).map((p) => p.split(/[\\/]/).pop()); return MAIN.every((n) => r.includes(n)) ? r : null; }, 10000, 'recent holds the names');
  ok(!!recent, 'recent list holds the names: ' + (recent || []).slice(0, 5).join(' | '));

  // ---- 5. Save as to a non-Latin name
  const target = join(TMP, 'out', 'نسخة محفوظة.pdf');
  await app.evaluate((_e, f) => { globalThis.__save.push(f); }, target);
  await win.locator('.dtab', { hasText: MAIN[3] }).first().click();
  await sleep(500);
  await win.keyboard.press('Control+Shift+S');
  const saved = await until(async () => existsSync(target), 15000, 'Save as wrote the file');
  ok(saved && readFileSync(target).subarray(0, 4).toString() === '%PDF', 'Save as wrote نسخة محفوظة.pdf');
  const opts = await app.evaluate(() => globalThis.__saveOpts);
  ok(opts.length > 0 && basename(opts[0].defaultPath.replace(/\\/g, '/')) === MAIN[3], 'Save as offers the file\'s own name: ' + (opts[0] && opts[0].defaultPath));
  ok(await until(async () => (await names()).includes('نسخة محفوظة.pdf'), 8000, 'tab renamed'), 'the tab takes the new name');
  const recent2 = await until(async () => { const s = await E(() => window.gcc.settings()); return (s.recent || []).some((p) => p.endsWith('نسخة محفوظة.pdf')); }, 8000, 'recent');
  ok(!!recent2, 'the saved name is first in the recent list');

  // ---- 6. extract: the new tab's name is made from the source name
  await win.locator('.dtab', { hasText: MAIN[2] }).first().click();
  await sleep(600);
  await win.locator('.rtab', { hasText: 'Organize' }).click();
  await win.locator('.ribbon .rb', { hasText: /^Extract$/ }).click();
  const dlg = win.locator('.modal', { hasText: 'Extract pages' });
  await dlg.waitFor({ timeout: 8000 });
  await dlg.locator('input.input').first().fill('1-2');
  await dlg.locator('label', { hasText: 'Open it as a new tab' }).locator('input').check();
  await dlg.locator('.btn.primary').click();
  const ex = await until(async () => { const n = await names(); return n.find((x) => x.startsWith('Ведомость объёмов (pages')) || null; }, 20000, 'extract tab');
  ok(!!ex && /\(pages 1-2\)\.pdf$/.test(ex), 'extracted pages keep the Russian name: ' + ex);

  // ---- 7. recovery copies: two names differing only in Arabic letters, two copies
  await E(async () => {
    for (const n of ['عقد ١.pdf', 'عقد ٢.pdf']) {
      const d = window.__gcc.docs().find((x) => x.name === n);
      d.create(0, { type: 'Square', rect: [10, 10, 50, 50] });
    }
  });
  await sleep(500);
  await E(async () => { for (const n of ['عقد ١.pdf', 'عقد ٢.pdf']) await window.__gcc.docs().find((x) => x.name === n).writeRecoveryNow(); });
  const rec = await E(() => window.gcc.recoveryList());
  const mine = rec.filter((r) => PAIR.includes(r.name));
  ok(mine.length === 2 && new Set(mine.map((r) => r.key)).size === 2 && new Set(mine.map((r) => r.file)).size === 2, 'two unsaved files named عقد ١ / عقد ٢: two recovery copies (' + mine.map((r) => r.key).join(', ') + ')');
  // the same keys written by name (the key is whatever the page gives): no two share a copy
  for (const [a, b] of [['مفتاح ١', 'مفتاح ٢'], ['ключ а', 'ключ б'], ['കീ ഒന്ന്', 'കീ രണ്ട്']]) {
    const l = await E(async ([a, b]) => {
      await window.gcc.recoveryWrite(a, new Uint8Array([37, 80, 68, 70, 1]), { path: null, name: a + '.pdf' });
      await window.gcc.recoveryWrite(b, new Uint8Array([37, 80, 68, 70, 2]), { path: null, name: b + '.pdf' });
      return (await window.gcc.recoveryList()).filter((x) => x.name === a + '.pdf' || x.name === b + '.pdf');
    }, [a, b]);
    const bytes = l.map((x) => (existsSync(x.file) ? readFileSync(x.file)[4] : -1)).sort().join(',');
    const after = await E(async ([a, b]) => {
      await window.gcc.recoveryClear(a);
      const left = (await window.gcc.recoveryList()).filter((x) => x.name === a + '.pdf' || x.name === b + '.pdf');
      await window.gcc.recoveryClear(b);
      return left.map((x) => x.name);
    }, [a, b]);
    const r = { l, after };
    ok(r.l.length === 2 && bytes === '1,2' && r.after.length === 1 && r.after[0] === b + '.pdf', `recovery keys '${a}' and '${b}': two copies, each its own content, clearing one keeps the other (${r.l.length} listed, bytes ${bytes}, left ${r.after.join('|')})`);
  }
  await app.evaluate(({ app: x }) => x.exit(0));

  // ---- 8. next start (no arguments): the start screen shows the recent names and the unsaved work
  app = await launch([]);
  win = await app.firstWindow();
  await win.setViewportSize({ width: 1700, height: 950 }).catch(() => {});
  await until(async () => (await win.locator('.rec-file .nm').count()) > 0, 30000, 'start screen');
  const rn = await win.locator('.rec-file .nm').allTextContents();
  ok(MAIN.every((n) => rn.includes(n)), 'start screen lists the recent files by name: ' + rn.slice(0, 6).join(' | '));
  await until(async () => (await win.locator('.rec-row b').count()) >= 2, 15000, 'unsaved work listed');
  const rr = await win.locator('.rec-row b').allTextContents();
  ok(PAIR.every((n) => rr.includes(n)), 'start screen offers both unsaved files by name: ' + rr.join(' | '));
  await app.evaluate(({ app: x }) => x.exit(0));
} catch (e) { console.log('FAIL exception: ' + (e && e.stack || e)); fails++; }
process.exit(fails ? 1 : 0);
