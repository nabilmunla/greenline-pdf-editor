// Merging a big set (tender volumes): 6 files, 2,544 pages, 1.26 GB - a file at a time, written to
// disk as it goes, progress in the dialog, Stop. (0.8.1 built it all in the engine's memory: past
// ~1 GB it ran out and nothing came out.)   xvfb-run -a node tests/e2e-merge.mjs
import { _electron as electron } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdirSync, rmSync, symlinkSync, existsSync, readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import * as mupdf from 'mupdf';
import { inflateSync } from 'node:zlib';
import { hugeSet } from './gen/hugeset.mjs';

const TMP = resolve('tests/tmp-merge');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
// (links, not copies: 1.3 GB; the names give the order)
const set = [['1 Book A.pdf', 'tests/huge/book1-317mb.pdf'], ['2 BOQ.pdf', 'tests/huge/boq-114mb.pdf'], ['3 Book B.pdf', 'tests/huge/book1-317mb.pdf'], ['4 Spec.pdf', 'tests/data/long-spec.pdf'], ['5 Plumbing.pdf', 'tests/huge/plumbing-133mb.pdf'], ['6 Book C.pdf', 'tests/huge/book1-317mb.pdf']];
// (the real sets are not in every copy: made-up ones of the same sizes and page count then - this suite
// used to skip itself and say nothing)
if (!set.every(([, f]) => existsSync(f))) await hugeSet(new mupdf.PDFDocument(readFileSync('tests/data/long-spec.pdf')).countPages());
for (const [n, f] of set) symlinkSync(resolve(f), join(TMP, n));
const names = set.map(([n]) => n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, passes = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (c) passes++; else fails++; };
const until = async (fn, ms = 15000, what = '') => { const t = Date.now(); for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() - t > ms) throw new Error('timed out: ' + what); await sleep(150); } };
/** a plain-table or stream-table PDF read from disk with MuPDF is past its memory at 1.3 GB: the file is looked
 *  at in pieces - '' when it is whole */
