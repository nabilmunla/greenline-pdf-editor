// English unchanged (PLAN-I18N 2.1): wrapping 2,400 texts in t() must not change a word of the
// English. The texts of 0.14.3 (src/i18n/english-0.14.3.json) are compared, value names taken out
// ({name} and ${expr} both {}), apart from the reviewed rewrites in src/i18n/rewrites.json
// (sentences that were glued from pieces or hand-made plurals, now whole sentences).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error - a plain .mjs script
import { extract, shape, rewrites } from '../scripts/i18n-extract.mjs';

const base = JSON.parse(readFileSync('src/i18n/english-0.14.3.json', 'utf8')) as { ui: string[]; all: string[] };
const rw = rewrites() as { removed: string[]; added: string[] };
const x = extract();
const all = new Set<string>(base.all);
const added = new Set(rw.added.map(shape));
const removed = new Set(rw.removed.map(shape));

test('every key is a wording 0.14.3 had (or a reviewed rewrite)', () => {
  const keys = x.keys as { k: string; one?: string }[];
  const novel = keys.flatMap((e) => [e.k, ...(e.one !== undefined ? [e.one] : [])]).filter((k) => !all.has(shape(k)) && !added.has(shape(k)));
  assert.deepEqual(novel, [], 'a changed wording - put it back, or list it in src/i18n/rewrites.json "added" (reviewed)');
});

test('every text people read at 0.14.3 is still there (or a reviewed rewrite)', () => {
  const now = new Set<string>([...(x.all as Set<string>)]);
  for (const e of x.keys as { k: string; one?: string }[]) { now.add(shape(e.k)); if (e.one !== undefined) now.add(shape(e.one)); }
  const gone = base.ui.filter((s) => !now.has(s) && !removed.has(s));
  assert.deepEqual(gone, [], 'a text lost - put it back, or list it in src/i18n/rewrites.json "removed" (reviewed)');
});

test('the rewrites list holds no entry that is not needed', () => {
  const now = new Set<string>([...(x.all as Set<string>)]);
  const unneededRemoved = [...removed].filter((s) => now.has(s));
  assert.deepEqual(unneededRemoved, [], 'listed as removed but still in the code');
});
