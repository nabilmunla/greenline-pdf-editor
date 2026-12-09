// Interface texts (PLAN-I18N 2.1): no bare text - a literal people read that does not go through
// t() / tc() / tn() / <T>. A ratchet per file (src/i18n/bare.json) that may only go down, to 0;
// src/i18n/keys.json lists every key (what the translators get).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error - a plain .mjs script
import { extract, bareCounts } from '../scripts/i18n-extract.mjs';

const x = extract();
const counts: Record<string, number> = bareCounts(x);
const ratchet: Record<string, number> = JSON.parse(readFileSync('src/i18n/bare.json', 'utf8'));

test('every t() / tc() / tn() / <T> takes a plain text (so the key is known)', () => {
  assert.deepEqual(x.bad, []);
});

test('no file has more bare texts than the ratchet allows', () => {
  const over = Object.entries(counts).filter(([f, n]) => n > (ratchet[f] || 0)).map(([f, n]) => `${f}: ${n} (ratchet ${ratchet[f] || 0}) - wrap the new text in t(), or run node scripts/i18n-extract.mjs --list ${f}`);
  assert.deepEqual(over, []);
});

test('the ratchet is not stale: a file with fewer bare texts has its count lowered', () => {
  const stale = Object.entries(ratchet).filter(([f, n]) => (counts[f] || 0) < n).map(([f, n]) => `${f}: ${counts[f] || 0} now, ratchet ${n} - run node scripts/i18n-extract.mjs --ratchet`);
  assert.deepEqual(stale, []);
});

test('src/i18n/keys.json is up to date', () => {
  const stored = JSON.parse(readFileSync('src/i18n/keys.json', 'utf8'));
  assert.deepEqual(stored, JSON.parse(JSON.stringify(x.keys)), 'run node scripts/i18n-extract.mjs');
});
