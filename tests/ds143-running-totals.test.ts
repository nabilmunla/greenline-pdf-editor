// 0.14.3 fix (E22): a totals line at the foot of every page ("Carried forward" + an amount) was
// taken for a running footer and left out of the joined Excel sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { unzipSync, strFromU8 } from 'fflate';
import { ExportJob } from '../src/engine/convert/index';

const T = (s: number, x: number, y: number, t: string) => `BT /F1 ${s} Tf ${x} ${y} Td (${t}) Tj ET `;
const TOTALS = ['56,875.00', '2,340.00', '9,120.00'];

test('E22: "Carried forward" lines with different amounts are kept, the repeated header is not', () => {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica'));
  TOTALS.forEach((amt, k) => {
    let c = T(9, 50, 810, 'Quay Wall Bill 3 - Sheet ' + (k + 1));
    for (let i = 0; i < 6; i++) c += T(10, 50, 700 - i * 30, `Item ${k + 1}.${i + 1} placing of precast quay wall units grade C${40 + i}`);
    c += T(10, 50, 60, 'Carried forward ' + amt);
    d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1 } }), c));
  });
  const doc = mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
  const j = new ExportJob(doc, { format: 'xlsx', sheets: 'joined' });
  for (let i = 0; i < j.count(); i++) j.read(i);
  const z = unzipSync(j.finish());
  const sst = strFromU8(z['xl/sharedStrings.xml']);
  for (const amt of TOTALS) assert.ok(sst.includes('Carried forward ' + amt), 'totals line kept: ' + amt);
  assert.ok(!sst.includes('Quay Wall Bill 3 - Sheet'), 'the running header is left out');
});
