// 0.14.3 fix (E2): after an editing-engine restart the document is read from its own recovery copy,
// and the next copy goes to that same path. The copy was taken as its own base (the "changes only"
// written over it - the base gone), and on Windows the copy could not be put in place at all (a
// rename over a file the engine holds open is refused).
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ds143-rec-'));
process.env.TMPDIR = scratch; process.env.TEMP = scratch; process.env.TMP = scratch;
process.argv[2] = 'assets';
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { editHandlers } = await import('../src/engine/host');
const { VFile } = await import('../src/engine/files');
type Src = { path: string; size?: number; delta?: string; mtime?: number };

function makePdf(n: number): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let i = 0; i < n; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, `BT /F1 18 Tf 72 700 Td (LEVEL ${i}) Tj ET`));
  return d.saveToBuffer('compress').asUint8Array().slice();
}
function openSrc(h: Record<string, (...a: any[]) => any>, id: string, src: Src) {
  const vf = new VFile(src) as InstanceType<typeof VFile> & { $src?: Src };
  vf.$src = src;
  h.open(id, vf);
}
/** the markups on page 1 of what a source reads as */
function markupsOf(src: Src): number {
  const vf = new VFile(src);
  try {
    const b = new Uint8Array(vf.size);
    assert.equal(vf.read(b, 0, b.length, 0), b.length);
    return mupdf.Document.openDocument(b, 'application/pdf').asPDF()!.loadPage(0).getAnnotations().length;
  } finally { vf.close(); }
}
const asSrc = (rec: string, r: { base: { path: string; size: number; mtime: number } | null }): Src =>
  r.base ? { path: r.base.path, size: r.base.size, mtime: r.base.mtime, delta: rec } : { path: rec };
const leftover = (dir: string) => fs.readdirSync(dir).filter((f) => /\.tmp$|\.old-/.test(f));
const h = await editHandlers();

test('E2 (a): the document read from rec.pdf: a recovery copy to rec.pdf keeps its base and is written', () => {
  const dir = fs.mkdtempSync(path.join(scratch, 'a-'));
  const rec = path.join(dir, 'rec.pdf');
  fs.writeFileSync(rec, makePdf(2));
  openSrc(h, 'r', { path: rec });
  mu.createAnnot('r', 0, { type: 'Square', rect: [10, 10, 60, 60] } as never);
  const r1 = h.writeRecovery('r', rec, 0);
  assert.notEqual(r1.base?.path, rec, 'the base is not the file the copy is written to');
  assert.equal(markupsOf(asSrc(rec, r1)), 1);
  mu.createAnnot('r', 0, { type: 'Circle', rect: [100, 100, 160, 160] } as never);
  const r2 = h.writeRecovery('r', rec, 0);
  assert.notEqual(r2.base?.path, rec);
  assert.equal(markupsOf(asSrc(rec, r2)), 2);
  h.close('r');
  assert.deepEqual(leftover(dir), []);
});

test('E2 (b): the document read from a base + changes pair: a recovery copy to the same changes file is written', () => {
  const dir = fs.mkdtempSync(path.join(scratch, 'b-'));
  const base = path.join(dir, 'base.pdf');
  const rec = path.join(dir, 'rec.pdf');
  fs.writeFileSync(base, makePdf(2));
  // (a real pair: the first recovery copy of another tab of that file)
  openSrc(h, 'p', { path: base });
  mu.createAnnot('p', 0, { type: 'Square', rect: [10, 10, 60, 60] } as never);
  const r0 = h.writeRecovery('p', rec, 0);
  h.close('p');
  assert.ok(r0.base, 'a pair');
  const pair = asSrc(rec, r0);
  openSrc(h, 'q', pair);
  mu.createAnnot('q', 0, { type: 'Circle', rect: [100, 100, 160, 160] } as never);
  const r1 = h.writeRecovery('q', rec, 0);
  assert.notEqual(r1.base?.path, rec);
  assert.equal(markupsOf(asSrc(rec, r1)), 2);
  h.close('q');
  assert.deepEqual(leftover(dir), []);
});
