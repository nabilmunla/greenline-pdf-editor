// 0.14.2 fix (D11): every MuPDF error leaks a little of its C stack unless the
// guard puts the stack pointer back and counts it. DocumentWriter was not guarded, and no constructor
// was (new mupdf.Image(junk) at the top level: the stack moved, nothing counted).
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mupdf from 'mupdf';
import '../src/engine/mu';
import * as guard from '../src/engine/mupdf-guard';

// (as the engine host does when it starts)
guard.guardMupdf(mupdf);
const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const guarded = (guard as unknown as { guarded?: <T>(f: () => T) => T }).guarded;

test('D11 gate: a constructor that throws outside any guarded call moves the stack and counts nothing', () => {
  const s0 = guard.mupdfStack(), e0 = guard.mupdfErrors();
  assert.ok(s0 > 0, 'the patched MuPDF exports its stack pointer');
  assert.throws(() => new mupdf.Image(junk));
  assert.notEqual(guard.mupdfStack(), s0, 'the stack moved (the fault #8 names)');
  assert.equal(guard.mupdfErrors(), e0, 'and nothing was counted');
});

test('D11: through guarded(), a constructor that throws leaves the stack as it was and is counted', () => {
  assert.equal(typeof guarded, 'function', 'mupdf-guard exports guarded');
  const s0 = guard.mupdfStack(), e0 = guard.mupdfErrors();
  assert.throws(() => guarded!(() => new mupdf.Image(junk)), /image/i);
  assert.equal(guard.mupdfStack(), s0, 'the stack is put back');
  assert.equal(guard.mupdfErrors(), e0 + 1, 'the error is counted');
  assert.equal(guarded!(() => 7), 7, 'a call that works gives its result');
});

test('D11: a DocumentWriter method that throws is counted and its stack put back', () => {
  const w = new mupdf.DocumentWriter(new mupdf.Buffer(), 'pdf', '');
  w.beginPage([0, 0, 10, 10]);
  const s0 = guard.mupdfStack(), e0 = guard.mupdfErrors();
  assert.throws(() => w.beginPage([0, 0, 10, 10]), /without ending/);
  assert.equal(guard.mupdfErrors(), e0 + 1, 'counted');
  assert.equal(guard.mupdfStack(), s0, 'the stack is put back');
});

test('D11: the constructors at the top-level sites go through guarded()', () => {
  const src = readFileSync(new URL('../src/engine/mu.ts', import.meta.url), 'utf8');
  assert.match(src, /guarded\(\(\) => new mupdf\.DocumentWriter\(/, 'the pictures-to-PDF writer');
  assert.match(src, /guarded\(\(\) => new mupdf\.Image\(data\)\)/, 'a picture that may not be readable');
  assert.ok((src.match(/guarded\(\(\) => new mupdf\.Pixmap\(/g) || []).length >= 2, 'the markup tile and the print preview pictures');
});
