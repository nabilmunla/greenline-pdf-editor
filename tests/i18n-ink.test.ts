// Nothing is drawn where a mark's stand-in is written (PLAN-I18N D1; hand check H1: a thin upright line at
// every Arabic mark, in the file for good - every test read the text back and none looked at the page).
// Each way the app puts text on a page, in each font it can use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { loadFont, fontBytes } = await import('../src/engine/fonts');

/** the hand check's line, and a Malayalam one with vowel signs, joined letters and a joiner */
const AR = 'جدًا نصّ المورّد مُهَنْدِسُ', ML = 'കൊ കോ സ്ത്ര അവന്‍ കേരളം';
const FONTS = ['Noto Sans Arabic', 'Noto Sans Malayalam', 'Arial', 'Times New Roman', 'Tahoma', 'Calibri', 'Segoe UI', 'Nirmala UI', 'Courier New', 'DejaVu Sans'];
const here = FONTS.filter((f) => loadFont(f));
const texts = (f: string) => [AR, ML].filter((t) => [...t].every((c) => /[\s\p{Cf}]/u.test(c) || loadFont(f)!.has(c.codePointAt(0)!)));

function blank(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 600, 300], 0, {}, ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
let n = 0;
function made(bytes: Uint8Array, work: (id: string) => void): Uint8Array {
  const id = 'ink' + n++;
  mu.open(id, bytes);
  try { work(id); return mu.save(id, {}) as unknown as Uint8Array; } finally { mu.close(id); }
}
const style = (family: string, bold = false, italic = false) => ({ size: 24, color: [0, 0, 0], family, bold, italic }) as never;

test('the fonts here: the two that come with the app, and at least one of the PC', () => {
  assert.ok(here.includes('Noto Sans Arabic') && here.includes('Noto Sans Malayalam') && here.length > 2, here.join(', '));
  if (process.platform === 'win32') for (const f of ['Arial', 'Times New Roman', 'Tahoma', 'Calibri', 'Segoe UI', 'Nirmala UI']) assert.ok(here.includes(f), f);
  console.log('   fonts: ' + here.map((f) => f + ' (' + texts(f).length + ')').join(', '));
});

for (const f of here) {
  for (const t of texts(f)) {
    const ln = t === AR ? 'Arabic' : 'Malayalam';
    test(`${f}, ${ln}: a text box draws its letters and nothing else`, () => {
      inkEqual(() => made(blank(), (id) => mu.createAnnot(id, 0, { type: 'FreeText', rect: [40, 60, 560, 110], contents: t, font: { size: 24, color: [0, 0, 0], family: f } } as never)), `text box ${f} ${ln}`);
    });
    test(`${f}, ${ln}: a line changed with Edit text`, () => {
      const base = made(blank(), (id) => mu.addText(id, 0, 'An old line that is long enough for the new one', [30, 100], style('sans')));
      inkEqual(() => made(base, (id) => { const l = mu.textBlocks(id, 0)[0].lines[0]; mu.replaceText(id, 0, [l.bbox], t, l.origin, style('sans'), l.dir, fontBytes(loadFont(f)!)); }), `edit text ${f} ${ln}`);
    });
  }
}
test('drawn by PDFium, which draws the pages in the window: the same, flattened and as it is', async () => {
  const pf = await import('../src/engine/pdfium');
  const { pdfiumText } = await import('./i18n-read.ts');
  const { setMarkingForTests } = await import('../src/engine/shape');
  await pdfiumText(blank()); // (starts it)
  const shot = (b: Uint8Array) => { pf.openDoc('ink-pf', b); try { return pf.render('ink-pf', 0, 4, 0, 0, 2400, 1200, true).slice(); } finally { pf.closeDoc('ink-pf'); } };
  for (const t of [AR, ML]) for (const flat of [false, true]) {
    const write = () => made(blank(), (id) => {
      mu.createAnnot(id, 0, { type: 'FreeText', rect: [40, 60, 560, 110], contents: t, font: { size: 24, color: [0, 0, 0], family: process.platform === 'win32' ? 'Segoe UI' : 'Helv' } } as never);
      mu.addText(id, 0, t, [60, 200], style('sans'));
      if (flat) mu.flatten(id, null);
    });
    const a = shot(write());
    setMarkingForTests(false);
    let b: Uint8ClampedArray;
    try { b = shot(write()); } finally { setMarkingForTests(true); }
    let n = 0, ink = 0;
    for (let i = 0; i < a.length; i++) { if (Math.abs(a[i] - b[i]) > 96) n++; if (b[i] < 128) ink++; }
    assert.ok(ink > 2000, 'something is drawn');
    assert.equal(n, 0, `${t}${flat ? ', flattened' : ''}: ${n} values differ`);
  }
});

