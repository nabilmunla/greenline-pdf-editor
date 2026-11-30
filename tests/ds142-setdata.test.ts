// 0.14.2 fix (D17): setData took the new data (a page scale, say) into the window
// before the editing engine accepted it - a refused call left a scale the file does not have, unsaved
// work that was not marked as such.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }),
  recoveryClear: async () => {}, recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true,
  cacheGet: async () => null, cachePut: async () => {}, docsClosed: () => {},
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };

test('D17: a setData the editing engine refuses leaves the window\'s data as it was, not dirty', async () => {
  const kept = { scales: { 0: { k: 0.01, unit: 'm' } } };
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => JSON.parse(JSON.stringify(kept)), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: '/work/draw.pdf' }),
    setData: () => { throw new Error('Document is not open'); },
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    const before = JSON.stringify(d.data);
    await assert.rejects(d.setData({ scales: { 0: { k: 0.5, unit: 'm' } } } as never), /not open/);
    assert.equal(JSON.stringify(d.data), before, 'the data is as it was');
    assert.equal(d.dirty, false, 'not marked changed');
  } finally { await d.close(); }
});
