// 0.14.2 fix (D28): a Redo that threw after some parts of a removing step were already redone left
// "something was removed for good" unset, so the next save of a signed file could be appended to the
// original bytes, which still hold what was removed. The flag is now set as soon as any part is redone.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

/** a "signed" file (AcroForm /SigFlags 3) of four empty pages */
function signedSet(): Uint8Array {
  const d = new mupdf.PDFDocument();
  for (let i = 0; i < 4; i++) d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, d.newDictionary(), ''));
  const form = d.newDictionary(); form.put('SigFlags', 3); form.put('Fields', d.newArray());
  d.getTrailer().get('Root').put('AcroForm', d.addObject(form));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** MuPDF's redo throws on its `nth` call inside `body` */
function throwOn(nth: number, body: () => void) {
  const P = mupdf.PDFDocument.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const own = Object.getOwnPropertyDescriptor(P, 'redo');
  const orig = P.redo;
  let calls = 0;
  P.redo = function (this: unknown, ...a: unknown[]) { if (++calls === nth) throw new Error('a broken journal step'); return orig.apply(this, a); };
  try { body(); } finally { if (own) Object.defineProperty(P, 'redo', own); else delete P.redo; }
}

test('D28: a two-part step that deletes a page, Undo, a Redo that fails after the delete: the next save is a full rewrite', () => {
  mu.open('rf1', signedSet());
  try {
    const a = mu.createAnnot('rf1', 0, { type: 'Square', rect: [50, 50, 150, 150] } as mu.AnnotSpec) as unknown as { id: number };
    mu.deletePages('rf1', [3]);
    // (a markup change joined to the delete: one undo step of two journal parts)
    mu.updateAnnots('rf1', [{ page: 0, id: a.id, patch: { color: [0, 0, 1] } as Partial<mu.AnnotSpec> }], 'Change markup', undefined, true);
    assert.deepEqual(mu.history('rf1').undo, ['Add square', 'Delete page']);
    mu.undo('rf1');
    assert.equal(mu.pageInfos('rf1').length, 4);
    assert.equal(mu.breaksSignatures('rf1', { incremental: true }), false, 'after Undo nothing is removed');
    throwOn(2, () => assert.throws(() => mu.redo('rf1'), /a broken journal step/));
    assert.equal(mu.freshPageInfos('rf1').length, 3, 'the delete part was redone before the throw');
    assert.equal(mu.breaksSignatures('rf1', { incremental: true }), true, 'a page is gone again: the save must be a full rewrite');
  } finally { mu.close('rf1'); }
});
