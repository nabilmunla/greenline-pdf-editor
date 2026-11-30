// 0.14.2 fix (D1): a save that leaves the tab dirty (a change landed while it
// was saving) kept the recovery copy whose base is the file just saved - the next engine restart
// refused it ("The file was changed meanwhile") and left the tab with no document at all.
import '../src/engine/mupdf-pre.mjs';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
const logs: string[] = [];
g.gcc = {
  renderers: 2, log: (s: string) => { logs.push(s); }, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }), recoveryClear: async () => {},
  recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
  cachePut: async () => {}, docsClosed: () => {}, commit: async () => ({ size: 120, mtime: 2, inPlace: false }),
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };
const settle = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const opened = () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: true });

test('D1 (a): a save that leaves the tab dirty drops the recovery copy based on the saved file and starts a new one', async () => {
  let writes = 0;
  let d!: InstanceType<typeof PdfDoc>;
  stub(editor, {
    open: opened, getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    writeRecovery: () => { writes++; return { base: writes === 1 ? { path: '/doc.pdf', size: 100, mtime: 1 } : { path: '/rec/x.base.pdf', size: 100, mtime: 3 } }; },
    // one more change lands while the file is being written
    save: () => { (d as unknown as { changed(): void }).changed(); return { $file: { path: '/.~doc.pdf.part' } }; },
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    d.dirty = true;
    await d.writeRecoveryNow();
    assert.equal(d.lastRecovery?.base?.path, '/doc.pdf', 'a copy of the changes against the file itself');
    assert.equal(await d.save(), true);
    await settle();
    assert.equal(d.dirty, true, 'the change made while saving is still unsaved');
    assert.notEqual(d.lastRecovery?.base?.path, '/doc.pdf', 'the copy based on the file just saved is not kept');
    assert.equal(writes, 2, 'a new recovery copy was started at once');
  } finally { mock.timers.reset(); await d.close(); }
});

test('D1 (b): a recovery copy that cannot be opened after an engine restart falls back to the file', async () => {
  const froms: unknown[] = [];
  stub(editor, {
    open: (_id: unknown, from: unknown) => {
      froms.push(from);
      if ((from as { $file: { delta?: string } }).$file.delta) throw new Error('The file was changed meanwhile');
      return opened();
    },
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: '/doc.pdf' }),
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  d.lastRecovery = { file: '/rec/x.pdf', base: { path: '/doc.pdf', size: 100, mtime: 1 } };
  froms.length = 0;
  await d.reopenAfterCrash();
  assert.ok(d.pages.length > 0, 'the tab has its pages');
  const last = (froms[froms.length - 1] as { $file: { path?: string; delta?: string } }).$file;
  assert.equal(last.path, '/doc.pdf', 'opened from the file');
  assert.equal(last.delta, undefined, 'not from the refused copy');
  assert.ok(logs.some((l) => /recovery copy/i.test(l)), 'the fallback is logged');
  await d.close();
});
