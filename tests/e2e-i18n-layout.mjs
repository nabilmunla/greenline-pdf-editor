// "Words must not be hidden" (PLAN-I18N 2.7): every screen of tests/i18n-screens.mjs, in each
// language, at 1920x1080, 1920x1080 at 150 % scaling and 1366x768; window.__i18nAudit() on each;
// a screenshot per screen per language under tests/out/i18n/, and a contact sheet per size
// (a row per screen, a column per language). Fails on any finding not on the reviewed list below.
//   xvfb-run -a -s "-screen 0 2000x1200x24" node tests/e2e-i18n-layout.mjs
//   LANGS=xx,xr SIZES=1366 ONLY='^dialog:' SHOTS=0 node tests/e2e-i18n-layout.mjs
// The sample file is built here (made-up text, no real drawing or project).
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as mupdf from 'mupdf';
import { SCREENS } from './i18n-screens.mjs';

const LANGS = (process.env.LANGS || 'en,xx,xr,ar,ml,ru').split(',');
const ALL_SIZES = { 1920: { w: 1920, h: 1080, s: 1 }, '1920@150': { w: 1920, h: 1080, s: 1.5 }, 1366: { w: 1366, h: 768, s: 1 } };
const SIZES = (process.env.SIZES || '1920,1920@150,1366').split(',').map((k) => [k, ALL_SIZES[k]]);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const SHOTS = process.env.SHOTS !== '0';
const OUT = resolve('tests/out/i18n');
const TMP = resolve('tests/tmp-i18n-layout');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the sample: 3 pages of made-up text, a square, a text box, a note, a line
function sample() {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let i = 0; i < 3; i++) {
    const lines = ['Sample sheet ' + (i + 1), 'General notes for the layout check', 'Item 1  Concrete works  25 m3', 'Item 2  Steel works  4 t', 'See sheet S-10' + (i + 1)];
    const ops = lines.map((l, k) => `BT /F1 ${k ? 11 : 18} Tf 72 ${760 - k * 24} Td (${l}) Tj ET`).join('\n');
    d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, ops));
  }
  const file = join(TMP, 'Sample sheet.pdf');
  writeFileSync(file, d.saveToBuffer('compress').asUint8Array());
  return file;
}
const FILE = sample();
// made-up files in a long made-up folder (outside this copy, so no real name of this PC is in a picture): rows that show a path
const DEEP_DIR = join(tmpdir(), 'i18n-layout-made-up-' + process.pid, 'Made-up job', 'Level 3 structural drawings', 'Issued for tender, package 12 of 14', 'Revision C, final set');
rmSync(join(tmpdir(), 'i18n-layout-made-up-' + process.pid), { recursive: true, force: true });
mkdirSync(DEEP_DIR, { recursive: true });
// (the first has a picture that can be made lighter: Reduce size then shows a size before and after)
function withPicture() {
  const d = new mupdf.PDFDocument();
  const w = 500, h = 500;
  const px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const buf = px.getPixels();
  let x = 12345;
  for (let i = 0; i < buf.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; buf[i] = ((i % 3) * 70 + ((x >> 16) % 90) + (((i / (w * 3)) | 0) % 120)) & 255; }
  const im = d.addImage(new mupdf.Image(px));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { XObject: { Im1: im } }, 'q 400 0 0 400 70 300 cm /Im1 Do Q'));
  return d.saveToBuffer('compress').asUint8Array();
}
const DEEP = ['Tower set - part 1.pdf', 'Tower set - part 2, east wing.pdf'].map((n, i) => { const f = join(DEEP_DIR, n); if (i === 0) writeFileSync(f, withPicture()); else copyFileSync(FILE, f); return f; });

