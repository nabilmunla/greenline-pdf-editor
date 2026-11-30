// 0.14.2 fix (D13): in an export, a picture that could not be drawn (a
// damaged image; a figure whose page content throws) left its picture and drawing device behind.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { FontTable, readPage } from '../src/engine/convert/extract';
import { regionPicture } from '../src/engine/convert/index';

type Fn = (this: unknown, ...a: unknown[]) => unknown;
function withSpies(spies: [object, string, (orig: Fn) => Fn][], body: () => void) {
  const saved = spies.map(([p, k]) => [p, k, Object.getOwnPropertyDescriptor(p, k)] as const);
  for (const [p, k, wrap] of spies) (p as Record<string, unknown>)[k] = wrap((p as Record<string, Fn>)[k]);
  try { body(); } finally {
    for (const [p, k, d] of saved) { if (d) Object.defineProperty(p, k, d); else delete (p as Record<string, unknown>)[k]; }
  }
}

/** one A4 page with a picture on it and a blue square */
function withPicture(): mupdf.Document {
  const d = new mupdf.PDFDocument();
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 30], false);
  pix.clear(128);
  const im = d.addImage(new mupdf.Image(pix));
  const res = d.newDictionary(), xo = d.newDictionary();
  xo.put('Im0', im); res.put('XObject', xo);
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, res, 'q 200 0 0 150 100 300 cm /Im0 Do Q 0 0 1 rg 100 100 200 100 re f'));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}

/** pictures made (at clear) and devices drawn on (at the throw), and which were let go */
function count(throwAt: [object, string], body: () => void) {
  const pix = new Set<unknown>(), dev = new Set<unknown>(), gone = new Set<unknown>();
  withSpies([
    [throwAt[0], throwAt[1], () => function (this: unknown, ...a: unknown[]) { dev.add(throwAt[0] === mupdf.DrawDevice.prototype ? this : a[0]); throw new Error('a broken picture'); }],
    [mupdf.Pixmap.prototype, 'clear', (o) => function (this: unknown, ...a) { pix.add(this); return o.apply(this, a); }],
    [mupdf.Pixmap.prototype, 'destroy', (o) => function (this: unknown, ...a) { gone.add(this); return o.apply(this, a); }],
    [mupdf.DrawDevice.prototype, 'destroy', (o) => function (this: unknown, ...a) { gone.add(this); return o.apply(this, a); }],
  ], body);
  assert.ok(pix.size >= 1 && dev.size >= 1, 'a picture was drawn');
  assert.equal([...pix].filter((x) => gone.has(x)).length, pix.size, 'every picture is let go');
  assert.equal([...dev].filter((x) => gone.has(x)).length, dev.size, 'every device is let go');
}

test('D13: a picture on the page that cannot be drawn is left out and let go (extract picFrom)', () => {
  const doc = withPicture();
  let pics = 0;
  count([mupdf.DrawDevice.prototype, 'fillImage'], () => {
    const pm = readPage(doc, 0, new FontTable(), { pictures: true, dpi: 150 });
    pics = pm.pics.filter((p) => !p.data).length;
  });
  assert.ok(pics >= 1, 'the picture is left out');
});

test('D13: a figure whose page cannot be drawn gives no picture and is let go (regionPicture)', () => {
  const doc = withPicture();
  let r: unknown = 'not called';
  count([mupdf.PDFPage.prototype, 'run'], () => { r = regionPicture(doc, 0, [100, 100, 300, 200], 200); });
  assert.equal(r, null);
});
