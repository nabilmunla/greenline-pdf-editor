// Values put into a sentence keep their own direction (PLAN-I18N A25): in a right-to-left language a
// file name, a path, a page range, a version or a size inside a sentence is wrapped in direction
// isolates (U+2068 ... U+2069) so it reads in its own order; the marks never reach a file name, a
// text written into a PDF, an export, the clipboard or a report; English, Russian and Malayalam
// texts are byte-identical to before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setLang, t, plain } from '../src/i18n/index.ts';

const V = { name: 'Sample (2).pdf', path: 'C:\\Temp\\a.pdf', range: '3–5', v: '0.15.0', size: '25 mm' };
const S = 'Saved {name} to {path} - pages {range}, version {v}, {size}';
const FSI = '\u2068', PDI = '\u2069';

test('right to left: every value is isolated, in its own order', () => {
  for (const l of ['ar', 'xr'] as const) {
    setLang(l, { [S]: 'حُفظ {name} في {path} - الصفحات {range}، الإصدار {v}، {size}' });
    const s = t(S, V);
    for (const x of Object.values(V)) assert.ok(s.includes(FSI + x + PDI), `${l}: ${x} isolated in ${JSON.stringify(s)}`);
  }
});

test('left to right: byte-identical, no marks (English, Russian, Malayalam)', () => {
  setLang('en');
  assert.equal(t(S, V), 'Saved Sample (2).pdf to C:\\Temp\\a.pdf - pages 3–5, version 0.15.0, 25 mm');
  for (const l of ['ru', 'ml'] as const) {
    setLang(l, { [S]: 'x {name} {path} {range} {v} {size}' });
    assert.equal(t(S, V), 'x Sample (2).pdf C:\\Temp\\a.pdf 3–5 0.15.0 25 mm');
  }
  setLang('en');
});

test('plain() takes the marks out again', () => {
  setLang('ar', {});
  const s = t('Open {name}', { name: 'Sample (2).pdf' });
  assert.notEqual(s, 'Open Sample (2).pdf');
  assert.equal(plain(s), 'Open Sample (2).pdf');
  assert.equal(plain('a\u2066b\u2067c\u2068d\u2069e'), 'abcde');
  setLang('en');
});

test('the marks never leave the window: every way out takes them out', () => {
  const has = (f: string, re: RegExp, what: string) => assert.match(readFileSync(f, 'utf8'), re, `${f}: ${what}`);
  has('electron/main.cjs', /ipcMain\.handle\('dialog:save'[\s\S]{0,400}i18n\.plain\(/, 'a file name offered in Save as');
  has('electron/main.cjs', /ipcMain\.handle\('clip:text'[\s\S]{0,200}i18n\.plain\(/, 'the clipboard');
  has('electron/main.cjs', /ipcMain\.handle\('report:problem'[\s\S]{0,200}i18n\.plain\(/, 'a report');
  has('src/engine/host.ts', /port\.on\('message'[\s\S]{0,1500}plainArgs\(/, 'what goes into a PDF (every engine call)');
  has('src/ui/xlsxwrite.ts', /plain\(/, 'the Excel exports');
  has('src/ui/Side.tsx', /plain\(html\)/, 'the comments summary');
});
