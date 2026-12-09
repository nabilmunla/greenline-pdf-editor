// Text typed in Malayalam and vocalised Arabic reads back exactly (PLAN-I18N B4; AUDIT-I18N 6: U+FFFD and
// 0 hits): letter groups drawn as several glyphs, or as a glyph that stands for other letters elsewhere,
// carry their letters in the file. Read back by MuPDF (the editor) and PDFium (the app's Find and copy):
// the same text, once, and found.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText, pdfiumFind } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 1200, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
/** the glyphs a page draws that show something */
function drawn(bytes: Uint8Array): number {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  let n = 0;
  try {
    const dev = new mupdf.Device({ fillText(text: import('mupdf').Text) { text.walk({ showGlyph(f: import('mupdf').Font, _m: unknown, g: number) { if (g > 0 && f.advanceGlyph(g) > 0) n++; } } as never); } } as never);
    d.loadPage(0).run(dev, mupdf.Matrix.identity);
    dev.close();
  } finally { d.destroy(); }
  return n;
}
const norm = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const style = { size: 18, color: [0, 0, 0], family: 'sans' } as never;
/** each text on a line of its own, through "Add text"; the saved file */
const typed = (id: string, texts: string[]): Uint8Array => inkEqual(() => {
  mu.open(id, blank());
  try {
    texts.forEach((t, i) => mu.addText(id, 0, t, [60, 60 + i * 40], style));
    return mu.save(id, {}) as unknown as Uint8Array;
  } finally { mu.close(id); }
}, id);
async function exact(bytes: Uint8Array, texts: string[], what: string) {
  assert.deepEqual(norm(muText(bytes, 0, false)), texts, what + ': MuPDF');
  assert.deepEqual(norm(await pdfiumText(bytes)), texts, what + ': PDFium');
}

for (const [k, text] of [...Object.entries(TEXTS.ml).map(([k, t]) => ['Malayalam ' + k, t] as const), ['letters alone and in groups', 'ക കെ കൊ ക കോ ര രേ ര'] as const, ['vocalised Arabic', TEXTS.ar.vocalised] as const]) {
  test(`${k}: typed on a page, it reads back exactly and is found`, async () => {
    const out = typed('b4-' + k, [text]);
    await exact(out, [text], k);
    // (two marks on one letter are in another order inside PDFium: found with B8)
    for (const w of [text, ...text.split(' ')].filter((x) => x.length > 1 && !/[\u064B-\u0652]{2}/.test(x))) assert.ok(await pdfiumFind(out, w) >= 1, `found: ${w}`);
  });
}

test('all of them in one file, sharing the fonts\' letter lists', async () => {
  const all = [...Object.values(TEXTS.ml), TEXTS.ar.vocalised, TEXTS.ar.plain, TEXTS.ar.plain2, TEXTS.ru.plain];
  await exact(typed('b4-all', all), all, 'all');
});

test('a text box and a header: the same', async () => {
  const out = inkEqual(() => { mu.open('b4-box', blank()); try {
    mu.createAnnot('b4-box', 0, { type: 'FreeText', rect: [100, 300, 700, 340], contents: TEXTS.ml.mixed, font: { size: 16, color: [0, 0, 0] } } as never);
    mu.createAnnot('b4-box', 0, { type: 'FreeText', rect: [100, 400, 700, 440], contents: TEXTS.ar.vocalised, font: { size: 16, color: [0, 0, 0] } } as never);
    mu.markPages('b4-box', [{ kind: 'text', text: TEXTS.ml.vowels, pos: 'tc', size: 11 } as never], { file: 'x', date: 'today', batesPrefix: '', batesStart: 1, batesDigits: 4 } as never);
    return mu.save('b4-box', {}) as unknown as Uint8Array;
  } finally { mu.close('b4-box'); } }, 'b4-box');
  assert.deepEqual(norm(muText(out)).sort(), [TEXTS.ml.mixed, TEXTS.ar.vocalised, TEXTS.ml.vowels].sort());
  assert.deepEqual(norm(await pdfiumText(out)), [TEXTS.ml.vowels]);
});

