// 0.14.2 fix (D8): per-page limits of the drawing engine - the snap
// grid's rows came from the page's aspect ratio with no cap (a 1 x 8000 pt strip: a million rows), and
// a page's character boxes and links were read with no cap at all.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import * as pf from '../src/engine/pdfium';

const wasm = readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
await pf.startPdfium(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
const lim = pf as unknown as { setCharsMax?: (n: number) => void; setLinksMax?: (n: number) => void };

function pdf(box: number[], content: string, links = 0): Uint8Array {
  const d = new mupdf.PDFDocument();
  const res = d.newDictionary(); const fonts = d.newDictionary();
  fonts.put('F1', d.addSimpleFont(new mupdf.Font('Helvetica'))); res.put('Font', fonts);
  d.insertPage(-1, d.addPage(box, 0, res, content));
  const p = d.loadPage(0) as mupdf.PDFPage;
  for (let i = 0; i < links; i++) p.createLink([20 + (i % 10) * 50, 20 + Math.floor(i / 10) * 30, 60 + (i % 10) * 50, 40 + Math.floor(i / 10) * 30], 'https://example.com/' + i);
  return d.saveToBuffer('').asUint8Array().slice();
}

test('D8: a 1 x 8000 pt strip gets a snap grid of at most 128 x 4096 cells', () => {
  pf.openDoc('strip', pdf([0, 0, 1, 8000], '0 0 m 1 8000 l S'));
  try {
    const ix = pf.buildSnap('strip', 0);
    assert.ok(ix.cols <= 128 && ix.rows <= 4096, `${ix.cols} x ${ix.rows} cells`);
  } finally { pf.closeDoc('strip'); }
});

test('D8: an upright A0 sheet still gets its 181 rows', () => {
  pf.openDoc('a0', pdf([0, 0, 2384, 3370], '0 0 m 2384 3370 l S'));
  try { assert.equal(pf.buildSnap('a0', 0).rows, 181); } finally { pf.closeDoc('a0'); }
});

test('D8: characters and links of a page are capped (setters at 10)', () => {
  assert.equal(typeof lim.setCharsMax, 'function', 'pdfium has setCharsMax');
  assert.equal(typeof lim.setLinksMax, 'function', 'pdfium has setLinksMax');
  lim.setCharsMax!(10); lim.setLinksMax!(10);
  try {
    pf.openDoc('cl', pdf([0, 0, 595, 842], 'BT /F1 10 Tf 40 800 Td (' + 'ABCDEFGHIJ'.repeat(5) + ') Tj ET', 30));
    try {
      const c = pf.chars('cl', 0);
      assert.equal(c.box.length / 4, 10, 'the first 10 character boxes');
      assert.equal(c.text.length, 10);
      assert.equal(pf.links('cl', 0).length, 10, 'the first 10 links');
    } finally { pf.closeDoc('cl'); }
  } finally { lim.setCharsMax!(2e6); lim.setLinksMax!(20000); }
});
