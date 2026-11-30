// 0.14.2 fix (D10): a drawing copy whose open failed in the drawing engines was
// never deleted (only when the tab had been closed meanwhile) - with a big set, hundreds of MB per
// failed redraw left in the work folder.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
const dropped: string[] = [];
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async (p: string[]) => { dropped.push(...p); return true; }, stat: async () => ({ size: 100, mtime: 1, writable: true }),
  recoveryClear: async () => {}, recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true,
  cacheGet: async () => null, cachePut: async () => {}, docsClosed: () => {},
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };

test('D10: a drawing copy the drawing engines could not open is deleted', async () => {
  const COPY = '/work/draw-1.pdf';
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: COPY }),
  });
  let fail = false;
  renderers.forEach((r) => stub(r, { open: () => { if (fail) throw new Error('the drawing engine went down'); return true; }, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  fail = true;
  dropped.length = 0;
  await assert.rejects(d.refreshDrawing(), /went down/);
  assert.ok(dropped.includes(COPY), 'the copy is deleted: ' + JSON.stringify(dropped));
  assert.ok(!dropped.includes('/doc.pdf'), 'never the document itself');
  fail = false;
  await d.close();
});

test('D10: a failed copy that shares a file with the copy in use leaves that file', async () => {
  const BASE = '/work/base.pdf';
  let k = 0;
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: BASE, delta: '/work/delta-' + ++k + '.bin' }),
  });
  let fail = false;
  renderers.forEach((r) => stub(r, { open: () => { if (fail) throw new Error('the drawing engine went down'); return true; }, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  await d.refreshDrawing();                       // in use: base + delta-1
  fail = true;
  dropped.length = 0;
  await assert.rejects(d.refreshDrawing(), /went down/);
  assert.ok(dropped.includes('/work/delta-2.bin'), 'the failed copy\'s own file is deleted: ' + JSON.stringify(dropped));
  assert.ok(!dropped.includes(BASE), 'the file the copy in use reads stays');
  fail = false;
  await d.close();
});
