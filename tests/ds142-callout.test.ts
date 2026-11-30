// 0.14.2 fix (D18): a callout's line (/CL, in the page's own coordinates) was read
// through a bare y-flip when the markup has no /P - every point came back above the sheet.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/** an A4 page with a callout whose /CL is (200,300) (250,350) (300,350); /P to the page or not */
function callout(withP: boolean): Uint8Array {
  const d = new mupdf.PDFDocument();
  const page = d.addPage([0, 0, 595, 842], 0, d.newDictionary(), '');
  d.insertPage(-1, page);
  const a = d.newDictionary();
  a.put('Type', d.newName('Annot')); a.put('Subtype', d.newName('FreeText')); a.put('IT', d.newName('FreeTextCallout'));
  a.put('Rect', [300, 330, 450, 380]); a.put('CL', [200, 300, 250, 350, 300, 350]);
  a.put('DA', d.newString('0 0 0 rg /Helv 12 Tf')); a.put('Contents', d.newString('See here'));
  if (withP) a.put('P', d.findPage(0));
  const annots = d.newArray(); annots.push(d.addObject(a));
  d.findPage(0).put('Annots', annots);
  return d.saveToBuffer('').asUint8Array().slice();
}
type Callout = { id: number; callout?: number[][] };
const first = (id: string) => (mu.annots(id, 0) as unknown as Callout[])[0];
const near = (a: number[][] | undefined, b: number[][]) => {
  assert.ok(a, 'a callout line is reported');
  assert.equal(a!.length, b.length);
  a!.forEach((p, i) => { assert.ok(Math.abs(p[0] - b[i][0]) < 0.01 && Math.abs(p[1] - b[i][1]) < 0.01, `point ${i}: ${p} (want ${b[i]})`); });
};
const WANT = [[200, 542], [250, 492], [300, 492]];

test('D18: a callout with no /P: its points are on the page, (x, 842 - y)', () => {
  mu.open('co1', callout(false));
  try { near(first('co1').callout, WANT); } finally { mu.close('co1'); }
});

test('D18: a callout with /P is unchanged', () => {
  mu.open('co2', callout(true));
  try { near(first('co2').callout, WANT); } finally { mu.close('co2'); }
});

test('D18: a callout with no /P keeps its tip when its box is moved', () => {
  mu.open('co3', callout(false));
  try {
    const a = first('co3');
    mu.updateAnnots('co3', [{ page: 0, id: a.id, patch: { rect: [320, 400, 470, 450] } as Partial<mu.AnnotSpec> }]);
    const b = first('co3');
    near(b.callout?.slice(0, 1), [WANT[0]]);
  } finally { mu.close('co3'); }
});
