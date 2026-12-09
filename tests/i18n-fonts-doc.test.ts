// Fonts for documents in the three scripts (PLAN-I18N B3; AUDIT-I18N 6: Malayalam 25 of 25 letters
// missing). The app's own Noto fonts end the document's font list, font collections (.ttc - Windows'
// Nirmala UI) are read, and the font list knows which fonts have the letters typed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TEXTS } from './i18n-texts.ts';
const WIN = process.env.WINDIR || 'C:\\Windows', LOCAL = process.env.LOCALAPPDATA;
const none = path.resolve('tests/no-such-folder');
const { muText, squash } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const F = await import('../src/engine/fonts') as typeof import('../src/engine/fonts') & { setBundledFonts?(dir: string): void; fontScripts?(): Record<string, string[]>; ttcFace?(ttc: Uint8Array, i: number): Uint8Array };
const { layoutText } = await import('../src/engine/shape');

/** this PC with no fonts of its own (Windows; on Linux its few fonts have no Malayalam) / with them */
function pcFonts(on: boolean) {
  delete process.env.PDFED_FONT_DIRS;
  process.env.WINDIR = on ? WIN : none;
  if (on && LOCAL) process.env.LOCALAPPDATA = LOCAL; else process.env.LOCALAPPDATA = none;
  F.setBundledFonts?.(path.resolve('assets/fonts'));
}
const ML = /[\u0D00-\u0D7F]/;
/** Malayalam letters drawn as the missing glyph */
function missing(text: string, family: string, bold = false): number {
  const stack = F.fontStack(family, bold, false);
  if (!stack.length) return [...text].filter((c) => ML.test(c)).length;
  return layoutText(text, Infinity, stack).flatMap((l) => l.glyphs).filter((g) => g.gid === 0 && ML.test(g.u)).length;
}
/** the embedded font programs of a saved file: name -> bytes */
function embedded(bytes: Uint8Array): Record<string, number> {
  const d = new mupdf.PDFDocument(bytes);
  const out: Record<string, number> = {};
  try {
    for (let i = 1; i < d.countObjects(); i++) {
      let x: import('mupdf').PDFObject;
      try { x = d.newIndirect(i).resolve(); } catch { continue; }
      if (!x.isDictionary() || x.get('Type').isNull() || !x.get('Type').isName() || x.get('Type').asName() !== 'FontDescriptor') continue;
      const ff = ['FontFile2', 'FontFile3', 'FontFile'].map((k) => x.get(k)).find((f) => f.isStream());
      out[x.get('FontName').asName()] = ff ? ff.readStream().getLength() : 0;
    }
  } finally { d.destroy(); }
  return out;
}
/** the missing glyphs drawn on a page, markups included */
function notdefs(bytes: Uint8Array): number {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  let n = 0;
  try {
    const dev = new mupdf.Device({ fillText(text: import('mupdf').Text) { text.walk({ showGlyph(_f: unknown, _m: unknown, g: number) { if (g === 0) n++; } } as never); } } as never);
    d.loadPage(0).run(dev, mupdf.Matrix.identity);
    dev.close();
  } finally { d.destroy(); }
  return n;
}
function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}

test('Malayalam: no letter is missing with only the app\'s own fonts', () => {
  pcFonts(false);
  for (const [k, text] of Object.entries(TEXTS.ml)) for (const bold of [false, true]) assert.equal(missing(text, 'Helv', bold), 0, `${k}${bold ? ' (bold)' : ''}: letters missing`);
});

test('a text box, a header and Edit text in Malayalam: every letter drawn, the font in the file', () => {
  pcFonts(false);
  const id = 'b3';
  const out = inkEqual(() => { mu.open(id, blank()); try {
    mu.addText(id, 0, TEXTS.ml.plain, [100, 300], { size: 14, color: [0, 0, 0], family: 'sans' } as never);
    const l = mu.textBlocks(id, 0).flatMap((b) => b.lines)[0];
    assert.ok(l, 'the line typed is found');
    mu.replaceText(id, 0, [l.bbox], TEXTS.ml.conjuncts, l.origin, { size: 14, color: [0, 0, 0], bold: false, italic: false, family: 'sans' } as never, l.dir);
    mu.createAnnot(id, 0, { type: 'FreeText', rect: [100, 400, 400, 440], contents: TEXTS.ml.chillu, font: { size: 14, color: [0, 0, 0] } } as never);
    mu.createAnnot(id, 0, { type: 'Text', rect: [450, 400, 470, 420], contents: TEXTS.ml.vowels } as never);
    mu.markPages(id, [{ kind: 'text', text: TEXTS.ml.plain, pos: 'tc', size: 11 } as never], { file: 'x', date: 'today', batesPrefix: '', batesStart: 1, batesDigits: 4 } as never);
    return mu.save(id, {}) as unknown as Uint8Array;
  } finally { mu.close(id); } }, id);
  assert.equal(notdefs(out), 0, 'no missing glyph on the page');
  const fonts = embedded(out);
  const noto = Object.entries(fonts).filter(([n]) => /Malayalam/i.test(n));
  assert.ok(noto.length, 'the Malayalam font is in the file: ' + JSON.stringify(fonts));
  for (const [n, size] of noto) assert.ok(size > 1000 && size < 90000, `${n} is embedded, only the letters used (${size} bytes)`);
  assert.ok(ML.test(squash(muText(out))), 'Malayalam letters read back (exactly is B4)');
  // the comment keeps its words
  mu.open('b3c', out);
  try { assert.ok(mu.annots('b3c', 0).some((a) => a.contents === TEXTS.ml.vowels)); } finally { mu.close('b3c'); }
});

