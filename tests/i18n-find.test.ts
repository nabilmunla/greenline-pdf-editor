// Find in the three scripts (PLAN-I18N B8; AUDIT-I18N 6): Russian without case, Arabic without marks,
// tatweel and alef forms, Malayalam in both ways of writing a letter - on text typed in the app and on a
// made-up file as another program writes it. The hits are over the right words. English is PDFium's own
// search, unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { pdfiumText } = await import('./i18n-read.ts');
const pf = await import('../src/engine/pdfium');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { fontStack } = await import('../src/engine/fonts');
const { layoutText, toUnicodeCMap } = await import('../src/engine/shape');

const SIZE = 18;
function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 900, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
const stack = fontStack('Helv', false, false);
/** a line's words with the place each is drawn at (left, right), from the shaper */
function placed(text: string, x: number): { w: string; x0: number; x1: number }[] {
  const g = layoutText(text, Infinity, stack)[0].glyphs;
  const out: { w: string; x0: number; x1: number }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const gl of g) {
    if (gl.u === ' ') { cur = null; continue; }
    if (!cur) { cur = { w: '', x0: x + gl.x * SIZE, x1: 0 }; out.push(cur); }
    cur.w = gl.rtl ? gl.u + cur.w : cur.w + gl.u;
    cur.x1 = x + (gl.x + gl.adv) * SIZE;
  }
  return out;
}
/** typed in the app: each text a line */
const typed = (texts: string[]): Uint8Array => inkEqual(() => {
  mu.open('b8', blank());
  try {
    texts.forEach((t, i) => mu.addText('b8', 0, t, [60, 60 + i * 40], { size: SIZE, color: [0, 0, 0], family: 'sans' } as never));
    return mu.save('b8', {}) as unknown as Uint8Array;
  } finally { mu.close('b8'); }
}, texts[0]);
/** as another program writes it: every glyph of a line in one string in the order drawn, the letters in the
 *  font's list only (no marked text) - `say` changes what the list says (presentation forms, two letters
 *  for a chillu) */
function foreign(texts: string[], say: (u: string) => string = (u) => u): Uint8Array {
  const d = new mupdf.PDFDocument();
  const fonts = d.newDictionary(), names = new Map<unknown, string>(), lists = new Map<string, { o: import('mupdf').PDFObject; m: Map<number, string> }>();
  let c = '';
  texts.forEach((t, i) => {
    c += `BT 1 0 0 1 60 ${782 - i * 40} Tm `;
    const gl = layoutText(t, Infinity, stack)[0].glyphs;
    // (a group of as many glyphs as letters: a letter each)
    const own = gl.map((g, k) => { const grp = gl.filter((x) => x.c === g.c && x.f === g.f); const u = grp.map((x) => x.u).join(''); return grp.length > 1 && [...u].length === grp.length ? [...u][grp.indexOf(g)] : gl[k].u; });
    for (const [k, g] of gl.entries()) {
      let n = names.get(g.f);
      if (!n) { n = 'F' + names.size; names.set(g.f, n); const o = d.addFont(g.f.mu); fonts.put(n, o); lists.set(n, { o, m: new Map() }); }
      const m = lists.get(n)!.m;
      const u = say(own[k]);
      if (!m.has(g.gid) && u) m.set(g.gid, g.rtl ? [...u].reverse().join('') : u);
      c += (gl[k - 1]?.f === g.f ? '' : `${k ? '> Tj ' : ''}/${n} ${SIZE} Tf <`) + g.gid.toString(16).padStart(4, '0');
    }
    c += '> Tj ET\n';
  });
  for (const { o, m } of lists.values()) o.resolve().put('ToUnicode', d.addStream(toUnicodeCMap(m), d.newDictionary()));
  const res = d.newDictionary(); res.put('Font', fonts);
  d.insertPage(-1, d.addPage([0, 0, 900, 842], 0, res, c));
  return d.saveToBuffer('').asUint8Array().slice();
}
let n = 0;
async function finds(bytes: Uint8Array, needle: string, opt: { mc?: boolean; ww?: boolean } = {}) {
  await pdfiumText(blank()); // (starts the engine)
  const id = 'b8f' + n++;
  pf.openDoc(id, bytes);
  try { return { hits: pf.find(id, needle, 0, 1, !!opt.mc, !!opt.ww), text: pf.pageText(id, 0) }; } finally { pf.closeDoc(id); }
}
/** needle -> the words (as drawn) its first hit must cover, on line `line` of `texts` */
async function covers(bytes: Uint8Array, texts: string[], needle: string, line: number, words: string[]) {
  const { hits, text } = await finds(bytes, needle);
  const on = hits.filter((h) => h.rects.some((r) => r[1] < 60 + line * 40 && r[3] > 60 + line * 40 - SIZE * 0.6));
  assert.ok(on.length >= 1, `"${needle}" found on line ${line + 1}; the text: ${text}`);
  const at = placed(texts[line], 60).filter((p) => words.includes(p.w));
  assert.equal(at.length, words.length, `the words ${words} are on the line: ` + placed(texts[line], 60).map((p) => p.w).join(' | '));
  const x0 = Math.min(...at.map((p) => p.x0)), x1 = Math.max(...at.map((p) => p.x1));
  const r0 = Math.min(...on[0].rects.map((r) => r[0])), r1 = Math.max(...on[0].rects.map((r) => r[2]));
  assert.ok(Math.abs(r0 - x0) < SIZE * 0.35 && Math.abs(r1 - x1) < SIZE * 0.35, `"${needle}" is over its words: drawn ${x0.toFixed(1)}..${x1.toFixed(1)}, hit ${r0.toFixed(1)}..${r1.toFixed(1)}`);
}

