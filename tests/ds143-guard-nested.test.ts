// 0.14.3 fix (E14): a MuPDF error thrown and caught inside another MuPDF call (a device callback
// that calls MuPDF, picFrom / tbounds at depth 2) was neither counted nor had its stack put back -
// the guard did both only at depth 1, for errors that left the outermost call.
// Gate: the stack was already back after the run (the C frame that calls back into JS restores
// it; inside the run it stayed within ~1.5 KB) - only the count is fixed, the stack check stays.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import '../src/engine/mu';
import * as guard from '../src/engine/mupdf-guard';

guard.guardMupdf(mupdf);

test('E14: 300 errors caught inside a device callback are counted, and the stack is as before', () => {
  const d = new mupdf.PDFDocument();
  let ops = '0.2 0.4 0.8 rg\n';
  for (let i = 0; i < 300; i++) ops += `${20 + (i % 20) * 25} ${20 + Math.floor(i / 20) * 25} 4 4 re f\n`;
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ops));
  const page = d.loadPage(0);
  const list = page.toDisplayList();
  const s0 = guard.mupdfStack(), e0 = guard.mupdfErrors();
  assert.ok(s0 > 0, 'the patched MuPDF exports its stack pointer');
  let caught = 0, drift = 0;
  list.run(new mupdf.Device({
    fillPath() {
      try { d.loadPage(99999); } catch { caught++; }
      drift = Math.max(drift, Math.abs(guard.mupdfStack() - s0));
    },
  }), mupdf.Matrix.identity);
  assert.equal(caught, 300, 'each fill tried the missing page');
  console.log(`stack after the run: ${guard.mupdfStack() - s0} from before, largest drift inside: ${drift}`);
  assert.equal(guard.mupdfStack(), s0, 'the stack is what it was before');
  assert.equal(guard.mupdfErrors(), e0 + 300, 'each nested error counted once');
});
