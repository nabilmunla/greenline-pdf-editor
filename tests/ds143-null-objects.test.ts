// 0.14.3 fix (E13): reading through an object that is not there. In MuPDF.js 1.28 the null object
// has no document, so .get() / .resolve() on it threw a TypeError: a `null` entry or a reference to
// a missing object in /AS, in /Annots or as /Resources failed the whole operation.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';
import { PAPERS } from '../src/engine/printlayout';

function arr(d: mupdf.PDFDocument, xs: (number | mupdf.PDFObject)[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }
const bytes = (d: mupdf.PDFDocument) => d.saveToBuffer('').asUint8Array().slice();
function onePage(content = 'BT /F1 18 Tf 72 700 Td (Ground floor) Tj ET') {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, content));
  return d;
}

test('E13 (a): /AS with a null entry - hiding a layer and saving the layer state works', () => {
  const d = onePage();
  const ocg = d.addObject(d.newDictionary());
  ocg.put('Type', d.newName('OCG')); ocg.put('Name', d.newString('Setting out'));
  const usage = d.newDictionary(); usage.put('Event', d.newName('Print')); usage.put('OCGs', arr(d, [ocg])); usage.put('Category', arr(d, [d.newName('Print')]));
  const as = d.newArray(); as.push(d.newNull()); as.push(usage);
  const dd = d.newDictionary(); dd.put('Order', arr(d, [ocg])); dd.put('AS', as);
  const ocp = d.newDictionary(); ocp.put('OCGs', arr(d, [ocg])); ocp.put('D', dd);
  d.getTrailer().get('Root').put('OCProperties', ocp);
  mu.open('no1', bytes(d));
  try {
    const ls = mu.layers('no1');
    assert.equal(ls.length, 1);
    assert.equal(mu.setLayersShown('no1', { [ls[0].num]: false }), true);
    assert.ok(mu.saveLayerState('no1'), 'the layer state is saved');
    assert.equal(mu.layers('no1')[0].on, false);
  } finally { mu.close('no1'); }
});

/** a page whose /Annots holds null, a reference to a missing object, and a real red square */
function nullAnnots(): Uint8Array {
  const d = onePage();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const sq = d.addObject(d.newDictionary());
  sq.put('Type', d.newName('Annot')); sq.put('Subtype', d.newName('Square'));
  sq.put('Rect', arr(d, [100, 100, 200, 200])); sq.put('C', arr(d, [1, 0, 0]));
  const an = d.newArray(); an.push(d.newNull()); an.push(d.newIndirect(99)); an.push(sq);
  d.findPage(0).put('Annots', an);
  return bytes(d);
}

test('E13 (b): /Annots [null 99 0 R <square>] - delete the page, batch flatten and print work', () => {
  const src = nullAnnots();
  mu.open('no2', src);
  try {
    assert.ok(mu.printFile('no2', { pages: [0], paper: PAPERS[0], orient: 'auto', scale: 'fit', margin: 10, markups: true }), 'printed');
    mu.deletePages('no2', [0]);
    assert.equal(mu.pageInfos('no2').length, 1);
  } finally { mu.close('no2'); }
  const flat = mu.batchFlatten(src);
  assert.ok(flat.length > 0, 'batch flatten made a file');
});

test('E13 (c): a page whose /Resources is a missing object - added text is on the page', () => {
  const d = onePage('');
  d.findPage(0).put('Resources', d.newIndirect(99));
  mu.open('no3', bytes(d));
  try {
    mu.addText('no3', 0, 'Survey mark', [100, 300], { size: 12, color: [0, 0, 0] } as never);
    const saved = mupdf.Document.openDocument(mu.save('no3', {}), 'application/pdf');
    assert.match(saved.loadPage(0).toStructuredText().asText(), /Survey mark/);
  } finally { mu.close('no3'); }
});
