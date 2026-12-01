// 0.14.3 fix (E17): in an export, every picture MuPDF handed the page reader was kept for good: the
// wrapper takes its own reference (mupdf.js `new Image(ptr)` keeps it), and the reader switched off
// the only release (its finalizer) - believing the picture borrowed.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { FontTable, readPage } from '../src/engine/convert/extract';
import '../src/engine/mu';
import { gcEveryForTests, guardMupdf, mupdfCalls } from '../src/engine/mupdf-guard';

// (as the engine host does: the guard counts the calls the collection hook goes by)
guardMupdf(mupdf);

type Fn = (this: unknown, ...a: unknown[]) => unknown;
function withSpies(spies: [object, string, (orig: Fn) => Fn][], body: () => void) {
  const saved = spies.map(([p, k]) => [p, k, Object.getOwnPropertyDescriptor(p, k)] as const);
  for (const [p, k, wrap] of spies) (p as Record<string, unknown>)[k] = wrap((p as Record<string, Fn>)[k]);
  try { body(); } finally {
    for (const [p, k, d] of saved) { if (d) Object.defineProperty(p, k, d); else delete (p as Record<string, unknown>)[k]; }
  }
}

/** one A4 page with a picture on it and a blue square (as ds142-export-leaks) */
function withPicture(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 30], false);
  pix.clear(128);
  const im = d.addImage(new mupdf.Image(pix));
  const res = d.newDictionary(), xo = d.newDictionary();
  xo.put('Im0', im); res.put('XObject', xo);
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, res, 'q 200 0 0 150 100 300 cm /Im0 Do Q 0 0 1 rg 100 100 200 100 re f'));
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E17: the picture handed to the page reader is let go', () => {
  const doc = mupdf.Document.openDocument(withPicture(), 'application/pdf');
  let gone = 0;
  withSpies([[mupdf.Image.prototype, 'destroy', (o) => function (this: unknown, ...a) { gone++; return o.apply(this, a); }]], () => {
    readPage(doc, 0, new FontTable(), { pictures: false, dpi: 150 });
  });
  assert.equal(gone, 1, 'one picture let go');
});

test('E17: 300 reads, collected every 50 calls, document reopened every 50 - no double free', async () => {
  const bytes = withPicture();
  gcEveryForTests(50);
  const c0 = mupdfCalls().collections;
  try {
    let doc = mupdf.Document.openDocument(bytes, 'application/pdf');
    for (let k = 0; k < 300; k++) {
      if (k && k % 50 === 0) { doc.destroy(); doc = mupdf.Document.openDocument(bytes, 'application/pdf'); await new Promise((r) => setImmediate(r)); }
      const pm = readPage(doc, 0, new FontTable(), { pictures: k % 2 === 0, dpi: 72 });
      assert.ok(pm.fills.length >= 1);
    }
    await new Promise((r) => setImmediate(r));
    const pix = doc.loadPage(0).toPixmap(mupdf.Matrix.scale(0.2, 0.2), mupdf.ColorSpace.DeviceRGB, false);
    assert.ok(pix.getWidth() > 0, 'the page still draws');
    assert.ok(mupdfCalls().collections > c0, 'collections were made');
    doc.destroy();
  } finally { gcEveryForTests(0); }
});
