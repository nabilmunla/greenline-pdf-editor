// The review workbook of a language (PLAN-I18N 2.5, A15): English | translation | where | flag |
// correction. The owner (Arabic) or a native reader (Malayalam, Russian) types corrections in the
// last column; reading the workbook back puts them into the catalog, checked like any translation.
//   npx tsx scripts/i18n-sheet.mjs write <lang>    -> docs/i18n/REVIEW-<lang>.xlsx
//   npx tsx scripts/i18n-sheet.mjs read <lang> [file.xlsx]   corrections -> src/i18n/<lang>.json
// Flags come from src/i18n/review/<lang>-flags.json ({ key: why }): the back-translation check
// (meaning moved), the translators' own doubts, glossary terms not matched.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx } from '../src/ui/xlsxwrite.ts';
import { keys, catalog, keyOf, check, FORMS } from './i18n-work.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAMES = { ar: 'Arabic', ml: 'Malayalam', ru: 'Russian' };
const SEP = '␟';
/** a plural shown in one cell: "one: ...", one form a line */
const shown = (v) => (v && typeof v === 'object' ? Object.entries(v).map(([f, s]) => `${f}: ${s}`).join('\n') : String(v ?? ''));
const parsed = (s, plural) => {
  if (!plural) return s.trim();
  const o = {};
  for (const line of s.split(/\r?\n/)) { const m = /^\s*(zero|one|two|few|many|other)\s*:\s*(.*)$/.exec(line); if (m) o[m[1]] = m[2].trim(); }
  return o;
};
export const flagsOf = (lang, root = ROOT) => { const f = join(root, 'src', 'i18n', 'review', lang + '-flags.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };

/** texts read word for word in every language (PLAN-I18N 5, audit rule): deleting, overwriting,
 *  cannot be undone, redaction, privacy and anonymous reports, licences */
const MUST = [[/cannot be undone|can't be undone|permanent|for good|delete|overwrit|save over|replace|\bremov|discard|\blos[et]|clear|taken out|take out|undo\b|backup/i, 'read word for word: deleting / overwriting'], [/redact|black-out|black box/i, 'read word for word: redaction removes content'], [/anonym|privacy|private|\bsen[dt]|report|user name|leaves the pc|leaves this pc|random number/i, 'read word for word: privacy / reports'], [/licen[cs]e/i, 'read word for word: licences']];
export const mustRead = (s) => (MUST.find(([re]) => re.test(s)) || [null, ''])[1];
/** a key's English as the workbook shows it, and where it shows (two texts alike differ there) */
const english = (e) => (e.one !== undefined ? `one: ${e.one}\nother: ${e.k}` : e.k);
const place = (e) => e.at.join(', ') + (e.ctx ? ` (${e.ctx})` : '');
/** the workbook's rows: a header, then one row a key (flagged ones first, then by screen) */
export function sheetRows(lang, root = ROOT) {
  const ks = keys(root);
  const cat = catalog(lang, root);
  const flags = flagsOf(lang, root);
  const rows = ks.map((e, i) => {
    const k = keyOf(e);
    return [i + 1, english(e), shown(cat[k]), place(e), flags[k] || mustRead(e.k + ' ' + (e.one || '')), ''];
  });
  rows.sort((a, b) => (b[4] ? 1 : 0) - (a[4] ? 1 : 0) || (a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0));
  return [[{ v: 'No.', s: 'h' }, { v: 'English', s: 'h' }, { v: NAMES[lang], s: 'h' }, { v: 'Where', s: 'h' }, { v: 'Flag', s: 'h' }, { v: 'Correction', s: 'h' }], ...rows];
}

/** cell texts of the first sheet of an .xlsx (inline strings as written here, or shared strings as Excel saves) */
export function readCells(bytes) {
  const z = unzipSync(bytes);
  const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
  const texts = (x) => [...x.matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => dec(m[1])).join('');
  const shared = z['xl/sharedStrings.xml'] ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const sheet = strFromU8(z['xl/worksheets/sheet1.xml']);
  const out = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const colIx = [...c[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const attrs = c[2], body = c[3] || '';
      let v = '';
      if (/t="s"/.test(attrs)) v = shared[+(/<v>(\d+)<\/v>/.exec(body)?.[1] ?? -1)] ?? '';
      else if (/t="inlineStr"/.test(attrs)) v = texts(body);
      else v = dec(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
      row[colIx] = v;
    }
    out.push(Array.from(row, (v) => v ?? ''));
  }
  return out;
}

/** corrections typed in a workbook -> { changes: { key: value }, refused: [...] } (nothing written) */
export function corrections(lang, bytes, root = ROOT) {
  const ks = keys(root);
  const rows = readCells(bytes);
  const changes = {};
  const refused = [];
  for (const r of rows.slice(1)) {
    const n = Number(r[0]);
    const fix = (r[5] || '').trim();
    if (!fix || !n) continue;
    // (the numbers move when a text is added or taken out: the row's English says which text it is)
    const same = (e) => e && english(e).trim() === String(r[1] || '').replace(/\r\n?/g, '\n').trim();
    const like = ks.filter(same);
    const e = same(ks[n - 1]) && like.length === 1 ? ks[n - 1] : like.find((x) => place(x) === r[3]) || (like.length === 1 ? like[0] : null);
    if (!e) { refused.push(`No. ${n}: ${JSON.stringify(String(r[1] || '').slice(0, 80))} is not in the app any more`); continue; }
    const v = parsed(fix, e.one !== undefined);
    const p = check(lang, e, v);
    if (p.length) refused.push(`No. ${n}: ${p.join('; ')}`); else changes[keyOf(e)] = v;
  }
  return { changes, refused };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, lang, file] = process.argv.slice(2);
  if (!FORMS[lang]) { console.log('lang: ar | ml | ru'); process.exit(1); }
  const out = file || join(ROOT, 'docs', 'i18n', `REVIEW-${lang}.xlsx`);
  if (cmd === 'write') {
    mkdirSync(dirname(out), { recursive: true });
    const rows = sheetRows(lang);
    writeFileSync(out, writeXlsx([{ name: 'Review ' + NAMES[lang], rows, widths: [6, 60, 60, 30, 40, 50], header: 1 }]));
    console.log(`${out}: ${rows.length - 1} rows, ${rows.filter((r) => r[4]).length - 1} flagged`);
  } else if (cmd === 'read') {
    const { changes, refused } = corrections(lang, readFileSync(out));
    const cat = catalog(lang);
    Object.assign(cat, changes);
    const sorted = {};
    for (const e of keys()) if (cat[keyOf(e)] !== undefined) sorted[keyOf(e)] = cat[keyOf(e)];
    writeFileSync(join(ROOT, 'src', 'i18n', lang + '.json'), JSON.stringify(sorted, null, 1) + '\n');
    console.log(`${Object.keys(changes).length} corrections applied${refused.length ? `, ${refused.length} refused:\n` + refused.join('\n') : ''}`);
  } else console.log('write | read');
  void SEP;
}
