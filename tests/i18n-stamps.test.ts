// The ready-made stamps drawn in Arabic, Malayalam and Russian (PLAN-I18N B14): every letter there, the words
// inside the border and read back exactly by both engines, the same after saving, opening again and
// flattening; the name and date line keeps 0-9; the English stamps are drawn exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { setLang } = await import('../src/i18n/index');
const S = await import('../src/ui/stamps');

const cat = (l: string) => JSON.parse(fs.readFileSync(`src/i18n/${l}.json`, 'utf8')) as Record<string, string>;
const inWords = S.builtinStamps;
function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
type Design = import('../src/engine/mu').StampDesign;
/** the English hash was taken at twice the size; the pages here take the longest words at 1.2 */
let SC = 1.2;
function place(id: string, design: Design): void {
  const [w, h] = mu.stampSize(design);
  mu.createAnnot(id, 0, { type: 'Stamp', rect: [100, 100, 100 + w * SC, 100 + h * SC], design, kind: 'stamp' } as never);
}
const picture = (b: Uint8Array) => { const d = mupdf.Document.openDocument(b, 'application/pdf'); try { const px = d.loadPage(0).toPixmap(mupdf.Matrix.scale(3, 3), mupdf.ColorSpace.DeviceGray, false, true); return { w: px.getWidth(), h: px.getHeight(), p: px.getPixels().slice() }; } finally { d.destroy(); } };
function missing(b: Uint8Array): number {
  const d = mupdf.Document.openDocument(b, 'application/pdf');
  let n = 0;
  try {
    const dev = new mupdf.Device({ fillText(t: import('mupdf').Text) { t.walk({ showGlyph(_f: unknown, _m: unknown, g: number) { if (g === 0) n++; } } as never); } } as never);
    d.loadPage(0).run(dev, mupdf.Matrix.identity);
    dev.close();
  } finally { d.destroy(); }
  return n;
}
const worst = (a: { p: Uint8ClampedArray | Uint8Array }, b: { p: Uint8ClampedArray | Uint8Array }) => { let m = 0; for (let i = 0; i < a.p.length; i++) m = Math.max(m, Math.abs(a.p[i] - b.p[i])); return m; };

for (const l of ['ar', 'ml', 'ru'] as const) {
  test(`${l}: every ready-made stamp, drawn in its words`, async () => {
    const c = cat(l);
    setLang(l, c as never);
    try {
      const en = inWords('en'), ui = inWords('ui');
      assert.equal(ui.length, en.length);
      for (const [k, st] of ui.entries()) {
        const title = en[k].design!.lines[0].text, words = c[title];
        assert.ok(words, title + ' has a translation');
        assert.equal(st.design!.lines[0].text, words, 'the stamp draws the translated words');
        const design = S.fillFields(st.design!, 'A. Person');
        const id = `b14-${l}-${k}`;
        mu.open(id, blank());
        let saved: Uint8Array, flat: Uint8Array;
        try {
          place(id, design);
          saved = mu.save(id, {}) as unknown as Uint8Array;
          const a = mu.annots(id, 0)[0];
          mu.flatten(id, [{ page: 0, id: a.id }]);
          flat = mu.save(id, {}) as unknown as Uint8Array;
        } finally { mu.close(id); }
        assert.equal(missing(saved), 0, `${words}: a letter is missing`);
        inkEqual(() => { mu.open(id + 'i', blank()); try { place(id + 'i', design); return mu.save(id + 'i', {}) as unknown as Uint8Array; } finally { mu.close(id + 'i'); } }, 'stamp ' + words);
        assert.equal(muText(saved).split('\n')[0].trim(), words, 'MuPDF reads the stamp');
        assert.equal((await pdfiumText(flat)).split(/\r?\n/)[0].trim(), words, 'PDFium reads it, flattened');
        // saved, opened again: the same picture; flattened too
        const p0 = picture(saved);
        mu.open(id + 'r', saved);
        try { assert.ok(worst(p0, picture(mu.save(id + 'r', {}) as unknown as Uint8Array)) <= 2, words + ': another look after opening again'); } finally { mu.close(id + 'r'); }
        assert.ok(worst(p0, picture(flat)) <= 20, words + ': another look flattened');
        // the words alone (no border, no fill) stay inside the frame
        const W = mu.stampSize(design), inset = design.border === 'double' ? 4.4 : 2;
        mu.open(id + 'w', blank());
        try {
          place(id + 'w', { ...design, border: 'none', fill: null, lines: design.lines });
          const r = mu.annots(id + 'w', 0)[0].rect;
          const px = picture(mu.save(id + 'w', {}) as unknown as Uint8Array);
          let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
          for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) if (px.p[y * px.w + x] < 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
          // (in the stamp's own points; 'none' has the same margins as a box, a double border 3 more)
          const k2 = (r[2] - r[0]) / (W[0] - (design.border === 'double' ? 6 : 0)), m = design.border === 'double' ? 3 : 0;
          const L = (x0 / 3 - r[0]) / k2 + m, R = W[0] - ((x1 / 3 - r[0]) / k2 + m), T = (y0 / 3 - r[1]) / k2 + m, B = W[1] - ((y1 / 3 - r[1]) / k2 + m);
          for (const [side, v] of [['left', L], ['right', R], ['top', T], ['bottom', B]] as const) assert.ok(v > inset, `${words}: ${side} ${v.toFixed(1)} pt from the edge, the border takes ${inset}`);
        } finally { mu.close(id + 'w'); }
      }
    } finally { setLang('en', null as never); }
  });
}

test('the name and date line keeps 0-9 in every language', () => {
  for (const l of ['ar', 'ml', 'ru'] as const) {
    setLang(l, cat(l) as never);
    try { for (const st of inWords('ui')) for (const x of S.fillFields(st.design!, 'A. Person').lines.slice(1)) assert.match(x.text, /^[ -~–]+$/, l + ': ' + x.text); } finally { setLang('en', null as never); }
  }
});

test('the English stamps are drawn exactly as before, whatever the interface language', () => {
  const draw = (d: Design) => { mu.open('b14-en', blank()); try { place('b14-en', d); const o = new mupdf.PDFDocument(mu.save('b14-en', {}) as unknown as Uint8Array); return (o.loadPage(0) as import('mupdf').PDFPage).getAnnotations()[0].getObject().get('AP', 'N').readStream().asString(); } finally { mu.close('b14-en'); } };
  SC = 2;
  const all = createHash('sha256').update(inWords('en').map((s) => draw(s.design!)).join('\n')).digest('hex');
  assert.equal(all, 'bc7fc768a71da2dc3a2f8e8d90327658c8246a7e8baadeead8f081797c0b2136', 'drawn as by the version before (its drawings, hashed)');
  setLang('ar', cat('ar') as never);
  try { assert.deepEqual(inWords('en').map((s) => s.design), (() => { setLang('en', null as never); return inWords('en').map((s) => s.design); })()); } finally { setLang('en', null as never); }
});