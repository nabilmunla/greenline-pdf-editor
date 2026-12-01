// 0.14.3 F2 follow-up: a line written slanted (italic in a font with no italic face - the upright
// letters under a skewed text matrix) is read back as italic, so Edit text writes it slanted again
// and not upright. A line in a real italic face (the built-in oblique) reads italic as before and
// is written in that face, not slanted on top.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// a font folder where "Tahoma" is an upright face with no italic file (a copy of a plain sans face
// that has Arabic letters, so the shaped path is used)
const upright = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((f) => fs.existsSync(f));
const fontDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds143-f2-edit-'));
if (upright) fs.copyFileSync(upright, path.join(fontDir, 'tahoma.ttf'));
process.env.PDFED_FONT_DIRS = [fontDir, process.env.PDFED_FONT_DIRS].filter(Boolean).join(path.delimiter);
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const uprightBytes = upright ? new Uint8Array(fs.readFileSync(upright)) : null;
const ARABIC = 'سلام عليكم';
const ARABIC2 = 'مرحبا بكم';
const hasArabic = !!uprightBytes && (() => { try { return new mupdf.Font('probe', uprightBytes).encodeCharacter(0x0633) > 0; } catch { return false; } })();
const skip = !hasArabic && 'no font with Arabic letters on this machine';

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
/** how far the page's letters lean (MuPDF quads: ul, ur, ll, lr, y down) */
function lean(bytes: Uint8Array): number {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const leans: number[] = [];
    d.loadPage(0).toStructuredText('').walk({
      onChar(_c: string, _o: mupdf.Point, _f: mupdf.Font, _s: number, q: mupdf.Quad) {
        const h = q[5] - q[1];
        if (h > 0) leans.push((q[0] - q[4]) / h);
      },
    });
    return leans.length ? leans.reduce((s, v) => s + v, 0) / leans.length : NaN;
  } finally { d.destroy(); }
}
/** the one line on page 0, then Edit text on it with the style read from it (as the Viewer does) */
function editLine(id: string, value: string, fontBytes?: Uint8Array) {
  const l = mu.textBlocks(id, 0)[0].lines[0];
  mu.replaceText(id, 0, [l.bbox], value, l.origin, { size: l.size, color: l.color, bold: l.bold, italic: l.italic, family: l.mono ? 'mono' : l.serif ? 'serif' : 'sans' }, l.dir, fontBytes);
}

test('X1: a line written slanted reads italic', { skip }, () => {
  mu.open('x1a', blank());
  try {
    mu.addText('x1a', 0, ARABIC, [100, 200], { size: 24, color: [0, 0, 0], italic: true, family: 'sans' });
    assert.ok(Math.abs(lean(mu.save('x1a', {}) as unknown as Uint8Array) - 0.2126) < 0.03, 'written slanted');
    const l = mu.textBlocks('x1a', 0)[0].lines[0];
    assert.equal(l.italic, true, 'the slanted line reads italic (font ' + l.font + ')');
  } finally { mu.close('x1a'); }
});

test('X1: Edit text on a slanted line keeps it slanted', { skip }, () => {
  mu.open('x1d', blank());
  try {
    mu.addText('x1d', 0, ARABIC, [100, 200], { size: 24, color: [0, 0, 0], italic: true, family: 'sans' });
    editLine('x1d', ARABIC2, uprightBytes!);
    const saved = mu.save('x1d', {}) as unknown as Uint8Array;
    // (the old letters are gone and the new ones are there: the same count of characters as the new text)
    assert.equal(mu.textBlocks('x1d', 0).flatMap((b) => b.lines).map((x) => x.text.trim()).join('').length, ARABIC2.length);
    const r = lean(saved);
    assert.ok(Math.abs(r - 0.2126) < 0.03, 'the new letters still lean 12 degrees, got ' + r);
  } finally { mu.close('x1d'); }
});

test('X1: the same line not italic reads upright and stays upright', { skip }, () => {
  mu.open('x1b', blank());
  try {
    mu.addText('x1b', 0, ARABIC, [100, 200], { size: 24, color: [0, 0, 0], italic: false, family: 'sans' });
    assert.equal(mu.textBlocks('x1b', 0)[0].lines[0].italic, false);
    editLine('x1b', ARABIC2, uprightBytes!);
    const r = lean(mu.save('x1b', {}) as unknown as Uint8Array);
    assert.ok(Math.abs(r) < 0.03, 'upright, got ' + r);
    assert.equal(mu.textBlocks('x1b', 0)[0].lines[0].italic, false);
  } finally { mu.close('x1b'); }
});

test('X1: a Western line in the built-in italic face reads italic and is written in that face, not slanted', () => {
  mu.open('x1c', blank());
  try {
    mu.addText('x1c', 0, 'Plain note', [100, 200], { size: 24, color: [0, 0, 0], italic: true, family: 'sans' });
    const l = mu.textBlocks('x1c', 0)[0].lines[0];
    assert.equal(l.italic, true, 'font ' + l.font);
    editLine('x1c', 'Other note');
    const saved = mu.save('x1c', {}) as unknown as Uint8Array;
    const r = lean(saved);
    assert.ok(Math.abs(r) < 0.03, 'not slanted on top of the italic face, got ' + r);
    const l2 = mu.textBlocks('x1c', 0)[0].lines[0];
    assert.equal(l2.text.trim(), 'Other note');
    assert.match(l2.font, /oblique|italic/i);
    assert.equal(l2.italic, true);
  } finally { mu.close('x1c'); }
});
