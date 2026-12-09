// Numbers and dates (PLAN-I18N 2.2): shown counts and dates follow the language (digits 0-9 in
// every language - owner's answer 1); measurements and what is written into a file never change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { setLang, fmtNum, fmtDate, fmtTime, fmtDateTime } from '../src/i18n/index.ts';

const d = new Date(2026, 11, 1, 14, 5);
const ARABIC_INDIC = /[٠-٩۰-۹]/;

test('English as today (en-GB)', () => {
  setLang('en');
  assert.equal(fmtNum(12345.6), '12,345.6');
  assert.equal(fmtDate(d), '01/12/2026');
  assert.equal(fmtTime(d), '14:05');
  assert.equal(fmtDateTime(d), d.toLocaleString('en-GB'));
});

test('Russian: space groups, decimal comma, dotted date', () => {
  setLang('ru');
  assert.equal(fmtNum(12345.6).replace(/\s/g, ' '), '12 345,6');
  assert.equal(fmtDate(d), '01.12.2026');
  assert.equal(fmtTime(d), '14:05');
});

test('Arabic and Malayalam: digits 0-9, never Arabic-Indic', () => {
  for (const l of ['ar', 'ml'] as const) {
    setLang(l);
    for (const s of [fmtNum(12345.6), fmtDate(d), fmtTime(d), fmtDateTime(d)]) {
      assert.ok(!ARABIC_INDIC.test(s), `${l}: ${s}`);
      assert.match(s, /[0-9]/, `${l}: ${s}`);
    }
    assert.ok(fmtNum(12345.6).includes('345'), fmtNum(12345.6));
  }
  setLang('en');
});

test('a measurement or a text written into a file is the same in all four', () => {
  const out = (['en', 'ar', 'ml', 'ru'] as const).map((l) => {
    setLang(l);
    return [fmtNum(1234.56, { maximumFractionDigits: 1 }, 'file'), fmtDate(d, undefined, 'file'), fmtTime(d, { hour: '2-digit', minute: '2-digit' }, 'file')].join(' | ');
  });
  assert.deepEqual(new Set(out).size, 1, out.join('\n'));
  assert.equal(out[0], '1,234.6 | 01/12/2026 | 14:05');
  setLang('en');
});

test('no toLocale*(\'en-GB\') left in src/ui outside the helpers', () => {
  const bad: string[] = [];
  for (const f of readdirSync('src/ui')) {
    if (!/\.tsx?$/.test(f)) continue;
    readFileSync('src/ui/' + f, 'utf8').split('\n').forEach((l, i) => { if (/toLocale\w*\([^)]*['"]en-GB['"]/.test(l)) bad.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(bad, []);
});