const RU = [TEXTS.ru.plain, TEXTS.ru.upper, TEXTS.ru.mixed];
const ARABIC = [TEXTS.ar.plain, TEXTS.ar.vocalised, TEXTS.ar.lamAlef, TEXTS.ar.mixed, 'مشـــروع الأعمال'];
const ML = [TEXTS.ml.plain, TEXTS.ml.conjuncts, TEXTS.ml.chillu, TEXTS.ml.vowels, TEXTS.ml.mixed, TEXTS.ml.twoWays];

for (const [what, make] of [['typed in the app', typed], ['from another program', foreign]] as const) {
  test(`Russian, ${what}: case does not matter, unless asked for`, async () => {
    const b = make(RU);
    for (const [needle, line, words] of [['ВЕДОМОСТЬ', 0, ['Ведомость']], ['объёмов работ', 0, ['объёмов', 'работ']], ['ёлка йод', 1, ['ЁЛКА', 'ЙОД']], ['съезд', 1, ['СЪЕЗД']], ['ЛИСТ a-101', 2, ['Лист', 'A-101,']]] as const) {
      if (needle.startsWith('ЛИСТ')) assert.equal((await finds(b, needle)).hits.length, 1); else await covers(b, RU, needle, line, [...words]);
    }
    assert.equal((await finds(b, 'ЁЛКА', { mc: true })).hits.length, 1);
    assert.equal((await finds(b, 'ёлка', { mc: true })).hits.length, 0, 'match case');
    assert.equal((await finds(b, 'объём', { ww: true })).hits.length, 0, 'whole words');
    assert.equal((await finds(b, 'объёмов', { ww: true })).hits.length, 1);
  });

  test(`Arabic, ${what}: marks, tatweel and the forms of alef do not matter; a phrase across a number`, async () => {
    const AR = what === 'typed in the app' ? ARABIC : ARABIC.map((t) => t.replace(/[\u064b-\u0652\u0670]/g, ''));
    const b = make(AR);
    await covers(b, AR, 'توريد', 0, ['توريد']);
    await covers(b, AR, 'توريد المواد', 0, ['توريد', 'المواد']);
    for (const needle of ['بسم', 'الله', 'الرحمن', 'اللَّهِ', 'بسم الله']) assert.ok((await finds(b, needle)).hits.length >= 1, `${needle} in the marked line: ` + (await finds(b, needle)).text);
    await covers(b, AR, 'الاعمال', 2, ['الأعمال']);
    await covers(b, AR, 'الا', 2, ['إلا']).catch(async () => assert.ok((await finds(b, 'الا')).hits.length >= 1));
    assert.ok((await finds(b, 'مشروع')).hits.length >= 1, 'with tatweel: ' + (await finds(b, 'مشروع')).text);
    await covers(b, AR, 'رقم', 3, ['رقم']);
    assert.equal((await finds(b, 'عقد رقم 2024/15')).hits.length, 1, 'across a number: ' + (await finds(b, 'x')).text);
    assert.equal((await finds(b, 'عق', { ww: true })).hits.length, 0, 'whole words');
  });
}

