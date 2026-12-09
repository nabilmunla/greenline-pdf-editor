// Translations (PLAN-I18N 2.5): the glossary first - one term, one translation, everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const LANGS = ['ar', 'ml', 'ru'] as const;
interface Side { use: string; forms?: string[]; avoid?: string[] }
interface Term { en: string; means: string; forms?: string[]; ar: Side; ml: Side; ru: Side }

test('glossary: about 120 terms, each with a meaning and a word in all three languages', () => {
  assert.ok(existsSync('src/i18n/glossary.json'), 'src/i18n/glossary.json');
  const g = JSON.parse(readFileSync('src/i18n/glossary.json', 'utf8')) as { terms: Term[] };
  assert.ok(g.terms.length >= 110, 'terms: ' + g.terms.length);
  const seen = new Set<string>();
  for (const x of g.terms) {
    assert.ok(x.en && x.means, JSON.stringify(x).slice(0, 80));
    assert.ok(!seen.has(x.en.toLowerCase()), 'twice: ' + x.en);
    seen.add(x.en.toLowerCase());
    for (const l of LANGS) {
      assert.ok(x[l] && x[l].use && x[l].use.trim(), `${x.en}: no ${l}`);
      for (const f of x[l].forms || []) assert.ok(f.trim(), `${x.en}: empty ${l} form`);
      // (a word to avoid that is also the chosen one cannot be right)
      for (const a of x[l].avoid || []) assert.notEqual(a, x[l].use, `${x.en} ${l}: avoids its own word`);
    }
  }
  // the terms the plan names first are all there
  for (const must of ['markup', 'comment', 'flatten', 'redact', 'Bates number', 'scale', 'calibrate', 'measure', 'perimeter', 'area', 'count', 'takeoff', 'stamp', 'signature', 'layer', 'bookmark', 'sheet', 'callout', 'cloud', 'text box', 'typewriter', 'snapshot', 'crop', 'OCR', 'combine', 'split', 'extract', 'properties', 'Tool Chest', 'header', 'footer', 'watermark', 'link', 'form field', 'recovery copy']) {
    assert.ok(seen.has(must.toLowerCase()), 'missing: ' + must);
  }
});

// (docs/ stays out of the public copy: there is nothing to compare there)
test('glossary: the readable copy docs/i18n/GLOSSARY.md is up to date', { skip: !existsSync('docs') }, async () => {
  // @ts-expect-error - a plain .mjs script
  const { glossaryMd } = await import('../scripts/i18n-extract.mjs');
  assert.equal(readFileSync('docs/i18n/GLOSSARY.md', 'utf8'), glossaryMd(), 'run node scripts/i18n-extract.mjs --glossary');
});

// ---- the catalogs (A14): every key translated in each language, and the machine checks
// @ts-expect-error - a plain .mjs script
const W = await import('../scripts/i18n-work.mjs');
const KEYS = W.keys() as { k: string; ctx?: string; one?: string; at: string[] }[];
const END = (s: string) => (/…$/.test(s) ? '…' : /:$/.test(s) ? ':' : /[.。]$/.test(s) ? '.' : /[?؟]$/.test(s) ? '?' : '');
const KEEP = /\b(PDF|PDFs|Excel|Word|OCR|Windows|Claude|ChatGPT|DeepSeek|Ctrl|Shift|Alt|Esc|JPG|PNG|TIFF|DOCX|XLSX)\b/g;
for (const lang of LANGS) {
  test(`${lang}: every key translated, values / tags / plural forms / ending / product names kept`, () => {
    const cat = W.catalog(lang) as Record<string, unknown>;
    const missing: string[] = [];
    const bad: string[] = [];
    for (const e of KEYS) {
      const k = W.keyOf(e);
      const v = cat[k];
      if (v === undefined) { missing.push(k); continue; }
      const p: string[] = W.check(lang, e, v);
      const texts = typeof v === 'string' ? [v] : Object.values(v as Record<string, string>);
      for (const s of texts) {
        if (END(e.k) !== END(s.trim()) && !(END(e.k) === '.' && END(s.trim()) === '')) p.push(`ends "${END(s.trim())}" not "${END(e.k)}"`);
        // (an English plural of a name - PDFs - is written the language's way, the name kept: PDF)
        for (const m of new Set((e.k.match(KEEP) || []).map((x) => (x === 'PDFs' ? 'PDF' : x)))) if (!s.includes(m)) p.push(`"${m}" left out`);
      }
      if (p.length) bad.push(`${k.slice(0, 70)}: ${p.join('; ')}`);
    }
    const extra = Object.keys(cat).filter((k) => !KEYS.some((e) => W.keyOf(e) === k));
    assert.equal(missing.length, 0, `${lang}: ${KEYS.length - missing.length} of ${KEYS.length} translated (${Math.floor((100 * (KEYS.length - missing.length)) / KEYS.length)} %)`);
    assert.deepEqual(bad, []);
    assert.deepEqual(extra, [], 'keys no longer in the code');
  });
}
// ---- words the language audit chose (PLAN-I18N section 13, C8)
test('a word that would mislead: Discard throws away, Out is not Zoom out, the setup names "Open with" as the app does', () => {
  const g = JSON.parse(readFileSync('src/i18n/glossary.json', 'utf8')) as { terms: (Term & Record<string, { use: string; avoid?: string[] }>)[] };
  const term = g.terms.find((x) => x.en === 'discard');
  assert.ok(term, 'discard is in the glossary');
  const setup = JSON.parse(readFileSync('installer/i18n.json', 'utf8')) as Record<string, Record<string, string>>;
  for (const lang of LANGS) {
    const cat = W.catalog(lang) as Record<string, string>;
    for (const w of term[lang].avoid || []) assert.ok(!cat.Discard.includes(w), `${lang}: Discard is "${cat.Discard}"`);
    assert.equal(cat.Discard.toLowerCase(), term[lang].use, lang);
    const open = /"([^"]+)"|«([^»]+)»/.exec(setup[lang]['Listed in "Open with" for PDF files'])!;
    assert.ok(cat['Windows lets only you pick the default app. After this, right-click a PDF → Open with → Choose another app → {app} → tick “Always use this app”.'].includes(open[1] || open[2]), `${lang}: the setup's "Open with" is ${open[0]}, the app has another word`);
  }
  const ar = W.catalog('ar') as Record<string, string>;
  assert.notEqual(ar.Out, 'تصغير', 'the word of Zoom out');
});

