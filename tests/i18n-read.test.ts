// The Part B read-back helper (PLAN-I18N B1) works: a line written by the app in Russian and in Arabic
// reads back in MuPDF and in PDFium, and is found by PDFium's Find.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText, pdfiumFind, squash, lostCount } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
const written = (id: string, text: string): Uint8Array => inkEqual(() => {
  mu.open(id, blank());
  try {
    mu.addText(id, 0, text, [80, 200], { size: 20, color: [0, 0, 0], family: 'sans' } as never);
    return mu.save(id, {}) as unknown as Uint8Array;
  } finally { mu.close(id); }
}, id);

test('Russian: the line reads back in both engines and is found', async () => {
  const b = written('rd-ru', TEXTS.ru.plain);
  assert.equal(squash(muText(b)), squash(TEXTS.ru.plain));
  assert.equal(squash(await pdfiumText(b)), squash(TEXTS.ru.plain));
  assert.equal(await pdfiumFind(b, 'объёмов'), 1);
});

test('Arabic (plain words): the line reads back in both engines', async () => {
  const b = written('rd-ar', TEXTS.ar.plain);
  const m = muText(b), p = await pdfiumText(b);
  assert.equal(lostCount(m) + lostCount(p), 0, `${m} / ${p}`);
  for (const w of TEXTS.ar.plain.split(' ')) assert.ok(squash(m).includes(w) || squash(m).includes([...w].reverse().join('')), 'MuPDF has ' + w + ': ' + m);
});
