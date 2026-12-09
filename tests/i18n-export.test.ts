// Export to Word and Excel keeps Arabic and Russian right (PLAN-I18N B10): every word of a line is
// there in reading order, Arabic paragraphs and runs are right to left in Word, the runs name a font
// that has the script, and an Excel sheet of mostly Arabic cells is a right-to-left sheet.
// The PDFs are made up in code with the app's own writer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TEXTS, useTestFonts } from './i18n-texts.ts';
useTestFonts();
const { inkEqual } = await import('./i18n-ink.ts');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { ExportJob } = await import('../src/engine/convert/index');
const { unzipSync, strFromU8 } = await import('fflate');

// a sans face with Arabic and Cyrillic letters must exist on the machine (same rule as i18n-bidi-line)
const FONT = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'), '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((f) => fs.existsSync(f));
const skip = !FONT && 'no sans font with Arabic and Cyrillic letters on this machine';

const AR = /[\u0600-\u06ff]/;
/** fonts known to have the letters of Arabic and Cyrillic (what Word / Excel will find on a PC) */
const COVERS = /(arial|tahoma|segoe ui|noto sans|noto naskh|dejavu|times new roman|calibri|verdana|traditional arabic|simplified arabic|courier new)/i;

type Item = { text: string; x: number; y: number; size?: number };
/** a one-page PDF: optional ruled grid (PDF space) and the given text lines (top-left space, as the editor's tools) */
function makePdf(id: string, items: Item[], grid?: { xs: number[]; ys: number[] }): Uint8Array {
  const d = new mupdf.PDFDocument();
  let c = '';
  if (grid) {
    c += '0 0 0 RG 0.8 w ';
    const [x0, x1] = [grid.xs[0], grid.xs[grid.xs.length - 1]], [y0, y1] = [grid.ys[0], grid.ys[grid.ys.length - 1]];
    for (const x of grid.xs) c += `${x} ${842 - y0} m ${x} ${842 - y1} l S `;
    for (const y of grid.ys) c += `${x0} ${842 - y} m ${x1} ${842 - y} l S `;
  }
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, c));
  const src = d.saveToBuffer('').asUint8Array().slice();
  return inkEqual(() => { mu.open(id, src); try {
    for (const it of items) mu.addText(id, 0, it.text, [it.x, it.y], { size: it.size ?? 14, color: [0, 0, 0], family: 'sans' } as never);
    return mu.save(id, {}) as unknown as Uint8Array;
  } finally { mu.close(id); } }, id);
}
function exportAs(bytes: Uint8Array, format: 'docx' | 'xlsx'): Record<string, Uint8Array> {
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  const j = new ExportJob(doc, { format });
  for (let i = 0; i < j.count(); i++) j.read(i);
  return unzipSync(j.finish());
}

// ---------- Word ----------
type Run = { text: string; rtl: boolean; fonts: string; font: string };
type Para = { xml: string; bidi: boolean; text: string; runs: Run[] };
function paragraphs(z: Record<string, Uint8Array>): Para[] {
  const xml = strFromU8(z['word/document.xml']);
  return [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>|<w:p [^>]*>([\s\S]*?)<\/w:p>/g)].map((m) => {
    const body = m[1] ?? m[2];
    const runs: Run[] = [...body.matchAll(/<w:r>([\s\S]*?)<\/w:r>/g)].map((r) => {
      const fonts = /<w:rFonts[^>]*\/>/.exec(r[1])?.[0] ?? '';
      return {
        text: [...r[1].matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join(''),
        rtl: /<w:rtl\/>/.test(r[1]),
        fonts,
        font: /w:cs="([^"]*)"/.exec(fonts)?.[1] ?? '',
      };
    });
    return { xml: body, bidi: /<w:pPr>[\s\S]*?<w:bidi\/>[\s\S]*?<\/w:pPr>/.test(body), text: runs.map((r) => r.text).join(''), runs };
  });
}
const squash = (s: string) => s.replace(/\s+/g, '');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const withText = (ps: Para[], line: string) => ps.filter((p) => squash(unesc(p.text)).includes(squash(line)));

function wordFile() {
  const items: Item[] = [
    { text: TEXTS.ar.plain, x: 380, y: 100 },
    { text: TEXTS.ar.plain2, x: 380, y: 160 },
    { text: TEXTS.ar.mixed, x: 330, y: 220 },
    { text: TEXTS.ru.lower, x: 60, y: 300 },
    { text: TEXTS.ru.plain, x: 60, y: 360 },
    { text: TEXTS.ru.upper, x: 60, y: 420 },
  ];
  return exportAs(makePdf('b10w', items), 'docx');
}

