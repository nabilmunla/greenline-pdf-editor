// 0.14.2 fix (D15): "something was removed for good" was set by a page delete,
// a redaction, ... and never cleared - after Undo every save of a signed file was a full rewrite
// (signatures broken, a false warning). It now follows Undo / Redo; when in doubt it stays set.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

const SECRET = 'QZXSECRETWORD';

/** a "signed" file (AcroForm /SigFlags 3) of three pages, the first with a line of text */
function signedSet(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const font = d.newDictionary();
  font.put('Type', d.newName('Font')); font.put('Subtype', d.newName('Type1')); font.put('BaseFont', d.newName('Helvetica'));
  const fonts = d.newDictionary(); fonts.put('F1', d.addObject(font));
  const res = d.newDictionary(); res.put('Font', fonts);
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, res, `BT /F1 24 Tf 100 700 Td (${SECRET}) Tj ET`));
  d.insertPage(-1, d.addPage([0, 0, 842, 595], 0, d.newDictionary(), ''));
  d.insertPage(-1, d.addPage([0, 0, 420, 595], 0, d.newDictionary(), ''));
  const form = d.newDictionary(); form.put('SigFlags', 3); form.put('Fields', d.newArray());
  d.getTrailer().get('Root').put('AcroForm', d.addObject(form));
  return d.saveToBuffer('').asUint8Array().slice();
}
const startsWith = (a: Uint8Array, b: Uint8Array) => a.length >= b.length && Buffer.from(a.subarray(0, b.length)).equals(Buffer.from(b));
function reopen(bytes: Uint8Array): { pages: number; text: string } {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    let text = '';
    for (let i = 0; i < d.countPages(); i++) { const p = d.loadPage(i); text += p.toStructuredText().asText(); p.destroy?.(); }
    return { pages: d.countPages(), text };
  } finally { d.destroy?.(); }
}

test('D15: delete a page, Undo, add a markup: the save of a signed file is appended to the original', () => {
  const orig = signedSet();
  mu.open('ru1', orig);
  try {
    mu.arrangePages('ru1', [0, 2], 'Delete pages');
    mu.undo('ru1');
    mu.createAnnot('ru1', 1, { type: 'Square', rect: [50, 50, 150, 150] } as mu.AnnotSpec);
    assert.equal(mu.breaksSignatures('ru1', { incremental: true }), false, 'no "signatures will break" warning');
    const out = mu.save('ru1', { incremental: true });
    assert.ok(startsWith(out, orig), 'the output begins with the original bytes (changes appended)');
    assert.equal(reopen(out).pages, 3);
  } finally { mu.close('ru1'); }
});

test('D15: redact, Undo, Redo: a full rewrite, the redacted text nowhere', () => {
  const orig = signedSet();
  mu.open('ru2', orig);
  try {
    mu.createAnnot('ru2', 0, { type: 'Redact', rect: [90, 130, 400, 150] } as mu.AnnotSpec);
    assert.ok(mu.applyRedactions('ru2') >= 1);
    mu.undo('ru2');
    mu.redo('ru2');
    assert.equal(mu.breaksSignatures('ru2', { incremental: true }), true);
    const out = mu.save('ru2', { incremental: true });
    assert.ok(!startsWith(out, orig), 'rewritten in full');
    assert.equal(Buffer.from(out).indexOf(SECRET), -1, 'not in the bytes');
    assert.ok(!reopen(out).text.includes(SECRET), 'not in the text');
  } finally { mu.close('ru2'); }
});

test('D15: delete, full save, Undo, save, reopen: the page is back', () => {
  mu.open('ru3', signedSet());
  try {
    mu.arrangePages('ru3', [0, 2], 'Delete pages');
    assert.equal(reopen(mu.save('ru3')).pages, 2);
    mu.undo('ru3');
    const r = reopen(mu.save('ru3'));
    assert.equal(r.pages, 3);
    assert.ok(r.text.includes(SECRET));
  } finally { mu.close('ru3'); }
});

test('D15: an operation that throws leaves the flag as it was', () => {
  const orig = signedSet();
  mu.open('ru4', orig);
  try {
    // (MuPDF refuses page 7 of three: the delete never happens)
    assert.throws(() => mu.arrangePages('ru4', [0, 7], 'Delete pages'));
    assert.equal(mu.breaksSignatures('ru4', { incremental: true }), false);
  } finally { mu.close('ru4'); }
});
