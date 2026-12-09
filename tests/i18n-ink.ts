// What is drawn, not what is read back (PLAN-I18N D1): the app marks groups of letters with their text, so
// that they can be found and copied, and stands empty glyphs in for marks. None of that may be seen. The
// page is written twice, as the app does it and with the marking switched off, and the two pictures must be
// the same, pixel for pixel. Every test that writes Arabic, Malayalam or Russian text looks at its picture
// this way: reading the text back says nothing about what is on the page.
import '../src/engine/mupdf-pre.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const mupdf = await import('mupdf');
const { setMarkingForTests } = await import('../src/engine/shape');

export interface Picture { w: number; h: number; p: Uint8ClampedArray | Uint8Array }
export function pageCount(bytes: Uint8Array): number { const d = mupdf.Document.openDocument(bytes, 'application/pdf'); try { return d.countPages(); } finally { d.destroy(); } }
/** a page as it is seen, markups and form fields too, in greys */
export function picture(bytes: Uint8Array, page = 0, scale = 4): Picture {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const px = d.loadPage(page).toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceGray, false, true);
    return { w: px.getWidth(), h: px.getHeight(), p: px.getPixels().slice() };
  } finally { d.destroy(); }
}
/** the pixels two pictures differ in, by more than `tol`: how many, and the box round them */
export function differ(a: Picture, b: Picture, tol = 0, skip?: (x: number, y: number) => boolean): { n: number; box: [number, number, number, number] } {
  assert.deepEqual([a.w, a.h], [b.w, b.h], 'two pictures of one size');
  let n = 0;
  const box: [number, number, number, number] = [1e9, 1e9, -1, -1];
  for (let i = 0; i < a.p.length; i++) {
    if (Math.abs(a.p[i] - b.p[i]) <= tol) continue;
    const x = i % a.w, y = Math.floor(i / a.w);
    if (skip?.(x, y)) continue;
    n++;
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return { n, box };
}
const inkOf = (a: Picture) => a.p.reduce((n, v) => n + (v < 128 ? 1 : 0), 0);

/** a picture as a .png, to be looked at (INK_SHOTS=<folder>) */
function png(a: Picture): Buffer {
  const raw = Buffer.alloc((a.w + 1) * a.h);
  for (let y = 0; y < a.h; y++) Buffer.from(a.p.buffer, a.p.byteOffset + y * a.w, a.w).copy(raw, y * (a.w + 1) + 1);
  const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t, 'latin1'), d]); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(zlib.crc32(b), b.length + 4); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(a.w, 0); head.writeUInt32BE(a.h, 4); head[8] = 8; head[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export function shot(a: Picture, name: string) {
  const dir = process.env.INK_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/' + name.replace(/[^\p{L}\p{N}.-]+/gu, '-') + '.png', png(a));
}

/** `write` gives the saved file: the picture of every page must be the same with the marking and without;
 *  gives the file as the app writes it */
export function inkEqual(write: () => Uint8Array, what: string): Uint8Array {
  const as = write();
  let bare: Uint8Array;
  setMarkingForTests(false);
  try { bare = write(); } finally { setMarkingForTests(true); }
  const n = pageCount(as);
  assert.equal(pageCount(bare), n, what);
  for (let k = 0; k < n; k++) {
    // (MuPDF puts a glyph on the nearest quarter of a pixel: one that falls on the border between two can go
    // either way, at one size of the picture. What is drawn and is no letter is there at every size.)
    let said = '';
    for (const scale of [4, 3.7, 4.3]) {
      const a = picture(as, k, scale), b = picture(bare, k, scale), d = differ(a, b);
      if (scale === 4) shot(a, what + (n > 1 ? '-' + (k + 1) : ''));
      assert.ok(inkOf(b) > 20, `${what}: something is drawn`);
      said = d.n ? `${what}: ${d.n} pixels are drawn that the letters do not have (ink ${inkOf(a)} against ${inkOf(b)}), in ${d.box.map((v) => (v / scale).toFixed(0)).join(', ')} pt` : '';
      if (!said) break;
    }
    assert.equal(said, '');
  }
  return as;
}