test('Word: every Arabic and Russian line is there, in order, no lost or reversed letters', { skip }, () => {
  const z = wordFile();
  const xml = strFromU8(z['word/document.xml']);
  assert.ok(!xml.includes('\uFFFD'), 'no replacement character');
  const ps = paragraphs(z);
  for (const line of [TEXTS.ar.plain, TEXTS.ar.plain2, TEXTS.ar.mixed, TEXTS.ru.lower, TEXTS.ru.plain, TEXTS.ru.upper]) {
    const hit = withText(ps, line);
    assert.ok(hit.length >= 1, `"${line}" in order, found: ` + ps.map((p) => unesc(p.text)).join(' | '));
  }
  const all = unesc(ps.map((p) => p.text).join(' '));
  assert.ok(/2024\/15/.test(all) && /PDF/.test(all), 'number and Latin not reversed: ' + all);
  assert.ok(!/FDP|51\/4202/.test(all), 'number and Latin not reversed: ' + all);
  assert.ok(/ёлка/.test(all) && /йод/.test(all) && /съезд/.test(all) && /ЁЛКА/.test(all) && /объёмов/.test(all), 'ё, й, ъ, case kept: ' + all);
});

test('Word: Arabic paragraphs are right to left (w:bidi), their Arabic runs w:rtl', { skip }, () => {
  const ps = paragraphs(wordFile());
  for (const line of [TEXTS.ar.plain, TEXTS.ar.plain2, TEXTS.ar.mixed]) {
    const hit = withText(ps, line);
    assert.ok(hit.length >= 1, 'found ' + line);
    for (const p of hit) {
      assert.ok(p.bidi, `w:bidi on the paragraph of "${line}": ` + p.xml.slice(0, 300));
      for (const r of p.runs.filter((x) => AR.test(x.text))) assert.ok(r.rtl, `w:rtl on the run "${r.text}"`);
      // Latin and number runs inside are not marked as Arabic text and keep their order
      for (const r of p.runs.filter((x) => /[A-Za-z0-9]/.test(x.text) && !AR.test(x.text))) assert.ok(!/FDP|51\/4202/.test(r.text), `not reversed: "${r.text}"`);
    }
  }
  // Russian is left to right
  for (const line of [TEXTS.ru.lower, TEXTS.ru.plain, TEXTS.ru.upper]) {
    for (const p of withText(ps, line)) {
      assert.ok(!p.bidi, `no w:bidi on the Russian paragraph "${line}"`);
      assert.ok(p.runs.every((r) => !r.rtl), `no w:rtl in a Russian run of "${line}"`);
    }
  }
});

test('Word: runs name a font that has the script', { skip }, () => {
  const ps = paragraphs(wordFile());
  for (const line of [TEXTS.ar.plain, TEXTS.ar.mixed, TEXTS.ru.plain, TEXTS.ru.lower]) {
    for (const p of withText(ps, line)) {
      for (const r of p.runs.filter((x) => AR.test(x.text) || /[\u0400-\u04ff]/.test(x.text))) {
        assert.ok(r.font, `w:rFonts w:cs set on the run "${r.text}": ${r.fonts}`);
        assert.match(r.font, COVERS, `a font with the script for "${r.text}": ${r.font}`);
        for (const a of ['ascii', 'hAnsi']) {
          const f = new RegExp(`w:${a}="([^"]*)"`).exec(r.fonts)?.[1] ?? '';
          assert.match(f, COVERS, `w:${a} font for "${r.text}": ${f}`);
        }
      }
    }
  }
});

// ---------- tables ----------
const GRID = { xs: [60, 230, 400, 535], ys: [100, 135, 170, 205, 240] };
const HEAD = ['الرقم', 'البيان', 'الكمية'];
const ROWS: [string, string, string][] = [['1', 'خرسانة جاهزة', '250'], ['2', 'حديد التسليح', '12'], ['3', 'عزل مائي', '48']];
/** an Arabic table: the first column is the rightmost one */
function arabicTable(id: string): Uint8Array {
  const cx = [440, 270, 100];
  const items: Item[] = HEAD.map((t, i) => ({ text: t, x: cx[i], y: 123 }));
  ROWS.forEach((r, ri) => r.forEach((t, i) => items.push({ text: t, x: cx[i], y: 158 + 35 * ri })));
  return makePdf(id, items, GRID);
}

