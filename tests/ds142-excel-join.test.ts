// 0.14.2 fix (D19): in a text row of a page with a table, two parts that start in
// the same sheet column were joined only when the first was text - an amount written as a number was
// replaced by the next part ("1,234.00" then "VAT 50.00": the amount lost).
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { unzipSync, strFromU8 } from 'fflate';
import { ExportJob } from '../src/engine/convert/index';

const T = (f: string, s: number, x: number, y: number, t: string) => `BT /${f} ${s} Tf ${x} ${y} Td (${t}) Tj ET `;
const COLS = [50, 90, 330, 390, 430, 490, 560];

/** a bill page (column lines, a header, two items) with a text row under the table: "Sum", then in
 *  the description column "1,234.00" and, after a gap, "VAT 50.00" */
function page(): mupdf.Document {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica')), F2 = d.addSimpleFont(new mupdf.Font('Helvetica-Bold'));
  let c = '0 0 0 RG 0.7 w ';
  for (const x of COLS) c += `${x} 760 m ${x} 600 l S `;
  c += `50 760 m 560 760 l S 50 735 m 560 735 l S 50 600 m 560 600 l S `;
  ['ITEM', 'DESCRIPTION', 'QTY', 'UNIT', 'RATE', 'AMOUNT'].forEach((hd, i) => { c += T('F2', 9, COLS[i] + 4, 744, hd); });
  [['A', 'Excavation', '1,250', 'm3', '45.50', '56,875.00'], ['B', 'Blockwork', '2,400', 'm2', '85.00', '204,000.00']].forEach(([ref, desc, qty, unit, rate, amt], k) => {
    const y = 718 - k * 20;
    const R = (i: number, t: string) => T('F1', 9, COLS[i + 1] - 4 - t.length * 5, y, t);
    c += T('F1', 9, COLS[0] + 4, y, ref) + T('F1', 9, COLS[1] + 4, y, desc) + R(2, qty) + T('F1', 9, COLS[3] + 6, y, unit) + R(4, rate) + R(5, amt);
  });
  c += T('F1', 9, 54, 560, 'Sum') + T('F1', 9, 100, 560, '1,234.00') + T('F1', 9, 200, 560, 'VAT 50.00');
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1, F2 } }), c));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}

function sheetValues(xlsx: Uint8Array): (string | number)[][] {
  const z = unzipSync(xlsx);
  const sst = [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<'));
  const xml = strFromU8(z['xl/worksheets/sheet1.xml']);
  const rows: (string | number)[][] = [];
  for (const r of xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const out: (string | number)[] = [];
    for (const c of r[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = /<v>([^<]*)<\/v>/.exec(c[3] || '')?.[1];
      if (v === undefined) continue;
      out[c[1].charCodeAt(0) - 65] = /t="s"/.test(c[2]) ? sst[Number(v)] : Number(v);
    }
    rows[Number(r[1]) - 1] = out;
  }
  return rows;
}

test('D19: an amount and the next part in one sheet column are both kept', () => {
  const j = new ExportJob(page(), { format: 'xlsx' });
  for (let i = 0; i < j.count(); i++) j.read(i);
  const rows = sheetValues(j.finish()).filter(Boolean);
  const sum = rows.find((r) => r.some((v) => String(v) === 'Sum'));
  assert.ok(sum, 'the text row is there: ' + JSON.stringify(rows));
  const all = sum!.map(String).join(' | ');
  assert.match(all, /1,?234(\.00)?/, 'the amount is kept: ' + all);
  assert.match(all, /VAT 50\.00/, 'the next part is kept: ' + all);
  assert.ok(sum!.some((v) => /1,?234(\.00)? VAT 50\.00/.test(String(v))), 'in one cell: ' + all);
});
