// The Engineer's reading sheet (PLAN-I18N section 12): what is picked for it, and that a back-translation
// counts only for the translation it was made from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error - a plain .mjs script
import { auditRows, noteRows, setupRows } from '../scripts/i18n-audit.mjs';
// @ts-expect-error - a plain .mjs script
import { catalog, backs, backOf } from '../scripts/i18n-work.mjs';

test('a changed translation has no back-translation until it is made again', () => {
  const cat = catalog('ru'), back = backs('ru');
  assert.equal(backOf(back, 'Delete', cat['Delete']), 'Delete');
  assert.equal(backOf(back, 'Delete', 'Сохранить'), undefined);
  const { must } = auditRows('ru', { ...cat, Delete: 'Сохранить' }, back) as { must: { en: string; b?: string }[] };
  assert.equal(must.find((r) => r.en === 'Delete')!.b, undefined);
});

test('read in full: deleting, redaction, privacy, licences; and every tenth text', () => {
  for (const lang of ['ar', 'ml', 'ru']) {
    const { total, must, sample } = auditRows(lang) as { total: number; must: { en: string }[]; sample: unknown[] };
    const has = (re: RegExp) => assert.ok(must.some((r) => re.test(r.en)), `${lang}: ${re}`);
    for (const re of [/^Delete$/, /^Discard$/, /^Redact$/, /^Remove hidden info$/, /^Sent without your name/, /Once a day it sends only a random number/, /licence/i]) has(re);
    assert.equal(sample.length, Math.floor(total / 10), lang);
  }
});

test('the notes: every line of the newest version is paired with its English and its back-translation', () => {
  const v = Object.keys(JSON.parse(readFileSync('release-notes.json', 'utf8')))[0];
  for (const lang of ['ar', 'ml', 'ru']) {
    const { notes, waiting } = noteRows(lang, v) as Record<'notes' | 'waiting', { en: string; t: string; b?: string }[]>;
    for (const r of [...notes, ...waiting]) assert.ok(r.t && r.b, `${lang}: no back-translation of "${r.t}"`);
  }
});
test('the setup window: every text of it, with a back-translation', () => {
  for (const lang of ['ar', 'ml', 'ru']) {
    const rows = setupRows(lang) as { en: string; t: string; b?: string }[];
    assert.ok(rows.some((r) => r.en.startsWith('Also remove my settings')), lang);
    for (const r of rows) assert.ok(r.b, `${lang}: no back-translation of "${r.t}"`);
  }
});
