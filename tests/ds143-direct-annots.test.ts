// 0.14.3 fix (E9): markups stored straight in the page's /Annots (direct dictionaries, no object
// number of their own) all had id 0 - a change to one went to whichever came first. They are listed
// as locked now, and changing one by that id is refused; Flatten still burns them in.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function arr(d: mupdf.PDFDocument, xs: number[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }

/** two direct /Square dictionaries in /Annots, red and blue, each with its appearance */
function direct(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const pageObj = d.findPage(0);
  const annots = d.newArray();
  for (const [r, c] of [[[100, 100, 200, 200], [1, 0, 0]], [[300, 100, 400, 200], [0, 0, 1]]] as [number[], number[]][]) {
    const a = d.newDictionary();
    a.put('Type', d.newName('Annot')); a.put('Subtype', d.newName('Square'));
    a.put('Rect', arr(d, r)); a.put('C', arr(d, c)); a.put('IC', arr(d, c)); a.put('F', 4);
    const ap = d.addStream(`${c.join(' ')} rg 0 0 100 100 re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] });
    const apd = d.newDictionary(); apd.put('N', ap); a.put('AP', apd);
    annots.push(a);
  }
  pageObj.put('Annots', annots);
  return d.saveToBuffer('').asUint8Array().slice();
}

function colourIn(d: mupdf.Document, rgb: (r: number, g: number, b: number) => boolean): number {
  const page = d.loadPage(0);
  const p = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, page.getBounds(), false);
  p.clear(255);
  const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, p);
  page.runPageContents(dev, mupdf.Matrix.identity);
  dev.close();
  const px = p.getPixels();
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (rgb(px[i], px[i + 1], px[i + 2])) n++;
  return n;
}

test('E9 gate: both direct markups are listed with id 0', () => {
  mu.open('da0', direct());
  try {
    const list = mu.annots('da0', 0).filter((a) => a.type === 'Square');
    assert.equal(list.length, 2);
    assert.deepEqual(list.map((a) => a.id), [0, 0]);
  } finally { mu.close('da0'); }
});

test('E9: direct markups are locked, deleting by id 0 deletes nothing, Flatten burns both in', () => {
  mu.open('da1', direct());
  try {
    const list = mu.annots('da1', 0).filter((a) => a.type === 'Square');
    assert.deepEqual(list.map((a) => a.locked), [true, true], 'listed as locked');
    mu.deleteAnnots('da1', [{ page: 0, id: 0 }]);
    assert.equal(mu.annots('da1', 0).filter((a) => a.type === 'Square').length, 2, 'nothing deleted');
    assert.throws(() => mu.updateAnnots('da1', [{ page: 0, id: 0, patch: { color: [0, 1, 0] } as never }]), /can't be changed here/);
    mu.flatten('da1', null);
    const saved = mupdf.Document.openDocument(mu.save('da1', {}), 'application/pdf').asPDF()!;
    const an = saved.findPage(0).get('Annots');
    assert.ok(!an.isArray() || an.length === 0, 'both gone from /Annots');
    assert.ok(colourIn(saved, (r, g, b) => r > 200 && g < 80 && b < 80) > 8000, 'red burnt in');
    assert.ok(colourIn(saved, (r, g, b) => b > 200 && r < 80 && g < 80) > 8000, 'blue burnt in');
  } finally { mu.close('da1'); }
});
