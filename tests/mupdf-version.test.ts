// Q18: MuPDF is pinned to the exact version the app was checked against (1.28.1). On 7 Dec 2026 an
// `npm install` on one PC moved it to 1.28.6 under a "^1.28.1" range, and 1.28.6 loses Undo after a
// save. This test fails when package.json, the lock file and node_modules disagree, or when the
// engine file is not the one 0.15.0 shipped; and it keeps the Undo-after-save check, run on MuPDF
// alone, so a newer MuPDF can be tried only as its own task with every test green.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..');
const PINNED = '1.28.1';
const WASM_SHA256 = '5a30ef7b027f541e'; // first 16 hex of node_modules/mupdf/dist/mupdf-wasm.wasm, as in 0.15.0
const MUPDF_DIR = process.env.PDFED_MUPDF_DIR ?? join(root, 'node_modules', 'mupdf'); // (a copy to check, for the proof)

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

test('MuPDF: package.json, the lock file and node_modules all name the pinned version', () => {
  const pkg = json(join(root, 'package.json'));
  const lock = json(join(root, 'package-lock.json'));
  assert.equal(pkg.dependencies.mupdf, PINNED, 'package.json must pin the exact version (no ^ or ~)');
  assert.equal(lock.packages[''].dependencies.mupdf, PINNED, 'the lock file root must pin the exact version');
  assert.equal(lock.packages['node_modules/mupdf'].version, PINNED, 'the lock file resolves the pinned version');
  assert.equal(json(join(MUPDF_DIR, 'package.json')).version, PINNED, 'node_modules/mupdf is not the pinned version: run npm ci');
});

test('MuPDF: the engine file is the one the app was checked with', () => {
  const sha = createHash('sha256').update(readFileSync(join(MUPDF_DIR, 'dist', 'mupdf-wasm.wasm'))).digest('hex');
  assert.equal(sha.slice(0, 16), WASM_SHA256);
});

test('MuPDF alone: Undo after a save takes the change back', async () => {
  const mupdf = await import(pathToFileURL(join(MUPDF_DIR, 'dist', 'mupdf.js')).href);
  // (a document opened from a file, as the app's are: a new, never-saved one does not show it)
  const made = new mupdf.PDFDocument();
  made.insertPage(-1, made.addPage([0, 0, 200, 200], 0, null, ''));
  const buf = made.saveToBuffer('');
  const bytes = buf.asUint8Array().slice();
  buf.destroy(); made.destroy();
  for (const how of ['', 'incremental']) {
    const doc = mupdf.Document.openDocument(bytes, 'application/pdf').asPDF();
    doc.enableJournal();
    doc.beginOperation('add a note');
    doc.loadPage(0).createAnnotation('Text');
    doc.endOperation();
    assert.equal(doc.loadPage(0).getAnnotations().length, 1);
    doc.saveToBuffer(how).destroy();
    doc.undo();
    assert.equal(doc.loadPage(0).getAnnotations().length, 0, `Undo after a ${how || 'full'} save did not take the note back`);
    doc.destroy();
  }
});
