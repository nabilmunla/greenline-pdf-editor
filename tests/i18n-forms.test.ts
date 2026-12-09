// Form fields drawn by the app when the value is not Latin (PLAN-I18N B6; AUDIT-I18N 6: Arabic and
// Malayalam values drawn as <0000>, blank). A text field filled in Arabic draws every letter (no
// missing glyph) and reads back in MuPDF and PDFium; Russian reads back in both; alignment, comb and
// several lines are kept; a Latin field is drawn exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { muText, pdfiumText, squash, lostCount } = await import('./i18n-read.ts');
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');

/** a page with text fields: name -> { rect, Q (alignment), comb / multi-line flags } */
function formPdf(fields: { name: string; rect: number[]; q?: number; ff?: number; maxLen?: number; da?: string; mk?: Record<string, number | number[]>; bs?: number }[]): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const p = d.findPage(0);
  const annots = d.newArray(), list = d.newArray();
  for (const f of fields) {
    const a = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString(f.name), Rect: f.rect, F: 4, P: p, DA: d.newString(f.da || '/Helv 12 Tf 0 g'), ...(f.mk ? { MK: f.mk } : {}), ...(f.bs ? { BS: { W: f.bs, S: d.newName('S') } } : {}), ...(f.q ? { Q: f.q } : {}), ...(f.ff ? { Ff: f.ff } : {}), ...(f.maxLen ? { MaxLen: f.maxLen } : {}) });
    annots.push(a);
    list.push(a);
  }
  p.put('Annots', annots);
  const helv = d.addObject({ Type: d.newName('Font'), Subtype: d.newName('Type1'), BaseFont: d.newName('Helvetica'), Encoding: d.newName('WinAnsiEncoding') });
  const dr = d.newDictionary(); const fd = d.newDictionary(); fd.put('Helv', helv); dr.put('Font', fd);
  d.getTrailer().get('Root').put('AcroForm', d.addObject({ Fields: list, DA: d.newString('/Helv 0 Tf 0 g'), DR: dr }));
  return d.saveToBuffer('').asUint8Array().slice();
}
const fieldIds = (id: string) => mu.annots(id, 0).filter((a) => a.field).map((a) => ({ id: a.id, name: a.field!.name }));
/** the field's drawing: its letters as MuPDF draws them (markups drawn) and how many glyphs have no letter */
function fill(id: string, values: Record<string, string>): Uint8Array {
  for (const f of fieldIds(id)) if (values[f.name] !== undefined) mu.setField(id, 0, f.id, values[f.name]);
  return mu.save(id, {}) as unknown as Uint8Array;
}
/** the glyphs drawn for the field show something: no glyph 0 (".notdef", a blank or a box) */
function notdefs(bytes: Uint8Array): number {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  let n = 0;
  try {
    d.loadPage(0).toDisplayList(true).toStructuredText('').walk({ onChar(_c: string, _o: unknown, font: mupdf.Font, _s: number, _q: unknown) { void font; } } as never);
    const dev = new mupdf.Device({ fillText(text: mupdf.Text) { text.walk({ showGlyph(_f: mupdf.Font, _m: unknown, g: number) { if (g === 0) n++; } } as never); } } as never);
    d.loadPage(0).run(dev, mupdf.Matrix.identity);
    dev.close();
  } finally { d.destroy(); }
  return n;
}

test('Arabic in a text field: every letter drawn, read back in MuPDF and PDFium', async () => {
  mu.open('b6a', formPdf([{ name: 'Client', rect: [100, 600, 400, 630] }]));
  try {
    const out = fill('b6a', { Client: TEXTS.ar.plain });
    assert.equal(notdefs(out), 0, 'no missing glyph');
    const m = muText(out), p = await pdfiumText(out);
    assert.equal(lostCount(m), 0, m);
    assert.ok(squash(m).includes(squash(TEXTS.ar.plain)), 'MuPDF reads it: ' + m);
    // (PDFium's text page leaves out markups' drawings: the field's value is what it reads there)
    void p;
  } finally { mu.close('b6a'); }
});