// ---- texts that may stay unbracketed in the pseudo-languages: key names, units, numbers,
// product names, the app's name, file names (whole remaining text must be made of them)
const ALLOW = ['^(?:[\\s\\d.,:;%×x+\\-–—−()/·•|#&*=<>"“”\'’«»…?!→←↑↓°²³\\u2066-\\u2069]|\\b(?:Ctrl|Shift|Alt|Esc|Enter|Del|Delete|Tab|Space|PgUp|PgDn|Home|End|F\\d{1,2}|PDF|PDFs|OCR|AI|Excel|Word|Claude|ChatGPT|DeepSeek|Anthropic|OpenAI|Windows|JPG|JPEG|PNG|TIFF|XLSX|DOCX|CSV|mm|cm|m|km|ft|in|pt|px|dpi|sq|MB|KB|GB|PDF Editor|Editor|Greenline|Letter|Legal|[A-Z]|Sample sheet|Inter|Helv|Helvetica|Times|Courier|Arial|A\\d|S-\\d+|v\\d+(?:\\.\\d+)*)\\b)+$', '\\.pdf\\b', '^[A-Z]{1,3}$', '^[a-z]{2}$', '^[\\w.-]+\\.(com|org|net|io)(/\\S*)?$'];
// ---- reviewed exceptions: [kind, where (regex), text (regex), why]
const EXCEPT = [
  ['unbracketed', 'lang-btns|lang-row', '^English$', 'each language is named in its own language and letters, English too (PLAN-I18N 2.6)'],
  ['unbracketed', 'div.replies', 'Sam Ortiz|Agreed - priced', 'what a person typed: the name of the author and the words of a reply (made up here)'],
];
const excepted = (f) => EXCEPT.some(([k, w, t]) => f.kind === k && new RegExp(w).test(f.where) && new RegExp(t).test(f.text));

