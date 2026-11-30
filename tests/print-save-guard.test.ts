// PLAN 13.2.4 (F16): Print › Save as PDF never compared the chosen name with the open PDF's own
// file (Export and the batch dialogs do), so the original could be replaced by the print version
// while its tab still held the old document and believed it saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dlgutil from '../src/ui/dlgutil';
const { samePath } = dlgutil;

test('the same file however it is written: case, slashes, "." and ".." steps', () => {
  assert.ok(samePath('C:\\Jobs\\A\\plan.pdf', 'c:/jobs/a/PLAN.PDF', 'win32'));
  assert.ok(samePath('C:\\Jobs\\A\\..\\A\\.\\plan.pdf', 'C:\\Jobs\\A\\plan.pdf', 'win32'));
  assert.ok(samePath('\\\\srv\\share\\x\\..\\plan.pdf', '//srv/share/plan.pdf', 'win32'));
  assert.ok(!samePath('C:\\Jobs\\A\\plan.pdf', 'C:\\Jobs\\A\\plan (print).pdf', 'win32'));
  assert.ok(!samePath('C:\\Jobs\\A\\plan.pdf', 'C:\\Jobs\\B\\plan.pdf', 'win32'));
});

// 0.14.2 fix (D25): samePath lowercased on every system - on Linux PLAN.pdf and plan.pdf are two files.
test('D25: case matters except on Windows; the window takes the system from the app\'s info', () => {
  assert.equal(samePath('/a/PLAN.pdf', '/a/plan.pdf', 'linux'), false, 'Linux: two files');
  assert.equal(samePath('/a/./b/../PLAN.pdf', '/a/PLAN.pdf', 'linux'), true, 'Linux: still the same file through . and ..');
  assert.equal(samePath('/a/PLAN.pdf', '/a/plan.pdf', 'win32'), true, 'Windows: one file');
  const set = (dlgutil as { setPathPlatform?: (p: string) => void }).setPathPlatform;
  assert.equal(typeof set, 'function', 'the platform can be set from the app\'s info');
  try {
    set!('linux');
    assert.equal(samePath('/a/PLAN.pdf', '/a/plan.pdf'), false);
    assert.equal(dlgutil.copyTargetRefused('/a/PLAN.pdf', '/a/plan.pdf', []), null, 'Linux: another file, not the PDF itself');
    set!('win32');
    assert.equal(samePath('/a/PLAN.pdf', '/a/plan.pdf'), true);
  } finally { set?.(process.platform); }
  const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /setPathPlatform\(i\.platform\)/, 'App passes on the platform from gcc.info()');
});

test('Print › Save as PDF refuses the open PDF itself before anything is written', () => {
  const src = readFileSync(new URL('../src/ui/PrintDlg.tsx', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('const savePdf = async'), src.indexOf('gcc.commit(m.path, to)'));
  // (0.14.2 fix: the rule is dlgutil's copyTargetRefused, shared with Protect and Remove hidden information)
  assert.ok(/copyTargetRefused\(to, doc\.path, /.test(fn), 'the chosen name is compared with the open file');
  assert.ok(fn.indexOf('copyTargetRefused(to, doc.path') < fn.indexOf('make(true)'), 'before the PDF is made');
});

test('(review) and refuses a file open in another tab too', () => {
  const src = readFileSync(new URL('../src/ui/PrintDlg.tsx', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('const savePdf = async'), src.indexOf('gcc.commit(m.path, to)'));
  assert.ok(/copyTargetRefused\(to, doc\.path, p\.openPaths\)/.test(fn), 'every open tab is compared');
  assert.ok(fn.indexOf('p.openPaths') < fn.indexOf('make(true)'), 'before the PDF is made');
  const dlg = readFileSync(new URL('../src/ui/Dialogs.tsx', import.meta.url), 'utf8');
  assert.match(dlg, /<PrintDlg [^>]*openPaths=\{/, 'Dialogs passes the open tabs');
});

test('Print › cancelling Save as PDF says the PDF was stopped, not the print', () => {
  const src = readFileSync(new URL('../src/ui/PrintDlg.tsx', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('const savePdf = async'), src.indexOf('gcc.commit(m.path, to)'));
  assert.doesNotMatch(fn, /The print was stopped/);
  assert.match(fn, /Saving the PDF was stopped\./);
});