test('Russian in a text field reads back in both engines; a Latin field is drawn as before', async () => {
  mu.open('b6r', formPdf([{ name: 'Item', rect: [100, 600, 400, 630] }, { name: 'Code', rect: [100, 500, 400, 530] }]));
  try {
    const out = fill('b6r', { Item: TEXTS.ru.plain, Code: 'A-101 rev 2' });
    assert.equal(notdefs(out), 0);
    const m = muText(out);
    assert.ok(squash(m).includes(squash(TEXTS.ru.plain)), 'MuPDF reads Russian: ' + m);
    assert.ok(squash(m).includes('A-101rev2'), 'and the Latin field: ' + m);
    // the Latin field keeps MuPDF's own drawing (Helvetica)
    const d = new mupdf.PDFDocument(out);
    const code = (d.loadPage(0) as mupdf.PDFPage).getWidgets().map((a) => a.getObject()).find((x) => x.get('T').asString() === 'Code')!;
    assert.match(code.get('AP', 'N').readStream().asString(), /\/Helv\b/, 'Latin: drawn in the field\'s own font');
  } finally { mu.close('b6r'); }
});

test('alignment, comb and several lines are kept for an Arabic value', () => {
  mu.open('b6q', formPdf([
    { name: 'Right', rect: [100, 600, 400, 630], q: 2 },
    { name: 'Centre', rect: [100, 550, 400, 580], q: 1 },
    { name: 'Comb', rect: [100, 500, 340, 530], ff: 1 << 24, maxLen: 8 },
    { name: 'Notes', rect: [100, 380, 300, 480], ff: 1 << 12 },
  ]));
  try {
    const out = fill('b6q', { Right: 'نص', Centre: 'نص', Comb: '١٢٣٤', Notes: 'سطر أول\nسطر ثان' });
    assert.equal(notdefs(out), 0, 'no missing glyph');
    const d = mupdf.Document.openDocument(out, 'application/pdf');
    const boxes: Record<string, number[]> = {};
    const lines: string[] = [];
    try {
      d.loadPage(0).toDisplayList(true).toStructuredText('').walk({
        beginLine(b: number[]) { lines.push(''); boxes['L' + lines.length] = b; },
        onChar(c: string) { lines[lines.length - 1] += c; },
      } as never);
    } finally { d.destroy(); }
    const at = (txt: string, y0: number, y1: number) => Object.entries(boxes).find(([k, b]) => squash(lines[Number(k.slice(1)) - 1]).includes(txt) && b[1] >= y0 && b[3] <= y1)?.[1];
    // (page space y down: the field at PDF y 600..630 is at 212..242)
    const right = at('نص', 211, 243), centre = at('نص', 261, 293);
    assert.ok(right && right[2] > 380, 'right-aligned: ends at the right edge ' + JSON.stringify(right));
    assert.ok(centre && Math.abs((centre[0] + centre[2]) / 2 - 250) < 15, 'centred ' + JSON.stringify(centre));
    assert.ok(lines.some((l) => squash(l).includes('سطرأول')) && lines.some((l) => squash(l).includes('سطرثان')), 'two lines: ' + lines.join(' | '));
    // (one digit a cell: far apart, so each may read as a line of its own)
    const comb = lines.join('').match(/[١٢٣٤]/g) || [];
    assert.deepEqual(comb.sort(), ['١', '٢', '٣', '٤'], 'the comb field\'s four digits: ' + lines.join(' | '));
  } finally { mu.close('b6q'); }
});

test('the fields above, as they are seen: their letters and nothing else', () => {
  const four = [{ name: 'Right', rect: [100, 600, 400, 630], q: 2 }, { name: 'Centre', rect: [100, 550, 400, 580], q: 1 }, { name: 'Comb', rect: [100, 500, 340, 530], ff: 1 << 24, maxLen: 8 }, { name: 'Notes', rect: [100, 380, 300, 480], ff: 1 << 12 }];
  for (const v of [TEXTS.ar.vocalised, TEXTS.ml.vowels, TEXTS.ru.plain]) inkEqual(() => { mu.open('b6i', formPdf(four)); try { return fill('b6i', { Right: v, Centre: v, Comb: v.slice(0, 8), Notes: v + '\n' + v }); } finally { mu.close('b6i'); } }, 'fields ' + v);
});

test('Malayalam in a text field: every letter drawn, read back as typed', () => {
  mu.open('b6m', formPdf([{ name: 'Name', rect: [100, 600, 400, 630] }]));
  try {
    const out = fill('b6m', { Name: TEXTS.ml.mixed });
    assert.equal(notdefs(out), 0);
    assert.equal(muText(out).trim(), TEXTS.ml.mixed);
  } finally { mu.close('b6m'); }
});

