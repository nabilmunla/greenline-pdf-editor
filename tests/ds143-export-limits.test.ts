// 0.14.3 fix (E15): limits on one page's line work in an export. (#30) the table finder's line
// grouping was recursive - a chain of thousands of ruled lines could exhaust the stack; (#23) a
// ruled grid had no cap on its cells; (#28) MAX_SEGS was not checked inside one path - one path of
// 100,000 boxes gave 100,000 fills.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { FontTable, readPage } from '../src/engine/convert/extract';
import { analyzePage } from '../src/engine/convert/analyze';

function docOf(w: number, h: number, ops: string): mupdf.Document {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, w, h], 0, { Font: { F1: f } }, ops));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}
/** read and analyse page 0 (a drawing with words on it counts as text, as Table area to Excel does) */
function analyse(doc: mupdf.Document) {
  const pm = readPage(doc, 0, new FontTable(), { pictures: false, dpi: 150 });
  if (pm.kind === 'drawing' && pm.words.length) pm.kind = 'text';
  return { pm, layout: analyzePage(pm, false) };
}

test('E15 (a): one long line across and 20,000 short upright strokes crossing it - no RangeError', () => {
  const n = 20_000, W = n * 3 + 100;
  let ops = 'BT /F1 10 Tf 20 180 Td (Rail) Tj ET 0 0 0 RG 0.3 w 40 100 m ' + (W - 40) + ' 100 l S\n';
  for (let i = 0; i < n; i++) ops += `${50 + i * 3} 90 m ${50 + i * 3} 110 l\n`;
  ops += 'S';
  const doc = docOf(W, 200, ops);
  const { pm } = analyse(doc);
  assert.ok(pm.rulings.length > 1000, 'the strokes were read as ruled lines');
});

test('E15 (b): a ruled grid of 300 columns by 1,500 rows gives no table of more than 200,000 cells', () => {
  const nc = 300, nr = 1500, cw = 12, rh = 6, W = nc * cw * 2, H = nr * rh * 2;
  let ops = 'BT /F1 4 Tf 22 22 Td (A1) Tj 12 0 Td (B1) Tj ET 0 0 0 RG 0.2 w\n';
  for (let c = 0; c <= nc; c++) ops += `${20 + c * cw} 20 m ${20 + c * cw} ${20 + nr * rh} l\n`;
  for (let r = 0; r <= nr; r++) ops += `20 ${20 + r * rh} m ${20 + nc * cw} ${20 + r * rh} l\n`;
  ops += 'S';
  const { layout } = analyse(docOf(W, H, ops));
  const sizes = layout.tables.map((t) => t.rows.length * (t.xs.length - 1));
  assert.ok(sizes.every((s) => s <= 200_000), `table cells: ${sizes.join(', ') || 'no table'}`);
});

test('E15 (c): one path of 100,000 small coloured boxes, filled - at most 15,001 fills', () => {
  let ops = '0.9 0.2 0.2 rg\n';
  for (let i = 0; i < 100_000; i++) ops += `${10 + (i % 250) * 2.3} ${10 + Math.floor(i / 250) * 2} 1.5 1.5 re\n`;
  ops += 'f';
  const pm = readPage(docOf(600, 820, ops), 0, new FontTable(), { pictures: false, dpi: 150 });
  assert.ok(pm.fills.length <= 15_001, `fills: ${pm.fills.length}`);
});
