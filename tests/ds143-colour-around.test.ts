// 0.14.3 fix (E16): a redaction box that takes the page's colour drew the page around the box at
// twice its size, uncapped - a box over a 14,400 pt page asked for a picture of 830 million pixels,
// which cannot be made, and the whole redaction failed.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

test('E16: a page-colour redaction over a whole 14,400 pt page works and leaves a grey box', () => {
  const S = 14_400;
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, S, S], 0, d.newDictionary(), `0.5 g 0 0 ${S} ${S} re f`));
  const p = d.loadPage(0) as mupdf.PDFPage;
  const r = p.createAnnotation('Redact'); r.setRect([0, 0, S, S]); r.getObject().put('GCCFill', d.newName('Auto'));
  mu.open('ca1', d.saveToBuffer('').asUint8Array().slice());
  try {
    assert.equal(mu.applyRedactions('ca1'), 1, 'the redaction is applied');
    const saved = mupdf.Document.openDocument(mu.save('ca1', {}), 'application/pdf');
    const pix = saved.loadPage(0).toPixmap(mupdf.Matrix.scale(0.01, 0.01), mupdf.ColorSpace.DeviceRGB, false);
    const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight(), n = pix.getNumberOfComponents();
    const i = (Math.floor(h / 2) * w + Math.floor(w / 2)) * n;
    const c = [px[i], px[i + 1], px[i + 2]];
    assert.ok(c.every((v) => Math.abs(v - 128) <= 8), `the box is grey: ${c.join(',')}`);
  } finally { mu.close('ca1'); }
});
