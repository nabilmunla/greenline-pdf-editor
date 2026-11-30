// 0.14.2 fix (D12): when a draw threw, the editing engine let go of
// the drawing device but not the picture (renderAnnots, renderOne, colourAround) or the page
// (pagePicture, thumbOf); cropPages dropped its cached page objects without letting them go.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

type Fn = (this: unknown, ...a: unknown[]) => unknown;
/** replace proto[key] for the length of `body`; `wrap` gets the original */
function withSpies(spies: [object, string, (orig: Fn) => Fn][], body: () => void) {
  const saved = spies.map(([p, k]) => [p, k, Object.getOwnPropertyDescriptor(p, k)] as const);
  for (const [p, k, wrap] of spies) (p as Record<string, unknown>)[k] = wrap((p as Record<string, Fn>)[k]);
  try { body(); } finally {
    for (const [p, k, d] of saved) { if (d) Object.defineProperty(p, k, d); else delete (p as Record<string, unknown>)[k]; }
  }
}
const boom = (): Fn => () => { throw new Error('a broken drawing'); };

/** one A4 page with a square markup (and a redaction marked to take the page's colour) */
function sample(pages = 1, redact = false): Uint8Array {
  const d = new mupdf.PDFDocument();
  for (let i = 0; i < pages; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.newDictionary(), '0 0 1 rg 100 100 200 200 re f'));
  const p = d.loadPage(0) as mupdf.PDFPage;
  const a = p.createAnnotation('Square'); a.setRect([50, 50, 150, 150]); a.update();
  if (redact) { const r = p.createAnnotation('Redact'); r.setRect([90, 90, 150, 150]); r.getObject().put('GCCFill', d.newName('Auto')); }
  return d.saveToBuffer('').asUint8Array().slice();
}

/** pictures and devices made and let go while `body` runs (made: counted at clear / close) */
function drawCount(throwAt: [object, string], body: () => void) {
  const pix = new Set<unknown>(), dev = new Set<unknown>(), pixGone = new Set<unknown>(), devGone = new Set<unknown>();
  const PX = mupdf.Pixmap.prototype, DV = mupdf.DrawDevice.prototype;
  withSpies([
    [throwAt[0], throwAt[1], boom],
    [PX, 'clear', (o) => function (this: unknown, ...a) { pix.add(this); return o.apply(this, a); }],
    [DV, 'close', (o) => function (this: unknown, ...a) { dev.add(this); return o.apply(this, a); }],
    [PX, 'destroy', (o) => function (this: unknown, ...a) { pixGone.add(this); return o.apply(this, a); }],
    [DV, 'destroy', (o) => function (this: unknown, ...a) { devGone.add(this); return o.apply(this, a); }],
  ], () => assert.throws(body, /a broken drawing/));
  assert.ok(pix.size >= 1, 'a picture was made');
  assert.equal([...pix].filter((x) => pixGone.has(x)).length, pix.size, 'every picture is let go');
  assert.equal([...dev].filter((x) => devGone.has(x)).length, dev.size, 'every device is let go');
}

/** pages loaded and let go while `body` runs */
function pageCount(spies: [object, string, (orig: Fn) => Fn][], body: () => void) {
  const made = new Set<unknown>(), gone = new Set<unknown>();
  withSpies([
    ...spies,
    [mupdf.PDFDocument.prototype, 'loadPage', (o) => function (this: unknown, ...a) { const p = o.apply(this, a); made.add(p); return p; }],
    [mupdf.PDFPage.prototype, 'destroy', (o) => function (this: unknown, ...a) { gone.add(this); return o.apply(this, a); }],
  ], body);
  assert.ok(made.size >= 1, 'a page was loaded');
  assert.equal([...made].filter((x) => gone.has(x)).length, made.size, 'every page is let go');
}

test('D12: renderAnnots lets go of its picture when the draw throws', () => {
  mu.open('lk1', sample());
  try { drawCount([mupdf.PDFPage.prototype, 'runPageAnnots'], () => mu.renderAnnots('lk1', 0, 1, 0, 0, 200, 200)); } finally { mu.close('lk1'); }
});

test('D12: renderOne lets go of its picture when the draw throws', () => {
  mu.open('lk2', sample());
  try {
    const aid = mu.annots('lk2', 0)[0].id;
    drawCount([mupdf.PDFAnnotation.prototype, 'run'], () => mu.renderOne('lk2', 0, aid, 1));
  } finally { mu.close('lk2'); }
});

test('D12: colourAround (redaction in the page colour) lets go of its picture when the draw throws', () => {
  mu.open('lk3', sample(1, true));
  try { drawCount([mupdf.PDFPage.prototype, 'runPageContents'], () => mu.applyRedactions('lk3')); } finally { mu.close('lk3'); }
});

test('D12: pagePicture and thumbOf let go of the page when the draw throws', () => {
  const bytes = sample();
  pageCount([[mupdf.PDFPage.prototype, 'toPixmap', boom]], () => assert.throws(() => mu.pagePicture(bytes, 0, 150, 4000), /a broken drawing/));
  pageCount([[mupdf.PDFPage.prototype, 'toPixmap', boom]], () => assert.throws(() => mu.thumbOf(bytes, 0, 100), /a broken drawing/));
});

test('D12: cropPages lets go of the page objects it drops', () => {
  const bytes = sample(3);
  pageCount([], () => {
    mu.open('lk5', bytes);
    try {
      mu.annots('lk5', 0); mu.annots('lk5', 1); mu.annots('lk5', 2);
      mu.cropPages('lk5', [0, 1, 2], [10, 10, 500, 700]);
    } finally { mu.close('lk5'); }
  });
});
