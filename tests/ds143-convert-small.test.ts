// 0.14.3 fix (E26): the page total in a footer set apart from "Page n" by a wide gap was not made a
// NUMPAGES field; OCR number fixes put back a decimal point in a file that writes decimal commas.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { unzipSync, strFromU8 } from 'fflate';
import { ExportJob } from '../src/engine/convert/index';
import { fixOcrNumber } from '../src/engine/convert/text';

const T = (f: string, s: number, x: number, y: number, t: string) => `BT /${f} ${s} Tf ${x} ${y} Td (${t}) Tj ET `;

test('E26: "Page n" at the left and "of 3" at the right edge - the 3 is a NUMPAGES field', () => {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica')), F2 = d.addSimpleFont(new mupdf.Font('Helvetica-Bold'));
  for (let n = 1; n <= 3; n++) {
    let c = T('F1', 9, 50, 810, 'Marine Works Specification') + T('F1', 8, 50, 30, `Page ${n}`) + T('F1', 8, 520, 30, 'of 3');
    c += T('F2', 16, 50, 760, 'SECTION ' + n);
    for (let k = 0; k < 6; k++) c += T('F1', 10, 50, 730 - k * 13, `This is line ${k + 1} of the clause on page ${n}, it runs on.`);
    d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1, F2 } }), c));
  }
  const j = new ExportJob(mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf'), { format: 'docx', title: 'spec' });
  for (let i = 0; i < j.count(); i++) j.read(i);
  const z = unzipSync(j.finish());
  const name = Object.keys(z).find((k) => /word\/footer\d\.xml/.test(k));
  assert.ok(name, 'a footer');
  const footer = strFromU8(z[name!]);
  assert.ok(footer.includes('PAGE'), 'page number field');
  assert.ok(footer.includes('NUMPAGES'), 'total field: ' + footer);
});

test('E26: fixOcrNumber with decimal commas puts back a comma', () => {
  assert.equal(fixOcrNumber('44100', true, true), '441,00');
  assert.equal(fixOcrNumber('4O,5', false, true), '40,5');
  // (the dot cases are as before)
  assert.equal(fixOcrNumber('44100', true), '441.00');
  assert.equal(fixOcrNumber('2,13400', true), '2,134.00');
  assert.equal(fixOcrNumber('4O.5'), '40.5');
  assert.equal(fixOcrNumber('l,25O'), '1,250');
});
