// 0.14.3 fix (E3): after an engine restart the tab is opened again from its recovery copy (a base
// file + the changes) - without the base's time, so a base saved over meanwhile (same size or
// longer) was not noticed and the changes were spliced onto another file.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const g = globalThis as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.gcc = {
  renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
  dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }), recoveryClear: async () => {},
  recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
  cachePut: async () => {}, docsClosed: () => {},
};

const { renderers, editor } = await import('../src/ui/engines');
const { PdfDoc } = await import('../src/ui/doc');
const { VFile } = await import('../src/engine/files');
type Fn = (...a: unknown[]) => unknown;
const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || [])); }; };
const opened = () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: true });

test('E3: reopening from a recovery copy sends the base\'s time with it', async () => {
  const froms: unknown[] = [];
  stub(editor, {
    open: (_id: unknown, from: unknown) => { froms.push(from); return opened(); },
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: '/doc.pdf' }),
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    d.lastRecovery = { file: '/rec/x.pdf', base: { path: '/doc.pdf', size: 100, mtime: 1234 } };
    froms.length = 0;
    await d.reopenAfterCrash();
    const last = (froms[froms.length - 1] as { $file: { path?: string; delta?: string; mtime?: number } }).$file;
    assert.equal(last.delta, '/rec/x.pdf');
    assert.equal(last.mtime, 1234, 'the base\'s time goes with it');
  } finally { await d.close(); }
});

test('E3: a base whose time is not the one the changes were written against is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds143-mtime-'));
  const base = path.join(dir, 'Store Annex.pdf');
  const delta = path.join(dir, 'changes.bin');
  fs.writeFileSync(base, '%PDF-1.7\n' + 'x'.repeat(200));
  fs.writeFileSync(delta, 'more');
  const st = fs.statSync(base);
  assert.throws(() => new VFile({ path: base, size: st.size, delta, mtime: st.mtimeMs + 5000 }), /changed meanwhile/);
  const ok = new VFile({ path: base, size: st.size, delta, mtime: st.mtimeMs });
  ok.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
