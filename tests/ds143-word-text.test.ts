// 0.14.3 fix (E25): Word runs were written from the glyphs only, so a word's text as the model
// rewrote it (headings joined with their spaces, an OCR bullet read as "e") was lost in the .docx.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { ExportJob } from '../src/engine/convert/index';

/** the text of word/document.xml, runs joined per paragraph */
function paragraphs(docx: Uint8Array): string[] {
  const xml = strFromU8(unzipSync(docx)['word/document.xml']);
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map((m) => m[1] ?? '\t').join(''));
}

test('E25: headings joined from turned words keep their spaces in Word', () => {
  const j = new ExportJob(mupdf.Document.openDocument(readFileSync('tests/data/steel-sections.pdf'), 'application/pdf'), { format: 'docx' });
  for (let i = 0; i < j.count(); i++) j.read(i);
  const ps = paragraphs(j.finish());
  assert.ok(ps.some((p) => /S ?235/.test(p)), 'the heading is there: ' + JSON.stringify(ps.slice(0, 40)));
  assert.ok(ps.includes('S 235'), 'S 235 as a cell of its own: ' + JSON.stringify(ps.filter((p) => /235|10025/.test(p))));
  assert.ok(ps.includes('EN 10025:1993'), 'EN 10025:1993 as a cell of its own');
  assert.ok(!ps.includes('S235') && !ps.includes('EN10025:1993'), 'not run together');
});

test('E25: an OCR bullet read as "e" is written as "•"', () => {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica'));
  const items = ['Excavate to formation level', 'Compact the subgrade in layers', 'Place the blinding concrete'];
  let c = '';
  const words: { text: string; box: number[]; conf: number }[] = [];
  items.forEach((t, k) => {
    const base = 700 - k * 24, top = 842 - base;
    c += `BT /F1 12 Tf 60 ${base} Td (e) Tj ET BT /F1 12 Tf 80 ${base} Td (${t}) Tj ET `;
    words.push({ text: 'e', box: [60, top - 7, 66.7, top + 0.3], conf: 85 });
    let x = 80;
    for (const w of t.split(' ')) { const wd = w.length * 6.2; words.push({ text: w, box: [x, top - 9, x + wd, top + 0.3], conf: 95 }); x += wd + 3.3; }
  });
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1 } }), c));
  const j = new ExportJob(mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf'), { format: 'docx' });
  j.read(0);
  j.addOcr(0, { words, angle: 0 });
  const ps = paragraphs(j.finish());
  const lines = ps.filter((p) => /Excavate|subgrade|blinding/.test(p));
  assert.equal(lines.length, 3, 'three list lines: ' + JSON.stringify(ps));
  for (const p of lines) assert.match(p, /^•/, 'the bullet is "•": ' + JSON.stringify(p));
});
