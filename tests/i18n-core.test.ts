// Interface languages (PLAN-I18N 2.1): t / tc / tn, fallback to English, plural forms, pseudo-languages
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang, lang, dir, t, tc, tn, nt, td, raw, onMissing, LANGS } from '../src/i18n/index.ts';

test('English: the key is the text, values filled in, a missing value left out (never "undefined")', () => {
  setLang('en');
  assert.equal(t('Open…'), 'Open…');
  assert.equal(t('File {k} of {n}: {name}', { k: 2, n: 3, name: 'a.pdf' }), 'File 2 of 3: a.pdf');
  assert.equal(t('Hello {name}!'), 'Hello !');
  assert.equal(t('Hello {name}!', { name: undefined }), 'Hello !');
  assert.equal(dir(), 'ltr');
  assert.equal(tn(1, '{n} page', '{n} pages'), '1 page');
  assert.equal(tn(0, '{n} page', '{n} pages'), '0 pages');
  assert.equal(tn(5, '{n} page in {name}', '{n} pages in {name}', { name: 'x' }), '5 pages in x');
});

test('a missing or empty translation gives the English, never a blank; logged once per key', () => {
  const seen: string[] = [];
  const off = onMissing((k) => seen.push(k));
  setLang('ru', { 'Save': 'Сохранить', 'Close': '' });
  assert.equal(t('Save'), 'Сохранить');
  assert.equal(t('Close'), 'Close');
  assert.equal(t('Print…'), 'Print…');
  assert.equal(t('Print…'), 'Print…');
  assert.equal(tn(3, '{n} file', '{n} files'), '3 files');
  assert.deepEqual(seen.sort(), ['Close', 'Print…', '{n} files'].sort());
  off();
});

test('values keep their place in the translated sentence; right to left wraps them in isolates', () => {
  setLang('ru', { 'File {k} of {n}: {name}': '{name}: файл {k} из {n}' });
  assert.equal(t('File {k} of {n}: {name}', { k: 1, n: 4, name: 'b.pdf' }), 'b.pdf: файл 1 из 4');
  setLang('ar', { 'Open {name}': 'فتح {name}' });
  assert.equal(dir(), 'rtl');
  assert.equal(t('Open {name}', { name: 'plan A.pdf' }), 'فتح ⁨plan A.pdf⁩');
});

test('tc: one English word, two meanings', () => {
  setLang('ru', { 'drawing␟Scale': 'Масштаб', 'page␟Scale': 'Масштабировать', Scale: 'X' });
  assert.equal(tc('drawing', 'Scale'), 'Масштаб');
  assert.equal(tc('page', 'Scale'), 'Масштабировать');
  assert.equal(tc('other', 'Scale'), 'Scale', 'an unknown context gives the English, not the plain entry');
  setLang('en');
  assert.equal(tc('drawing', 'Scale'), 'Scale');
});

test('Arabic plural forms for 0, 1, 2, 3, 11, 100', () => {
  setLang('ar', { '{n} pages': { zero: 'zero {n}', one: 'one {n}', two: 'two {n}', few: 'few {n}', many: 'many {n}', other: 'other {n}' } });
  const got = [0, 1, 2, 3, 11, 100].map((n) => tn(n, '{n} page', '{n} pages'));
  assert.deepEqual(got, ['zero ⁨0⁩', 'one ⁨1⁩', 'two ⁨2⁩', 'few ⁨3⁩', 'many ⁨11⁩', 'other ⁨100⁩']);
  // a form missing -> "other"; no entry at all -> English
  setLang('ar', { '{n} pages': { other: 'o{n}' } });
  assert.equal(tn(2, '{n} page', '{n} pages'), 'o⁨2⁩');
  setLang('ar', {});
  assert.equal(tn(1, '{n} page', '{n} pages'), '⁨1⁩ page');
});

test('Russian plural forms for 1, 2, 5, 21', () => {
  setLang('ru', { '{n} pages': { one: '{n} страница', few: '{n} страницы', many: '{n} страниц', other: '{n} страницы' } });
  assert.deepEqual([1, 2, 5, 21].map((n) => tn(n, '{n} page', '{n} pages')), ['1 страница', '2 страницы', '5 страниц', '21 страница']);
});

test('pseudo-languages: xx bracketed and longer, values and tags untouched; xr the same, right to left', () => {
  setLang('xx');
  assert.equal(lang(), 'xx');
  assert.equal(dir(), 'ltr');
  for (const s of ['Open', 'Save as…', 'Remove the selected markups from every page']) {
    const p = t(s);
    assert.match(p, /^\[.*\]$/s, p);
    assert.ok(p.length >= s.length * 1.3, `${p} is not longer than ${s}`);
    assert.notEqual(p.slice(1, 1 + s.length), s, 'letters are changed (accented)');
  }
  const v = t('File {k} of {n}: {name}', { k: 1, n: 2, name: 'Plan.pdf' });
  assert.ok(v.includes('Plan.pdf') && v.includes('1') && v.includes('2'), v);
  assert.ok(raw('', 'Read as <1>{len}</1> {unit}.').includes('<1>{len}</1>'), 'tags and value names kept in the template');
  assert.match(tn(3, '{n} page', '{n} pages'), /^\[.*3.*\]$/);
  setLang('xr');
  assert.equal(dir(), 'rtl');
  assert.match(t('Open'), /^\[.*\]$/);
  // (xe, tests only: English words in a right-to-left window - the English e2e suites run mirrored)
  setLang('xe');
  assert.equal(dir(), 'rtl');
  assert.equal(t('Open'), 'Open');
  assert.equal(tn(2, '{n} page', '{n} pages'), '⁨2⁩ pages');
});

test('nt marks a text kept in English (an id, a data-cmd) that td shows translated', () => {
  setLang('ru', { Select: 'Выбор', 'Open {name}': 'Открыть {name}' });
  const id = nt('Select');
  assert.equal(id, 'Select', 'the id stays English');
  assert.equal(td(id), 'Выбор');
  assert.equal(td('Open {name}', { name: 'a' }), 'Открыть a');
  setLang('xx');
  assert.match(td(id), /^\[.*\]$/);
  setLang('en');
  assert.equal(td(id), 'Select');
});

test('the language list: the four offered, each in its own letters; pseudo ones not offered', () => {
  assert.deepEqual(LANGS.map((l) => l.code), ['en', 'ar', 'ml', 'ru']);
  assert.deepEqual(LANGS.map((l) => l.name), ['English', 'العربية', 'മലയാളം', 'Русский']);
  setLang('zz' as never);
  assert.equal(lang(), 'en', 'an unknown code runs English');
  setLang('en');
});
