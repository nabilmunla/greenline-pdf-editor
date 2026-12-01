// 0.14.3 fix (E5): an operation in several journal parts that throws part way is taken back.
// (a) MuPDF dropped the steps that could be redone when the operation began, and the part taken
// back took their place - the journal's length was the same as before, so Redo was still offered
// and redid half of the failed operation. (b) when taking back itself threw, the part left in the
// file had no step on the Undo list: the next Undo undid it together with the step before.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function onePage(): Uint8Array {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 842, 595], 0, d.newDictionary(), ''));
  return d.saveToBuffer('').asUint8Array().slice();
}
const sq = (k: number) => ({ page: 0, spec: { type: 'Square', rect: [20 + (k % 26) * 30, 20 + Math.floor(k / 26) * 30, 40 + (k % 26) * 30, 40 + Math.floor(k / 26) * 30], color: [1, 0, 0], bw: 1 } as mu.AnnotSpec });

/** a prototype method throws on its `nth` call inside `body` */
function throwOn(P: object, key: string, nth: number, body: () => void) {
  const Q = P as Record<string, (...a: unknown[]) => unknown>;
  const own = Object.getOwnPropertyDescriptor(Q, key);
  const orig = Q[key];
  let calls = 0;
  Q[key] = function (this: unknown, ...a: unknown[]) { if (++calls === nth) throw new Error('a broken step (' + key + ')'); return orig.apply(this, a); };
  try { body(); } finally { if (own) Object.defineProperty(Q, key, own); else delete Q[key]; }
}
/** 130 markups; one deleted and undone (so Redo is offered); then deleting all throws on the 100th */
function failedDelete(id: string, alsoUndoThrows: boolean) {
  mu.open(id, onePage());
  mu.createAnnots(id, Array.from({ length: 130 }, (_, k) => sq(k)), 'Add markups');
  const ids = mu.annots(id, 0).map((a) => ({ page: 0, id: a.id }));
  assert.equal(ids.length, 130);
  mu.deleteAnnots(id, [ids[5]]);
  mu.undo(id);
  assert.deepEqual(mu.history(id).redo, ['Delete markup'], 'Redo offered before');
  const run = () => assert.throws(() => mu.deleteAnnots(id, ids), /a broken step \(deleteAnnotation\)/);
  throwOn(mupdf.PDFPage.prototype, 'deleteAnnotation', 100, () => {
    if (alsoUndoThrows) throwOn(mupdf.PDFDocument.prototype, 'undo', 1, run);
    else run();
  });
}

test('E5 (a): a failed operation in parts, taken back: no Redo is offered', () => {
  try {
    failedDelete('rb1', false);
    assert.equal(mu.annots('rb1', 0).length, 130, 'taken back all the way');
    assert.deepEqual(mu.history('rb1').redo, [], 'no Redo');
    assert.equal(mu.redo('rb1').ok, false);
    assert.equal(mu.annots('rb1', 0).length, 130);
  } finally { mu.close('rb1'); }
});

test('E5 (b): taking back throws part way: the page list is the file\'s and one Undo takes the rest back', () => {
  try {
    failedDelete('rb2', true);
    assert.deepEqual(mu.pageInfos('rb2'), mu.freshPageInfos('rb2'));
    assert.deepEqual(mu.history('rb2').redo, []);
    assert.equal(mu.undo('rb2').ok, true);
    assert.equal(mu.annots('rb2', 0).length, 130, 'back to what it was before the operation');
    assert.deepEqual(mu.history('rb2').undo, ['Add markups']);
  } finally { mu.close('rb2'); }
});