for (const [ln, t] of [['Arabic', AR], ['Malayalam', ML], ['Russian', 'Ведомость объёмов работ']] as const) {
  test(`${ln}: Add text, in the three families, bold and slanted too`, () => {
    for (const fam of ['sans', 'serif', 'mono']) for (const [b, i] of [[false, false], [true, false], [false, true]]) inkEqual(() => made(blank(), (id) => mu.addText(id, 0, t, [60, 100], style(fam, b, i))), `add text ${fam}${b ? ' bold' : ''}${i ? ' slanted' : ''} ${ln}`);
  });
  test(`${ln}: a header, a footer and a watermark`, () => {
    inkEqual(() => made(blank(), (id) => mu.markPages(id, [{ kind: 'text', text: t, pos: 'tc', size: 14 }, { kind: 'text', text: t, pos: 'br', size: 11 }, { kind: 'text', text: t, pos: 'mc', size: 40, angle: 30, opacity: 0.3 }] as never, { file: 'x', date: 'today', batesPrefix: '', batesStart: 1, batesDigits: 4 } as never)), `header ${ln}`);
  });
  test(`${ln}: a stamp of one's own words`, () => {
    const design = { lines: [{ text: t, size: 22, bold: true }, { text: t, size: 10 }], color: [0.7, 0.1, 0.1], border: 'single', fill: null } as never;
    inkEqual(() => made(blank(), (id) => { const [w, h] = mu.stampSize(design); mu.createAnnot(id, 0, { type: 'Stamp', rect: [40, 60, 40 + w, 60 + h], design, kind: 'stamp' } as never); }), `stamp ${ln}`);
  });
  test(`${ln}: a form field - one line, several lines, flattened`, () => {
    const form = () => {
      const d = new mupdf.PDFDocument();
      d.insertPage(-1, d.addPage([0, 0, 600, 300], 0, {}, ''));
      const p = d.findPage(0), list = d.newArray();
      for (const [name, rect, ff] of [['One', [40, 200, 560, 240], 0], ['More', [40, 60, 300, 180], 1 << 12]] as const) list.push(d.addObject({ Type: d.newName('Annot'), Subtype: d.newName('Widget'), FT: d.newName('Tx'), T: d.newString(name), Rect: rect, F: 4, P: p, DA: d.newString('/Helv 20 Tf 0 g'), ...(ff ? { Ff: ff } : {}) }));
      p.put('Annots', list);
      d.getTrailer().get('Root').put('AcroForm', d.addObject({ Fields: list, DA: d.newString('/Helv 0 Tf 0 g') }));
      return d.saveToBuffer('').asUint8Array().slice();
    };
    const fill = (id: string) => { for (const a of mu.annots(id, 0).filter((x) => x.field)) mu.setField(id, 0, a.id, a.field!.name === 'More' ? t + '\n' + t : t); };
    inkEqual(() => made(form(), fill), `form field ${ln}`);
    inkEqual(() => made(form(), (id) => { fill(id); mu.flatten(id, null, { widgets: true }); }), `form field flattened ${ln}`);
  });
}