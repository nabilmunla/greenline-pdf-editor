// The reading sheet of the Engineer's language audit (PLAN-I18N 5, audit rule; section 12):
//   npx tsx scripts/i18n-audit.mjs [lang ...]    -> docs/i18n/AUDIT-<lang>.md
// English | translation | back in English (made blind, by a checker who had not seen the English), for
//   1. the notes of the newest version, with the sentences that wait for the owner
//   2. every text about deleting, overwriting, undo, redaction, privacy, reports, licences (mustRead)
//   3. a 10 % sample: every tenth text of keys.json (No. 10, 20, 30 ...), whoever asks
//   4. the setup window's texts, all of them (installer/i18n.json: not in keys.json)
// A back-translation counts only for the very translation it was made from; without one the sheet
// says MISSING, and the script ends with an error.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keys, catalog, keyOf, shown, backs, backOf } from './i18n-work.mjs';
import { mustRead, flagsOf } from './i18n-sheet.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAMES = { ar: 'Arabic', ml: 'Malayalam', ru: 'Russian' };
const json = (...p) => JSON.parse(readFileSync(join(ROOT, ...p), 'utf8'));
const flat = (n) => Object.entries(n).flatMap(([g, xs]) => [g, ...xs]);

/** the texts to read: { no, en, t, b, at, why, flag } - b is undefined when there is no back-translation of t */
export function auditRows(lang, cat = catalog(lang), back = backs(lang)) {
  const flags = flagsOf(lang);
  const all = keys().map((e, i) => {
    const k = keyOf(e), en = e.one !== undefined ? `one: ${e.one} | other: ${e.k}` : e.k;
    return { no: i + 1, en, t: shown(cat[k]), b: backOf(back, k, cat[k]), at: e.at.join(', ') + (e.ctx ? ` (${e.ctx})` : ''), why: mustRead(e.k + ' ' + (e.one || '')), flag: flags[k] || '' };
  });
  return { total: all.length, must: all.filter((r) => r.why), sample: all.filter((r) => r.no % 10 === 0) };
}
/** the notes of one version, line by line as in English */
export function noteRows(lang, version) {
  const rec = json('src', 'i18n', 'review', `${lang}-notes-back.json`);
  const en = flat(Object.fromEntries(Object.entries(json('release-notes.json')[version]).filter(([g]) => !g.startsWith('Public: ')))), t = flat(json(`release-notes.${lang}.json`)[version]);
  // (a line the owner's answer has put in is found among the waiting ones)
  const at = new Map([...(rec.waiting || []), ...(rec[version] || [])].map((r) => [r.t, r.b]));
  return { notes: en.map((x, i) => ({ en: x, t: t[i], b: at.get(t[i]) })), waiting: rec.waiting || [] };
}

/** the setup window's texts (install, update, remove), all of them */
export function setupRows(lang) {
  const back = json('src', 'i18n', 'review', `${lang}-setup-back.json`);
  return Object.entries(json('installer', 'i18n.json')[lang]).map(([en, t], i) => ({ no: i + 1, en, t, b: backOf(back, en, t), flag: back[en]?.remark || '' }));
}

function sheet(lang) {
  const version = Object.keys(json('release-notes.json'))[0];
  const { total, must, sample } = auditRows(lang);
  const { notes, waiting } = noteRows(lang, version);
  const setup = setupRows(lang);
  let missing = 0;
  const one = (head, r) => {
    if (r.b === undefined) missing++;
    return `**${head}**\n- EN: ${r.en.replace(/\n/g, ' / ')}\n- ${lang.toUpperCase()}: ${String(r.t).replace(/\n/g, ' / ')}\n- back: ${(r.b ?? 'MISSING').replace(/\n/g, ' / ')}${r.flag ? `\n- flag: ${r.flag}` : ''}\n`;
  };
  const kind = (r) => r.why.replace('read word for word: ', '');
  const groups = [...new Set(must.map(kind))];
  const inMust = new Set(must.map((r) => r.no));
  const extra = sample.filter((r) => !inMust.has(r.no));
  const body = [
    `## 1. The notes of ${version}, line by line (${notes.length})\n`,
    ...notes.map((r, i) => one(`Note ${i + 1}`, r)),
    `### Sentences that wait for the owner (not in the notes; ready to go in)\n`,
    ...waiting.map((r) => one(r.when, r)),
    `## 2. Texts to be read word for word (${must.length})\n`,
    ...groups.flatMap((g) => [`### ${g} (${must.filter((r) => kind(r) === g).length})\n`, ...must.filter((r) => kind(r) === g).map((r) => one(`No. ${r.no} - ${r.at}`, r))]),
    `## 3. The 10 % sample (${sample.length} of ${total}; ${sample.length - extra.length} of them are in part 2 already)\n`,
    ...extra.map((r) => one(`No. ${r.no} - ${r.at}`, r)),
    `## 4. The setup window: install, update, remove (${setup.length}, all of them; their own catalog, installer/i18n.json, not in the workbook)\n`,
    ...setup.map((r) => one(`Setup ${r.no}`, r)),
  ];
  const md = `# Language audit, ${NAMES[lang]} - to be read by the Engineer

Made by \`npx tsx scripts/i18n-audit.mjs ${lang}\`; not edited by hand. "back" is the translation put back into
English by a checker who had not seen the English; a remark in [? ...] is the checker's. No. is the number
in \`src/i18n/keys.json\` and in \`REVIEW-${lang}.xlsx\`. A correction goes into the workbook's last column, or is
written down by its No. Left out of part 2: nothing that names deleting, removing, overwriting, undo,
redaction, what is sent, reports, privacy or licences - some rows are there for the word only.

`;
  writeFileSync(join(ROOT, 'docs', 'i18n', `AUDIT-${lang}.md`), md + body.join('\n'));
  console.log(`${lang}: ${notes.length} note lines, ${waiting.length} waiting, ${must.length} to read word for word, sample ${sample.length} of ${total} (${extra.length} not in part 2), ${setup.length} of the setup window; back-translations missing: ${missing}`);
  return missing;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const langs = process.argv.slice(2);
  process.exit((langs.length ? langs : ['ar', 'ml', 'ru']).map(sheet).some(Boolean) ? 1 : 0);
}