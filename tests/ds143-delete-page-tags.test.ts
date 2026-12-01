// 0.14.3 fix (E8b-2): deleting one slot of a page object listed twice in the page tree kept the
// page, but its tags (/StructTreeRoot, /MarkInfo) were left out of the catalogue as if a page had
// gone. Only pages that really leave the document count.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/** a tagged file: one page, or one page object listed twice (`twice`), or two pages */
function tagged(twice: boolean): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Plant room) Tj ET'));
  if (!twice) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Roof plan) Tj ET'));
  const root = d.getTrailer().get('Root');
  const st = d.addObject(d.newDictionary()); st.put('Type', d.newName('StructTreeRoot'));
  root.put('StructTreeRoot', st);
  const mi = d.newDictionary(); mi.put('Marked', true); root.put('MarkInfo', mi);
  if (twice) {
    const pages = root.get('Pages');
    pages.get('Kids').push(d.findPage(0));
    pages.put('Count', 2);
  }
  return d.saveToBuffer('').asUint8Array().slice();
}
const rootAfter = (id: string) => mupdf.Document.openDocument(mu.save(id, {}), 'application/pdf').asPDF()!.getTrailer().get('Root');

test('E8b-2: one page object in two slots, one slot deleted - the tags stay', () => {
  mu.open('tg1', tagged(true));
  try {
    assert.equal(mu.pageInfos('tg1').length, 2);
    mu.deletePages('tg1', [1]);
    assert.equal(mu.pageInfos('tg1').length, 1);
    const root = rootAfter('tg1');
    assert.ok(root.get('StructTreeRoot').isDictionary(), 'the tags stay');
    assert.ok(root.get('MarkInfo').isDictionary(), 'MarkInfo stays');
  } finally { mu.close('tg1'); }
});

test('E8b-2: a page that really goes - the tags are left out, as before', () => {
  mu.open('tg2', tagged(false));
  try {
    mu.deletePages('tg2', [1]);
    assert.ok(rootAfter('tg2').get('StructTreeRoot').isNull(), 'the tags go with the page');
  } finally { mu.close('tg2'); }
});
