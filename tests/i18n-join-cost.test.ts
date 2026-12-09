// Joining the pieces of a mixed line (PLAN-I18N C1; B5, B4): free on a page without Arabic or Malayalam -
// a drawing sheet with thousands of labels - cheap on one with them, and two cells of a table stay two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const mupdf = await import('mupdf');
await import('./i18n-read.ts');
const mu = await import('../src/engine/mu');
type TLine = import('../src/engine/mu').TLine;

/** a line piece at x, y (baseline), w wide, 10 pt */
const piece = (text: string, x: number, y: number, w: number): TLine => ({ bbox: [x, y - 8, x + w, y + 2], text, font: 'F', size: 10, color: [0, 0, 0], origin: [x, y], dir: [1, 0], bold: false, italic: false, serif: false, mono: false, chars: [...text].map((_c, i) => [x + (w * i) / text.length, y - 8, x + (w * (i + 1)) / text.length, y + 2]) });
/** n pieces in rows of `row`, `gap` pt between them, each a block of its own (as labels come) */
const page = (n: number, row: number, gap: number, text: (i: number) => string) => Array.from({ length: n }, (_, i) => { const l = piece(text(i), (i % row) * (40 + gap), 20 + Math.floor(i / row) * 14, 40); return { bbox: l.bbox, lines: [l] }; });
const ms = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
const best = (make: () => ReturnType<typeof page>) => Math.min(...[0, 1, 2].map(() => { const b = make(); return ms(() => mu.joinLines(b)); }));

test('20,000 Latin labels: nothing is joined and it costs nothing', () => {
  const b = page(20000, 100, 15, (i) => 'Label ' + i);
  const before = b.map((x) => x.lines[0]);
  const t = ms(() => { const r = mu.joinLines(b); assert.equal(r.length, 20000); assert.ok(r.every((x, i) => x.lines[0] === before[i]), 'untouched'); });
  assert.ok(t < 50, `20,000 labels: ${t.toFixed(0)} ms (at most 50)`);
  const t2 = best(() => page(20000, 100, 0, (i) => 'Label ' + i));
  assert.ok(t2 < 50, `touching in rows: ${t2.toFixed(0)} ms (at most 50)`);
});

test('5,000 lines of an Arabic page, apart and in touching rows', () => {
  const ar = (i: number) => (i % 3 ? 'كلمة' : String(1000 + i));
  for (const [what, row, gap] of [['one a line', 1, 0], ['columns', 50, 15], ['touching, 50 a row', 50, 2], ['touching, all in one row', 5000, 2]] as const) {
    const t = best(() => page(5000, row, gap, ar));
    assert.ok(t < 200, `${what}: ${t.toFixed(0)} ms (at most 200)`);
  }
  // and they are joined: 50 touching pieces are one line
  assert.equal(mu.joinLines(page(5000, 50, 2, ar)).flatMap((b) => b.lines).length, 100);
});

function typedRow(items: { text: string; x: number }[], size = 10): string[] {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  mu.open('c1', d.saveToBuffer('').asUint8Array().slice());
  try {
    for (const it of items) mu.addText('c1', 0, it.text, [it.x, 200], { size, color: [0, 0, 0], family: 'sans' } as never);
    return mu.textBlocks('c1', 0).flatMap((b) => b.lines).sort((a, b) => a.bbox[0] - b.bbox[0]).map((l) => l.text.trim());
  } finally { mu.close('c1'); }
}
const widthOf = (text: string, size = 10) => {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  mu.open('c1w', d.saveToBuffer('').asUint8Array().slice());
  try { mu.addText('c1w', 0, text, [100, 200], { size, color: [0, 0, 0], family: 'sans' } as never); const b = mu.textBlocks('c1w', 0).flatMap((x) => x.lines).map((l) => l.bbox); return Math.max(...b.map((r) => r[2])) - 100; } finally { mu.close('c1w'); }
};

for (const [what, left, right] of [['a number beside an Arabic word', '250', TEXTS.ar.plain2], ['Latin beside Arabic', 'PDF', TEXTS.ar.plain], ['two Arabic cells, the left one ending in a number', TEXTS.ar.mixed, TEXTS.ar.plain2], ['two Malayalam cells', TEXTS.ml.plain, TEXTS.ml.conjuncts], ['a number beside a Malayalam word', '250', TEXTS.ml.plain]] as const) {
  test(`two cells of a table stay two (${what}, 0.8 of the letter size apart)`, () => {
    const w = widthOf(left);
    assert.deepEqual(typedRow([{ text: left, x: 100 }, { text: right, x: 100 + w + 8.2 }]), [left, right]);
  });
}

test('a justified mixed line, word gaps of half the letter size, is still one line', () => {
  // (right to left: the first word is the rightmost)
  const words = ['عقد', 'رقم', '2024/15', 'PDF', 'للمشروع'];
  const items: { text: string; x: number }[] = [];
  let x = 100;
  for (const w of [...words].reverse()) { items.push({ text: w, x }); x += widthOf(w) + 5; }
  assert.deepEqual(typedRow(items), [words.join(' ')]);
});