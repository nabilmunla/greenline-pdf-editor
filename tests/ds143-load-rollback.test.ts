// 0.14.3 fix (E18): a file that failed after the editing engine opened it (reading its data, its
// history, opening it in the drawing engines) stayed open in every engine - nothing closed it, as
// the tab was never made.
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

test('E18: getData throws while opening - load rejects, and the file is closed in the editor and both drawing engines', async () => {
  const closed: string[] = [];
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => { throw new Error('a damaged settings entry'); },
    history: () => ({ undo: [], redo: [] }), noteChange: () => true,
    close: (id) => { closed.push('edit ' + id); return true; },
  });
  renderers.forEach((r, i) => stub(r, { open: () => true, close: (id) => { closed.push(`render${i} ${id}`); return true; } }));
  const d = new PdfDoc('/Pump room.pdf');
  await assert.rejects(d.load({ path: '/Pump room.pdf' }), /damaged settings/);
  assert.deepEqual(closed.sort(), [`edit ${d.id}`, `render0 ${d.id}`, `render1 ${d.id}`]);
});
