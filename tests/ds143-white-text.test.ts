// 0.14.3 fix (E21): white lettering on a page-covering coloured fill was dropped as "white text with
// nothing under it", and white text outside a table was written white on white in Excel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { unzipSync, strFromU8 } from 'fflate';
import { ExportJob } from '../src/engine/convert/index';
import { FontTable, readPage } from '../src/engine/convert/extract';

function pdf(content: string): mupdf.Document {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica'));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1 } }), content));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}
const COVER = '0.07 0.2 0.45 rg 0 0 595 842 re f BT 1 1 1 rg /F1 30 Tf 60 500 Td (SITE NOTICE NO. 2) Tj ET';
const textOf = (pm: { words: { text: string }[] }) => pm.words.map((w) => w.text).join(' ');

test('E21: white lettering on a page-covering dark fill is kept, and not written white in Excel', () => {
  const pm = readPage(pdf(COVER), 0, new FontTable(), { pictures: false, dpi: 72 });
  assert.match(textOf(pm), /SITE NOTICE NO\. 2/, 'the line is in the page model');
  assert.notEqual(pm.kind, 'empty');
  const j = new ExportJob(pdf(COVER), { format: 'xlsx' });
  for (let i = 0; i < j.count(); i++) j.read(i);
  const z = unzipSync(j.finish());
  assert.ok(strFromU8(z['xl/sharedStrings.xml']).includes('SITE NOTICE NO. 2'), 'the cell is there');
  const fonts = /<fonts[\s\S]*?<\/fonts>/.exec(strFromU8(z['xl/styles.xml']))?.[0] ?? '';
  assert.ok(!/<color rgb="(FF)?F{6}"/i.test(fonts), 'no white font: ' + fonts);
});

test('E21 control: white text on a white page is still dropped', () => {
  const c = '1 1 1 rg 0 0 595 842 re f BT 1 1 1 rg /F1 30 Tf 60 500 Td (HIDDEN KEYWORDS) Tj ET BT 0 0 0 rg /F1 12 Tf 60 700 Td (Plain line) Tj ET';
  const pm = readPage(pdf(c), 0, new FontTable(), { pictures: false, dpi: 72 });
  assert.match(textOf(pm), /Plain line/);
  assert.doesNotMatch(textOf(pm), /HIDDEN/);
});