test('a font collection: a face is taken out as a font of its own', () => {
  assert.ok(F.ttcFace, 'fonts.ts reads .ttc');
  // a collection of the two bundled fonts, made here
  const parts = ['Regular', 'Bold'].map((s) => fs.readFileSync(`assets/fonts/NotoSansMalayalam-${s}.ttf`));
  const head = 12 + 4 * parts.length;
  const ttc = Buffer.alloc(head + parts.reduce((n, p) => n + p.length + 4, 0));
  ttc.write('ttcf', 0, 'latin1'); ttc.writeUInt32BE(0x00010000, 4); ttc.writeUInt32BE(parts.length, 8);
  let at = head;
  parts.forEach((p, i) => {
    at = (at + 3) & ~3;
    ttc.writeUInt32BE(at, 12 + 4 * i);
    p.copy(ttc, at);
    // (offsets in a collection count from its start)
    for (let k = 0; k < p.readUInt16BE(4); k++) ttc.writeUInt32BE(p.readUInt32BE(12 + 16 * k + 8) + at, at + 12 + 16 * k + 8);
    at += p.length;
  });
  for (const [i, p] of parts.entries()) {
    const face = F.ttcFace!(new Uint8Array(ttc), i);
    const a = new mupdf.Font('a', new Uint8Array(p)), b = new mupdf.Font('b', face);
    const gid = a.encodeCharacter(0x0d15);
    assert.ok(gid > 0 && b.encodeCharacter(0x0d15) === gid, `face ${i}: the same letters`);
    assert.equal(b.advanceGlyph(gid), a.advanceGlyph(gid));
    assert.equal(b.isBold(), i === 1);
  }
});

const nirmala = ['Nirmala.ttc', 'Nirmala.ttf'].map((f) => path.join(WIN, 'Fonts', f)).find((f) => fs.existsSync(f));
test('Windows\' Nirmala UI can be picked by name (a font collection since Windows 11)', { skip: !nirmala && 'no Nirmala UI on this machine' }, () => {
  pcFonts(true);
  assert.ok(F.availableFamilies().includes('Nirmala UI'), F.availableFamilies().join(', '));
  for (const bold of [false, true]) {
    const st = F.fontStack('Nirmala UI', bold, false);
    assert.match(st[0].key, /nirmala/i);
    assert.equal(st[0].mu.isBold(), bold, 'the face asked for');
    for (const [k, text] of Object.entries(TEXTS.ml)) {
      const gl = layoutText(text, Infinity, st).flatMap((l) => l.glyphs);
      assert.equal(gl.filter((g) => g.gid === 0).length, 0, `${k}: letters missing`);
      assert.ok(gl.every((g) => g.f === st[0]), `${k}: all in Nirmala UI`);
    }
  }
  const id = 'b3n';
  const out = inkEqual(() => { mu.open(id, blank()); try {
    mu.createAnnot(id, 0, { type: 'FreeText', rect: [100, 400, 400, 440], contents: TEXTS.ml.conjuncts, font: { size: 14, color: [0, 0, 0], family: 'Nirmala UI' } } as never);
    return mu.save(id, {}) as unknown as Uint8Array;
  } finally { mu.close(id); } }, id);
  assert.equal(notdefs(out), 0);
  const f = Object.entries(embedded(out)).find(([n]) => /nirmala/i.test(n));
  assert.ok(f && f[1] > 1000 && f[1] < 400000, 'embedded, only the letters used: ' + JSON.stringify(embedded(out)));
});

test('the font list knows which fonts have the letters typed', () => {
  pcFonts(true);
  assert.ok(F.fontScripts, 'fontScripts');
  const s = F.fontScripts!();
  assert.ok(s['Noto Sans Malayalam'].includes('ml') && !s['Noto Sans Malayalam'].includes('ar'), JSON.stringify(s));
  assert.ok(s['Noto Sans Arabic'].includes('ar') && !s['Noto Sans Arabic'].includes('ml'));
  const sans = ['Arial', 'DejaVu Sans', 'Verdana'].find((f) => s[f]);
  if (sans) assert.ok(s[sans].includes('ru') && !s[sans].includes('ml'), sans + ': ' + s[sans]);
  if (nirmala) assert.ok(s['Nirmala UI'].includes('ml'));
});

test('Arabic and Russian keep the fonts they had', () => {
  pcFonts(true);
  const st = F.fontStack('Helv', false, false);
  const first = (t: string) => layoutText(t, Infinity, st).flatMap((l) => l.glyphs)[0].f;
  const pc = st.find((f) => !/Noto/.test(f.key));
  if (!pc) return;
  assert.ok(!/Noto/.test(first(TEXTS.ru.plain).key), 'Russian: a font of the PC, as before');
  if (st.some((f) => !/Noto/.test(f.key) && f.has(0x628))) assert.ok(!/Noto/.test(first(TEXTS.ar.plain).key), 'Arabic: a font of the PC, as before');
});