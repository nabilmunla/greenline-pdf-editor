// 0.14.2 fix (D9): the OCR page picture was drawn at 200 dpi whatever the
// page's size (a 3370 x 101100 pt strip: 2.6 billion pixels), and when drawing threw, the page, the
// picture and the drawing device were never let go.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as scan from '../src/engine/convert/scan';
import { FontTable, readPage } from '../src/engine/convert/extract';

const ocrScale = (scan as unknown as { ocrScale?: (w: number, h: number) => number }).ocrScale;
const ocr = { words: [{ text: 'Quantities', box: [100, 100, 220, 118], conf: 90 }], angle: 0 };
const opts = { format: 'xlsx' } as never;

function onePage(w: number, h: number): mupdf.Document {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, w, h], 0, d.newDictionary(), '2 w 50 50 m 1000 50 l S'));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}

test('D9: ocrScale keeps 200 dpi up to A0', () => {
  assert.equal(typeof ocrScale, 'function', 'scan.ts exports ocrScale');
  assert.equal(ocrScale!(2384, 3370), 200 / 72);
  assert.equal(ocrScale!(595, 842), 200 / 72);
});

test('D9: a 3370 x 101100 pt page is read with a picture of at most 64 million pixels', () => {
  assert.equal(typeof ocrScale, 'function', 'scan.ts exports ocrScale');
  const doc = onePage(3370, 101100);
  const fonts = new FontTable();
  const pm = readPage(doc, 0, fonts, { pictures: false, dpi: 150 });
  const sizes: number[] = [];
  const P = mupdf.Pixmap.prototype as unknown as { clear: (...a: unknown[]) => void };
  const clear = P.clear;
  P.clear = function (this: mupdf.Pixmap, ...a: unknown[]) { sizes.push(this.getWidth() * this.getHeight()); return clear.apply(this, a); };
  try {
    const out = scan.ocrPage(doc, pm, ocr, fonts, opts);
    assert.ok(out.words.length >= 1, 'the page is read');
  } finally { P.clear = clear; }
  assert.ok(sizes.length >= 1, 'a picture was drawn');
  for (const n of sizes) assert.ok(n <= 64e6, `a picture of ${n} pixels`);
});

test('D9: when drawing the page throws, the page, the picture and the device are let go', () => {
  const real = onePage(595, 842);
  const fonts = new FontTable();
  const pm = readPage(real, 0, fonts, { pictures: false, dpi: 150 });
  let pages = 0;
  const doc = { loadPage: (i: number) => { const p = real.loadPage(i); const d = p.destroy.bind(p); p.destroy = () => { pages++; d(); }; p.run = () => { throw new Error('a broken content stream'); }; return p; } } as unknown as mupdf.Document;
  const made = { pix: 0, dev: 0 }, gone = { pix: 0, dev: 0 };
  const PX = mupdf.Pixmap.prototype as unknown as { clear: (...a: unknown[]) => void; destroy: () => void };
  const DV = mupdf.DrawDevice.prototype as unknown as { close: () => void; destroy: () => void };
  const saved = { clear: PX.clear, pd: Object.getOwnPropertyDescriptor(PX, 'destroy'), dd: Object.getOwnPropertyDescriptor(DV, 'destroy'), close: DV.close };
  const pd = PX.destroy, dd = DV.destroy;
  PX.clear = function (this: unknown, ...a: unknown[]) { made.pix++; return saved.clear.apply(this, a); };
  PX.destroy = function (this: unknown) { gone.pix++; return pd.call(this); };
  DV.destroy = function (this: unknown) { gone.dev++; return dd.call(this); };
  // (a device is made right after the picture: counted from the picture's clear - no constructor to spy on)
  try {
    scan.ocrPage(doc, pm, ocr, fonts, opts);
  } finally {
    PX.clear = saved.clear;
    if (saved.pd) Object.defineProperty(PX, 'destroy', saved.pd); else delete (PX as { destroy?: unknown }).destroy;
    if (saved.dd) Object.defineProperty(DV, 'destroy', saved.dd); else delete (DV as { destroy?: unknown }).destroy;
  }
  made.dev = made.pix;
  assert.equal(made.pix, 1, 'one picture made');
  assert.equal(gone.pix, made.pix, 'the picture is let go');
  assert.equal(gone.dev, made.dev, 'the device is let go');
  assert.equal(pages, 1, 'the page is let go');
});
