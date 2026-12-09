// The layout check (PLAN-I18N 2.7) visits every screen: a new dialog kind, ribbon tab or side panel
// without an entry in tests/i18n-screens.mjs fails here, so it is never left out unchecked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error - a plain .mjs module
import { SCREENS } from './i18n-screens.mjs';

const ids = new Set((SCREENS as { id: string }[]).map((s) => s.id));
const block = (src: string, start: RegExp, end = ';') => { const i = src.search(start); return src.slice(i, src.indexOf(end, i)); };

test('every dialog kind has a registry entry', () => {
  const app = readFileSync('src/ui/App.tsx', 'utf8');
  const kinds = [...block(app, /export type Dialog =/, '};').matchAll(/\{ k: '([\w-]+)'/g)].map((m) => m[1]);
  assert.ok(kinds.length >= 35, 'dialog kinds read from App.tsx: ' + kinds.length);
  assert.deepEqual(kinds.filter((k) => !ids.has('dialog:' + k)), []);
});

test('every ribbon tab and side panel has a registry entry', () => {
  const tabs = [...block(readFileSync('src/ui/Ribbon.tsx', 'utf8'), /export type RibbonTab =/).matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
  assert.equal(tabs.length, 10);
  assert.deepEqual(tabs.filter((k) => !ids.has('ribbon:' + k)), []);
  const sides = [...block(readFileSync('src/ui/Side.tsx', 'utf8'), /export type SideKind =/).matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(sides.filter((k) => !ids.has('side:' + k)), []);
});

test('entries are unique and each says how to reach it', () => {
  assert.equal(ids.size, (SCREENS as unknown[]).length);
  for (const s of SCREENS as { id: string; open?: unknown }[]) assert.equal(typeof s.open, 'function', s.id);
});