function checkFile(file, size) {
  const fd = openSync(file, 'r');
  const read = (pos, n) => { const b = Buffer.alloc(Math.min(n, size - pos)); readSync(fd, b, 0, b.length, pos); return b; };
  try {
    const tail = read(size - 2048, 2048).toString('latin1');
    const sx = Number((/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail) || [])[1]);
    if (!sx) return 'no startxref at its end';
    const at = new Map(), packed = new Map();
    let root = 0;
    const num = (d, k) => Number((new RegExp('/' + k + '\\s+(\\d+)').exec(d) || [])[1]);
    for (let x = sx, n = 0; x && n < 50; n++) {
      const head = read(x, 65536).toString('latin1');
      if (head.startsWith('xref')) {
        // (a table: sections of 20-byte lines)
        let p = x + /^xref\s+/.exec(head)[0].length, dict = '';
        for (;;) {
          const h = read(p, 64).toString('latin1'), m = /^(\d+) (\d+)\s*?\r?\n/.exec(h);
          if (!m) { dict = read(p, 8192).toString('latin1'); break; }
          const a = Number(m[1]), c = Number(m[2]), t = read(p + m[0].length, c * 20).toString('latin1');
          for (let i = 0; i < c; i++) { const l = t.slice(i * 20, i * 20 + 20); if (l[17] === 'n' && !at.has(a + i) && !packed.has(a + i)) at.set(a + i, Number(l.slice(0, 10))); }
          p += m[0].length + c * 20;
        }
        root ||= num(dict, 'Root'); x = num(dict, 'Prev') || 0;
      } else {
        // (a stream: unpacked with zlib, the PNG rows put right)
        const e = head.indexOf('stream'), d = head.slice(0, e), len = num(d, 'Length'), s0 = x + e + 6 + (head[e + 6] === '\r' ? 2 : 1);
        const W = /\/W\s*\[\s*(\d+)\s+(\d+)\s+(\d+)/.exec(d).slice(1).map(Number), ix = /\/Index\s*\[([^\]]*)\]/.exec(d), idx = ix ? ix[1].trim().split(/\s+/).map(Number) : [0, num(d, 'Size')];
        let b = read(s0, len);
        if (/FlateDecode/.test(d)) b = inflateSync(b);
        const w = W[0] + W[1] + W[2];
        if (num(d, 'Predictor') >= 10) { const o = Buffer.alloc((b.length / (w + 1)) * w); for (let r = 0; r * (w + 1) < b.length; r++) { const f = b[r * (w + 1)]; for (let k = 0; k < w; k++) { const v = b[r * (w + 1) + 1 + k], l = k ? o[r * w + k - 1] : 0, u = r ? o[(r - 1) * w + k] : 0; o[r * w + k] = f === 2 ? v + u : f === 1 ? v + l : v; } } b = o; }
        const f = (r, k) => { let v = 0, o = r * w + W.slice(0, k).reduce((q2, z) => q2 + z, 0); for (let i = 0; i < W[k]; i++) v = v * 256 + b[o + i]; return v; };
        for (let s = 0, r = 0; s < idx.length; s += 2) for (let i = 0; i < idx[s + 1]; i++, r++) { const n2 = idx[s] + i, t = W[0] ? f(r, 0) : 1; if (at.has(n2) || packed.has(n2)) continue; if (t === 1) at.set(n2, f(r, 1)); else if (t === 2) packed.set(n2, [f(r, 1), f(r, 2)]); }
        root ||= num(d, 'Root'); x = num(d, 'Prev') || 0;
      }
    }
    for (const [n, p] of at) if (p && !new RegExp(`^\\s*${n} \\d+ obj`).test(read(p, 40).toString('latin1'))) return `object ${n} is not at ${p}`;
    const stm = new Map();
    const body = (n) => {
      if (at.has(n)) return read(at.get(n), 400000).toString('latin1').split('endobj')[0];
      const [c, i] = packed.get(n) || [];
      if (!c) return '';
      if (!stm.has(c)) { const h = read(at.get(c), 4096).toString('latin1'), e = h.indexOf('stream'), d = h.slice(0, e); let b = read(at.get(c) + e + 6 + (h[e + 6] === '\r' ? 2 : 1), num(d, 'Length')); if (/FlateDecode/.test(d)) b = inflateSync(b); const first = num(d, 'First'), heads = b.toString('latin1', 0, first).trim().split(/\s+/).map(Number); stm.set(c, { b, first, heads }); }
      const { b, first, heads } = stm.get(c);
      return b.toString('latin1', first + heads[2 * i + 1], heads[2 * i + 3] !== undefined ? first + heads[2 * i + 3] : b.length);
    };
    let pages = 0;
    const walk = (n, depth) => { const d = body(n); if (depth > 60) return; if (/\/Type\s*\/Page(?![a-zA-Z])/.test(d)) { pages++; return; } const k = /\/Kids\s*\[([^\]]*)\]/.exec(d); if (k) for (const m of k[1].matchAll(/(\d+)\s+\d+\s+R/g)) walk(Number(m[1]), depth + 1); };
    walk(num(body(root), 'Pages'), 0);
    return pages === 2544 ? '' : `${pages} pages in its page tree`;
  } catch (e) { return String(e); } finally { closeSync(fd); }
}
const ELECTRON = resolve('node_modules/electron/dist/electron');
const combine = (files) => Promise.all(files.map((f) => new Promise((res) => { const c = spawn(ELECTRON, [resolve('.'), '--no-sandbox', '--profile=merge', '--combine', join(TMP, f)], { stdio: 'ignore' }); c.on('exit', res); })));

rmSync(join(process.env.HOME, '.config', 'PDF Editor', 'profile-merge'), { recursive: true, force: true });
const app = await electron.launch({ executablePath: ELECTRON, args: [resolve('.'), '--no-sandbox', '--profile=merge'] });
const win = await app.firstWindow();
win.on('pageerror', (e) => { console.log('PAGEERROR', e.message); fails++; });
await win.setViewportSize({ width: 1400, height: 900 }).catch(() => {});
await until(() => win.evaluate(() => !!window.__gcc), 20000, 'app');
const dlg = () => win.locator('.modal', { hasText: 'Merge files' });

