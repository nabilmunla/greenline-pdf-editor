// Shortcuts under a non-Latin keyboard layout, and the tool search in any script (PLAN-I18N A20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setLang, latinKey } from '../src/i18n/index.ts';

test('a letter key is read by its position when the layout is not Latin; Latin layouts as they were', () => {
  assert.equal(latinKey({ key: 'м', code: 'KeyV' }), 'v', 'Russian layout, the V key: Select');
  assert.equal(latinKey({ key: 'ы', code: 'KeyS' }), 's', 'Ctrl+S on a Russian layout');
  assert.equal(latinKey({ key: 'ر', code: 'KeyV' }), 'v', 'Arabic layout');
  assert.equal(latinKey({ key: 'ഈ', code: 'KeyF' }), 'f');
  assert.equal(latinKey({ key: 'V', code: 'KeyV' }), 'v');
  assert.equal(latinKey({ key: 'a', code: 'KeyQ' }), 'a', 'AZERTY keeps its own letters');
  assert.equal(latinKey({ key: 'é', code: 'Digit2' }), 'é', 'a Latin letter with an accent stays itself');
  assert.equal(latinKey({ key: 'Enter', code: 'Enter' }), 'enter');
  assert.equal(latinKey({ key: '=', code: 'Equal' }), '=');
});

test('the window and the page read their letter shortcuts through latinKey', () => {
  for (const f of ['src/ui/App.tsx', 'src/ui/Viewer.tsx']) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/e\.key\.toLowerCase\(\)/.test(src), f + ' still compares e.key letters');
    assert.match(src, /latinKey\(e\)/, f);
  }
});

test('the tool search finds a translated label, in any script, and still the English', async () => {
  // (the window's modules expect a window: a bare one)
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.addEventListener ??= () => {};
  g.gcc ??= { renderers: 2, log: () => {} };
  const { searchCmds } = await import('../src/ui/ToolSearch.tsx');
  setLang('ru', { Select: 'Выбор', 'Rotate pages': 'Повернуть страницы' });
  const cmds = [
    { kind: 'ribbon', tab: 'home', group: 'Tools', label: 'Select', title: '', icon: 'select', disabled: false },
    { kind: 'ribbon', tab: 'organize', group: 'Pages', label: 'Rotate pages', title: '', icon: 'rotr', disabled: false },
  ] as never[];
  assert.deepEqual(searchCmds(cmds, 'повер').map((c: { label: string }) => c.label), ['Rotate pages']);
  assert.deepEqual(searchCmds(cmds, 'Выбор').map((c: { label: string }) => c.label), ['Select']);
  assert.deepEqual(searchCmds(cmds, 'rotate').map((c: { label: string }) => c.label), ['Rotate pages']);
  setLang('en');
});
