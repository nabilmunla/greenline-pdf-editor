// 0.15.1 fix: an area highlight (Highlight tool dragged on an empty spot, kind 'area-highlight')
// showed bulgy left and right sides once made. MuPDF draws every Highlight quad with curved ends
// (right for a line of text, its bulge grows with the quad's height). An area highlight now has
// a straight-sided drawing of its own - its rectangle filled, multiply-blended like MuPDF's -
// written after every MuPDF redraw; a text highlight keeps MuPDF's look.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

const H = 400;
/** page-space quad of the dragged box x 50..300, y 100..250 (PDF space: y 150..300) */
const Q = [50, 100, 300, 100, 50, 250, 300, 250];

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, H, H], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** the appearance stream (ops), its box and the markup's /Rect, read from a saved file */
function lookIn(bytes: Uint8Array, idx = 0) {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf') as mupdf.PDFDocument;
  const a = (d.loadPage(0) as mupdf.PDFPage).getAnnotations().filter((x) => x.getType() === 'Highlight')[idx];
  return look(a);
}
function look(a: mupdf.PDFAnnotation) {
  const o = a.getObject();
  const n = o.get('AP', 'N');
  const nums = (x: mupdf.PDFObject) => { const r: number[] = []; for (let i = 0; i < x.length; i++) r.push(x.get(i).asNumber()); return r; };
  return {
    type: a.getType(),
    kind: o.get('GCCKind').isNull() ? '' : o.get('GCCKind').asName(),
    ops: n.readStream().asString(),
    bbox: nums(n.get('BBox')),
    rect: nums(o.get('Rect')),
    res: n.get('Resources').resolve().get('ExtGState').resolve().toString(),
  };
}

const near = (a: number[], b: number[], msg: string) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01), `${msg}: ${a} vs ${b}`);

/** straight: no curve operator, one rectangle filled - exactly the box (PDF space) */
function straight(l: ReturnType<typeof look>, box: number[], what: string) {
  assert.ok(!/(^|\s)[cvy](\s|$)/.test(l.ops), `${what}: the drawing has a curve: ${l.ops}`);
  const m = l.ops.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+re\s+f\b/);
  assert.ok(m, `${what}: no filled rectangle: ${l.ops}`);
  const [x, y, w, h] = m!.slice(1, 5).map(Number);
  near([x, y, x + w, y + h], box, `${what}: filled rectangle`);
  near(l.bbox, box, `${what}: appearance box`);
  near(l.rect, box, `${what}: /Rect`);
  assert.match(l.res, /\/BM\s*\/Multiply/, `${what}: multiply blend kept`);
  assert.equal(l.type, 'Highlight', `${what}: still a Highlight`);
  assert.equal(l.kind, 'area-highlight', `${what}: still an area highlight`);
}

function saved(id: string) { return mu.save(id, {}) as unknown as Uint8Array; }

