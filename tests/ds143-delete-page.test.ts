// 0.14.3 fix (E8): deleting a page. (a) A page tree that lists one page object twice: deleting one
// of the two slots took the page for gone - its form fields left the form and the named places to it
// were dropped, while the page itself stayed. (b) A link on a kept page to the deleted page: the
// link must not keep the deleted page (and its text) alive in the saved file.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function arr(d: mupdf.PDFDocument, xs: (number | mupdf.PDFObject)[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }

/** one page object listed twice in /Kids, with a text field and a named place to it */
function twice(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Gate house) Tj ET'));
  const pageObj = d.findPage(0);
  const w = d.addObject(d.newDictionary());
  w.put('Type', d.newName('Annot')); w.put('Subtype', d.newName('Widget')); w.put('FT', d.newName('Tx'));
  w.put('T', d.newString('checked_by')); w.put('V', d.newString('initials'));
  w.put('Rect', arr(d, [100, 500, 300, 530])); w.put('P', pageObj);
  pageObj.put('Annots', arr(d, [w]));
  const root = d.getTrailer().get('Root');
  const form = d.newDictionary(); form.put('Fields', arr(d, [w])); root.put('AcroForm', form);
  const dests = d.newDictionary(); dests.put('Names', arr(d, [d.newString('gate'), arr(d, [pageObj, d.newName('Fit')])]));
  const names = d.newDictionary(); names.put('Dests', dests); root.put('Names', names);
  const pages = root.get('Pages');
  pages.get('Kids').push(pageObj);
  pages.put('Count', 2);
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E8 (a): one page object in two slots, one slot deleted: its field and named place stay', () => {
  mu.open('dp1', twice());
  try {
    assert.equal(mu.pageInfos('dp1').length, 2);
    mu.deletePages('dp1', [1]);
    assert.equal(mu.pageInfos('dp1').length, 1);
    const saved = mupdf.Document.openDocument(mu.save('dp1', {}), 'application/pdf').asPDF()!;
    const root = saved.getTrailer().get('Root');
    const fields = root.get('AcroForm').get('Fields');
    assert.ok(fields.isArray() && fields.length === 1, 'the field is still on the form');
    assert.equal(fields.get(0).get('T').asString(), 'checked_by');
    const an = saved.findPage(0).get('Annots');
    assert.ok(an.isArray() && an.length === 1, 'the field is still on the page');
    const nm = root.get('Names').get('Dests').get('Names');
    assert.ok(nm.isArray() && nm.length === 2 && nm.get(0).asString() === 'gate', 'the named place stays');
  } finally { mu.close('dp1'); }
});

/** page 1 has a link to page 2; page 2 says "Bay 7 levels" */
function linked(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Index) Tj ET'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Bay 7 levels) Tj ET'));
  const p1 = d.findPage(0), p2 = d.findPage(1);
  const link = d.addObject(d.newDictionary());
  link.put('Type', d.newName('Annot')); link.put('Subtype', d.newName('Link'));
  link.put('Rect', arr(d, [70, 695, 150, 718])); link.put('Dest', arr(d, [p2, d.newName('Fit')]));
  const link2 = d.addObject(d.newDictionary());
  link2.put('Type', d.newName('Annot')); link2.put('Subtype', d.newName('Link'));
  link2.put('Rect', arr(d, [70, 600, 150, 618]));
  const act = d.newDictionary(); act.put('S', d.newName('GoTo')); act.put('D', arr(d, [p2, d.newName('Fit')])); link2.put('A', act);
  p1.put('Annots', arr(d, [link, link2]));
  // (and a bookmark to page 2)
  const ol = d.addObject(d.newDictionary());
  const item = d.addObject(d.newDictionary());
  item.put('Title', d.newString('Bay 7')); item.put('Parent', ol); item.put('Dest', arr(d, [p2, d.newName('Fit')]));
  ol.put('Type', d.newName('Outlines')); ol.put('First', item); ol.put('Last', item); ol.put('Count', 1);
  d.getTrailer().get('Root').put('Outlines', ol);
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E8 (b): links to a deleted page do not keep it in the saved file', () => {
  mu.open('dp2', linked());
  try {
    mu.deletePages('dp2', [1]);
    const bytes = mu.save('dp2', {});
    const saved = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF()!;
    assert.equal(saved.countPages(), 1);
    const pageRefs = new Set([saved.findPage(0).asIndirect()]);
    for (let i = 1; i < saved.countObjects(); i++) {
      const ob = saved.newIndirect(i, 0);
      if (!ob.isStream()) continue;
      const s = ob.readStream().asString();
      assert.ok(!s.includes('Bay 7 levels'), 'no stream holds the deleted page\'s text (object ' + i + ')');
    }
    const target = (d: mupdf.PDFObject) => { const v = d.isIndirect() ? d.resolve() : d; return v.isArray() && v.length ? v.get(0) : null; };
    const an = saved.findPage(0).get('Annots');
    for (let j = 0; an.isArray() && j < an.length; j++) {
      const a = an.get(j).resolve();
      for (const t of [target(a.get('Dest')), a.get('A').isDictionary() ? target(a.get('A').get('D')) : null]) {
        if (t && t.isIndirect()) assert.ok(pageRefs.has(t.asIndirect()), 'a link points at a page that is not there');
      }
    }
    const ol = saved.getTrailer().get('Root').get('Outlines');
    for (let it = ol.isDictionary() ? ol.get('First') : null, k = 0; it && it.isDictionary() && k < 50; it = it.get('Next'), k++) {
      const t = target(it.get('Dest'));
      if (t && t.isIndirect()) assert.ok(pageRefs.has(t.asIndirect()), 'a bookmark points at a page that is not there');
    }
  } finally { mu.close('dp2'); }
});
