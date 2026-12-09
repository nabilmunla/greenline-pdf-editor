// The review workbook (PLAN-I18N A15): English | translation | where | flag | correction; a
// correction typed in it comes back into the catalog - checked like any translation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
// @ts-expect-error - a plain .mjs script
import { sheetRows, readCells, corrections } from '../scripts/i18n-sheet.mjs';
import { writeXlsx, type XCell } from '../src/ui/xlsxwrite';
// @ts-expect-error - a plain .mjs script
import { keys, keyOf } from '../scripts/i18n-work.mjs';

const KS = keys() as { k: string; ctx?: string; one?: string }[];
const rowOf = (k: string) => KS.findIndex((e) => !e.ctx && e.k === k) + 1;

test('one row a key, flagged rows first, the correction column empty', () => {
  for (const lang of ['ar', 'ml', 'ru']) {
    const rows = sheetRows(lang) as XCell[][];
    assert.equal(rows.length, KS.length + 1, lang);
    assert.deepEqual((rows[0] as { v: string }[]).map((c) => c.v).filter((v) => v !== 'Arabic' && v !== 'Malayalam' && v !== 'Russian'), ['No.', 'English', 'Where', 'Flag', 'Correction']);
    const flagged = rows.slice(1).map((r) => !!r[4]);
    assert.ok(flagged.indexOf(false) === -1 || !flagged.slice(flagged.indexOf(false)).includes(true), lang + ': flagged rows come first');
    assert.ok(rows.slice(1).every((r) => r[5] === ''), lang);
  }
});

test('a correction typed in the workbook comes back; a wrong one (a value lost, a plural form missing) is refused', () => {
  const rows = sheetRows('ru') as XCell[][];
  const at = (k: string) => rows.findIndex((r) => r[0] === rowOf(k));
  rows[at('Cancel')][5] = 'Отменить';
  const pl = KS.findIndex((e) => e.one !== undefined && /\{n\}/.test(e.k)) + 1;
  rows[rows.findIndex((r) => r[0] === pl)][5] = 'one: {n} x\nfew: {n} y';
  const named = KS.findIndex((e) => !e.one && /\{name\}/.test(e.k)) + 1;
  rows[rows.findIndex((r) => r[0] === named)][5] = 'без имени';
  const { changes, refused } = corrections('ru', writeXlsx([{ name: 'Review', rows }]));
  assert.deepEqual(changes, { Cancel: 'Отменить' });
  assert.equal(refused.length, 2, refused.join('\n'));
  assert.ok(refused.some((s: string) => s.startsWith(`No. ${pl}:`) && /many/.test(s)));
  assert.ok(refused.some((s: string) => s.startsWith(`No. ${named}:`) && /values/.test(s)));
  void keyOf;
});

test('a workbook written before a text was added or taken out: a correction goes to its own text, not to the number', () => {
  const rows = sheetRows('ru') as XCell[][];
  for (const r of rows.slice(1)) r[0] = Number(r[0]) + 1; // (every number one too high: a text was taken out since)
  rows[rows.findIndex((r) => r[1] === 'Cancel')][5] = 'Отменить';
  rows.push([1, 'A text the app no longer has', 'Текст', 'src/ui/App.tsx', '', 'Другой текст']);
  const { changes, refused } = corrections('ru', writeXlsx([{ name: 'Review', rows }]));
  assert.deepEqual(changes, { Cancel: 'Отменить' });
  assert.equal(refused.length, 1, refused.join('\n'));
  assert.match(refused[0], /not in the app any more/);
});
test('read back as Excel saves it: shared strings', () => {
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>7</v></c><c r="F2" t="s"><v>2</v></c></row></sheetData></worksheet>';
  const sst = '<sst><si><t>No.</t></si><si><t>English</t></si><si><r><t>Испр</t></r><r><t xml:space="preserve">авление &amp; да</t></r></si></sst>';
  const x = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet), 'xl/sharedStrings.xml': strToU8(sst) });
  assert.deepEqual(readCells(x), [['No.', 'English'], ['7', '', '', '', '', 'Исправление & да']]);
});