test('an area highlight is drawn straight-sided, through colour, opacity, move, undo/redo, save, paste', () => {
  const id = 'ahl1';
  mu.open(id, blank());
  try {
    const a = mu.createAnnot(id, 0, { type: 'Highlight', quads: [Q], color: [1, 1, 0], opacity: 0.5, kind: 'area-highlight' });
    assert.equal(a.type, 'Highlight');
    assert.equal(a.kind, 'area-highlight');
    const BOX = [50, 150, 300, 300];
    let l = lookIn(saved(id));
    straight(l, BOX, 'made');
    assert.match(l.ops, /1 1 0 rg/, 'yellow');
    assert.match(l.res, /\/ca\s*\.5/, 'its opacity');

    mu.updateAnnots(id, [{ page: 0, id: a.id, patch: { color: [0, 1, 0] } }]);
    l = lookIn(saved(id));
    straight(l, BOX, 'colour changed');
    assert.match(l.ops, /0 1 0 rg/, 'green after the change');

    mu.updateAnnots(id, [{ page: 0, id: a.id, patch: { opacity: 0.3 } }]);
    l = lookIn(saved(id));
    straight(l, BOX, 'opacity changed');
    assert.match(l.res, /\/ca\s*\.3/, 'new opacity');

    mu.moveAnnots(id, [{ page: 0, id: a.id }], 20, 10); // page space: right 20, down 10
    const MOVED = [70, 140, 320, 290];
    straight(lookIn(saved(id)), MOVED, 'moved');

    mu.undo(id);
    straight(lookIn(saved(id)), BOX, 'move undone');
    mu.redo(id);
    straight(lookIn(saved(id)), MOVED, 'move redone');

    // save + reopen, then a change in the reopened file
    const bytes = saved(id);
    mu.open('ahl1b', bytes);
    try {
      const b = mu.annots('ahl1b', 0).find((x) => x.type === 'Highlight')!;
      assert.equal(b.kind, 'area-highlight');
      straight(lookIn(saved('ahl1b')), MOVED, 'reopened');
      mu.updateAnnots('ahl1b', [{ page: 0, id: b.id, patch: { color: [1, 0, 0] } }]);
      straight(lookIn(saved('ahl1b')), MOVED, 'reopened, colour changed');
    } finally { mu.close('ahl1b'); }

    // copy / paste (same file), shifted
    const [c] = mu.copyAnnots(id, [{ page: 0, id: a.id }], id, 0, -30, 50);
    assert.equal(c.kind, 'area-highlight');
    const PASTED = [40, 90, 290, 240];
    straight(lookIn(saved(id), 1), PASTED, 'pasted copy');

    // the page drawn: white just outside the left and right edges, colour inside
    const d = mupdf.Document.openDocument(saved(id), 'application/pdf');
    const pix = d.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
    const px = pix.getPixels(), W = pix.getWidth();
    const at = (x: number, y: number) => { const i = (y * W + x) * 3; return [px[i], px[i + 1], px[i + 2]]; };
    // the moved original: page space x 70..320, y 110..260 (the paste overlaps it only left of x 290)
    for (const y of [112, 130, 185, 240, 258]) {
      assert.deepEqual(at(323, y), [255, 255, 255], `white just right of the right edge at y ${y}`);
      assert.notDeepEqual(at(316, y), [255, 255, 255], `coloured just inside the right edge at y ${y}`);
    }
    // the paste: x 40..290, y 160..310 (left edge clear of the original below y 260)
    for (const y of [265, 285, 308]) {
      assert.deepEqual(at(37, y), [255, 255, 255], `white just left of the pasted left edge at y ${y}`);
      assert.notDeepEqual(at(43, y), [255, 255, 255], `coloured just inside the pasted left edge at y ${y}`);
    }

    // burnt in (Flatten): still straight
    assert.equal(mu.flatten(id, null), 2);
    const f = mupdf.Document.openDocument(saved(id), 'application/pdf');
    const fp = f.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
    const fx = fp.getPixels();
    const fat = (x: number, y: number) => { const i = (y * W + x) * 3; return [fx[i], fx[i + 1], fx[i + 2]]; };
    assert.deepEqual(fat(323, 185), [255, 255, 255], 'flattened: white just right of the right edge');
    assert.notDeepEqual(fat(316, 185), [255, 255, 255], 'flattened: coloured just inside it');
  } finally { mu.close(id); }
});

test('a text highlight keeps MuPDF\'s own drawing', () => {
  // MuPDF's drawing of the same quad, made directly
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, H, H], 0, {}, ''));
  const ref = (d.loadPage(0) as mupdf.PDFPage).createAnnotation('Highlight');
  ref.setQuadPoints([Q] as unknown as mupdf.Quad[]);
  ref.setColor([1, 1, 0]);
  ref.setOpacity(0.5);
  ref.update();
  const want = look(ref);
  assert.match(want.ops, /(^|\s)c(\s|$)/, 'MuPDF draws curved ends');

  const id = 'ahl2';
  mu.open(id, blank());
  try {
    const a = mu.createAnnot(id, 0, { type: 'Highlight', quads: [Q], color: [1, 1, 0], opacity: 0.5 });
    let got = lookIn(saved(id));
    assert.equal(got.ops, want.ops, 'same drawing as MuPDF');
    near(got.rect, want.rect, 'same /Rect as MuPDF');
    mu.updateAnnots(id, [{ page: 0, id: a.id, patch: { opacity: 0.5, color: [1, 1, 0] } }]);
    mu.moveAnnots(id, [{ page: 0, id: a.id }], 0, 0);
    got = lookIn(saved(id));
    assert.equal(got.ops, want.ops, 'same drawing after a change and a move');
  } finally { mu.close(id); }
});
