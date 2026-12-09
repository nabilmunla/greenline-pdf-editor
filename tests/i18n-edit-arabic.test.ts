// Letters lost after Edit text (PLAN-I18N B2; AUDIT-I18N section 6: 8 U+FFFD): two Arabic lines, Edit
// text on one - both must read exactly, live, saved, after undo and redo, and after a second edit in a
// new session; the same for a line with marks and for a line mixing Arabic with a number and Latin
// letters. Read back by MuPDF (the editor) and PDFium (the app's Find and copy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText, squash, lostCount } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');

// the font the window hands Edit text for letters beyond Western European (Viewer.tsx: Windows' Arial;
// here the machine's sans face with Arabic and Latin letters)
const FONT = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((f) => fs.existsSync(f));
const fontBytes = FONT ? new Uint8Array(fs.readFileSync(FONT)) : undefined;
const skip = !fontBytes && 'no sans font with Arabic letters on this machine';

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
const lines = (id: string) => mu.textBlocks(id, 0).flatMap((b) => b.lines).sort((a, b) => a.origin[1] - b.origin[1]);
/** Edit text on the line that reads `from` (as the Viewer does it) */
function edit(id: string, from: string, value: string) {
  const l = lines(id).find((x) => squash(x.text) === squash(from));
  assert.ok(l, `a line reading ${from} (lines: ${lines(id).map((x) => x.text).join(' | ')})`);
  mu.replaceText(id, 0, [l!.bbox], value, l!.origin, { size: l!.size, color: l!.color, bold: l!.bold, italic: l!.italic, family: l!.mono ? 'mono' : l!.serif ? 'serif' : 'sans' }, l!.dir, fontBytes);
}
/** both lines' words read back - live in the editor, and saved, in MuPDF and PDFium - and no letter is
 *  lost or read twice (with marks too, since B4) */
async function bothRead(id: string, want: string[], when: string) {
  const words = want.flatMap((w) => w.split(/\s+/));
  const live = lines(id).map((x) => x.text).join('\n');
  assert.equal(lostCount(live), 0, `${when}: live lines lost letters: ${live}`);
  const saved = mu.save(id, {}) as unknown as Uint8Array;
  const m = muText(saved, 0, false), p = await pdfiumText(saved);
  assert.equal(lostCount(m), 0, `${when}: MuPDF lost letters: ${m}`);
  assert.equal(lostCount(p), 0, `${when}: PDFium lost letters: ${p}`);
  const letters = (s: string) => [...squash(s)].sort().join('');
  for (const [r, txt] of [['live', live], ['MuPDF', m], ['PDFium', p]] as const) {
    // (every letter of both lines, each as often as typed - none lost, none read twice)
    assert.equal(letters(txt), letters(want.join('')), `${when}: ${r} reads the letters of ${want.join(' / ')} - got ${txt}`);
    // (and each word whole)
    for (const w of words) assert.ok(squash(txt).includes(w), `${when}: ${r} reads the word ${w} - got ${txt}`);
  }
  return saved;
}
for (const [name, first, from, to] of [
  ['plain', TEXTS.ar.plain, TEXTS.ar.plain, 'عقد توريد معدل'],
  ['the line beside one with marks', TEXTS.ar.vocalised, TEXTS.ar.plain2, 'جدول كميات معدل'],
  ['with marks', TEXTS.ar.vocalised, TEXTS.ar.vocalised, 'كِتَابُ الْعَقْدِ'],
  // (one line since B5: the whole of it is edited)
  ['mixed with a number and Latin', TEXTS.ar.mixed, TEXTS.ar.mixed, 'عقد رقم 2025/7 PDF معدل'],
] as const) {
  const second0: string = TEXTS.ar.plain2;
  const after = from === second0 ? [first, to] : [first.replace(from, to), second0];
  test(`Edit text on one of two Arabic lines (${name}): as it is seen, the letters of both and nothing else`, { skip }, () => {
    const id = 'b2-ink-' + name;
    const on = (bytes: Uint8Array, work: () => void) => { mu.open(id, bytes); try { work(); return mu.save(id, {}) as unknown as Uint8Array; } finally { mu.close(id); } };
    const two = inkEqual(() => on(blank(), () => [first, second0].forEach((t, i) => mu.addText(id, 0, t, [100, 200 + i * 60], { size: 22, color: [0, 0, 0], family: 'sans' } as never))), 'two lines ' + name);
    inkEqual(() => on(two, () => edit(id, from, to)), 'edit ' + name);
  });
  test(`Edit text on one of two Arabic lines (${name}): both read exactly, live, saved, undo / redo, a second session`, { skip }, async () => {
    const id = 'b2-' + name;
    mu.open(id, blank());
    let saved: Uint8Array;
    try {
      mu.addText(id, 0, first, [100, 200], { size: 22, color: [0, 0, 0], family: 'sans' } as never);
      mu.addText(id, 0, second0, [100, 260], { size: 22, color: [0, 0, 0], family: 'sans' } as never);
      await bothRead(id, [first, second0], 'before');
      edit(id, from, to);
      await bothRead(id, after, 'edited');
      mu.undo(id);
      await bothRead(id, [first, second0], 'undone');
      mu.redo(id);
      saved = await bothRead(id, after, 'redone');
    } finally { mu.close(id); }
    // a new session: the saved file opened again, the second line edited (again)
    const id2 = id + '-2';
    mu.open(id2, saved!);
    try {
      edit(id2, after[1], 'جدول كميات جديد');
      await bothRead(id2, [after[0], 'جدول كميات جديد'], 'second session');
    } finally { mu.close(id2); }
  });
}