// 0.14.3 fix (E1): a file rewritten in place by another program while it is open here - the editing
// engine still reads it through its handle, at the old offsets - was saved anyway: the result mixed
// the new file's bytes with the old one's structure (a damaged file). The save is refused now.
// A file saved over the usual way (moved aside, a new one put at its name) or only touched still saves.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ds143-save-'));
process.env.TMPDIR = scratch; process.env.TEMP = scratch; process.env.TMP = scratch;
process.argv[2] = 'assets';
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { editHandlers, runToFile } = await import('../src/engine/host');
const { VFile } = await import('../src/engine/files');

function makePdf(n: number, word = 'PAGE'): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let i = 0; i < n; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, `BT /F1 18 Tf 72 700 Td (${word} ${i}) Tj ET`));
  return d.saveToBuffer('compress').asUint8Array().slice();
}
function openFile(h: Record<string, (...a: any[]) => any>, id: string, file: string) {
  const vf = new VFile({ path: file }) as InstanceType<typeof VFile> & { $src?: { path: string } };
  vf.$src = { path: file };
  h.open(id, vf);
}
const h = await editHandlers();
let n = 0;
/** a 3-page file open in the editing engine with one markup added */
function setup() {
  const dir = path.join(scratch, 'case' + (++n));
  fs.mkdirSync(dir);
  const file = path.join(dir, 'Harbour Depot.pdf');
  fs.writeFileSync(file, makePdf(3));
  const id = 'd' + n;
  openFile(h, id, file);
  mu.createAnnot(id, 0, { type: 'Square', rect: [10, 10, 60, 60] } as never);
  return { file, id, out: path.join(dir, 'out.pdf') };
}
function check(out: string) {
  const d = mupdf.Document.openDocument(fs.readFileSync(out), 'application/pdf').asPDF()!;
  assert.equal(d.countPages(), 3);
  assert.equal(d.loadPage(0).getAnnotations().length, 1, 'the markup is saved');
}

test('E1 (a): the file rewritten in place while open: every kind of save is refused, nothing written', () => {
  const { file, id, out } = setup();
  fs.writeFileSync(file, makePdf(5, 'OTHER CONTENT'));
  for (const opts of [{ incremental: true }, {}]) {
    assert.throws(() => runToFile(mu.withSink, out, () => h.save(id, opts)), /changed by another program/);
    assert.equal(fs.existsSync(out), false, 'nothing written for ' + JSON.stringify(opts));
  }
  h.close(id);
});

test('E1 (b): the file saved over by moving it aside and putting a new one at its name: save works', () => {
  const { file, id, out } = setup();
  fs.renameSync(file, file + '.old');
  fs.writeFileSync(file, makePdf(5, 'OTHER CONTENT'));
  runToFile(mu.withSink, out, () => h.save(id, { incremental: true }));
  check(out);
  h.close(id);
});

test('E1 (c): only the file time changed (same bytes): save works', () => {
  const { file, id, out } = setup();
  const t = new Date(Date.now() + 60_000);
  fs.utimesSync(file, t, t);
  runToFile(mu.withSink, out, () => h.save(id, { incremental: true }));
  check(out);
  h.close(id);
});

// (d) the window: that refusal is said as it is - not tried again through the temp folder
test('E1 (d): the window rethrows the refusal and does not retry through the temp folder', async () => {
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.gcc = {
    renderers: 2, log: () => {}, settings: async () => ({}), info: async () => ({ user: 't' }), user: async () => 't',
    dropTemp: async () => true, stat: async () => ({ size: 100, mtime: 1, writable: true }), recoveryClear: async () => {},
    recoveryPath: async () => '/rec/x.pdf', recoveryMeta: async () => {}, enginesStart: async () => true, cacheGet: async () => null,
    cachePut: async () => {}, docsClosed: () => {}, commit: async () => ({ size: 120, mtime: 2, inPlace: false }),
  };
  const { renderers, editor } = await import('../src/ui/engines');
  const { PdfDoc } = await import('../src/ui/doc');
  type Fn = (...a: unknown[]) => unknown;
  const page = (k: number) => ({ w: 595, h: 842, rot: 0, label: String(k + 1) });
  const stub = (c: unknown, impl: Record<string, Fn>) => { (c as { call: Fn }).call = async (m: unknown, a: unknown, out?: unknown) => { const f = impl[m as string]; if (!f) throw new Error('not stubbed: ' + m); return f(...((a as unknown[]) || []), out); }; };
  const MSG = "Harbour Depot.pdf was changed by another program while it was open here, so it can't be saved from this tab (the result would be a damaged file). Close the tab and open the file again.";
  const outs: unknown[] = [];
  stub(editor, {
    open: () => ({ pages: [page(0)], needsPassword: false, repaired: false, hasForms: false, size: 100, look: false }),
    getData: () => ({}), history: () => ({ undo: [], redo: [] }), close: () => true, noteChange: () => true,
    heavyCandidates: () => ({ candidates: [], shown: [] }), sourceOf: () => ({ path: '/Harbour Depot.pdf' }),
    drawSnapshot: () => ({ path: '/work/draw.pdf' }),
    save: (_id: unknown, _opts: unknown, out: unknown) => { outs.push(out); throw new Error(MSG); },
  });
  renderers.forEach((r) => stub(r, { open: () => true, close: () => true }));
  const d = new PdfDoc('/Harbour Depot.pdf');
  await d.load({ path: '/Harbour Depot.pdf' });
  try {
    d.dirty = true;
    await assert.rejects(d.save(), /changed by another program/);
    assert.equal(outs.length, 1, 'saved once, into the file\'s folder - muFile(\'save\') (the temp folder) was not called');
    assert.notEqual(outs[0], true);
  } finally { await d.close(); }
});
