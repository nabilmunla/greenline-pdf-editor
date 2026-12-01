// 0.14.3 fix (E23): on a scan printed in one coloured ink (every word blue) there is no black text to
// find a margin from, and every word was taken for a stamp and left out.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as scan from '../src/engine/convert/scan';
import { FontTable, readPage } from '../src/engine/convert/extract';

const H = 842, SIZE = 14;
const helv = new mupdf.Font('Helvetica');
const widthOf = (t: string, size: number) => [...t].reduce((a, ch) => a + helv.advanceGlyph(helv.encodeCharacter(ch.codePointAt(0)!), 0), 0) * size;
const NAMES = ['harbour', 'pier', 'fender', 'bollard', 'apron', 'crane', 'mooring', 'slab', 'pile', 'beam'];
type OcrWord = { text: string; box: number[]; conf: number };

/** 10 lines of 4 words in the given colour, each word placed on its own; the OCR result for them */
function lines(rgb: string): { content: string; words: OcrWord[] } {
  let content = '';
  const words: OcrWord[] = [];
  for (let l = 0; l < 10; l++) {
    const base = 760 - l * 30;
    let x = 60;
    for (let k = 0; k < 4; k++) {
      const t = NAMES[(l + k) % NAMES.length] + (k + 1);
      content += `BT ${rgb} rg /F1 ${SIZE} Tf ${x} ${base} Td (${t}) Tj ET `;
      const w = widthOf(t, SIZE);
      words.push({ text: t, box: [x, H - base - SIZE * 0.75, x + w, H - base + SIZE * 0.22], conf: 95 });
      x += w + 12;
    }
  }
  return { content, words };
}
function docOf(content: string): mupdf.Document {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(helv);
  d.insertPage(-1, d.addPage([0, 0, 595, H], 0, d.addObject({ Font: { F1 } }), content));
  return mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
}
function read(content: string, words: OcrWord[]) {
  const doc = docOf(content);
  const fonts = new FontTable();
  const pm = readPage(doc, 0, fonts, { pictures: false, dpi: 150 });
  return scan.ocrPage(doc, pm, { words, angle: 0 }, fonts, { format: 'docx' } as never).words.map((w) => w.text);
}

test('E23: a page printed all in blue keeps its 40 words', () => {
  const p = lines('0 0 0.8');
  const got = read(p.content, p.words);
  assert.equal(got.length, 40, 'words read: ' + got.join(' '));
});

test('E23 control: black text with a slanted red stamp - the stamp\'s 3 words go', () => {
  const p = lines('0 0 0');
  // a stamp pressed on at 15 degrees, away from the text margin
  const a = (15 * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), size = 18, X = 330, Y = 470;
  const stamp = 'APPROVED FOR CONSTRUCTION';
  let content = p.content + `BT 0.85 0 0 rg /F1 ${size} Tf ${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${X} ${Y} Tm (${stamp}) Tj ET `;
  const words = p.words.slice();
  let t0 = 0;
  for (const t of stamp.split(' ')) {
    const t1 = t0 + widthOf(t, size);
    const pts = [[t0, -size * 0.2], [t1, -size * 0.2], [t0, size * 0.75], [t1, size * 0.75]].map(([u, v]) => [X + u * c - v * s, Y + u * s + v * c]);
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => H - q[1]);
    words.push({ text: t, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], conf: 90 });
    t0 = t1 + widthOf(' ', size);
  }
  content += '';
  const got = read(content, words);
  assert.equal(got.length, 40, 'words read: ' + got.join(' '));
  for (const t of stamp.split(' ')) assert.ok(!got.includes(t), 'stamp word left out: ' + t);
});
