// 0.14.3 fix (E7): editing a line of text applies a redaction over it, and MuPDF's redaction also
// deletes the text boxes (/FreeText) and links (/Link) it touches - a hyperlinked sheet reference
// lost its link, a comment box over the line was gone, after only a text edit.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function arr(d: mupdf.PDFDocument, xs: number[]) { const a = d.newArray(); for (const x of xs) a.push(x); return a; }

/** "Level 02 plan" with a link and a text box over it */
function page(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, 'BT /F1 18 Tf 72 700 Td (Level 02 plan) Tj ET'));
  const pageObj = d.findPage(0);
  const annots = d.newArray();
  const link = d.addObject(d.newDictionary());
  link.put('Type', d.newName('Annot')); link.put('Subtype', d.newName('Link'));
  link.put('Rect', arr(d, [70, 695, 200, 718])); link.put('Border', arr(d, [0, 0, 0]));
  const act = d.newDictionary(); act.put('S', d.newName('URI')); act.put('URI', d.newString('https://example.invalid/level-02'));
  link.put('A', act);
  annots.push(link);
  const ft = d.addObject(d.newDictionary());
  ft.put('Type', d.newName('Annot')); ft.put('Subtype', d.newName('FreeText'));
  ft.put('Rect', arr(d, [60, 690, 220, 725])); ft.put('Contents', d.newString('see revision note'));
  ft.put('DA', d.newString('0 0 1 rg /Helv 10 Tf')); ft.put('F', 4); ft.put('P', pageObj);
  annots.push(ft);
  pageObj.put('Annots', annots);
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E7: editing the line keeps the link and the text box over it', () => {
  mu.open('et1', page());
  try {
    const line = mu.textBlocks('et1', 0)[0].lines[0];
    assert.match(line.text, /Level 02 plan/);
    mu.replaceText('et1', 0, [line.bbox], 'Level 03 plan', line.origin, { size: line.size, color: line.color });
    const saved = mupdf.Document.openDocument(mu.save('et1', {}), 'application/pdf').asPDF()!;
    const annots = saved.findPage(0).get('Annots');
    const kinds: string[] = [];
    for (let i = 0; annots.isArray() && i < annots.length; i++) kinds.push(annots.get(i).get('Subtype').asName());
    assert.deepEqual(kinds.sort(), ['FreeText', 'Link'], 'both still there');
    const links = saved.loadPage(0).getLinks();
    assert.equal(links.length, 1);
    assert.equal(links[0].getURI(), 'https://example.invalid/level-02');
    assert.match(saved.loadPage(0).toStructuredText().asText(), /Level 03 plan/);
  } finally { mu.close('et1'); }
});