const results = []; // { lang, size, id, findings }
const hintsCut = new Set(); // "lang size text" of status bar hints that end in an ellipsis
for (const lang of LANGS) {
  for (const [sizeName, size] of SIZES) {
    const profile = `i18n-${lang}-${sizeName.replace('@', 'x')}`;
    rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-' + profile), { recursive: true, force: true });
    const app = await electron.launch({ executablePath: resolve('node_modules/electron/dist/electron'), args: [resolve('.'), '--no-sandbox', '--profile=' + profile, '--lang=' + lang, '--force-device-scale-factor=' + size.s] });
    const win = await app.firstWindow();
    win.on('pageerror', (e) => console.log(`PAGEERROR ${lang} ${sizeName}: ${e.message}`));
    await app.evaluate(({ BrowserWindow }, z) => { const b = BrowserWindow.getAllWindows()[0]; b.unmaximize(); b.setContentSize(Math.round(z.w / z.s), Math.round(z.h / z.s)); b.setPosition(0, 0); }, size);
    for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc)); i++) await sleep(200);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    const E = (fn, a) => win.evaluate(fn, a);
    // (a made-up name for the author of every markup: never the name of this PC's user)
    await E(() => window.gcc.setSettings({ author: 'Sam Ortiz' }));
    const baseTheme = await E(() => document.documentElement.dataset.theme || 'light');
    const c = {
      app, win, E, sleep, deep: DEEP, baseTheme,
      // (Reduce size writes "(small)" files beside the made-up ones: gone again before the next run, or it asks to replace them)
      freshDeep: () => { for (const n of readdirSync(DEEP_DIR)) if (/\(small\)/.test(n)) rmSync(join(DEEP_DIR, n), { force: true }); },
      theme: (th) => E((th) => { document.documentElement.dataset.theme = th; }, th),
      reload: async () => { await win.reload(); for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc && !!document.querySelector('.app')).catch(() => false)); i++) await sleep(200); await sleep(500); },
      dialog: (o) => E((o) => { const d = window.__gcc.active(); const x = JSON.parse(JSON.stringify(o), (_k, v) => (v === '$doc' ? d : v === '$docId' ? d?.id : v)); window.__gcc.dialog(x); }, o),
      tab: (t) => E((t) => window.__gcc.ribbonTab(t), t),
      side: (s) => E((s) => window.__gcc.side(s), s),
      page: async (x, y, opts) => {
        const box = await win.locator('.pg[data-page="0"]').boundingBox();
        const k = box.width / (await E(() => window.__gcc.active().pages[0].w));
        await win.mouse.click(box.x + x * k, box.y + y * k, opts);
      },
      esc: async () => { await win.keyboard.press('Escape'); await sleep(150); await E(() => { window.__gcc.dialog(null); window.__gcc.langAsk?.(false); }); },
    };
    // the bundled interface fonts load for their scripts (no Windows font needed - none here)
    const fonts = await E(async () => {
      const out = [];
      for (const [fam, s] of [['Noto Sans Arabic UI', 'بحث'], ['Noto Sans Malayalam UI', 'തിരയുക']]) {
        const got = await document.fonts.load(`16px "${fam}"`, s).catch(() => []);
        if (!got.length) out.push({ kind: 'font', text: fam + ' did not load', where: 'fonts' });
      }
      return out;
    });
    results.push({ lang, size: sizeName, id: 'fonts', findings: fonts });
    let opened = false;
    let drawn = false;
    let pageErrors = [];
    win.on('pageerror', (e) => pageErrors.push(e.message));
    const shotDir = join(OUT, lang, sizeName.replace('@', 'x'));
    mkdirSync(shotDir, { recursive: true });
    for (const s of SCREENS) {
      if (ONLY && !ONLY.test(s.id)) continue;
      const needDoc = s.doc !== false;
      if (needDoc && !opened) {
        await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0].webContents.send('app:open', [f]), FILE);
        await win.waitForFunction(() => window.__gcc.active()?.pages.length > 0, null, { timeout: 30000 });
        await sleep(1200);
        await E(async () => {
          const d = window.__gcc.active();
          await d.create(0, { type: 'Square', rect: [100, 120, 300, 260], color: [0.85, 0.1, 0.1], bw: 1.5 });
          await d.create(0, { type: 'FreeText', rect: [320, 130, 470, 170], color: [1, 1, 0.8], contents: 'Check the levels', fontSize: 11 });
          await d.create(0, { type: 'Text', rect: [500, 120, 520, 140], color: [1, 0.85, 0.2], contents: 'Price this item' });
          await d.create(0, { type: 'Line', rect: [90, 390, 310, 410], line: [[100, 400], [300, 400]], color: [0.1, 0.35, 0.85], bw: 1.5 });
        }).catch((e) => console.log('markups:', e.message.split('\n')[0]));
        await sleep(800);
        opened = true;
        // the page is never mirrored: a rectangle dragged between two points of the page lands there
        // (right to left most of all - pointer maths and scroll positions must not turn round)
        if (!drawn) {
          drawn = true;
          const f = [];
          try {
            await c.tab('comment');
            await win.locator('[data-tool="rect"]').first().click();
            const box = await win.locator('.pg[data-page="0"]').boundingBox();
            const k = box.width / (await E(() => window.__gcc.active().pages[0].w));
            await win.mouse.move(box.x + 120 * k, box.y + 290 * k);
            await win.mouse.down();
            await win.mouse.move(box.x + 180 * k, box.y + 320 * k, { steps: 5 });
            await win.mouse.move(box.x + 240 * k, box.y + 350 * k, { steps: 5 });
            await win.mouse.up();
            await sleep(800);
            const r = await E(async () => { const a = await window.__gcc.active().annots(0); const sq = a.filter((x) => x.type === 'Square' && Math.round(x.rect[1]) !== 120).pop(); return sq ? sq.rect : null; });
            const near = (a, b) => Math.abs(a - b) < 6;
            if (!r || !(near(r[0], 120) && near(r[2], 240) && near(r[1], 290) && near(r[3], 350))) f.push({ kind: 'mirrored', text: 'a rectangle dragged from (120, 290) to (240, 350) landed at ' + JSON.stringify(r && r.map((v) => Math.round(v))), where: 'page' });
            await win.keyboard.press('Control+z');
            await E(() => window.__gcc.ribbonTab('home'));
            await win.keyboard.press('Escape');
          } catch (e) { f.push({ kind: 'error', text: 'draw check: ' + String(e.message).split('\n')[0], where: 'page' }); }
          results.push({ lang, size: sizeName, id: 'draw', findings: f });
        }
      }
      if (!needDoc && opened) continue; // (screens without a file come first in the registry)
      let findings = [];
      try {
        await s.open(c);
        await sleep(500);
        findings = await E((o) => window.__i18nAudit(o), { root: s.root, allow: ALLOW, sides: [{ sel: '.rail', side: 'right' }, { sel: '.side', side: 'right' }, { sel: '.props', side: 'left' }], ltr: ['.viewer', '.ofpage'], ribbonLabels: size.w === 1920 && size.s === 1 });
        if (SHOTS) await win.screenshot({ path: join(shotDir, s.id.replace(/[:]/g, '-') + '.png') });
      } catch (e) {
        findings = [{ kind: 'error', text: String(e.message).split('\n')[0], where: s.id }];
      }
      for (const m of pageErrors) findings.push({ kind: 'error', text: 'page error: ' + m, where: s.id });
      pageErrors = [];
      // (a drawing error: the window shows its "something went wrong" page - said, and the window
      // reloaded, so the screens after it are still checked)
      if (await E(() => !document.querySelector('.app')).catch(() => true)) {
        findings.push({ kind: 'error', text: 'the window crashed on this screen', where: s.id });
        await win.reload();
        for (let i = 0; i < 60 && !(await win.evaluate(() => !!window.__gcc && !!document.querySelector('.app')).catch(() => false)); i++) await sleep(200);
        opened = false;
      }
      // (the status bar hint may end in "..." - one line, whole in its tooltip: counted, not failed)
      for (const f of findings) if (f.kind === 'hintcut') hintsCut.add(`  `);
      const bad = findings.filter((f) => f.kind !== 'hintcut' && !excepted(f));
      results.push({ lang, size: sizeName, id: s.id, findings: bad });
      await c.esc().catch(() => {});
      await c.theme(baseTheme).catch(() => {});
      await win.keyboard.press('Escape').catch(() => {});
      await E(() => document.querySelector('.app')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))).catch(() => {});
      await sleep(150);
    }
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  }
}

