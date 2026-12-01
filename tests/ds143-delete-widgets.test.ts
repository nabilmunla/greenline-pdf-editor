// 0.14.3 fix (E27): deleting the last widget of a form field left the empty field on the form's
// list (/Fields) and in the calculation order (/CO): other programs still listed it.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/** a radio group R with widgets A and B, also in the calculation order; a text field T1 */
function formPdf(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const p = d.findPage(0);
  const fields = d.newArray(), annots = d.newArray();
  const onAP = (name: string) => { const n = d.newDictionary(); n.put(name, d.addStream('0 g 2 2 10 10 re f', { BBox: [0, 0, 14, 14], Subtype: d.newName('Form') })); n.put('Off', d.addStream('', { BBox: [0, 0, 14, 14], Subtype: d.newName('Form') })); const ap = d.newDictionary(); ap.put('N', n); return ap; };
  const grp = d.addObject({ FT: d.newName('Btn'), Ff: (1 << 15) | (1 << 14), T: d.newString('R'), V: d.newName('B'), Kids: [] });
  for (const [k, nm] of [[0, 'A'], [1, 'B']] as const) {
    const w = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), Rect: [100 + k * 40, 700, 114 + k * 40, 714], Parent: grp, P: p, F: 4, AS: d.newName(nm === 'B' ? 'B' : 'Off'), AP: onAP(nm) });
    grp.get('Kids').push(w); annots.push(w);
  }
  fields.push(grp);
  const tf = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString('T1'), V: d.newString('note'), Rect: [100, 600, 300, 620], P: p, F: 4, DA: d.newString('/Helv 12 Tf 0 g') });
  annots.push(tf); fields.push(tf);
  p.put('Annots', annots);
  const co = d.newArray(); co.push(grp); co.push(tf);
  d.getTrailer().get('Root').put('AcroForm', d.addObject({ Fields: fields, CO: co, DA: d.newString('/Helv 0 Tf 0 g') }));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** the names on the saved file's /Fields and /CO */
function lists(id: string): { fields: string[]; co: string[] } {
  const d = mupdf.Document.openDocument(mu.save(id, {}), 'application/pdf') as mupdf.PDFDocument;
  try {
    const form = d.getTrailer().get('Root', 'AcroForm');
    const names = (a: mupdf.PDFObject) => { const out: string[] = []; for (let i = 0; i < a.length; i++) out.push(a.get(i).get('T').asString()); return out; };
    return { fields: names(form.get('Fields')), co: names(form.get('CO')) };
  } finally { d.destroy(); }
}
const radios = (id: string) => mu.annots(id, 0).filter((a) => a.type === 'Widget' && a.field!.name === 'R');

test('E27: deleting both widgets of a radio group removes the field, Undo brings it back', () => {
  mu.open('wdel2', formPdf());
  try {
    assert.deepEqual(lists('wdel2'), { fields: ['R', 'T1'], co: ['R', 'T1'] });
    const ws = radios('wdel2');
    assert.equal(ws.length, 2);
    assert.equal(mu.deleteAnnots('wdel2', ws.map((w) => ({ page: 0, id: w.id }))), 2);
    assert.deepEqual(lists('wdel2'), { fields: ['T1'], co: ['T1'] }, 'R left the form\'s lists');
    mu.undo('wdel2');
    assert.deepEqual(lists('wdel2'), { fields: ['R', 'T1'], co: ['R', 'T1'] }, 'Undo restores both lists');
    assert.equal(radios('wdel2').length, 2, 'and both widgets');
  } finally { mu.close('wdel2'); }
});

test('E27: deleting one of the two widgets leaves the field', () => {
  mu.open('wdel1', formPdf());
  try {
    assert.equal(mu.deleteAnnots('wdel1', [{ page: 0, id: radios('wdel1')[0].id }]), 1);
    assert.deepEqual(lists('wdel1'), { fields: ['R', 'T1'], co: ['R', 'T1'] });
    assert.equal(radios('wdel1').length, 1);
  } finally { mu.close('wdel1'); }
});
