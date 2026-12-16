// 0.15.1 fix: select text, right-click, choose "Highlight" switched to the Highlight tool instead of
// highlighting the selected text. The choice now asks the viewer to mark the selection (markSelection):
// the same markup the Highlight tool's drag makes - the selected words, the tool's colour and
// opacity, the words as its comment - the selection let go, the tool left as it is, one Undo step.
//
// There is no window harness that drives the Viewer's React tree (no DOM in the tests), so this is
// the smallest seam: the real engines (PDFium reads the page's characters, MuPDF makes the markup,
// undoes it) driven through the shared helper both the drag and the menu call (src/ui/textmark.ts),
// plus the wiring read from the sources (the menu item, the viewer's method).
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
const pf = await import('../src/engine/pdfium');
const wasm = fs.readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
await pf.startPdfium(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

const read = (f: string) => fs.readFileSync(f, 'utf8');
const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, 'found: ' + from);
  return src.slice(a, src.indexOf(to, a) + to.length);
};

function pageWithText(): Uint8Array {
  const d = new mupdf.PDFDocument();
  const F1 = d.addSimpleFont(new mupdf.Font('Helvetica'));
  const c = 'BT /F1 14 Tf 72 700 Td (Alpha beta gamma delta) Tj ET BT /F1 14 Tf 72 670 Td (second line here) Tj ET';
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.addObject({ Font: { F1 } }), c));
  return d.saveToBuffer('').asUint8Array().slice();
}

test('menu Highlight: the selected words are highlighted in the tool\'s colour, undone in one step', async () => {
  const tm = await import('../src/ui/textmark');
  const { toolStyle } = await import('../src/ui/tools');
  const bytes = pageWithText();
  mu.open('mh1', bytes);
  pf.openDoc('mh1', bytes);
  const c = pf.chars('mh1', 0);
  const a = c.text.indexOf('beta'), b = c.text.indexOf('gamma') + 'gamma'.length - 1;
  assert.ok(a > 0 && b > a, 'the words are on the page: ' + JSON.stringify(c.text));

  // the Highlight tool's own style (here one the user changed: a green at 60 %)
  const style = toolStyle('highlight', { color: [0.2, 0.9, 0.3], opacity: 0.6 });
  const spec = tm.textMarkSpec(c, a, b, 'Highlight', style, tm.TEXT_MARK_KIND.Highlight);
  assert.ok(spec, 'a markup over the selection');

  assert.equal(mu.annots('mh1', 0).length, 0);
  mu.createAnnot('mh1', 0, spec!);
  const list = mu.annots('mh1', 0);
  assert.equal(list.length, 1, 'one markup');
  const h = list[0];
  assert.equal(h.type, 'Highlight');
  assert.equal(h.contents, 'beta gamma', 'the selected words are its comment');
  assert.deepEqual(h.color?.map((x) => Math.round(x * 100) / 100), [0.2, 0.9, 0.3], 'the tool\'s colour');
  assert.ok(Math.abs(h.opacity - 0.6) < 0.01, 'the tool\'s opacity: ' + h.opacity);
  // over exactly the selected words: from the left of "b" to the right of the last "a"
  const x0 = Math.min(...[...Array(b - a + 1).keys()].map((i) => c.box[(a + i) * 4]));
  const x1 = Math.max(...[...Array(b - a + 1).keys()].map((i) => c.box[(a + i) * 4 + 2]));
  const qx = (h.quads || []).flatMap((q) => [q[0], q[2], q[4], q[6]]);
  assert.equal(h.quads?.length, 1, 'one line piece');
  assert.ok(Math.abs(Math.min(...qx) - x0) < 0.6 && Math.abs(Math.max(...qx) - x1) < 0.6, `quad x ${Math.min(...qx)}..${Math.max(...qx)} vs words ${x0}..${x1}`);
  // (a word before it and a word after it are not covered)
  const pre = c.box[(a - 2) * 4 + 2], post = c.box[(b + 2) * 4];
  assert.ok(Math.min(...qx) > pre && Math.max(...qx) < post, 'not the neighbours');

  assert.equal(mu.history('mh1').undo.length, 1, 'one Undo step');
  mu.undo('mh1');
  assert.equal(mu.annots('mh1', 0).length, 0, 'one Undo removes it');
});

test('menu Highlight: nothing to mark where the selection has no letters', async () => {
  const tm = await import('../src/ui/textmark');
  assert.equal(tm.textMarkSpec({ text: '', box: new Float32Array(0) }, 0, 0, 'Highlight', { color: null }, 'highlight'), null);
});

test('menu Highlight: the choice marks the selection - it does not switch tool; the drag path shares the helper', () => {
  const app = read('src/ui/App.tsx');
  const line = app.split('\n').find((l) => l.includes("item(t('Highlight')")) || '';
  assert.match(line, /markSelection\('Highlight'/, 'the menu asks the viewer to mark the selection: ' + line.trim());
  assert.doesNotMatch(line, /setTool/, 'and does not switch the tool');
  const v = read('src/ui/Viewer.tsx');
  assert.match(v, /markSelection: \(type, style\) => markSelection\(type, style\)/, 'the viewer exposes it');
  const fn = between(v, 'async function markSelection(', '\n  }\n');
  assert.match(fn, /setTextSel\(null\)/, 'the selection is let go');
  assert.match(fn, /create\(sel\.page, spec, false\)/, 'one markup, not selected, the tool kept (create(..., false) neither selects it nor switches tool)');
  assert.doesNotMatch(fn, /setTool/, 'no tool switch');
  assert.match(fn, /doc\.annots\(sel\.page\)/, 'the page\'s markups are read again');
  // the drag of a text tool builds its markup with the same helper
  assert.match(v, /textMarkSpec\(c, textSel\.a, textSel\.b, type, st\(\), tool\)/, 'the drag path uses textMarkSpec too');
});
