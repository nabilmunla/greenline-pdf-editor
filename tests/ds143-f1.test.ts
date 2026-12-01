// 0.14.3 F1 (#11): Apply redaction with the setting "Also remove stamps, signatures and form fields
// under the black-out box". Off (the default): as before - stamps and form fields under a box stay.
// On: every markup and form field whose rectangle shares any area with a box goes, and a field that
// loses its widgets leaves the form's lists (/Fields, /CO) - no dangling entry in other programs.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/**
 * One page (PDF space, y up): a redaction mark over [100 600 300 700]; under it a stamp, a
 * signature field "Signed by" and a text field "Ref" whose widget only reaches 1 pt into the box;
 * a square and a text field "Clear" well away from it; a stamp exactly touching the box's edge.
 */
function sheet(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const font = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: font } }, 'BT /F1 14 Tf 110 650 Td (Account 4471 0093) Tj ET'));
  const p = d.findPage(0);
  const annots = d.newArray(), fields = d.newArray();
  const ap = (w: number, h: number, ops: string) => { const n = d.newDictionary(); n.put('N', d.addStream(ops, { Type: d.newName('XObject'), Subtype: d.newName('Form'), BBox: [0, 0, w, h] })); return n; };
  const add = (o: Record<string, unknown>) => { const a = d.addObject({ Type: d.newName('Annot'), P: p, F: 4, ...o }); annots.push(a); return a; };
  add({ Subtype: d.newName('Redact'), Rect: [100, 600, 300, 700], NM: d.newString('mark') });
  add({ Subtype: d.newName('Stamp'), Rect: [250, 650, 350, 720], NM: d.newString('stamp-under'), AP: ap(100, 70, '1 0 0 RG 4 w 2 2 96 66 re S') });
  add({ Subtype: d.newName('Stamp'), Rect: [300, 600, 360, 640], NM: d.newString('stamp-edge'), AP: ap(60, 40, '0 0 1 RG 2 w 1 1 58 38 re S') });
  add({ Subtype: d.newName('Square'), Rect: [400, 300, 450, 350], NM: d.newString('square-away'), C: [0, 1, 0] });
  const sig = add({ Subtype: d.newName('Widget'), FT: d.newName('Sig'), T: d.newString('Signed by'), Rect: [120, 610, 220, 640], AP: ap(100, 30, '0 g 0 0 100 30 re S') });
  const ref = add({ Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString('Ref'), V: d.newString('4471'), Rect: [299, 560, 399, 601], DA: d.newString('/Helv 10 Tf 0 g') });
  const clear = add({ Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString('Clear'), V: d.newString('kept'), Rect: [400, 100, 500, 120], DA: d.newString('/Helv 10 Tf 0 g') });
  fields.push(sig); fields.push(ref); fields.push(clear);
  p.put('Annots', annots);
  const co = d.newArray(); co.push(ref); co.push(clear);
  d.getTrailer().get('Root').put('AcroForm', d.addObject({ Fields: fields, CO: co, SigFlags: 3, DA: d.newString('/Helv 0 Tf 0 g') }));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** what the saved file has left: markups by name, fields on the page, names on /Fields and /CO */
function after(id: string) {
  const d = mupdf.Document.openDocument(mu.save(id, {}), 'application/pdf') as mupdf.PDFDocument;
  try {
    const list = d.findPage(0).get('Annots');
    const nm: string[] = [], widgets: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list.get(i).resolve();
      if (a.get('Subtype').asName() === 'Widget') widgets.push(a.get('T').asString());
      else nm.push(a.get('NM').asString());
    }
    const form = d.getTrailer().get('Root', 'AcroForm');
    const names = (a: mupdf.PDFObject) => { const out: string[] = []; if (a.isArray()) for (let i = 0; i < a.length; i++) out.push(a.get(i).get('T').asString()); return out; };
    const text = (d.loadPage(0) as mupdf.PDFPage).toStructuredText().asText();
    return { markups: nm.sort(), widgets: widgets.sort(), fields: names(form.get('Fields')).sort(), co: names(form.get('CO')).sort(), text };
  } finally { d.destroy(); }
}

test('F1: setting off (default) - Apply removes the text under the box, stamps and form fields stay', () => {
  mu.open('f1off', sheet());
  try {
    assert.equal(mu.applyRedactions('f1off', { black: true }), 1);
    const r = after('f1off');
    assert.ok(!/4471/.test(r.text), 'the text under the box is gone');
    assert.deepEqual(r.markups, ['square-away', 'stamp-edge', 'stamp-under']);
    assert.deepEqual(r.widgets, ['Clear', 'Ref', 'Signed by']);
    assert.deepEqual(r.fields, ['Clear', 'Ref', 'Signed by']);
  } finally { mu.close('f1off'); }
});

test('F1: setting on - stamps and form fields overlapping the box go, the form lists them no more; Undo brings them back', () => {
  mu.open('f1on', sheet());
  try {
    assert.equal(mu.applyRedactions('f1on', { black: true, markups: true }), 1);
    const r = after('f1on');
    assert.ok(!/4471/.test(r.text), 'the text under the box is gone');
    assert.deepEqual(r.markups, ['square-away', 'stamp-edge'], 'the stamp under the box went; the one only touching its edge and the square away from it stay');
    assert.deepEqual(r.widgets, ['Clear'], 'the signature field and the field reaching 1 pt into the box went');
    assert.deepEqual(r.fields, ['Clear'], '/AcroForm /Fields lists neither of them');
    assert.deepEqual(r.co, ['Clear'], 'nor does /CO');
    mu.undo('f1on');
    const u = after('f1on');
    assert.deepEqual(u.markups, ['mark', 'square-away', 'stamp-edge', 'stamp-under']);
    assert.deepEqual(u.widgets, ['Clear', 'Ref', 'Signed by']);
    assert.deepEqual(u.fields, ['Clear', 'Ref', 'Signed by']);
  } finally { mu.close('f1on'); }
});
