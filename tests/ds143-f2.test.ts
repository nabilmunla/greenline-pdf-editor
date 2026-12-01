// 0.14.3 F2 (#58): italic in a font that has no italic face (Tahoma, the Arabic fonts) - the upright
// letters are slanted (12 degrees) by a skewed text matrix (Tm) in the text box's appearance, the same
// font embedded as before: plain PDF. Read back by MuPDF and by PDFium (two independent readers):
// the text is there, extractable and slanted; MuPDF opens the file without repairing it; the box
// is still a text box this app edits after reopening.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// a font folder where "Tahoma" is an upright face with no italic file (a copy of a plain sans face)
const upright = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'].find((f) => fs.existsSync(f));
const fontDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds143-f2-'));
if (upright) fs.copyFileSync(upright, path.join(fontDir, 'tahoma.ttf'));
process.env.PDFED_FONT_DIRS = [fontDir, process.env.PDFED_FONT_DIRS].filter(Boolean).join(path.delimiter);
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const pf = await import('../src/engine/pdfium');
const wasm = fs.readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
await pf.startPdfium(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

const TEXT = 'IIII slanted note';
function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
/** a file with one text box in "Tahoma", italic or not, saved */
function boxFile(id: string, italic: boolean): { saved: Uint8Array; aid: number } {
  mu.open(id, blank());
  const a = mu.createAnnot(id, 0, { type: 'FreeText', rect: [100, 100, 450, 140], contents: TEXT, color: null, bw: 0, font: { size: 24, color: [0, 0, 0], family: 'Tahoma', italic }, kind: 'textbox' } as never);
  return { saved: mu.save(id, {}) as unknown as Uint8Array, aid: a.id };
}

/** MuPDF: the page's text (the box's drawing included) and how far its letters lean (quad top vs bottom) */
function mupdfRead(bytes: Uint8Array): { text: string; lean: number; repaired: boolean } {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf') as mupdf.PDFDocument;
  try {
    const repaired = d.wasRepaired();
    let text = '';
    const leans: number[] = [];
    // (the page with its markups drawn: the box's text is in its appearance)
    d.loadPage(0).toDisplayList(true).toStructuredText('').walk({
      onChar(c: string, _o: mupdf.Point, _f: mupdf.Font, _s: number, q: mupdf.Quad) {
        text += c;
        // quad: ul, ur, ll, lr (y down)
        const h = q[5] - q[1];
        if (c === 'I' && h > 0) leans.push((q[0] - q[4]) / h);
      },
    });
    return { text, lean: leans.length ? leans.reduce((s, v) => s + v, 0) / leans.length : NaN, repaired };
  } finally { d.destroy(); }
}

/** PDFium, the box as it draws it: how far the left edge of the first "I" moves per row (ink rows) */
function pdfiumLean(bytes: Uint8Array): number {
  pf.openDoc('pl', bytes);
  try {
    const s = 3, x = 90 * s, y = 95 * s, w = 120 * s, h = 50 * s;
    const px = pf.render('pl', 0, s, x, y, w, h, true);
    const left: [number, number][] = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const k = (r * w + c) * 4; if (px[k] < 100 && px[k + 1] < 100 && px[k + 2] < 100 && px[k + 3] > 0) { left.push([r, c]); break; } }
    assert.ok(left.length > 20, 'PDFium draws the box\'s text');
    const n = Math.floor(left.length / 4);
    const top = left.slice(2, n), bot = left.slice(-n, -2);
    const avg = (xs: [number, number][], i: 0 | 1) => xs.reduce((t, v) => t + v[i], 0) / xs.length;
    return (avg(top, 1) - avg(bot, 1)) / (avg(bot, 0) - avg(top, 0));
  } finally { pf.closeDoc('pl'); }
}

/** PDFium, text in the page content: the text and the matrix of the first character */
function pdfiumText(bytes: Uint8Array): { text: string; m: number[] } {
  pf.openDoc('pt', bytes);
  try {
    const text = pf.chars('pt', 0).text;
    const q = pf.engineForTests() as unknown as { FPDFText_LoadPage(p: number): number; FPDFText_ClosePage(t: number): void; FPDFText_GetMatrix(t: number, i: number, m: number): boolean; pdfium: { wasmExports: { malloc(n: number): number; free(p: number): void }; HEAPU8: Uint8Array } };
    const tp = q.FPDFText_LoadPage(pf.pageForTests('pt', 0));
    const mp = q.pdfium.wasmExports.malloc(24);
    try {
      assert.ok(q.FPDFText_GetMatrix(tp, text.indexOf('I'), mp), 'PDFium gives the character\'s matrix');
      return { text, m: [...new Float32Array(q.pdfium.HEAPU8.buffer.slice(mp, mp + 24))] };
    } finally { q.pdfium.wasmExports.free(mp); q.FPDFText_ClosePage(tp); }
  } finally { pf.closeDoc('pt'); }
}

