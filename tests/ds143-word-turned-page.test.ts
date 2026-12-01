// 0.14.3 fix (E24): a page read turned (a landscape sheet printed on a portrait page) that goes to
// Word as a picture was drawn upright and stretched into the turned page's box.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import { ExportJob } from '../src/engine/convert/index';
import type { PageModel } from '../src/engine/convert/model';

test('E24: the picture of a page read turned is turned too', () => {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica'));
  // text running up the page (read as a landscape sheet), a tall red bar along the left edge
  let c = '1 0 0 rg 0 0 30 842 re f 0 0 0 rg ';
  for (let k = 0; k < 4; k++) c += `BT /F1 14 Tf 0 1 -1 0 ${150 + k * 40} 100 Tm (Retaining wall section ${k + 1} elevation and details) Tj ET `;
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1 } }), c));
  const doc = mupdf.Document.openDocument(d.saveToBuffer('').asUint8Array().slice(), 'application/pdf');
  const j = new ExportJob(doc, { format: 'docx' });
  j.read(0);
  const pm = (j as unknown as { pages: PageModel[] }).pages[0];
  assert.ok(pm.turned && (pm.turned.turn === 1 || pm.turned.turn === 3), 'the page is read turned');
  j.picture(0);
  assert.ok(pm.snapshot, 'a picture was made');
  const img = new mupdf.Image(pm.snapshot!);
  const pix = img.toPixmap();
  const w = pix.getWidth(), h = pix.getHeight(), n = pix.getNumberOfComponents(), px = pix.getPixels();
  assert.ok(w > h, `wider than high: ${w} x ${h}`);
  const red = (x: number, y: number) => { const i = (y * w + x) * n; return px[i] > 200 && px[i + 1] < 60 && px[i + 2] < 60; };
  const rowRed = (y: number) => { let k = 0; for (let x = 0; x < w; x++) if (red(x, y)) k++; return k / w; };
  const colRed = (x: number) => { let k = 0; for (let y = 0; y < h; y++) if (red(x, y)) k++; return k / h; };
  assert.ok(rowRed(2) > 0.9 || rowRed(h - 3) > 0.9, `the bar lies along the top or bottom edge (top ${rowRed(2).toFixed(2)}, bottom ${rowRed(h - 3).toFixed(2)})`);
  // (where readPage put the left edge: y = w - x for a quarter turn - the bottom; y = x for three quarters - the top)
  assert.ok(pm.turned!.turn === 1 ? rowRed(h - 3) > 0.9 : rowRed(2) > 0.9, 'the edge the page model has it on');
  assert.ok(colRed(2) < 0.5, 'not along the left edge');
  pix.destroy(); img.destroy();
});
