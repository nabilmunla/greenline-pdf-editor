// A typed page list says what it could not use (PLAN-I18N D6, question 10): a part that is not
// understood, or pages the file does not have, are named under the box, and the window's button waits
// until the list is corrected. What was understood gives the pages it gave before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRanges, rangeTrouble, rangeNote } from '../src/ui/dlgutil.ts';

const pages = (s: string, n: number) => parseRanges(s, n).map((i) => i + 1).join(' ');

test('a part that is not understood is named', () => {
  assert.equal(pages('1-3, x5', 9), '1 2 3', 'the pages as before');
  assert.deepEqual(rangeTrouble('1-3, x5', 9), { unread: ['x5'], outside: [] });
  assert.equal(rangeNote('1-3, x5', 9), 'Not understood: x5');
  assert.equal(rangeNote('2-5, 9o', 20), 'Not understood: 9o');
});

test('pages the file does not have are named', () => {
  assert.equal(pages('1-3, 50', 9), '1 2 3', 'the pages as before');
  assert.deepEqual(rangeTrouble('1-3, 50', 9), { unread: [], outside: ['50'] });
  assert.equal(rangeNote('1-3, 50', 9), 'Not in this file: 50');
  assert.equal(rangeNote('10-20', 9), 'Not in this file: 10-20', 'a range wholly past the end');
  assert.equal(rangeNote('0', 9), 'Not in this file: 0');
  assert.equal(rangeNote('x5, 50', 9), 'Not understood: x5 · Not in this file: 50', 'both');
});

test('what was understood whole says nothing, and gives the pages it gave before', () => {
  for (const [s, n, want] of [['8-', 9, '8 9'], ['5-20', 9, '5 6 7 8 9'], ['1-3, 5', 9, '1 2 3 5'], ['3,2,1', 9, '3 2 1'], ['1–5', 9, '1 2 3 4 5'], ['١-٣، ٥', 9, '1 2 3 5'], ['', 9, ''], ['-', 3, '1 2 3']] as const) {
    assert.equal(pages(s, n), want, s);
    assert.equal(rangeNote(s, n), '', s + ': nothing to say');
  }
});
