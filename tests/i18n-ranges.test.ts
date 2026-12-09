// Page ranges in a right-to-left window (PLAN-I18N C7): "2-10" written after Arabic letters is shown as
// "10-2" - the example is kept left to right, put in once where the catalog is loaded; the boxes where
// pages are typed are left to right too, and what an Arabic keyboard types is understood.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setLang, t, tc, raw, plain, type Catalog } from '../src/i18n/index.ts';
import { parseRanges, pageList } from '../src/ui/dlgutil.ts';

const cat = (l: string) => JSON.parse(readFileSync(`src/i18n/${l}.json`, 'utf8')) as Catalog;
const texts = (c: Catalog) => Object.entries(c).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : Object.values(v).map((x) => [k, x as string])) as [string, string][]);
const LRI = '\u2066', PDI = '\u2069';
const shown = (k: string) => { const i = k.indexOf('␟'); return i < 0 ? raw('', k) : raw(k.slice(0, i), k.slice(i + 1)); };

test('every range or list in an Arabic text is kept left to right, the rest of the text unchanged', () => {
  const ar = cat('ar');
  setLang('ar', ar);
  const has = texts(ar).filter(([, v]) => /\d[-–—]\d|\}[-–—]\{/.test(v));
  assert.ok(new Set(has.map(([k]) => k)).size >= 20, 'the texts with an example: ' + has.length);
  for (const [k, v] of texts(ar)) {
    const s = shown(k);
    if (typeof ar[k] !== 'string') continue; // (a plural's raw() is one form: looked at below)
    assert.equal(plain(s), v, k);
    // (a number with its unit and a scale are kept left to right the same way: PLAN-I18N D5, tests/i18n-values.test.ts)
    if (!/\d[-–—]\d|\}[-–—]\{/.test(v)) { if (!/[\d}](?: ?(?:KB|MB|GB|mm|cm|m|ft|px|pt|dpi|°|%)|:[\dN{]|\/\d)/.test(v)) assert.equal(s, v, 'no marks where there is no range: ' + k); continue; }
    const left = s.replace(/\u2066[^\u2066\u2069]*\u2069/g, '');
    assert.doesNotMatch(left, /\d[-–—]\d|\}[-–—]\{/, 'a range outside the marks: ' + JSON.stringify(s));
  }
  assert.equal(t('e.g. 1-3, 5, 8-10'), `مثلاً ${LRI}1-3, 5, 8-10${PDI}`);
  assert.equal(t('e.g. 1-5, 8, 11-'), `مثلاً ${LRI}1-5, 8, 11-${PDI}`);
  assert.equal(t('e.g. 5 or 5-8'), `مثلاً 5 أو ${LRI}5-8${PDI}`);
  assert.ok(t('Translating pages {a}–{b}…', { a: 3, b: 5 }).includes(`${LRI}\u20683${PDI}–\u20685${PDI}${PDI}`), 'a range of two values');
  assert.equal(plain(t('e.g. 1-3, 5')), 'مثلاً 1-3, 5');
  void tc;
  setLang('en');
});

test('a plural text, a date, a code with digits', () => {
  const c: Catalog = { '{n} x': { one: 'صفحة (مثلاً 5-8)', other: 'صفحات (مثلاً 5-8)' }, a: 'قبل 2026-12-02 بيوم', b: 'ISO 19650-1 وA-101', d: 'من 5 إلى 8, ثم 9', e: '{name} – {n} صفحة' };
  setLang('ar', c);
  assert.equal(raw('', '{n} x'), `صفحات (مثلاً ${LRI}5-8${PDI})`);
  assert.equal(raw('', 'a'), `قبل ${LRI}2026-12-02${PDI} بيوم`);
  assert.equal(plain(raw('', 'b')), c.b);
  assert.equal(raw('', 'd'), c.d);
  assert.equal(raw('', 'e'), c.e);
  assert.equal(c.a, 'قبل 2026-12-02 بيوم', 'the catalog handed in is not changed');
  setLang('en');
});

test('English, Malayalam and Russian: nothing added', () => {
  for (const l of ['ml', 'ru']) {
    const c = cat(l);
    setLang(l, c);
    for (const [k, v] of Object.entries(c)) if (typeof v === 'string') assert.equal(shown(k), v, l + ': ' + k);
  }
  setLang('en');
  assert.equal(t('e.g. 1-3, 5'), 'e.g. 1-3, 5');
});

const one = (s: string, n = 12) => parseRanges(s, n).map((i) => i + 1).join(' ');
test('what an Arabic keyboard types is understood: comma, semicolon, digits, dashes', () => {
  assert.equal(one('1-3، 5', 9), '1 2 3 5');
  assert.equal(one('1-3؛ 5', 9), '1 2 3 5');
  assert.equal(one('1–3', 9), '1 2 3');
  assert.equal(one('1—3', 9), '1 2 3');
  assert.equal(one('1−3', 9), '1 2 3');
  assert.equal(one('٢-١٠'), '2 3 4 5 6 7 8 9 10');
  assert.equal(one('۲ – ۴، ۷'), '2 3 4 7');
  assert.equal(one(`مثلاً`), '');
  assert.equal(one(`${LRI}1-3, 5${PDI}`, 9), '1 2 3 5', 'an example copied with its marks');
  assert.equal(pageList('١–٣، ٥؛ ٨-'), '1-3, 5; 8-');
});

/** parseRanges as it was up to 0.14.3 */
function before(s: string, n: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (i: number) => { if (!seen.has(i)) { seen.add(i); out.push(i); } };
  for (const part of s.replace(/\s*-\s*/g, '-').split(/[,;\s]+/)) {
    const tx = part.trim();
    if (!tx) continue;
    const m = tx.match(/^(\d*)-(\d*)$/);
    if (m) {
      let a = m[1] ? parseInt(m[1], 10) : 1, b = m[2] ? parseInt(m[2], 10) : n;
      if (a > b) [a, b] = [b, a];
      for (let i = Math.max(1, a); i <= Math.min(n, b); i++) add(i - 1);
    } else if (/^\d+$/.test(tx)) { const i = parseInt(tx, 10); if (i >= 1 && i <= n) add(i - 1); }
  }
  return out;
}
test('what an English keyboard types gives what it gave before', () => {
  const CH = '0123456789-,; \tabl.x/'; // (a fixed row of made-up inputs)
  let seed = 7;
  const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
  for (let i = 0; i < 5000; i++) {
    let s = '';
    for (let k = rnd(14); k >= 0; k--) s += CH[rnd(CH.length)];
    assert.deepEqual(parseRanges(s, 20), before(s, 20), JSON.stringify(s));
    assert.equal(pageList(s), s);
  }
});

test('every box where pages are typed is one of the left-to-right ones', () => {
  const css = readFileSync('src/ui/styles.css', 'utf8');
  assert.match(css, /:root\[dir='rtl'\] \.pgrange:not\(:placeholder-shown\) \{ direction: ltr;/);
  let n = 0;
  for (const f of readdirSync('src/ui').filter((x) => x.endsWith('.tsx'))) {
    for (const m of readFileSync('src/ui/' + f, 'utf8').matchAll(/<input className="([^"]*)"(?:(?!<input|\/>)[\s\S])*?(?:value=\{(?:p\.|f\.)?(?:range|ranges|targets|list)\}|\be\.g\. \d+-\d)/g)) { n++; assert.ok(m[1].split(' ').includes('pgrange'), f + ': ' + m[0].slice(0, 120)); }
  }
  assert.equal(n, 10);
});