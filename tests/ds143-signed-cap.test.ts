// 0.14.3 fix (E11): the signature check stopped looking after 5,000 form fields and said "not
// signed" - a form with a signature after its first 5,000 fields was saved by rewriting the file,
// which breaks the signature. The walk now goes to 100,000 fields, and stopping there counts as signed.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/** 5,001 text fields, then a signature field with a value; no /SigFlags */
function bigForm(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const fields = d.newArray();
  for (let i = 0; i < 5001; i++) {
    const f = d.newDictionary();
    f.put('FT', d.newName('Tx')); f.put('T', d.newString('item_' + i));
    fields.push(d.addObject(f));
  }
  const sig = d.newDictionary();
  sig.put('FT', d.newName('Sig')); sig.put('T', d.newString('approved_by'));
  const v = d.newDictionary(); v.put('Type', d.newName('Sig')); v.put('Filter', d.newName('Adobe.PPKLite'));
  sig.put('V', d.addObject(v));
  fields.push(d.addObject(sig));
  const form = d.newDictionary(); form.put('Fields', fields);
  d.getTrailer().get('Root').put('AcroForm', form);
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E11: a signature after the first 5,000 fields is found', () => {
  const r = mu.open('sc1', bigForm()) as { signed?: boolean };
  try {
    assert.equal(r.signed, true);
  } finally { mu.close('sc1'); }
});