try {
  // 1. Stop part way: nothing made, the dialog and its list stay
  await combine(names);
  await until(() => dlg().count(), 20000, 'merge dialog');
  await until(async () => /2544 pages/.test(await dlg().locator('.btn.primary').textContent()), 30000, 'page counts');
  await dlg().locator('.btn.primary').click();
  const first = await until(() => dlg().locator('.mprog').textContent(), 5000, 'progress shown');
  ok(/File 1 of 6/.test(first), 'progress in the dialog: ' + first.trim());
  ok(await dlg().locator('.btn.primary').isDisabled(), 'Merge button off while merging (says ' + (await dlg().locator('.btn.primary').textContent()).trim() + ')');
  await until(async () => /File [23] of 6/.test(await dlg().locator('.mprog').textContent()), 60000, 'second file');
  await dlg().locator('button', { hasText: 'Stop' }).click();
  await until(async () => !(await dlg().locator('.mprog').count()), 60000, 'stopped');
  ok(await win.locator('.toast', { hasText: 'Merge stopped' }).count() > 0, 'Stop: "Merge stopped – no file was made."');
  ok(await win.evaluate(() => window.__gcc.docs().length) === 0 && await dlg().count() === 1, 'no tab made, the dialog and its list still there');

  // 2. the whole set: one new tab, every page, memory kept low
  const t0 = Date.now();
  await dlg().locator('.btn.primary').click();
  let seen = '';
  await until(async () => {
    const t = await dlg().locator('.mprog').textContent().catch(() => '');
    if (t) seen = t;
    return win.evaluate(() => window.__gcc.active()?.pages.length === 2544);
  }, 600000, 'merged tab');
  ok(true, `merged 6 files (1.26 GB) into a new tab: 2,544 pages in ${((Date.now() - t0) / 1000).toFixed(0)} s (last progress: ${seen.trim()})`);
  ok(!(await win.locator('.toast.err').count()), 'no error');
  const name = await win.evaluate(() => window.__gcc.active()?.name);
  ok(name === 'Merged.pdf', 'tab: ' + name);
  // a page from the last file draws
  await win.evaluate(() => window.__gcc.viewer().goTo(2543));
  await until(() => win.evaluate(() => { const d = window.__gcc.active(); return window.__gcc.tiles.has(`${d.id}|r${d.crev[2543]}|p|0|0`); }), 60000, 'last page drawn');
  ok(true, 'the last page (from the 6th file) draws');
  // 3. saved: Save as (it has no file yet)
  const out = join(TMP, 'Merged out.pdf');
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, out);
  const t1 = Date.now();
  await win.keyboard.press('Control+s');
  await until(async () => existsSync(out) && win.evaluate(() => !window.__gcc.active()?.dirty && /Merged out/.test(window.__gcc.active()?.name || '')), 600000, 'saved');
  const { statSync } = await import('node:fs');
  ok(statSync(out).size > 1.2e9, `saved: ${(statSync(out).size / 1e9).toFixed(2)} GB in ${((Date.now() - t1) / 1000).toFixed(0)} s`);
  ok(!(await win.locator('.toast.err').count()), 'no error saving: ' + ((await win.locator('.toast.err').first().textContent().catch(() => '')) || ''));
  // the saved file on its own: qpdf where it is installed; everywhere, its cross-reference table checked here
  // object by object, and every page reached from its page tree
  const q = spawnSync('qpdf', ['--check', out], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (!q.error) ok(/No syntax or stream encoding errors/.test(q.stdout), 'the saved file checks clean (qpdf): ' + q.stdout.split('\n').filter(Boolean).pop());
  const bad = checkFile(out, statSync(out).size);
  ok(!bad, 'the saved file: every object is where its table says, 2,544 pages in its page tree' + (bad ? ' - ' + bad : ''));
} catch (e) { ok(false, e.message); await win.screenshot({ path: join(TMP, 'fail.png') }).catch(() => {}); }
await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
console.log(fails ? `${fails} failed, ${passes} passed` : 'all passed');
process.exit(fails ? 1 : 0);
