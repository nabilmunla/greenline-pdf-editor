// 0.14.2 fix (D7): a huge /St in the page labels was written out in full - letters
// repeated (2,000,000,000 / 26 letters per page) or roman numerals (two million M's) - for every page.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function labelled(style: string, start: number): Uint8Array {
  const d = new mupdf.PDFDocument();
  for (let i = 0; i < 3; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const nums = d.newArray();
  nums.push(0);
  const r = d.newDictionary(); r.put('S', d.newName(style)); r.put('St', start); nums.push(r);
  const pl = d.newDictionary(); pl.put('Nums', nums);
  d.getTrailer().get('Root').put('PageLabels', pl);
  return d.saveToBuffer('').asUint8Array().slice();
}
function labels(style: string, start: number): string[] {
  const r = mu.open('lb7', labelled(style, start)) as { pages: { label: string }[] };
  mu.close('lb7');
  return r.pages.map((p) => p.label);
}

test('D7: a huge /St gives page labels of a sane length (letters and roman)', () => {
  for (const s of ['A', 'r']) {
    const l = labels(s, 2000000000);
    assert.equal(l.length, 3);
    for (const x of l) assert.ok(x.length <= 120, `/S /${s}: a label of ${x.length} characters`);
  }
});

test('D7: ordinary labels are unchanged', () => {
  assert.deepEqual(labels('r', 4), ['iv', 'v', 'vi']);
  assert.deepEqual(labels('A', 27), ['AA', 'BB', 'CC']);
  assert.deepEqual(labels('r', 99), ['xcix', 'c', 'ci']);
});
