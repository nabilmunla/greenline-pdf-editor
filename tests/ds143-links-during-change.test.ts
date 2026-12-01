// 0.14.3 fix (E20): a page's links asked for while a change's own redraw was under way were read
// from the drawing engines' old copy and kept under the new content's key.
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

test('E20: links asked for while a change is being drawn wait for the new copy', async () => {
  const ver = { edit: 0, draw: 0 };
  const calls: string[] = [];
  let hold = false, reached: () => void = () => {}, release: () => void = () => {};
  const atSnapshot = new Promise<void>((r) => { reached = r; });
  const gate = new Promise<void>((r) => { release = r; });
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: async () => {
      const v = ver.edit;
      if (hold) { calls.push('snapshot held'); reached(); await gate; calls.push('snapshot released'); }
      return { path: '/work/draw-' + v + '.pdf' };
    },
    changeLinks: () => { ver.edit++; return [page(0)]; },
  });
  renderers.forEach((r) => stub(r, {
    open: async (_id: unknown, src: unknown) => { ver.draw = Number(/draw-(\d+)/.exec(typeof src === 'string' ? src : JSON.stringify(src))?.[1] ?? 0); calls.push('open v' + ver.draw); return true; },
    close: () => true,
    links: () => { calls.push('links v' + ver.draw); return [{ rect: [0, 0, 10, 10], url: 'https://example.test/v' + ver.draw }]; },
  }));
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    await d.links(0);
    hold = true;
    const change = d.content('changeLinks', { pages: [0] });
    await atSnapshot;
    const asked = d.links(0);
    await new Promise((r) => setTimeout(r, 30));
    const early = calls.slice(calls.indexOf('snapshot held'));
    assert.ok(!early.some((c) => c.startsWith('links')), 'the renderer was asked for links before the new copy was open: ' + early.join(', '));
    release();
    await change;
    const l = await asked;
    assert.equal(l[0].url, 'https://example.test/v1', 'the list is the new copy\'s');
    const after = await d.links(0);
    assert.equal(after[0].url, 'https://example.test/v1', 'no stale list kept');
  } finally { release(); await d.close(); }
});
