// 0.14.2 fix (D2): Save As onto the open file under another spelling (case,
// / or \) was taken for another file - a full rewrite instead of the changes only, no reopen when
// another program held the file, and drawing engines left reading a file overwritten under them.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
let inPlace = false;
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }), recoveryClear: async () => {},
  recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
  cachePut: async () => {}, docsClosed: () => {}, commit: async () => ({ size: 120, mtime: 2, inPlace }),
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
// (Windows paths: compared as Windows does, whatever system the tests run on)
(await import('../src/ui/dlgutil')).setPathPlatform('win32');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };
const FILE = 'C:\\Jobs\\A\\plan.pdf';

function setup() {
  const seen = { opens: 0, saveOpts: [] as { incremental?: boolean }[], snapshots: 0 };
  stub(editor, {
    open: () => { seen.opens++; return { pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }; },
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: FILE }),
    save: (_id: unknown, o: unknown) => { seen.saveOpts.push(o as { incremental?: boolean }); return { $file: { path: 'C:\\Jobs\\A\\.~plan.pdf.part' } }; },
    drawSnapshot: () => { seen.snapshots++; return { path: FILE }; },
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  return seen;
}

test('D2: Save As to the same file under another spelling, held by another program: changes only, opened again', async () => {
  const seen = setup();
  inPlace = true;
  const d = new PdfDoc(FILE);
  await d.load({ path: FILE });
  assert.equal(seen.opens, 1);
  assert.equal(await d.save('c:/jobs/a/PLAN.pdf'), true);
  assert.equal(seen.saveOpts[0]?.incremental, true, 'saved as the same file: only the changes');
  assert.equal(seen.opens, 2, 'the file overwritten in place is opened again');
  await d.close();
});

test('D2: Save As to the same file under another spelling: the drawing engines are not left on the old copy', async () => {
  const seen = setup();
  inPlace = false;
  const d = new PdfDoc(FILE);
  await d.load({ path: FILE });
  assert.equal(await d.save('c:/jobs/a/PLAN.pdf'), true);
  seen.snapshots = 0;
  await d.reopenIn(renderers[0]);
  assert.equal(seen.snapshots, 1, 'a restarted drawing engine gets a fresh copy, not the file saved over');
  await d.close();
});
