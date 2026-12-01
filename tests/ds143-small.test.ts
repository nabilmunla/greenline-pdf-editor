// 0.14.3 fix (E28): five small wrong results - an undated markup showed 1970; "$" in a file name
// garbled {file} marks; a lone "<" in another program's rich text was dropped; a picture read short
// went in with a zero-filled tail; extract with no pages wrote a PDF with no pages.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';
import { fromRC } from '../src/engine/richtext';

function onePage(extra?: (d: mupdf.PDFDocument, p: mupdf.PDFObject) => void): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  extra?.(d, d.findPage(0));
  return d.saveToBuffer('').asUint8Array().slice();
}
function textOf(bytes: Uint8Array): string {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    let t = '';
    for (let i = 0; i < d.countPages(); i++) { const p = d.loadPage(i); const st = p.toStructuredText(); t += st.asText(); st.destroy(); p.destroy(); }
    return t;
  } finally { d.destroy(); }
}

test('E28 #85: a markup with no /M has no modified date (not 1970)', () => {
  mu.open('nodate', onePage((d, p) => p.put('Annots', [d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Square'), Rect: [100, 100, 200, 200], C: [1, 0, 0] })])));
  try {
    const a = mu.annots('nodate', 0).find((x) => x.type === 'Square');
    assert.ok(a, 'the square is listed');
    assert.equal(a!.modified, null);
  } finally { mu.close('nodate'); }
});

test('E28 #86: {file} with "$&" in the name is printed as typed', () => {
  mu.open('dollar', onePage());
  try {
    mu.markPages('dollar', [{ kind: 'text', text: 'File: {file}', pos: 'bc', size: 10 }], { file: 'Fees $& costs.pdf', date: '01/12/2026' });
    assert.ok(textOf(mu.save('dollar')).includes('File: Fees $& costs.pdf'), textOf(mu.save('dollar')));
  } finally { mu.close('dollar'); }
});

test('E28 #59: a "<" that starts no tag is kept as text', () => {
  const runs = fromRC('<?xml version="1.0"?><body><p>clearance < 5 m <b>max</b></p></body>', { size: 10, family: 'Helvetica', color: [0, 0, 0] } as never);
  assert.ok(runs, 'runs');
  assert.equal(runs!.map((r) => r.t).join(''), 'clearance < 5 m max');
});

test('E28 #64: a picture whose reader stops half way is skipped, not padded with zeros', () => {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 64, 64], false);
  pix.clear(200);
  const jpg = pix.asJPEG(80, false).slice();
  pix.destroy();
  const half = { size: jpg.length, read: (buf: Uint8Array, off: number, len: number, pos: number) => { if (pos >= jpg.length / 2) return 0; const n = Math.min(len, Math.floor(jpg.length / 2) - pos); buf.set(jpg.subarray(pos, pos + n), off); return n; }, close: () => {} };
  const r = mu.picturesToPdf([{ bytes: half, name: 'site-photo.jpg' }, { bytes: jpg, name: 'whole.jpg' }], { size: 'picture' });
  assert.deepEqual(r.skipped.map((s) => s.split(':')[0].trim()).filter((s) => /site-photo/.test(s)).length, 1, 'skipped: ' + JSON.stringify(r.skipped));
  assert.equal(r.pages, 1);
});

test('E28 #73: extract with no pages throws', () => {
  mu.open('noext', onePage());
  try {
    assert.throws(() => mu.extract('noext', []), /No pages to extract/);
  } finally { mu.close('noext'); }
});
