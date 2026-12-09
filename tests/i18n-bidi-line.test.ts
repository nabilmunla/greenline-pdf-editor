// A mixed-direction line is one line (PLAN-I18N B5): Arabic with a number and Latin letters, written
// on one baseline, reads as one line in reading order, and Edit text replaces the whole of it.
// Lines with no right-to-left letters come out exactly as before (a table's columns stay apart).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, squash } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const FONT = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((f) => fs.existsSync(f));
const fontBytes = FONT ? new Uint8Array(fs.readFileSync(FONT)) : undefined;
const skip = !fontBytes && 'no sans font with Arabic letters on this machine';

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
const lines = (id: string) => mu.textBlocks(id, 0).flatMap((b) => b.lines);

test('an Arabic line with a number and Latin letters is one line, in reading order', { skip }, () => {
  mu.open('b5a', blank());
  try {
    mu.addText('b5a', 0, TEXTS.ar.mixed, [100, 300], { size: 20, color: [0, 0, 0], family: 'sans' } as never);
    const ls = lines('b5a');
    assert.equal(ls.length, 1, 'one line: ' + ls.map((l) => l.text).join(' | '));
    assert.equal(squash(ls[0].text), squash(TEXTS.ar.mixed), 'in reading order: ' + ls[0].text);
    assert.equal(ls[0].text.replace(/\s+/g, ' ').trim(), TEXTS.ar.mixed, 'with its spaces');
    assert.equal(ls[0].chars.length, ls[0].text.length, 'a box per character');
  } finally { mu.close('b5a'); }
});

test('Edit text on it replaces the whole line', { skip }, () => {
  mu.open('b5b', blank());
  try {
    mu.addText('b5b', 0, TEXTS.ar.mixed, [100, 300], { size: 20, color: [0, 0, 0], family: 'sans' } as never);
    const l = lines('b5b')[0];
    const value = 'ملحق رقم 7 DWG للمشروع';
    mu.replaceText('b5b', 0, [l.bbox], value, l.origin, { size: l.size, color: l.color, bold: l.bold, italic: l.italic, family: 'sans' }, l.dir, fontBytes);
    const ls = lines('b5b');
    assert.equal(ls.length, 1, 'still one line: ' + ls.map((x) => x.text).join(' | '));
    assert.equal(ls[0].text.replace(/\s+/g, ' ').trim(), value);
    const saved = mu.save('b5b', {}) as unknown as Uint8Array;
    const m = muText(saved, 0, false);
    assert.ok(!/2024|للمشروع.*للمشروع|PDF/.test(m), 'nothing of the old line left: ' + m);
  } finally { mu.close('b5b'); }
});

test('the line, and the line edited, as they are seen: their letters and nothing else', { skip }, () => {
  const on = (bytes: Uint8Array, work: () => void) => { mu.open('b5i', bytes); try { work(); return mu.save('b5i', {}) as unknown as Uint8Array; } finally { mu.close('b5i'); } };
  const line = inkEqual(() => on(blank(), () => mu.addText('b5i', 0, TEXTS.ar.mixed, [100, 300], { size: 20, color: [0, 0, 0], family: 'sans' } as never)), 'mixed line');
  inkEqual(() => on(line, () => { const l = lines('b5i')[0]; mu.replaceText('b5i', 0, [l.bbox], 'ملحق رقم 7 DWG لِلمَشروعِ', l.origin, { size: l.size, color: l.color, bold: false, italic: false, family: 'sans' }, l.dir, fontBytes); }), 'mixed line edited');
});

test('Latin-only lines as before: two columns on one baseline stay two lines', () => {
  mu.open('b5c', blank());
  try {
    mu.addText('b5c', 0, 'Item 1 Concrete works', [60, 300], { size: 12, color: [0, 0, 0], family: 'sans' } as never);
    mu.addText('b5c', 0, '25 m3', [420, 300], { size: 12, color: [0, 0, 0], family: 'sans' } as never);
    mu.addText('b5c', 0, 'Item 2 Steel', [60, 320], { size: 12, color: [0, 0, 0], family: 'sans' } as never);
    mu.addText('b5c', 0, 'works', [140, 320], { size: 12, color: [0, 0, 0], family: 'sans', bold: true } as never);
    const t = lines('b5c').map((l) => l.text.trim());
    assert.ok(t.includes('Item 1 Concrete works') && t.includes('25 m3'), 'the columns stay apart: ' + t.join(' | '));
  } finally { mu.close('b5c'); }
});
