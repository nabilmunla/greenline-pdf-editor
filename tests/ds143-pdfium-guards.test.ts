// 0.14.3 fix (E19): the drawing engine's text and link guards. pageText read every character of a
// page, uncapped (chars() was capped in 0.14.2); a link to "no page" was listed as going to page -1.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import * as pf from '../src/engine/pdfium';

const wasm = readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
await pf.startPdfium(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

function pdf(content: string, deadLink = false): Uint8Array {
  const d = new mupdf.PDFDocument();
  const res = d.newDictionary(); const fonts = d.newDictionary();
  fonts.put('F1', d.addSimpleFont(new mupdf.Font('Helvetica'))); res.put('Font', fonts);
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, res, content));
  if (deadLink) {
    const l = d.addObject(d.newDictionary());
    l.put('Type', d.newName('Annot')); l.put('Subtype', d.newName('Link'));
    const r = d.newArray(); for (const v of [50, 50, 200, 80]) r.push(v); l.put('Rect', r);
    const dest = d.newArray(); dest.push(d.newNull()); dest.push(d.newName('Fit')); l.put('Dest', dest);
    const an = d.newArray(); an.push(l); d.findPage(0).put('Annots', an);
  }
  return d.saveToBuffer('').asUint8Array().slice();
}

test('E19: pageText reads at most CHARS_MAX characters', () => {
  pf.setCharsMax(100);
  try {
    pf.openDoc('pt', pdf('BT /F1 8 Tf 20 800 Td (' + 'ABCDEFGHIJKLMNOPQRSTUVWXY'.repeat(20) + ') Tj ET'));
    try {
      const t = pf.pageText('pt', 0);
      assert.ok(t.length <= 100, `${t.length} characters`);
    } finally { pf.closeDoc('pt'); }
  } finally { pf.setCharsMax(2e6); }
});

test('E19: a link whose destination names no page is not listed as going to page -1', () => {
  pf.openDoc('dl', pdf('BT /F1 10 Tf 60 60 Td (Section 4) Tj ET', true));
  try {
    const ls = pf.links('dl', 0);
    assert.ok(ls.every((l) => l.page !== -1), JSON.stringify(ls));
  } finally { pf.closeDoc('dl'); }
});
