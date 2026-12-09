// Headers, footers, page numbers, Bates numbers, bookmarks, properties and layer names in Arabic and
// Russian, and a header and bookmark in Malayalam (PLAN-I18N B7; the stamp words are B14): each reads back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText, squash, lostCount } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');

function blank(n = 2): Uint8Array {
  const d = new mupdf.PDFDocument();
  for (let i = 0; i < n; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
async function reads(bytes: Uint8Array, page: number, want: string[], what: string) {
  const m = muText(bytes, page, false), p = await pdfiumText(bytes, page);
  for (const [r, t] of [['MuPDF', m], ['PDFium', p]] as const) {
    assert.equal(lostCount(t), 0, `${what}: ${r} lost letters: ${t}`);
    // (each word whole: a mark mixing Arabic with numbers reads its runs in the reader's own order)
    for (const w of want.flatMap((x) => x.split(/[\s-]+/)).filter(Boolean)) assert.ok(squash(t).includes(w), `${what}: ${r} reads ${w} - got ${t}`);
  }
}

test('header, footer, page number and Bates number in Arabic and Russian read back', async () => {
  const out = inkEqual(() => { mu.open('b7m', blank(2)); try {
    mu.markPages('b7m', [
      { kind: 'text', text: TEXTS.ar.plain2 + ' - صفحة {page} من {pages}', pos: 'tc', size: 11 },
      { kind: 'text', text: 'Страница {page} из {pages}', pos: 'bc', size: 11 },
      { kind: 'text', text: '{bates}', pos: 'br', size: 10 },
    ], { file: 'x', date: 'today', batesPrefix: 'عقد-', batesStart: 7, batesDigits: 4 });
    return mu.save('b7m', {}) as unknown as Uint8Array;
  } finally { mu.close('b7m'); } }, 'b7m');
  await reads(out, 0, [TEXTS.ar.plain2, 'صفحة', 'من', 'Страница 1 из 2', 'عقد-0007'], 'page 1');
  await reads(out, 1, ['Страница 2 из 2', 'عقد-0008'], 'page 2');
});

test('bookmarks in Arabic and Russian keep their titles through save and reopen', () => {
  mu.open('b7b', blank(2));
  let out: Uint8Array;
  try {
    mu.setOutline('b7b', [
      { title: TEXTS.ar.plain, page: 0, uri: null, open: true, children: [{ title: TEXTS.ar.mixed, page: 1, uri: null, open: false, children: [] }] },
      { title: TEXTS.ru.plain, page: 1, uri: null, open: false, children: [] },
    ]);
    out = mu.save('b7b', {}) as unknown as Uint8Array;
  } finally { mu.close('b7b'); }
  mu.open('b7b2', out!);
  try {
    const o = mu.outlineFull('b7b2');
    assert.deepEqual([o[0].title, o[0].children[0].title, o[1].title], [TEXTS.ar.plain, TEXTS.ar.mixed, TEXTS.ru.plain]);
  } finally { mu.close('b7b2'); }
  const d = mupdf.Document.openDocument(out!, 'application/pdf');
  try { assert.equal(d.loadOutline()![0].title, TEXTS.ar.plain, 'another reader sees the same title'); } finally { d.destroy(); }
});

test('properties (title, author, subject) in Arabic and Russian', () => {
  mu.open('b7p', blank(1));
  let out: Uint8Array;
  try {
    mu.setMeta('b7p', { Title: TEXTS.ar.plain, Author: TEXTS.ru.plain, Subject: TEXTS.ar.mixed });
    out = mu.save('b7p', {}) as unknown as Uint8Array;
  } finally { mu.close('b7p'); }
  const d = mupdf.Document.openDocument(out!, 'application/pdf');
  try {
    assert.equal(d.getMetaData('info:Title'), TEXTS.ar.plain);
    assert.equal(d.getMetaData('info:Author'), TEXTS.ru.plain);
    assert.equal(d.getMetaData('info:Subject'), TEXTS.ar.mixed);
  } finally { d.destroy(); }
});

test('layer names in Arabic and Russian are read as written', () => {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const ocg = (name: string) => d.addObject({ Type: d.newName('OCG'), Name: d.newString(name) });
  const a = ocg(TEXTS.ar.plain), r = ocg(TEXTS.ru.plain);
  const list = d.newArray(); list.push(a); list.push(r);
  const dflt = d.newDictionary(); dflt.put('ON', list); dflt.put('Order', list);
  const props = d.newDictionary(); props.put('OCGs', list); props.put('D', dflt);
  d.getTrailer().get('Root').put('OCProperties', props);
  mu.open('b7l', d.saveToBuffer('').asUint8Array().slice());
  try {
    assert.deepEqual(mu.layers('b7l').map((l) => l.name).sort(), [TEXTS.ar.plain, TEXTS.ru.plain].sort());
  } finally { mu.close('b7l'); }
});

test('Malayalam header and bookmark, properties and a layer name', async () => {
  const d = new mupdf.PDFDocument(blank(1));
  const ocg = d.addObject({ Type: d.newName('OCG'), Name: d.newString(TEXTS.ml.conjuncts) });
  const list = d.newArray(); list.push(ocg);
  const dflt = d.newDictionary(); dflt.put('ON', list); dflt.put('Order', list);
  const props = d.newDictionary(); props.put('OCGs', list); props.put('D', dflt);
  d.getTrailer().get('Root').put('OCProperties', props);
  const src = d.saveToBuffer('').asUint8Array().slice();
  const out = inkEqual(() => { mu.open('b7x', src); try {
    assert.deepEqual(mu.layers('b7x').map((l) => l.name), [TEXTS.ml.conjuncts]);
    mu.setOutline('b7x', [{ title: TEXTS.ml.mixed, page: 0, uri: null, open: true, children: [] }]);
    mu.setMeta('b7x', { Title: TEXTS.ml.plain });
    mu.markPages('b7x', [{ kind: 'text', text: TEXTS.ml.chillu + ' - പേജ് {page} / {pages}', pos: 'tc', size: 11 }], { file: 'x', date: 'today', batesPrefix: '', batesStart: 1, batesDigits: 4 });
    return mu.save('b7x', {}) as unknown as Uint8Array;
  } finally { mu.close('b7x'); } }, 'b7x');
  await reads(out, 0, [TEXTS.ml.chillu + ' - പേജ് 1 / 1'], 'header');
  const r = mupdf.Document.openDocument(out, 'application/pdf');
  try { assert.equal(r.loadOutline()![0].title, TEXTS.ml.mixed); assert.equal(r.getMetaData('info:Title'), TEXTS.ml.plain); } finally { r.destroy(); }
});
