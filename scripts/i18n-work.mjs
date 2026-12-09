// Translating the catalogs in slices, screen by screen (PLAN-I18N 2.5, A14).
//   node scripts/i18n-work.mjs status <lang>          coverage of src/i18n/<lang>.json against keys.json
//   node scripts/i18n-work.mjs next <lang> [n=120]    the next n keys with no translation, grouped by the
//                                                     file they are shown from, with their neighbours, value
//                                                     names and the plural forms the language needs, plus
//                                                     the glossary terms they contain -> a JSON worksheet
//   node scripts/i18n-work.mjs add <lang> <file.json> merges a file of { key: translation } into the catalog
//                                                     (checked first: value names, tags, plural forms)
// <lang>: ar | ml | ru. A key is the English text; tc() keys are "context␟text"; a tn() key is the
// English plural form, its translation an object of the language's forms.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FORMS = { ar: ['zero', 'one', 'two', 'few', 'many', 'other'], ru: ['one', 'few', 'many', 'other'], ml: ['one', 'other'] };
const SEP = '␟';
export const keyOf = (e) => (e.ctx ? e.ctx + SEP : '') + e.k;
export const keys = (root = ROOT) => JSON.parse(readFileSync(join(root, 'src', 'i18n', 'keys.json'), 'utf8'));
export const catalog = (lang, root = ROOT) => { const f = join(root, 'src', 'i18n', lang + '.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };
/** a translation in one line: a plural with all its forms */
export const shown = (v) => (v && typeof v === 'object' ? Object.entries(v).map(([f, s]) => `${f}: ${s}`).join(' | ') : String(v ?? ''));
/** the back-translations of a language, { key: { t: the translation it was made from, b: back in English } } */
export const backs = (lang, root = ROOT) => { const f = join(root, 'src', 'i18n', 'review', lang + '-back.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };
/** one back-translation - none when the translation has changed since it was made */
export const backOf = (all, key, v) => (all[key] && all[key].t === shown(v) ? all[key].b : undefined);
const names = (s) => [...new Set(String(s).match(/\{\w+\}/g) || [])].sort().join(' ');
const tags = (s) => (String(s).match(/<\/?\d+>/g) || []).sort().join(' ');

/** problems of one translation (empty list: fine) */
export function check(lang, e, v) {
  const out = [];
  const eng = [e.k, ...(e.one !== undefined ? [e.one] : [])];
  const want = names(e.k + ' ' + (e.one || '')).split(' ').filter((n) => n !== '{n}').join(' ');
  if (e.one !== undefined) {
    if (typeof v !== 'object' || !v) return ['a plural needs an object of forms: ' + FORMS[lang].join(', ')];
    for (const f of FORMS[lang]) if (!v[f] || !String(v[f]).trim()) out.push('missing plural form ' + f);
    for (const [f, s] of Object.entries(v)) {
      if (!FORMS[lang].includes(f)) out.push('form ' + f + ' is not one of ' + lang);
      const got = names(s).split(' ').filter((n) => n && n !== '{n}').join(' ');
      if (got !== want) out.push(`form ${f}: values ${got || '(none)'} but English has ${want || '(none)'}`);
    }
    return out;
  }
  if (typeof v !== 'string' || !v.trim()) return ['empty'];
  if (names(v) !== names(eng[0])) out.push(`values ${names(v) || '(none)'} but English has ${names(eng[0]) || '(none)'}`);
  if (tags(v) !== tags(eng[0])) out.push(`tags ${tags(v) || '(none)'} but English has ${tags(eng[0]) || '(none)'}`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, lang, arg] = process.argv.slice(2);
  if (!FORMS[lang]) { console.log('lang: ar | ml | ru'); process.exit(1); }
  const ks = keys();
  const cat = catalog(lang);
  const done = (e) => { const v = cat[keyOf(e)]; return v !== undefined && !check(lang, e, v).length; };
  if (cmd === 'status') {
    const n = ks.filter(done).length;
    console.log(`${lang}: ${n} of ${ks.length} keys (${Math.floor((100 * n) / ks.length)} %)`);
  } else if (cmd === 'next') {
    const n = Number(arg) || 120;
    const g = JSON.parse(readFileSync(join(ROOT, 'src', 'i18n', 'glossary.json'), 'utf8')).terms;
    // by the first file a key is shown from, in the order of keys.json within it
    const todo = ks.filter((e) => !done(e)).sort((a, b) => (a.at[0] < b.at[0] ? -1 : a.at[0] > b.at[0] ? 1 : 0)).slice(0, n);
    const sheet = todo.map((e) => {
      const terms = g.filter((x) => new RegExp('\\b' + x.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(e.k + ' ' + (e.one || ''))).map((x) => `${x.en} = ${x[lang].use}`);
      return { key: keyOf(e), ...(e.ctx ? { context: e.ctx } : {}), ...(e.one !== undefined ? { plural: { one: e.one, other: e.k, forms: FORMS[lang] } } : {}), shownIn: e.at.join(', '), ...(terms.length ? { glossary: terms } : {}) };
    });
    console.log(JSON.stringify(sheet, null, 1));
  } else if (cmd === 'add') {
    const add = JSON.parse(readFileSync(arg, 'utf8'));
    const byKey = new Map(ks.map((e) => [keyOf(e), e]));
    let ok = 0;
    const bad = [];
    for (const [k, v] of Object.entries(add)) {
      const e = byKey.get(k);
      if (!e) { bad.push(`not a key: ${k.slice(0, 80)}`); continue; }
      const p = check(lang, e, v);
      if (p.length) { bad.push(`${k.slice(0, 80)}: ${p.join('; ')}`); continue; }
      cat[k] = v;
      ok++;
    }
    // kept in the order of keys.json, so a diff shows a screen's texts together
    const sorted = {};
    for (const e of ks) if (cat[keyOf(e)] !== undefined) sorted[keyOf(e)] = cat[keyOf(e)];
    writeFileSync(join(ROOT, 'src', 'i18n', lang + '.json'), JSON.stringify(sorted, null, 1) + '\n');
    console.log(`${ok} added${bad.length ? `, ${bad.length} refused:\n` + bad.join('\n') : ''}`);
    const n = ks.filter((e) => { const v = sorted[keyOf(e)]; return v !== undefined && !check(lang, e, v).length; }).length;
    console.log(`${lang}: ${n} of ${ks.length} keys`);
  } else if (cmd === 'back' || cmd === 'compare' || cmd === 'bt' || cmd === 'flag' || cmd === 'seed') {
    // ---- the independent check (A15): translate back to English without the English, then compare
    const dirR = join(ROOT, 'src', 'i18n', 'review');
    mkdirSync(dirR, { recursive: true });
    const backF = join(dirR, lang + '-back.json'), flagF = join(dirR, lang + '-flags.json');
    const back = backs(lang);
    // one translation is swapped for another's before the check sees it (a known wrong one: the
    // check must catch it) - which one is not said to the checker. Only in a language's first check.
    const SEED_FROM = 'Delete', SEED_TO = 'Save';
    const textOf = (e) => (e.k === SEED_FROM && !e.ctx && cat[SEED_TO] && !back[SEED_FROM] ? cat[SEED_TO] : cat[keyOf(e)]);
    if (cmd === 'back') {
      const n = Number(arg) || 150;
      const todo = ks.map((e, i) => ({ no: i + 1, e })).filter(({ e }) => backOf(back, keyOf(e), textOf(e)) === undefined).slice(0, n);
      console.log(JSON.stringify(todo.map(({ no, e }) => ({ no, text: shown(textOf(e)), ...(e.ctx ? { context: e.ctx } : {}) })), null, 1));
      console.error(`${ks.filter((e) => backOf(back, keyOf(e), textOf(e)) !== undefined).length} of ${ks.length} back-translated`);
    } else if (cmd === 'bt') {
      // ({ number: back } as 'back' listed them; kept by key, with the translation each was made from)
      for (const [no, b] of Object.entries(JSON.parse(readFileSync(arg, 'utf8')))) { const e = ks[no - 1]; if (e) back[keyOf(e)] = { t: shown(textOf(e)), b }; }
      const sorted = {};
      for (const e of ks) if (back[keyOf(e)]) sorted[keyOf(e)] = back[keyOf(e)];
      writeFileSync(backF, JSON.stringify(sorted, null, 1) + '\n');
      console.log(`${ks.filter((e) => backOf(sorted, keyOf(e), cat[keyOf(e)]) !== undefined).length} of ${ks.length} back-translated`);
    } else if (cmd === 'compare') {
      const [from, to] = String(arg || '1-200').split('-').map(Number);
      const rows = ks.map((e, i) => ({ no: i + 1, key: keyOf(e), english: e.one !== undefined ? `${e.one} | ${e.k}` : e.k, back: back[keyOf(e)]?.b, translation: shown(textOf(e)) })).filter((r) => r.no >= from && r.no <= to);
      console.log(JSON.stringify(rows, null, 1));
    } else if (cmd === 'flag') {
      const flags = existsSync(flagF) ? JSON.parse(readFileSync(flagF, 'utf8')) : {};
      Object.assign(flags, JSON.parse(readFileSync(arg, 'utf8')));
      writeFileSync(flagF, JSON.stringify(flags, null, 1) + '\n');
      console.log(`${Object.keys(flags).length} flagged`);
    } else if (cmd === 'seed') {
      // (the Contractor's look: was the planted wrong translation caught? then it is taken out of the flags)
      const flags = existsSync(flagF) ? JSON.parse(readFileSync(flagF, 'utf8')) : {};
      const caught = flags[SEED_FROM] !== undefined;
      delete flags[SEED_FROM];
      writeFileSync(flagF, JSON.stringify(flags, null, 1) + '\n');
      console.log(`${lang}: the planted wrong translation (${SEED_FROM} shown as the text for ${SEED_TO}) was ${caught ? 'CAUGHT' : 'NOT caught'}; ${Object.keys(flags).length} flags kept`);
    }
  } else console.log('status | next | add | back | bt | compare | flag | seed');
}
