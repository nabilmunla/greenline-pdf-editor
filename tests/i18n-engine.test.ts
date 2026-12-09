// Engine texts follow the interface language (PLAN-I18N A7): the engine process gets PDFED_LANG
// from the main process. A message people read (a refused save) is in that language; the engine's
// and the main process's own log lines stay English.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-engine-'));
process.env.TMPDIR = scratch; process.env.TEMP = scratch; process.env.TMP = scratch;
process.env.PDFED_LANG = 'xx';
process.argv[2] = 'assets';
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const { editHandlers, runToFile } = await import('../src/engine/host');
const { VFile } = await import('../src/engine/files');
const { lang, setLang } = await import('../src/i18n/index');

function makePdf(n: number, word = 'PAGE'): Uint8Array {
  const d = new mupdf.PDFDocument();
  const f = d.addSimpleFont(new mupdf.Font('Helvetica'));
  for (let i = 0; i < n; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, { Font: { F1: f } }, `BT /F1 18 Tf 72 700 Td (${word} ${i}) Tj ET`));
  return d.saveToBuffer('compress').asUint8Array().slice();
}
const h = await editHandlers();
function refusedSave(name: string) {
  const dir = fs.mkdtempSync(path.join(scratch, 'c'));
  const file = path.join(dir, 'Sample Plan.pdf');
  fs.writeFileSync(file, makePdf(2));
  const vf = new VFile({ path: file }) as InstanceType<typeof VFile> & { $src?: { path: string } };
  vf.$src = { path: file };
  h.open(name, vf);
  fs.writeFileSync(file, makePdf(4, 'OTHER'));
  try { runToFile(mu.withSink, path.join(dir, 'out.pdf'), () => h.save(name, {})); return ''; } catch (e) { return (e as Error).message; } finally { h.close(name); }
}

test('PDFED_LANG=xx: the engine runs in the pseudo-language; a refused save says so in it', () => {
  assert.equal(lang(), 'xx');
  const m = refusedSave('a');
  assert.match(m, /^\[.*\]$/s, m);
  assert.ok(m.includes('Sample Plan.pdf'), 'the file name is kept as it is: ' + m);
});

test('in English the message is the 0.14.3 one, word for word', () => {
  setLang('en');
  assert.equal(refusedSave('b'), "Sample Plan.pdf was changed by another program while it was open here, so it can't be saved from this tab (the result would be a damaged file). Close the tab and open the file again.");
  setLang('xx');
});

test('log lines stay English: no log call in the engines or the main process goes through t()', () => {
  const files = [
    ...fs.readdirSync('src/engine').filter((f) => /\.(ts|mjs)$/.test(f)).map((f) => 'src/engine/' + f),
    ...fs.readdirSync('src/engine/convert').filter((f) => /\.ts$/.test(f)).map((f) => 'src/engine/convert/' + f),
    ...fs.readdirSync('electron').filter((f) => f.endsWith('.cjs')).map((f) => 'electron/' + f),
  ];
  const bad: string[] = [];
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (/\b(console\.(error|log|warn|info)|log|logLine)\((?:[^()]|\([^()]*\))*\b(i18n\.)?(t|tn|tc)\(/.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