test('F2: italic in a font with no italic face - the letters lean 12 degrees, read so by MuPDF and PDFium', { skip: !upright && 'no upright sans font on this machine' }, () => {
  const { saved } = boxFile('f2a', true);
  try {
    const ap = (mupdf.Document.openDocument(saved, 'application/pdf') as mupdf.PDFDocument).loadPage(0) as mupdf.PDFPage;
    const box = ap.getAnnotations().find((a) => a.getType() === 'FreeText')!;
    const n = box.getObject().get('AP', 'N');
    assert.match(n.readStream().asString(), /1 0 0\.2126 1 [\d.]+ [\d.]+ Tm/, 'a skewed text matrix in the appearance');
    // the letters are in the chosen font, embedded as before (a subset of the upright face); the
    // only other font is the built-in one the box's /DA names (as before)
    const fonts: string[] = [];
    n.get('Resources', 'Font').forEach((v: mupdf.PDFObject) => {
      const f = v.resolve();
      if (f.get('Subtype').asName() !== 'Type0') { fonts.push(f.get('BaseFont').asName()); return; }
      fonts.push(f.get('BaseFont').asName() + (f.get('DescendantFonts').get(0).get('FontDescriptor').get('FontFile2').isStream() ? ' embedded' : ''));
    });
    assert.deepEqual(fonts.filter((f) => !/^Helvetica$/.test(f)).map((f) => f.replace(/^[A-Z]{6}\+/, 'XXXXXX+')), ['XXXXXX+tahoma embedded'], fonts.join());

    const r = mupdfRead(saved);
    assert.equal(r.repaired, false, 'MuPDF opens the saved file without repairing it');
    assert.ok(r.text.includes(TEXT), 'MuPDF reads the text: ' + r.text);
    assert.ok(Math.abs(r.lean - 0.2126) < 0.03, 'MuPDF: the letters lean 12 degrees, got ' + r.lean);
    const pl = pdfiumLean(saved);
    assert.ok(Math.abs(pl - 0.2126) < 0.06, 'PDFium draws them leaning, got ' + pl);

    // burnt into the page (Flatten): PDFium reads the text, with the skew in its matrix
    mu.flatten('f2a', null, {});
    const t = pdfiumText(mu.save('f2a', {}) as unknown as Uint8Array);
    assert.ok(t.text.includes(TEXT), 'PDFium reads the text: ' + t.text);
    assert.ok(Math.abs(t.m[2] / t.m[3] - 0.2126) < 0.01 && Math.abs(t.m[1]) < 1e-3, 'PDFium: the skew is in the text matrix, got ' + t.m.join(' '));
  } finally { mu.close('f2a'); }
});

test('F2: the slanted box is still a text box after reopening - its text changes and stays slanted', { skip: !upright && 'no upright sans font on this machine' }, () => {
  const first = boxFile('f2b', true);
  mu.close('f2b');
  mu.open('f2c', first.saved);
  try {
    const a = mu.annots('f2c', 0).find((x) => x.type === 'FreeText')!;
    assert.equal(a.contents, TEXT);
    assert.deepEqual([a.font?.family, a.font?.italic], ['Tahoma', true]);
    mu.updateAnnots('f2c', [{ page: 0, id: a.id, patch: { contents: 'IIII changed' } }]);
    const r = mupdfRead(mu.save('f2c', {}) as unknown as Uint8Array);
    assert.ok(r.text.includes('IIII changed'), r.text);
    assert.ok(Math.abs(r.lean - 0.2126) < 0.03, 'still leaning, got ' + r.lean);
  } finally { mu.close('f2c'); }
});

test('F2: not italic - upright as before', { skip: !upright && 'no upright sans font on this machine' }, () => {
  const { saved } = boxFile('f2d', false);
  mu.close('f2d');
  const r = mupdfRead(saved);
  assert.ok(r.text.includes(TEXT));
  assert.ok(Math.abs(r.lean) < 0.03, 'upright, got ' + r.lean);
});