test('Edit text on a Malayalam line: the new words only, nothing of the old ones left behind; undo', async () => {
  const id = 'b4-edit';
  mu.open(id, typed('b4-e0', [TEXTS.ml.vowels, TEXTS.ml.conjuncts]));
  try {
    const l = mu.textBlocks(id, 0).flatMap((b) => b.lines).find((x) => x.text.trim() === TEXTS.ml.vowels);
    assert.ok(l, 'the line is one line: ' + mu.textBlocks(id, 0).flatMap((b) => b.lines).map((x) => x.text).join(' | '));
    mu.replaceText(id, 0, [l!.bbox], TEXTS.ml.plain, l!.origin, { size: l!.size, color: l!.color, bold: false, italic: false, family: 'sans' } as never, l!.dir);
    // (the new line is written after the other: the reading order may differ, the words may not)
    const out = mu.save(id, {}) as unknown as Uint8Array;
    for (const t of [norm(muText(out, 0, false)), norm(await pdfiumText(out))]) assert.deepEqual(t.sort(), [TEXTS.ml.plain, TEXTS.ml.conjuncts].sort());
    assert.equal(drawn(out), drawn(typed('b4-e1', [TEXTS.ml.plain, TEXTS.ml.conjuncts])), 'no glyph of the old line is left on the page');
    mu.undo(id);
    await exact(mu.save(id, {}) as unknown as Uint8Array, [TEXTS.ml.vowels, TEXTS.ml.conjuncts], 'undone');
  } finally { mu.close(id); }
});

test('text typed by an earlier version still opens and edits, and new text beside it reads back', async () => {
  const old = zlib.gunzipSync(Buffer.from(JSON.parse(fs.readFileSync('tests/i18n-typed-0143.json', 'utf8')).pdf, 'base64'));
  mu.open('b4-old', new Uint8Array(old));
  try {
    const l = mu.textBlocks('b4-old', 0).flatMap((b) => b.lines).find((x) => x.text.trim() === TEXTS.ar.plain);
    assert.ok(l, 'its plain line is found');
    mu.replaceText('b4-old', 0, [l!.bbox], TEXTS.ar.plain2, l!.origin, { size: l!.size, color: l!.color, bold: false, italic: false, family: 'sans' } as never, l!.dir);
    mu.addText('b4-old', 0, TEXTS.ml.vowels, [60, 300], style);
    mu.addText('b4-old', 0, TEXTS.ar.vocalised, [60, 340], style);
    const out = mu.save('b4-old', {}) as unknown as Uint8Array;
    for (const t of [norm(muText(out, 0, false)), norm(await pdfiumText(out))]) {
      for (const want of [TEXTS.ar.plain2, TEXTS.ml.vowels, TEXTS.ar.vocalised]) assert.ok(t.includes(want), want + ' in ' + t.join(' | '));
      assert.ok(!t.includes(TEXTS.ar.plain), 'the old line is gone');
    }
  } finally { mu.close('b4-old'); }
});

const nirmala = ['Nirmala.ttc', 'Nirmala.ttf'].map((f) => path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', f)).some((f) => fs.existsSync(f));
test('Latin and Malayalam in one font: each is shaped as its own script', { skip: !nirmala && 'no font with both on this machine (Windows: Nirmala UI)' }, async () => {
  const { fontStack } = await import('../src/engine/fonts');
  const { layoutText } = await import('../src/engine/shape');
  const st = fontStack('Nirmala UI', false, false);
  const gids = (t: string) => layoutText(t, Infinity, st)[0].glyphs.map((g) => g.gid);
  const ml = gids(TEXTS.ml.conjuncts);
  assert.deepEqual(gids('Sheet ' + TEXTS.ml.conjuncts).slice(-ml.length), ml);
});

test('the interface\'s own Malayalam and Arabic texts, 400 of them, typed: each reads back', async () => {
  for (const lang of ['ml', 'ar']) {
    const cat = JSON.parse(fs.readFileSync(`src/i18n/${lang}.json`, 'utf8')) as Record<string, unknown>;
    const pool = [...new Set(Object.values(cat).filter((v): v is string => typeof v === 'string' && v.length > 3 && v.length < 60 && !/[\n{}\u200e\u200f\u2066-\u2069A-Za-z0-9<>()[\]:.,"“”/\-–—…+]/.test(v)))];
    const texts = pool.filter((_, i) => i % Math.max(1, Math.floor(pool.length / 200)) === 0).slice(0, 200);
    const bad: string[] = [];
    for (let p = 0; p < texts.length; p += 18) {
      const part = texts.slice(p, p + 18);
      const out = typed(`b4-${lang}-${p}`, part);
      for (const [r, got] of [['MuPDF', norm(muText(out, 0, false))], ['PDFium', norm(await pdfiumText(out))]] as const) part.forEach((t, i) => { if (got[i] !== t.trim()) bad.push(`${r}: ${t} -> ${got[i]}`); });
    }
    assert.deepEqual(bad, [], `${lang}: ${bad.length} of ${2 * texts.length} read differently`);
  }
});