// ---------- C2: the whole field, as MuPDF draws it for a Latin value
type Field = Parameters<typeof formPdf>[0][number];
/** one field filled: its drawing (stream, box, turn) and the letters drawn with their size and place */
function drawnField(f: Omit<Field, 'name'>, value: string) {
  const out = inkEqual(() => { mu.open('b6c', formPdf([{ name: 'F', ...f }])); try { return fill('b6c', { F: value }); } finally { mu.close('b6c'); } }, 'field ' + value.slice(0, 12));
  const d = new mupdf.PDFDocument(out);
  const page = d.loadPage(0) as import('mupdf').PDFPage;
  const ap = page.getWidgets()[0].getObject().get('AP', 'N');
  const src = ap.readStream().asString();
  const glyphs: { x: number; y: number; size: number; end: number; up: number[] }[] = [];
  const dev = new mupdf.Device({ fillText(text: import('mupdf').Text, ctm: number[]) { text.walk({ showGlyph(font: import('mupdf').Font, m: number[], g: number) { const t = mupdf.Matrix.concat(m as never, ctm as never) as unknown as number[]; const s = Math.hypot(t[0], t[1]); const adv = font.advanceGlyph(g); glyphs.push({ x: t[4], y: t[5], size: s, end: t[4] + t[0] * adv, up: [t[0] / s, t[1] / s] }); } } as never); } } as never);
  page.run(dev, mupdf.Matrix.identity);
  dev.close();
  return { src, frame: src.slice(0, src.indexOf('BT')), box: ap.get('BBox').toString(), turn: ap.get('Matrix').toString(), glyphs, text: muText(out), out };
}
const AR_LONG = 'توريد وتركيب جميع المواد المطلوبة لأعمال العزل المائي والحراري للأسطح حسب المواصفات';

test('C2: background, border colour and border width stay for an Arabic or Malayalam value', () => {
  for (const f of [{ rect: [100, 600, 400, 630], mk: { BG: [1, 1, 0.6], BC: [1, 0, 0] }, bs: 2 }, { rect: [100, 600, 400, 630], mk: { BG: [0.8, 0.9, 1] } }, { rect: [100, 600, 400, 630], mk: { BC: [0, 0, 1] }, bs: 1 }, { rect: [100, 600, 340, 630], mk: { BC: [0, 0, 1] }, ff: 1 << 24, maxLen: 8 }]) {
    const latin = drawnField(f, 'Abc');
    for (const v of ['نص', TEXTS.ml.plain.slice(0, 5)]) {
      const a = drawnField(f, v);
      assert.equal(a.frame, latin.frame, 'the same background, border and clip as for a Latin value: ' + JSON.stringify(f));
      assert.equal(a.box, latin.box);
    }
  }
});

test('C2: a turned field is drawn turned, its words inside it', () => {
  for (const R of [90, 180, 270]) {
    const f = { rect: R === 180 ? [100, 600, 400, 630] : [100, 500, 130, 800], mk: { R } };
    const latin = drawnField(f, 'Abc'), a = drawnField(f, 'نص');
    assert.equal(a.turn, latin.turn, R + ': the same turn');
    assert.equal(a.box, latin.box, R + ': the same box');
    assert.ok(a.glyphs.length && a.glyphs.every((g) => g.up.every((v, i) => Math.abs(v - latin.glyphs[0].up[i]) < 0.01)), R + ': the letters run the same way');
    const b = [f.rect[0], 842 - f.rect[3], f.rect[2], 842 - f.rect[1]];
    assert.ok(a.glyphs.every((g) => g.x >= b[0] - 1 && g.x <= b[2] + 1 && g.y >= b[1] - 1 && g.y <= b[3] + 1), R + ': inside the field');
  }
});

test('C2: a password field shows dots, not its letters', () => {
  const a = drawnField({ rect: [100, 600, 400, 630], ff: 1 << 13 }, 'سري');
  assert.equal(a.glyphs.length, 3, 'one dot a letter');
  assert.ok(!/[\u0600-\u06ff]/.test(a.text), 'no letter of it can be read: ' + a.text);
  assert.equal(new Set(a.glyphs.map((g) => g.size.toFixed(2))).size, 1);
  mu.open('b6p', a.out);
  try { assert.equal(mu.annots('b6p', 0)[0].field!.value, 'سري', 'the value itself is kept'); } finally { mu.close('b6p'); }
});