// ---- "What's new" in the other languages (A21): release-notes.<lang>.json, the shape of the English
const vkey = (v: string) => v.split('.').map((x) => Number(x) || 0);
const atLeast = (v: string, w: string) => { const a = vkey(v), b = vkey(w); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true; };
test('release notes: each language has every version from 0.15.0 on, group for group and line for line', () => {
  const en = JSON.parse(readFileSync('release-notes.json', 'utf8')) as Record<string, Record<string, string[]> | string[]>;
  const own = (n: Record<string, string[]> | string[]) => (Array.isArray(n) ? { '': n } : Object.fromEntries(Object.entries(n).filter(([k]) => !k.startsWith('Public: '))));
  for (const lang of LANGS) {
    const L = JSON.parse(readFileSync(`release-notes.${lang}.json`, 'utf8')) as Record<string, Record<string, string[]>>;
    // (a version whose English notes still have their "Draft" group is not translated yet: publish.py calls that a test build)
    const draft = (n: Record<string, string[]> | string[]) => !Array.isArray(n) && 'Draft' in n;
    for (const v of Object.keys(en).filter((v) => atLeast(v, '0.15.0') && !draft(en[v]))) assert.ok(L[v], `${lang}: no notes for ${v}`);
    for (const [v, groups] of Object.entries(L)) {
      assert.ok(en[v], `${lang}: notes for ${v}, which has none in English`);
      const e = Object.values(own(en[v])).map((xs) => xs.length);
      const l = Object.values(groups).map((xs) => xs.length);
      assert.deepEqual(l, e, `${lang} ${v}: groups and lines as in English`);
      for (const xs of Object.values(groups)) for (const x of xs) assert.ok(String(x).trim(), `${lang} ${v}: an empty line`);
    }
  }
});
// ---- Arabic is beta in 0.15.0 too (PLAN-I18N section 14, D7): no native reader has read the Arabic yet
test('beta: Arabic, Malayalam and Russian in the language list and in both READMEs', async () => {
  const { LANGS: offered } = await import('../src/i18n/index.ts');
  for (const code of LANGS) assert.ok(offered.find((l) => l.code === code)?.beta, `${code}: marked beta in the language list`);
  assert.ok(!offered.find((l) => l.code === 'en')?.beta, 'English is not beta');
  assert.match(readFileSync('README.txt', 'utf8'), /Arabic \(beta\), Malayalam \(beta\) and Russian \(beta\)/);
  assert.match(readFileSync('brand/greenline/README.md', 'utf8'), /Arabic \(beta, right to left\), Malayalam \(beta\) and Russian \(beta\)/);
});

// ---- the notes fit the update card (D7): the copy people update from (electron/updater.cjs noteGroups,
// 0.14.3 the same) shows 6 groups, 10 lines a group, 200 letters a line, and cuts the rest mid-word
test('release notes: from 0.15.0 on, at most 6 groups, 10 lines a group, 200 letters a line, in every language', () => {
  for (const f of ['release-notes.json', ...LANGS.map((l) => `release-notes.${l}.json`)]) {
    const all = JSON.parse(readFileSync(f, 'utf8')) as Record<string, Record<string, string[]> | string[]>;
    for (const [v, n] of Object.entries(all)) {
      if (!atLeast(v, '0.15.0') || Array.isArray(n)) continue;
      const groups = Object.entries(n).filter(([k]) => !k.startsWith('Public: '));
      assert.ok(groups.length <= 6, `${f} ${v}: ${groups.length} groups`);
      for (const [g, xs] of groups) {
        assert.ok(xs.length <= 10, `${f} ${v} "${g}": ${xs.length} lines`);
        for (const x of xs) assert.ok(x.length <= 200, `${f} ${v} "${g}": a line of ${x.length} letters: ${x.slice(0, 50)}…`);
      }
    }
  }
});
