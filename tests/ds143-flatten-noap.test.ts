// 0.14.3 fix (E6): Flatten burnt in a markup that came with no appearance (/AP) as nothing - MuPDF's
// update() alone makes none - and then deleted it; and a markup MuPDF cannot draw at all (a
// /Projection with a comment) was deleted with its comment. Now the appearance is made first, and
// a markup that is not burnt in stays.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function arr(d: mupdf.PDFDocument, xs: number[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }

/** a page with a red filled /Square and a /Projection with a comment, neither with an /AP */
function noAp(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const pageObj = d.findPage(0);
  const annots = d.newArray();
  const sq = d.addObject(d.newDictionary());
  sq.put('Type', d.newName('Annot')); sq.put('Subtype', d.newName('Square'));
  sq.put('Rect', arr(d, [100, 100, 300, 300])); sq.put('C', arr(d, [1, 0, 0])); sq.put('IC', arr(d, [1, 0, 0])); sq.put('F', 4);
  sq.put('P', pageObj);
  annots.push(sq);
  const pj = d.addObject(d.newDictionary());
  pj.put('Type', d.newName('Annot')); pj.put('Subtype', d.newName('Projection'));
  pj.put('Rect', arr(d, [350, 600, 450, 700])); pj.put('Contents', d.newString('Check the slab edge at grid C')); pj.put('F', 4);
  pj.put('P', pageObj);
  annots.push(pj);
  pageObj.put('Annots', annots);
  return d.saveToBuffer('').asUint8Array().slice();
}

function redIn(d: mupdf.Document, withAnnots: boolean): number {
  const page = d.loadPage(0);
  const pix = withAnnots ? page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true) : (() => {
    const p = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, page.getBounds(), false);
    p.clear(255);
    const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, p);
    page.runPageContents(dev, mupdf.Matrix.identity);
    dev.close();
    return p;
  })();
  const px = pix.getPixels();
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i] > 200 && px[i + 1] < 80 && px[i + 2] < 80) n++;
  return n;
}

test('E6: a markup with no /AP is burnt in; one that cannot be drawn stays with its comment', () => {
  mu.open('fn1', noAp());
  try {
    mu.flatten('fn1', null);
    const saved = mupdf.Document.openDocument(mu.save('fn1', {}), 'application/pdf').asPDF()!;
    const annots = saved.findPage(0).get('Annots');
    const kinds: string[] = [];
    for (let i = 0; annots.isArray() && i < annots.length; i++) kinds.push(annots.get(i).get('Subtype').asName());
    assert.deepEqual(kinds, ['Projection'], 'the square is gone from /Annots, the projection stays');
    assert.equal(annots.get(0).get('Contents').asString(), 'Check the slab edge at grid C');
    assert.ok(redIn(saved, false) > 30000, 'the red square is in the page content');
  } finally { mu.close('fn1'); }
});
