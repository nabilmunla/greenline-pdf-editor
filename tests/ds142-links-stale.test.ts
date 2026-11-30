// 0.14.2 fix (D16): the window's list of a page's
// links was kept across a crash-reopen and a reopen from the saved file, and could be read from the
// drawing engines' old copy while a failed redraw was being retried - then kept for good.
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

/** an editing engine whose document is at `ver.edit`; drawing engines that draw (and list links
 *  from) the copy they opened last, `ver.draw` */
function engines(openDraw: () => unknown = () => true) {
  const ver = { edit: 0, draw: 0 };
  let asked = 0;
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/doc.pdf' }),
    drawSnapshot: () => ({ path: '/work/draw-' + ver.edit + '.pdf' }),
    changeLinks: () => { ver.edit++; return [page(0)]; },
  });
  renderers.forEach((r) => stub(r, {
    open: async (_id: unknown, src: unknown) => { await openDraw(); ver.draw = Number(/draw-(\d+)/.exec(typeof src === 'string' ? src : JSON.stringify(src))?.[1] ?? 0); return true; },
    close: () => true,
    links: () => { asked++; return [{ rect: [0, 0, 10, 10], url: 'https://example.test/v' + ver.draw }]; },
  }));
  return { ver, asked: () => asked };
}

test('D16: after a crash-reopen the links are asked for again', async () => {
  const e = engines();
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    await d.links(0); await d.links(0);
    assert.equal(e.asked(), 1, 'cached');
    await d.reopenAfterCrash();
    await d.links(0);
    assert.equal(e.asked(), 2, 'asked again after the reopen');
  } finally { await d.close(); }
});

test('D16: after a reopen from the saved file the links are asked for again', async () => {
  const e = engines();
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    await d.links(0);
    assert.equal(e.asked(), 1);
    await (d as unknown as { reopenFrom(s: { path: string }): Promise<void> }).reopenFrom({ path: '/doc.pdf' });
    await d.links(0);
    assert.equal(e.asked(), 2, 'asked again after the reopen');
  } finally { await d.close(); }
});

test('D16: links read while a failed redraw is retried are those of the new copy, and not kept stale', async () => {
  let opens = 0, release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  // (the change's redraw fails; its retry waits until released)
  const R = renderers.length; // (opens 1..R: the load; R+1..2R: the change's redraw; then the retry)
  const e = engines(async () => { opens++; if (opens > R && opens <= 2 * R) throw new Error('a drawing engine is busy'); if (opens > 2 * R) await gate; });
  const d = new PdfDoc('/doc.pdf');
  await d.load({ path: '/doc.pdf' });
  try {
    assert.equal(e.ver.draw, 0);
    await d.links(0);
    await assert.rejects(d.content('changeLinks', { pages: [0] }), /busy/);
    // (the window draws the page now, before the retry is done)
    setTimeout(release, 30);
    const during = await d.links(0);
    await d.drawReady();
    const after = await d.links(0);
    assert.equal(e.ver.draw, 1, 'the retry gave the drawing engines the new copy');
    assert.equal(during[0].url, 'https://example.test/v1', 'read from the new copy');
    assert.equal(after[0].url, 'https://example.test/v1', 'not a stale list kept');
  } finally { release(); await d.close(); }
});
