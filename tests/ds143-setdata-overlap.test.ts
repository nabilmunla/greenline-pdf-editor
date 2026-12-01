// 0.14.3 fix (E10): two changes to the file's own settings at once (a page scale set while a
// viewport is being set, say) - each built "the data + its change" from the data before either
// answered, so the second one sent and kept the data without the first one's change.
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
const tick = () => new Promise((r) => setTimeout(r, 5));

/** a document whose engine answers setData / updateAnnots after a moment; `refuse` = calls refused */
async function docWith(refuse = new Set<number>()) {
  const sent: unknown[] = [];
  let calls = 0;
  const take = async (data: unknown) => { const k = ++calls; await tick(); if (refuse.has(k)) throw new Error('Document is not open'); sent.push(JSON.parse(JSON.stringify(data))); };
  stub(editor, {
    open: () => ({ pages: [page(0), page(1)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: '/work/draw.pdf' }),
    setData: async (_id: unknown, data: unknown) => { await take(data); return true; },
    updateAnnots: async (_id: unknown, _items: unknown, _name: unknown, data: unknown) => { await take(data); return []; },
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  return { d, sent };
}
const SCALE = { scales: { 0: { k: 0.01, unit: 'm' } } } as never;
const VIEW = { viewports: { 1: [{ rect: [0, 0, 100, 100], k: 0.02, unit: 'm' }] } } as never;
const has = (x: unknown) => { const s = JSON.stringify(x); return { scale: s.includes('"scales":{"0"'), view: s.includes('"viewports":{"1"') }; };

test('E10: two overlapping setData calls both land', async () => {
  const { d, sent } = await docWith();
  try {
    await Promise.all([d.setData(SCALE), d.setData(VIEW)]);
    assert.deepEqual(has(d.data), { scale: true, view: true }, 'the window has both');
    assert.deepEqual(has(sent[sent.length - 1]), { scale: true, view: true }, 'the engine was sent both');
  } finally { await d.close(); }
});

test('E10: setData and update(..., data) overlapping both land', async () => {
  const { d, sent } = await docWith();
  try {
    await Promise.all([d.setData(SCALE), d.update([], undefined, VIEW)]);
    assert.deepEqual(has(d.data), { scale: true, view: true });
    assert.deepEqual(has(sent[sent.length - 1]), { scale: true, view: true });
  } finally { await d.close(); }
});

test('E10: a refused first call leaves the second one to land', async () => {
  const { d, sent } = await docWith(new Set([1]));
  try {
    const [a, b] = await Promise.allSettled([d.setData(SCALE), d.setData(VIEW)]);
    assert.equal(a.status, 'rejected');
    assert.equal(b.status, 'fulfilled');
    assert.deepEqual(has(d.data), { scale: false, view: true });
    assert.deepEqual(has(sent[sent.length - 1]), { scale: false, view: true });
  } finally { await d.close(); }
});