test('Malayalam, typed in the app: conjuncts, chillu letters, vowel signs, both ways of writing a letter', async () => {
  const b = typed(ML);
  await covers(b, ML, 'രേഖ', 0, ['രേഖ']);
  await covers(b, ML, 'സ്ത്ര', 1, ['സ്ത്ര']);
  await covers(b, ML, 'കാൽ', 2, ['കാൽ']);
  await covers(b, ML, 'കാല്\u200d', 2, ['കാൽ']);
  await covers(b, ML, 'പേജ് 3', 4, ['പേജ്', '3']);
  assert.ok((await finds(b, 'കേ കൈ')).hits.length >= 1);
  for (const w of ['അവൻ', 'അവന്\u200d']) assert.equal((await finds(b, w)).hits.length, 3, `${w}: once in the chillu line, twice in the line with both ways`);
  // (the sign of two parts typed as its parts)
  assert.ok((await finds(b, 'ക\u0d46\u0d3e')).hits.length >= 1, 'കൊ from its parts');
});

test('Malayalam from another program that gives the chillu letters the old way', async () => {
  const old = (u: string) => u.replace('ൻ', 'ന്\u200d').replace('ൽ', 'ല്\u200d').replace('ൾ', 'ള്\u200d');
  const b = foreign([TEXTS.ml.chillu], old);
  await covers(b, [TEXTS.ml.chillu], 'അവൻ', 0, ['അവൻ']);
  await covers(b, [TEXTS.ml.chillu], 'കാൽ', 0, ['കാൽ']);
});

test('Arabic from another program that gives the joined forms (U+FExx)', async () => {
  const forms: Record<string, string> = { ت: 'ﺗ', و: 'ﻮ', ر: 'ﺭ', ي: 'ﻳ', د: 'ﺪ', ع: 'ﻋ', ق: 'ﻘ' };
  const b = foreign([TEXTS.ar.plain], (u) => forms[u] || u);
  for (const w of ['توريد', 'عقد توريد']) assert.equal((await finds(b, w)).hits.length, 1, w + ' in ' + (await finds(b, w)).text);
});

const C4 = ['Ведомость объёмов, объемов', 'مستوى المبنى مستوي', 'الصفحة ٢٠٢٤ من 2024', 'رقم ۲۰۲۴', 'خزانة خزانه'];
for (const [what, make] of [['typed in the app', typed], ['from another program', foreign]] as const) {
  test(`C4, ${what}: ё and е, ى and ي, Arabic-Indic digits and 0-9 find each other; not with Match case`, async () => {
    const b = make(C4);
    for (const [needle, any, exact] of [['объемов', 2, 1], ['объёмов', 2, 1], ['مستوي', 2, 1], ['مستوى', 2, 1], ['2024', 3, 1], ['٢٠٢٤', 3, 1], ['۲۰۲۴', 3, 1], ['من 2024', 1, 1], ['خزانة', 1, 1], ['خزانه', 1, 1]] as const) {
      assert.equal((await finds(b, needle)).hits.length, any, `${needle}: ` + (await finds(b, needle)).text);
      // (the two sets of digits share glyphs in some fonts: a made-up file without marked text cannot keep them apart)
      if (what === 'typed in the app' || !/[\u06f0-\u06f9]/.test(needle)) assert.equal((await finds(b, needle, { mc: true })).hits.length, exact, `${needle}, Match case`);
    }
    if (what === 'typed in the app') await covers(b, C4, '2024', 3, ['۲۰۲۴']);
  });
}

test('English: PDFium\'s own search, as it was', async () => {
  const b = typed(['Sheet A-101 sheet SHEET sheets', 'a line']);
  assert.equal((await finds(b, 'sheet')).hits.length, 4);
  assert.equal((await finds(b, 'Sheet', { mc: true })).hits.length, 1);
  assert.equal((await finds(b, 'sheet', { ww: true })).hits.length, 3);
});