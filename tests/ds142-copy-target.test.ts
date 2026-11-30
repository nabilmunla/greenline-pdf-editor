// 0.14.2 fix (D4): Protect with a password and Remove hidden information save
// a new copy - chosen over the open PDF itself (or a file open in another tab), it replaced that
// file while its tab still held the old document. Refused before anything is written (the F16 rule
// of Print › Save as PDF).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as dlgutil from '../src/ui/dlgutil';

// (Windows paths: compared as Windows does, whatever system the tests run on)
dlgutil.setPathPlatform('win32');
const refused = (dlgutil as unknown as { copyTargetRefused?: (t: string, d: string | null | undefined, o: string[]) => string | null }).copyTargetRefused;

test('D4: copyTargetRefused - the PDF itself, another tab, however written', () => {
  assert.equal(typeof refused, 'function', 'dlgutil has copyTargetRefused');
  const doc = 'C:\\Jobs\\A\\plan.pdf';
  const open = [doc, 'D:\\Other\\specs.pdf'];
  assert.equal(refused!('c:/jobs/a/PLAN.pdf', doc, open), 'That is the PDF itself – choose another name.');
  assert.equal(refused!('C:\\Jobs\\A\\.\\plan.pdf', doc, []), 'That is the PDF itself – choose another name.');
  assert.equal(refused!('d:/other/SPECS.PDF', doc, open), 'That file is open in another tab – choose another name.');
  assert.equal(refused!('C:\\Jobs\\A\\plan (protected).pdf', doc, open), null);
  assert.equal(refused!('C:\\Jobs\\A\\plan (clean).pdf', null, []), null, 'a tab with no file of its own yet');
});

const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, 'found: ' + from);
  return src.slice(a, src.indexOf(to, a) + to.length);
};

test('D4: Protect and Remove hidden information ask before the copy is made', () => {
  const dlg = readFileSync(new URL('../src/ui/Dialogs.tsx', import.meta.url), 'utf8');
  const protect = between(dlg, 'function ProtectDlg(', 'doc.fileForSave(');
  assert.match(protect, /copyTargetRefused\(target, doc\.path, /, 'Protect checks the chosen name');
  const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
  const clean = between(app, 'sanitize: async () => {', 'doc.fileForSave(');
  assert.match(clean, /copyTargetRefused\(target, doc\.path, /, 'Remove hidden information checks the chosen name');
  const print = readFileSync(new URL('../src/ui/PrintDlg.tsx', import.meta.url), 'utf8');
  const save = between(print, 'const savePdf = async', 'make(true)');
  assert.match(save, /copyTargetRefused\(to, doc\.path, p\.openPaths\)/, 'Print › Save as PDF uses the same rule');
});