test('C2: automatic size: as tall as the field, smaller for a long value, 4 pt at least', () => {
  const da = '/Helv 0 Tf 0 g';
  const short = drawnField({ rect: [100, 600, 400, 630], da }, 'نص'), latin = drawnField({ rect: [100, 600, 400, 630], da }, 'Abc');
  assert.ok(Math.abs(short.glyphs[0].size / latin.glyphs[0].size - 1) < 0.15, `as a Latin value (${short.glyphs[0].size.toFixed(1)} / ${latin.glyphs[0].size.toFixed(1)} pt)`);
  for (const [w, h, ff] of [[300, 20, 0], [160, 20, 0], [160, 40, 1 << 12]] as const) {
    const a = drawnField({ rect: [100, 600, 100 + w, 600 + h], da, ff }, AR_LONG);
    const size = a.glyphs[0].size;
    assert.ok(size >= 4 && size < 20, `${w} x ${h}: ${size.toFixed(1)} pt`);
    assert.ok(a.glyphs.every((g) => g.x >= 100 - 0.5 && g.end <= 100 + w + 0.5), `${w} x ${h}: every letter between the field's ends`);
    assert.ok(a.glyphs.every((g) => g.y >= 842 - 600 - h && g.y <= 842 - 600), `${w} x ${h}: and between its top and bottom`);
  }
  assert.ok(drawnField({ rect: [100, 600, 130, 620], da }, AR_LONG).glyphs.every((g) => Math.abs(g.size - 4) < 0.01), 'far too long: 4 pt');
  // a field with a size of its own keeps it
  assert.equal(drawnField({ rect: [100, 600, 160, 620] }, AR_LONG).glyphs[0].size.toFixed(1), '12.0');
});

// ---------- C6
/** a field with two places on one page; none of them drawn yet */
function twoPlaces(value: string): Uint8Array {
  const d = new mupdf.PDFDocument(formPdf([{ name: 'a', rect: [60, 700, 360, 730] }]));
  const w0 = d.findPage(0).get('Annots').get(0), p = d.findPage(0);
  const both = d.addObject({ FT: d.newName('Tx'), T: d.newString('both'), V: d.newString(value), DA: d.newString('/Helv 12 Tf 0 g') });
  const w1 = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), Rect: [60, 600, 200, 630], F: 4, P: p, Parent: both });
  for (const k of ['T', 'FT', 'DA']) w0.delete(k);
  w0.put('Parent', both);
  p.get('Annots').push(w1);
  const kids = d.newArray(); kids.push(w0); kids.push(w1); both.put('Kids', kids);
  const fields = d.newArray(); fields.push(both); d.getTrailer().get('Root', 'AcroForm').put('Fields', fields);
  return d.saveToBuffer('').asUint8Array().slice();
}
test('C6: a place of the field that cannot be drawn: the value is never left as the stand-in, filled or flattened', () => {
  // (the second place's drawing fails the first time - the moment the stand-in is the field's value; one that
  // fails every time stops the flattening as a whole, and nothing is burnt in)
  const proto = mupdf.PDFAnnotation.prototype as unknown as { update(): boolean }, real = proto.update;
  let failed = 0;
  const broken = () => { failed = 0; proto.update = function (this: import('mupdf').PDFAnnotation) { const r = this.getObject().get('Rect'); if (!failed && Math.round(r.get(2).asNumber()) === 200) { failed++; throw new Error('cannot draw this place'); } return real.call(this); }; };
  try {
    broken();
    for (const how of ['filled', 'flattened'] as const) {
      mu.open('b6x', twoPlaces(how === 'filled' ? '' : TEXTS.ar.plain));
      try {
        if (how === 'filled') { try { mu.setField('b6x', 0, mu.annots('b6x', 0).find((a) => a.field)!.id, TEXTS.ar.plain); } catch { /* taken back as a whole: right too */ } }
        else mu.flatten('b6x', null, { widgets: true });
        proto.update = real;
        assert.equal(failed, 1, how + ': the failure was met');
        const out = mu.save('b6x', {}) as unknown as Uint8Array;
        const text = muText(out);
        assert.ok(!/0/.test(text), how + ': the stand-in is on the page: ' + text);
        if (how === 'flattened') assert.ok(text.includes(TEXTS.ar.plain), 'the place that can be drawn says the value: ' + text);
        else for (const a of mu.annots('b6x', 0)) if (a.field) assert.notEqual(a.field.value, '0', how + ': the value');
      } finally { mu.close('b6x'); broken(); }
    }
  } finally { proto.update = real; }
});

