// 0.14.2 fix (D14): when MuPDF threw during Undo or Redo, the step was already
// taken off its list: it could never be undone (or redone) again, and the page list was left as it was.
import '../src/engine/mupdf-pre.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import * as mu from '../src/engine/mu';

function threePages(): Uint8Array {
  const d = new mupdf.PDFDocument();
  for (const [w, h] of [[595, 842], [842, 595], [420, 595]]) d.insertPage(-1, d.addPage([0, 0, w, h], 0, d.newDictionary(), ''));
  return d.saveToBuffer('').asUint8Array().slice();
}

/** MuPDF's undo / redo throws the first time it is called inside `body` */
function throwOnce(key: 'undo' | 'redo', body: () => void) {
  const P = mupdf.PDFDocument.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const own = Object.getOwnPropertyDescriptor(P, key);
  const orig = P[key];
  let thrown = false;
  P[key] = function (this: unknown, ...a: unknown[]) { if (!thrown) { thrown = true; throw new Error('a broken journal step'); } return orig.apply(this, a); };
  try { body(); } finally { if (own) Object.defineProperty(P, key, own); else delete P[key]; }
}

test('D14: Undo that throws keeps the step; the page list is the file\'s; the next Undo works', () => {
  mu.open('ut1', threePages());
  try {
    mu.arrangePages('ut1', [0, 2], 'Delete pages');
    throwOnce('undo', () => assert.throws(() => mu.undo('ut1'), /a broken journal step/));
    assert.deepEqual(mu.history('ut1').undo, ['Delete pages'], 'the step is still there to undo');
    assert.deepEqual(mu.pageInfos('ut1'), mu.freshPageInfos('ut1'));
    const r = mu.undo('ut1');
    assert.equal(r.ok, true);
    assert.equal(mu.pageInfos('ut1').length, 3);
    assert.deepEqual(mu.pageInfos('ut1'), mu.freshPageInfos('ut1'));
  } finally { mu.close('ut1'); }
});

test('D14: Redo that throws keeps the step; the next Redo works', () => {
  mu.open('ut2', threePages());
  try {
    mu.arrangePages('ut2', [0, 2], 'Delete pages');
    mu.undo('ut2');
    throwOnce('redo', () => assert.throws(() => mu.redo('ut2'), /a broken journal step/));
    assert.deepEqual(mu.history('ut2').redo, ['Delete pages'], 'the step is still there to redo');
    assert.deepEqual(mu.pageInfos('ut2'), mu.freshPageInfos('ut2'));
    const r = mu.redo('ut2');
    assert.equal(r.ok, true);
    assert.equal(mu.pageInfos('ut2').length, 2);
    assert.deepEqual(mu.pageInfos('ut2'), mu.freshPageInfos('ut2'));
  } finally { mu.close('ut2'); }
});

// 0.14.2 fix (D24): a step made of several journal parts that threw after some parts were already
// undone (or redone) went back whole, so the next try moved too many journal steps.

/** MuPDF's undo / redo throws on its `nth` call inside `body` */
function throwOn(key: 'undo' | 'redo', nth: number, body: () => void) {
  const P = mupdf.PDFDocument.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  const own = Object.getOwnPropertyDescriptor(P, key);
  const orig = P[key];
  let calls = 0;
  P[key] = function (this: unknown, ...a: unknown[]) { if (++calls === nth) throw new Error('a broken journal step'); return orig.apply(this, a); };
  try { body(); } finally { if (own) Object.defineProperty(P, key, own); else delete P[key]; }
}

const sq = (k: number) => ({ page: 0, spec: { type: 'Square', rect: [20 + (k % 20) * 25, 20 + Math.floor(k / 20) * 25, 40 + (k % 20) * 25, 40 + Math.floor(k / 20) * 25], color: [1, 0, 0], bw: 1 } as mu.AnnotSpec });

test('D24: a multi-part Undo that throws part way: the next Undo stops at the step before', () => {
  mu.open('ut3', threePages());
  try {
    mu.createAnnots('ut3', [sq(0)], 'Add one');
    // (150 markups: made in parts of 60 - three journal steps, one undo step)
    mu.createAnnots('ut3', Array.from({ length: 150 }, (_, k) => sq(k + 1)), 'Add many');
    assert.equal(mu.annots('ut3', 0).length, 151);
    throwOn('undo', 2, () => assert.throws(() => mu.undo('ut3'), /a broken journal step/));
    assert.equal(mu.annots('ut3', 0).length, 121, 'the last part (30 markups) was undone before the throw');
    assert.equal(mu.undo('ut3').ok, true);
    assert.equal(mu.annots('ut3', 0).length, 1, 'the retry undid the rest of the step, not the step before');
    assert.deepEqual(mu.history('ut3').undo, ['Add one']);
    assert.equal(mu.undo('ut3').ok, true);
    assert.equal(mu.annots('ut3', 0).length, 0);
    for (let i = 0; i < 3; i++) assert.equal(mu.redo('ut3').ok, true);
    assert.equal(mu.annots('ut3', 0).length, 151, 'everything redone');
    assert.equal(mu.redo('ut3').ok, false);
  } finally { mu.close('ut3'); }
});

test('D24: a multi-part Redo that throws part way: the next Redo redoes only the rest', () => {
  mu.open('ut4', threePages());
  try {
    mu.createAnnots('ut4', [sq(0)], 'Add one');
    mu.createAnnots('ut4', Array.from({ length: 150 }, (_, k) => sq(k + 1)), 'Add many');
    mu.createAnnots('ut4', [sq(151)], 'Add last');
    mu.undo('ut4'); mu.undo('ut4');
    assert.equal(mu.annots('ut4', 0).length, 1);
    throwOn('redo', 2, () => assert.throws(() => mu.redo('ut4'), /a broken journal step/));
    assert.equal(mu.annots('ut4', 0).length, 61, 'the first part (60 markups) was redone before the throw');
    assert.equal(mu.redo('ut4').ok, true);
    assert.equal(mu.annots('ut4', 0).length, 151, 'the retry redid the rest of the step, not the step after');
    assert.deepEqual(mu.history('ut4').redo, ['Add last']);
    assert.equal(mu.redo('ut4').ok, true);
    assert.equal(mu.annots('ut4', 0).length, 152);
    for (let i = 0; i < 3; i++) assert.equal(mu.undo('ut4').ok, true);
    assert.equal(mu.annots('ut4', 0).length, 1, 'back to the first markup');
  } finally { mu.close('ut4'); }
});
