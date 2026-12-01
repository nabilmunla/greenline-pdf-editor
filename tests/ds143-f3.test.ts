// 0.14.3 F3 (#19, #78): Flatten files (the batch job) did what MuPDF's bake does - the whole form
// went (a hidden field and its value with it) and form fields on a layer were burnt in without
// their layer (a field on a layer turned off showed and printed). It now does what Flatten in the
// app does: the same code, markups and form fields.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/**
 * One page: a red square (markup); a text field "Ref" hidden (/F 2) holding "secret 42"; a text field
 * "Level" drawn blue, on the layer "Survey" which is turned off; a text field "Total" drawn green.
 */
function form(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const ocg = d.addObject({ Type: d.newName('OCG'), Name: d.newString('Survey') });
  const off = d.newArray(); off.push(ocg);
  const ocgs = d.newArray(); ocgs.push(ocg);
  d.getTrailer().get('Root').put('OCProperties', d.addObject({ OCGs: ocgs, D: { OFF: off } }));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const p = d.findPage(0);
  const annots = d.newArray(), fields = d.newArray();
  const ap = (ops: string) => { const n = d.newDictionary(); n.put('N', d.addStream(ops, { Type: d.newName('XObject'), Subtype: d.newName('Form'), BBox: [0, 0, 200, 40] })); return n; };
  const field = (name: string, rect: number[], extra: Record<string, unknown>) => {
    const w = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString(name), Rect: rect, P: p, F: 4, DA: d.newString('/Helv 10 Tf 0 g'), ...extra });
    annots.push(w); fields.push(w);
  };
  annots.push(d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Square'), Rect: [100, 600, 200, 700], C: [1, 0, 0], IC: [1, 0, 0], F: 4, NM: d.newString('sq'), AP: ap('1 0 0 rg 0 0 200 40 re f') }));
  field('Ref', [100, 500, 300, 540], { V: d.newString('secret 42'), F: 2, AP: ap('0 0 0 rg 0 0 200 40 re f') });
  field('Level', [100, 400, 300, 440], { V: d.newString('+12.50'), OC: ocg, AP: ap('0 0 1 rg 0 0 200 40 re f') });
  field('Total', [100, 300, 300, 340], { V: d.newString('480'), AP: ap('0 1 0 rg 0 0 200 40 re f') });
  p.put('Annots', annots);
  d.getTrailer().get('Root').put('AcroForm', d.addObject({ Fields: fields, DA: d.newString('/Helv 0 Tf 0 g') }));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** what a flattened file shows and keeps */
function look(bytes: Uint8Array) {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf') as mupdf.PDFDocument;
  try {
    const p = d.loadPage(0) as mupdf.PDFPage;
    const pix = p.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, false);
    const px = pix.getPixels(), w = pix.getWidth();
    // pixels of one colour inside a field's area (page y up -> picture y down)
    const count = (r: number[], test: (R: number, G: number, B: number) => boolean) => {
      let n = 0;
      for (let y = 842 - r[3]; y < 842 - r[1]; y++) for (let x = r[0]; x < r[2]; x++) { const k = (y * w + x) * 3; if (test(px[k], px[k + 1], px[k + 2])) n++; }
      return n;
    };
    const widgets = p.getWidgets().map((x) => x.getObject().get('T').asString() + '=' + x.getObject().get('V').asString() + (x.getFlags() & 2 ? ' hidden' : ''));
    const form = d.getTrailer().get('Root', 'AcroForm', 'Fields');
    const fields: string[] = [];
    if (form.isArray()) for (let i = 0; i < form.length; i++) fields.push(form.get(i).get('T').asString());
    return {
      markups: p.getAnnotations().map((a) => a.getType()),
      widgets, fields,
      red: count([100, 600, 200, 700], (R, G, B) => R > 200 && G < 60 && B < 60) > 5000,
      blue: count([100, 400, 300, 440], (R, G, B) => B > 200 && R < 60 && G < 60) > 0,
      green: count([100, 300, 300, 340], (R, G, B) => G > 200 && R < 60 && B < 60) > 5000,
    };
  } finally { d.destroy(); }
}

test('F3: Flatten files keeps the hidden field and its value, keeps a field on a layer on that layer - as Flatten in the app', () => {
  const src = form();
  const batch = look(mu.batchFlatten(src));
  assert.deepEqual(batch.markups, [], 'the square is burnt in');
  assert.ok(batch.red, 'and shows');
  assert.ok(batch.green, 'the plain field is burnt in and shows');
  assert.equal(batch.blue, false, 'the field on the layer turned off does not show');
  assert.deepEqual(batch.widgets, ['Ref=secret 42 hidden'], 'the hidden field stays a field, with its value');
  assert.deepEqual(batch.fields, ['Ref'], 'the form lists it, and only it');
  // the same as Flatten in the app (markups and form fields)
  mu.open('f3one', src);
  try {
    mu.flatten('f3one', null, { widgets: true });
    assert.deepEqual(look(mu.save('f3one', {}) as unknown as Uint8Array), batch);
  } finally { mu.close('f3one'); }
});
