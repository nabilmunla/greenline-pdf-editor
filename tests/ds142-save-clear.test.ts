// 0.14.2 fix (D3): the file was written, then removing the recovery copy failed -
// the save was reported as failed and the steps after it (Remove password: open the saved file
// again) never ran.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
let clearFails = 0;
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }),
  recoveryClear: async () => { if (clearFails > 0) { clearFails--; throw new Error('the recovery folder is held'); } },
  recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
  cachePut: async () => {}, docsClosed: () => {}, commit: async () => ({ size: 120, mtime: 2, inPlace: false }),
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };

test('D3: a recovery copy that cannot be removed does not turn a written save into a failed one', async () => {
  let opens = 0;
  stub(editor, {
    open: () => { opens++; return { pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }; },
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    save: () => ({ $file: { path: '/.~doc.pdf.part' } }),
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  assert.equal(opens, 1);
  clearFails = 1;
  assert.equal(await d.save('/doc.pdf', { decrypt: true }), true, 'the file was written: saved');
  assert.equal(opens, 2, 'the saved file is opened again (password removed)');
  assert.equal(d.dirty, false);
  await d.close();
});