// ---- the report: each finding once, with where it was seen
const uniq = new Map();
for (const r of results) for (const f of r.findings) {
  const k = `${r.lang} ${f.kind} ${f.where} :: ${f.text.slice(0, 120)}`;
  const e = uniq.get(k) || { lang: r.lang, f, at: new Set() };
  e.at.add(`${r.id}@${r.size}`);
  uniq.set(k, e);
}
let fails = 0;
for (const lang of LANGS) {
  const mine = [...uniq.values()].filter((e) => e.lang === lang);
  const screens = new Set(results.filter((r) => r.lang === lang).map((r) => r.id)).size;
  console.log(`=== ${lang}: ${screens} screens x ${SIZES.length} sizes, ${mine.length} findings`);
  for (const e of mine) console.log(`FAIL ${lang} ${e.f.kind}: ${e.f.text.slice(0, 120)}  [${e.f.where}]  (${[...e.at].slice(0, 4).join(', ')}${e.at.size > 4 ? ', +' + (e.at.size - 4) : ''})`);
  if (!mine.length) console.log(`PASS ${lang}: no findings`);
  fails += mine.length;
}
for (const lang of LANGS) for (const [sizeName] of SIZES) console.log(`status bar hints cut (${lang}, ${sizeName}): ${[...hintsCut].filter((h) => h.startsWith(lang + ' ' + sizeName + ' ')).length}`);
writeFileSync(join(OUT, 'findings.json'), JSON.stringify([...uniq.values()].map((e) => ({ lang: e.lang, ...e.f, at: [...e.at] })), null, 1));
// ---- contact sheets
if (SHOTS) {
  for (const [sizeName] of SIZES) {
    const ids = [...new Set(results.map((r) => r.id))];
    const sz = sizeName.replace('@', 'x');
    const rows = ids.map((id) => `<tr><th>${id}</th>${LANGS.map((l) => `<td><a href="${l}/${sz}/${id.replace(/:/g, '-')}.png"><img loading="lazy" src="${l}/${sz}/${id.replace(/:/g, '-')}.png"></a></td>`).join('')}</tr>`).join('\n');
    writeFileSync(join(OUT, `contact-${sz}.html`), `<!doctype html><meta charset="utf-8"><title>Layout check ${sizeName}</title><style>body{font:12px sans-serif}th{text-align:left;vertical-align:top;white-space:nowrap}img{width:320px;border:1px solid #ccc}</style><table><tr><th></th>${LANGS.map((l) => `<th>${l}</th>`).join('')}</tr>\n${rows}</table>`);
  }
}
console.log(fails ? `${fails} findings` : 'all passed');
process.exit(fails ? 1 : 0);