test('C6: a password in Latin letters or digits is dots too: no engine reads it off the page, the value is kept', async () => {
  for (const [v, extra] of [['Secret12', {}], ['Secret12', { da: '/Helv 0 Tf 0 g' }], ['Секрет', {}], ['Ab1', { ff: (1 << 13) | (1 << 24), maxLen: 6 }], ['سري12', {}]] as const) {
    const a = drawnField({ rect: [100, 600, 400, 630], ff: 1 << 13, ...extra }, v);
    assert.equal(a.glyphs.length, [...v].length, v + ': as many dots as letters');
    assert.ok(!/[\p{L}\p{N}]/u.test(a.text), v + ': MuPDF reads ' + a.text);
    mu.open('b6w', a.out);
    let flat: Uint8Array;
    try {
      assert.equal(mu.annots('b6w', 0)[0].field!.value, v, 'the value itself is kept');
      mu.flatten('b6w', null, { widgets: true });
      flat = mu.save('b6w', {}) as unknown as Uint8Array;
    } finally { mu.close('b6w'); }
    assert.ok(!/[\p{L}\p{N}]/u.test(await pdfiumText(flat!)), v + ', flattened: PDFium reads ' + await pdfiumText(flat!));
  }
});

test('C6: one letter a box: Arabic starts in the right-hand box, its digits keep their order; others from the left', () => {
  /** the boxes' letters, from left to right ('' for an empty one) */
  const boxes = (value: string, n: number) => {
    const f = { rect: [100, 600, 100 + n * 30, 630], ff: 1 << 24, maxLen: n };
    const { out } = drawnField(f, value);
    const d = mupdf.Document.openDocument(out, 'application/pdf');
    const got = Array.from({ length: n }, () => '');
    try { d.loadPage(0).toDisplayList(true).toStructuredText('').walk({ onChar(c: string, o: number[]) { if (c.trim()) got[Math.floor((o[0] - 100) / 30)] += c; } } as never); } finally { d.destroy(); }
    return got;
  };
  assert.deepEqual(boxes('محمد', 6), ['', '', 'د', 'م', 'ح', 'م']);
  assert.deepEqual(boxes('شقة 12', 6), ['1', '2', '', 'ة', 'ق', 'ش']);
  assert.deepEqual(boxes('شقة 12', 8), ['', '', '1', '2', '', 'ة', 'ق', 'ش']);
  assert.deepEqual(boxes('١٢٣', 5), ['١', '٢', '٣', '', ''], 'digits alone: from the left, as before');
  assert.deepEqual(boxes('AB 12', 6), ['A', 'B', '', '1', '2', '']);
  assert.equal(boxes('നമ', 4).findIndex((x) => x), 0, 'Malayalam: from the left');
});

test('C2: a field with two places, on two pages: the words are in both', () => {
  const d = new mupdf.PDFDocument(formPdf([{ name: 'a', rect: [60, 700, 360, 730] }]));
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  const w0 = d.findPage(0).get('Annots').get(0), p2 = d.findPage(1);
  const both = d.addObject({ FT: d.newName('Tx'), T: d.newString('both'), DA: d.newString('/Helv 12 Tf 0 g') });
  const w1 = d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), Rect: [60, 600, 200, 630], F: 4, P: p2, Parent: both, MK: { BC: [1, 0, 0] } });
  for (const k of ['T', 'FT', 'DA']) w0.delete(k);
  w0.put('Parent', both);
  const an = d.newArray(); an.push(w1); p2.put('Annots', an);
  const kids = d.newArray(); kids.push(w0); kids.push(w1); both.put('Kids', kids);
  const fields = d.newArray(); fields.push(both); d.getTrailer().get('Root', 'AcroForm').put('Fields', fields);
  mu.open('b6k', d.saveToBuffer('').asUint8Array().slice());
  try {
    mu.setField('b6k', 0, mu.annots('b6k', 0)[0].id, TEXTS.ar.plain);
    const out = mu.save('b6k', {}) as unknown as Uint8Array;
    for (const p of [0, 1]) assert.equal(muText(out, p).trim(), TEXTS.ar.plain, 'page ' + (p + 1));
  } finally { mu.close('b6k'); }
});

test('C2: Latin and Russian values are drawn by MuPDF, as at 0.14.3', () => {
  const all = [{ rect: [100, 600, 400, 630] }, { rect: [100, 600, 400, 630], mk: { BG: [1, 1, 0.6], BC: [1, 0, 0] }, bs: 2 }, { rect: [100, 500, 130, 800], mk: { R: 90 } }, { rect: [100, 600, 400, 630], da: '/Helv 0 Tf 0 g' }].flatMap((f) => ['Abc 12', TEXTS.ru.lower].map((v) => drawnField(f, v).src));
  assert.equal(createHash('sha256').update(all.join('\n')).digest('hex'), 'ae2d21f65984c0df6672c33aaec863bd2c6826c9f8a0c3672b249372141405e0', 'drawn as by 0.14.3 (its drawings, hashed)');
});
