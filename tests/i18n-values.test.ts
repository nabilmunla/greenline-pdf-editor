// Every value is one left-to-right piece in a right-to-left window (PLAN-I18N D5, H7): a date, a count, a
// number with its unit, a scale, a file name with its ending are made so in the helpers - not by hand where
// they are shown. The marks (U+2066 ... U+2069) are for showing: plain() takes them out, a value that goes
// into a file ('file') never has them, and left to right nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLang, t, tn, plain, ltr, iso, fmtNum, fmtDate, fmtTime, fmtDateTime, sitsAt } from '../src/i18n/index.ts';

const LRI = '⁦', PDI = '⁩', FSI = '⁨';
const d = new Date(2026, 11, 9, 14, 5, 9);
const ar = (o: Record<string, string> = {}) => setLang('ar', o);

test('right to left: a date, a count and a time are one piece, without the locale\'s own direction marks', () => {
  for (const l of ['ar', 'xr'] as const) {
    setLang(l);
    for (const s of [fmtNum(1234.5), fmtDate(d), fmtTime(d), fmtDateTime(d)]) {
      assert.ok(s.startsWith(LRI) && s.endsWith(PDI), `${l}: ${JSON.stringify(s)}`);
      assert.ok(!/[‎‏؜]/.test(s), `${l}: ${JSON.stringify(s)}`);
    }
  }
  setLang('en');
});

test('what goes into a file has no marks, in any language', () => {
  for (const l of ['en', 'ar', 'ml', 'ru', 'xr'] as const) {
    setLang(l);
    for (const s of [fmtNum(1234.5, undefined, 'file'), fmtDate(d, undefined, 'file'), fmtTime(d, undefined, 'file'), fmtDateTime(d, undefined, 'file')]) assert.ok(!/[⁦-⁩]/.test(s), `${l}: ${s}`);
  }
  setLang('en');
});

test('left to right: nothing changes (English, Russian, Malayalam)', () => {
  for (const l of ['en', 'ru', 'ml'] as const) {
    setLang(l);
    assert.equal(ltr('23 KB'), '23 KB');
    assert.equal(iso('Sam'), 'Sam');
    assert.ok(!/[⁦-⁩]/.test(fmtDateTime(d) + fmtNum(1234.5)), l);
  }
  setLang('en');
});

test('right to left: ltr and iso wrap once, plain() takes them out', () => {
  ar();
  assert.equal(ltr('1/4" = 1\'-0"'), LRI + '1/4" = 1\'-0"' + PDI);
  assert.equal(ltr('9‏/12‏/2026'), LRI + '9/12/2026' + PDI);
  assert.equal(iso('Sam Ortiz'), FSI + 'Sam Ortiz' + PDI);
  assert.equal(ltr(undefined), LRI + PDI);
  assert.equal(plain(ltr('23 KB') + ' · ' + iso('Sam')), '23 KB · Sam');
  setLang('en');
});

test('right to left: a file name and its ending, and a value and its unit, stand together', () => {
  ar({ '{name}.pdf – {n} page': '{name}.pdf – {n} صفحة', 'Read as {len} {unit}.': 'تُقرأ {len} {unit}.' });
  assert.equal(t('{name}.pdf – {n} page', { name: 'Sample sheet - p1', n: 1 }), FSI + 'Sample sheet - p1.pdf' + PDI + ' – ' + FSI + '1' + PDI + ' صفحة');
  assert.equal(t('Read as {len} {unit}.', { len: '9.172', unit: 'm' }), 'تُقرأ ' + LRI + '9.172 m' + PDI + '.');
  setLang('en');
  assert.equal(t('{name}.pdf – {n} page', { name: 'Sample sheet - p1', n: 1 }), 'Sample sheet - p1.pdf – 1 page');
  assert.equal(t('Read as {len} {unit}.', { len: '9.172', unit: 'm' }), 'Read as 9.172 m.');
  assert.equal(t('{name}.pdf', {}), '.pdf');
});

test('right to left: a number with its unit and a scale in a translated text are one piece, put in once', () => {
  ar({ '{n} KB': '{n} KB', 'Use 1:{n}': 'استخدم 1:{n}', 'Other 1:N': 'أخرى 1:N', 'Tooltip': 'الزوايا 0 أو 45 أو 90° دون Shift', 'Done': 'تم في 2 ثانية و 5 mm', 'Angles': 'Shift = 0/45/90°.' });
  assert.equal(t('{n} KB', { n: 23 }), LRI + FSI + '23' + PDI + ' KB' + PDI);
  assert.equal(t('Use 1:{n}', { n: 50 }), 'استخدم ' + LRI + '1:' + FSI + '50' + PDI + PDI);
  assert.equal(t('Other 1:N'), 'أخرى ' + LRI + '1:N' + PDI);
  assert.ok(t('Tooltip').includes(LRI + '90°' + PDI));
  assert.ok(t('Done').includes(LRI + '5 mm' + PDI));
  assert.ok(t('Angles').includes(LRI + '0/45/90°' + PDI));
  assert.equal(plain(t('Use 1:{n}', { n: 50 })).replace(/⁨|⁩/g, ''), 'استخدم 1:50');
  setLang('en');
  assert.equal(t('{n} KB', { n: 23 }), '23 KB');
  assert.equal(tn(2, '{n} KB', '{n} KB'), '2 KB');
});

test('left alignment of Arabic sits on the right: the button pressed is where the text is', () => {
  assert.equal(sitsAt(0, 'Check the levels'), 0);
  assert.equal(sitsAt(0, 'تحقق من المناسيب'), 2);
  assert.equal(sitsAt(0, '12 تحقق'), 2);
  assert.equal(sitsAt(0, ''), 0);
  assert.equal(sitsAt(1, 'تحقق'), 1);
  assert.equal(sitsAt(2, 'Check'), 2);
});