test('Word: a small Arabic table keeps its cells, in order, right to left', { skip }, () => {
  const z = exportAs(arabicTable('b10t'), 'docx');
  const xml = strFromU8(z['word/document.xml']);
  assert.ok(!xml.includes('\uFFFD'));
  assert.ok(xml.includes('<w:tbl>'), 'a table');
  const cells = [...xml.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((m) => unesc([...m[1].matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join('')).trim());
  for (const t of [...HEAD, ...ROWS.flat()]) assert.ok(cells.includes(t), `cell "${t}" in: ` + cells.join(' | '));
  const arabicCells = [...xml.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((m) => m[1]).filter((c) => AR.test(c));
  assert.ok(arabicCells.length >= 6, 'Arabic cells found');
  for (const c of arabicCells) {
    assert.ok(/<w:bidi\/>/.test(c), 'w:bidi in an Arabic cell: ' + c.slice(0, 300));
    assert.ok(/<w:rtl\/>/.test(c), 'w:rtl in an Arabic cell');
  }
});

// ---------- Excel ----------
function sheet(z: Record<string, Uint8Array>, n = 1) {
  const sst = [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => unesc(m[1]));
  const xml = strFromU8(z[`xl/worksheets/sheet${n}.xml`]);
  const cells: (string | number)[] = [];
  for (const c of xml.matchAll(/<c r="[A-Z]+\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const v = /<v>([^<]*)<\/v>/.exec(c[2] || '')?.[1];
    if (v === undefined) continue;
    cells.push(/t="s"/.test(c[1]) ? sst[Number(v)] : Number(v));
  }
  return { xml, cells, view: /<sheetView\b(?!s)[^>]*>/.exec(xml)?.[0] ?? '' };
}

test('Excel: an Arabic table keeps its cells and the sheet is right to left', { skip }, () => {
  const z = exportAs(arabicTable('b10x'), 'xlsx');
  const s = sheet(z);
  assert.ok(!s.xml.includes('\uFFFD'));
  for (const t of [...HEAD, ...ROWS.map((r) => r[1])]) assert.ok(s.cells.includes(t), `cell "${t}" in: ` + s.cells.join(' | '));
  for (const n of [250, 12, 48]) assert.ok(s.cells.includes(n), `number ${n} stays a number in: ` + s.cells.join(' | '));
  assert.ok(/rightToLeft="1"/.test(s.view), 'sheetView rightToLeft: ' + s.view);
  // the page's right-hand column is column A, so the sheet looks as the page does
  assert.deepEqual(s.cells.slice(0, 3), HEAD, 'header row, first column first: ' + s.cells.slice(0, 3).join(' | '));
  const st = strFromU8(z['xl/styles.xml']);
  assert.ok(!/<name val="(Calibri)"/.test(st) || COVERS.test(st), 'a font with Arabic');
});

test('Excel: Arabic paragraph lines make a right-to-left sheet; text and fonts right', { skip }, () => {
  const items: Item[] = [
    { text: TEXTS.ar.plain, x: 380, y: 100 },
    { text: TEXTS.ar.plain2, x: 380, y: 160 },
    { text: TEXTS.ar.mixed, x: 330, y: 220 },
  ];
  const z = exportAs(makePdf('b10xa', items), 'xlsx');
  const s = sheet(z);
  const strs = s.cells.filter((c): c is string => typeof c === 'string').map(squash);
  for (const line of [TEXTS.ar.plain, TEXTS.ar.plain2, TEXTS.ar.mixed]) assert.ok(strs.some((c) => c.includes(squash(line))), `"${line}" in: ` + strs.join(' | '));
  assert.ok(/rightToLeft="1"/.test(s.view), 'sheetView rightToLeft: ' + s.view);
  const fontNames = [...strFromU8(z['xl/styles.xml']).matchAll(/<name val="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(fontNames.length && fontNames.every((f) => COVERS.test(f)), 'fonts with Arabic: ' + fontNames.join(', '));
});

test('Excel: Russian and English sheets are not right to left; Russian text and fonts right', { skip }, () => {
  const ru: Item[] = [
    { text: TEXTS.ru.lower, x: 60, y: 100 },
    { text: TEXTS.ru.plain, x: 60, y: 160 },
    { text: TEXTS.ru.upper, x: 60, y: 220 },
    { text: TEXTS.ru.mixed, x: 60, y: 280 },
  ];
  const z = exportAs(makePdf('b10xr', ru), 'xlsx');
  const s = sheet(z);
  const strs = s.cells.filter((c): c is string => typeof c === 'string').map(squash);
  for (const line of [TEXTS.ru.lower, TEXTS.ru.plain, TEXTS.ru.upper]) assert.ok(strs.some((c) => c.includes(squash(line))), `"${line}" in: ` + strs.join(' | '));
  assert.ok(!/rightToLeft/.test(s.view), 'Russian sheet is left to right: ' + s.view);
  const fontNames = [...strFromU8(z['xl/styles.xml']).matchAll(/<name val="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(fontNames.every((f) => COVERS.test(f)), 'fonts with Cyrillic: ' + fontNames.join(', '));

  const en: Item[] = [{ text: 'Supply of materials contract', x: 60, y: 100 }, { text: 'Updated bill of quantities', x: 60, y: 160 }];
  const s2 = sheet(exportAs(makePdf('b10xe', en), 'xlsx'));
  assert.ok(!/rightToLeft/.test(s2.view), 'English sheet is left to right: ' + s2.view);
});

test('Excel: a Russian table keeps its cells, left to right', { skip }, () => {
  const head = ['Номер', 'Описание', 'Кол-во'];
  const rows = [['1', 'Бетон тяжёлый', '250'], ['2', 'Арматура', '12'], ['3', 'Гидроизоляция', '48']];
  const cx = [75, 245, 415];
  const items: Item[] = head.map((t, i) => ({ text: t, x: cx[i], y: 123 }));
  rows.forEach((r, ri) => r.forEach((t, i) => items.push({ text: t, x: cx[i], y: 158 + 35 * ri })));
  const s = sheet(exportAs(makePdf('b10xt', items, GRID), 'xlsx'));
  for (const t of [...head, 'Бетон тяжёлый', 'Арматура', 'Гидроизоляция']) assert.ok(s.cells.includes(t), `cell "${t}" in: ` + s.cells.join(' | '));
  for (const n of [250, 12, 48]) assert.ok(s.cells.includes(n), `number ${n} in: ` + s.cells.join(' | '));
  assert.ok(!/rightToLeft/.test(s.view), 'left to right: ' + s.view);
});

// ---------- Malayalam ----------
test('Malayalam in Word and Excel: the lines and a table as typed, left to right, in a font that has it', () => {
  const lines = [TEXTS.ml.plain, TEXTS.ml.conjuncts, TEXTS.ml.vowels, TEXTS.ml.mixed];
  const ps = paragraphs(exportAs(makePdf('b10m', lines.map((text, i) => ({ text, x: 60, y: 100 + 60 * i }))), 'docx'));
  for (const line of lines) {
    const hit = withText(ps, line);
    assert.ok(hit.length >= 1, `"${line}" in: ` + ps.map((p) => unesc(p.text)).join(' | '));
    for (const p of hit) {
      assert.ok(!p.bidi && p.runs.every((x) => !x.rtl), 'left to right');
      for (const x of p.runs.filter((y) => /[\u0D00-\u0D7F]/.test(y.text))) assert.match(x.font, /Nirmala UI|Malayalam/, `a font with Malayalam for "${x.text}": ${x.fonts}`);
    }
  }
  const head = ['നമ്പർ', 'വിവരണം', 'അളവ്'], rows = [['1', 'കോൺക്രീറ്റ്', '250'], ['2', 'കമ്പി', '12'], ['3', 'പെയിന്റ്', '48']], cx = [75, 245, 415];
  const items: Item[] = head.map((t, i) => ({ text: t, x: cx[i], y: 123 }));
  rows.forEach((x, ri) => x.forEach((t, i) => items.push({ text: t, x: cx[i], y: 158 + 35 * ri })));
  const z = exportAs(makePdf('b10mt', items, GRID), 'xlsx');
  const s = sheet(z);
  for (const t of [...head, ...rows.map((x) => x[1])]) assert.ok(s.cells.includes(t), `cell "${t}" in: ` + s.cells.join(' | '));
  for (const n of [250, 12, 48]) assert.ok(s.cells.includes(n), `number ${n} in: ` + s.cells.join(' | '));
  assert.ok(!/rightToLeft/.test(s.view), 'left to right');
  const fontNames = [...strFromU8(z['xl/styles.xml']).matchAll(/<name val="([^"]*)"/g)].map((m) => m[1]);
  // (the number cells keep the font of their digits)
  assert.ok(fontNames.includes('Nirmala UI') && fontNames.every((f) => /Nirmala UI|Arial/.test(f)), 'fonts with Malayalam: ' + fontNames.join(', '));
});
