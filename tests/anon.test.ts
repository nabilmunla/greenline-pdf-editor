// Anonymous reports (anon.cjs): what leaves the PC
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { scrub, anonymize } = require('../electron/anon.cjs');
const who = { user: 'jdoe', pc: 'DESKTOP-7Q2X' };

test('paths, file names, user and PC names come out of messages and logs', () => {
  const s = scrub(`Error: ENOENT open 'C:\\Users\\jdoe\\Desktop\\Tower B GA.pdf' at \\\\server\\Tenders\\T1\\x.pdf; /home/jdoe/a.pdf file:///D:/x/y.pdf "Sheet 3 - MEP.dwg" bill.xlsx on DESKTOP-7Q2X`, who);
  for (const bad of ['jdoe', 'Tower B', 'Tenders', 'Desktop', 'DESKTOP-7Q2X', 'bill.xlsx', 'MEP.dwg', 'x/y']) assert.ok(!s.includes(bad), bad + ' left in: ' + s);
  assert.ok(s.includes('<path>') && s.includes('<file>') && s.includes('<pc>'));
  assert.equal(scrub('at render (app://dist/assets/index.js:12:5)', who), 'at render (app://dist/assets/index.js:12:5)', 'code locations stay');
});

test('names and paths with spaces go whole; the app\'s own code locations stay', () => {
  const w = { user: 'jdoe', pc: 'DESKTOP-7Q2X', words: ['Tower B GA.pdf', 'Project Falcon'] };
  assert.equal(scrub('opened Tower B GA.pdf: 3 pages', w), 'opened <file>: 3 pages');
  assert.ok(!/Drawing|Rev 2/.test(scrub('opened Other Drawing Rev 2.pdf: 3 pages', w)), 'an unknown name with spaces');
  const p = scrub(`save failed: EPERM 'C:\\Users\\John Smith\\OneDrive - ACME Ltd\\Bids\\Project Falcon\\BOQ rev 3.pdf' at x`, w);
  for (const bad of ['Smith', 'ACME', 'Bids', 'Falcon', 'BOQ']) assert.ok(!p.includes(bad), bad + ' left in: ' + p);
  assert.equal(scrub('at load (C:\\Users\\John Smith\\AppData\\Local\\Programs\\PDF Editor\\resources\\app\\electron\\main.cjs:12:5)', w), 'at load (<app>/electron\\main.cjs:12:5)');
  for (const t of ['\\\\srv\\Tenders 2026\\x y.pdf', '/home/john smith/a.pdf', 'unquoted C:\\Users\\John Smith\\Desktop\\a b.pdf']) assert.ok(!/smith|Tenders|a b/i.test(scrub(t, w)), t);
});

test('Arabic, Russian and Malayalam file names are taken out like Latin ones (PLAN-I18N B12)', () => {
  const names = ['عقد توريد.pdf', 'جدول الكميات.pdf', 'Ведомость объёмов.pdf', 'Смета работ.pdf', 'പദ്ധതി രേഖ.pdf'];
  for (const n of names) {
    const stem = n.replace(/\.pdf$/, '');
    for (const text of [`opened ${n}: 3 pages`, `ENOENT open "${n}"`, `save failed: EPERM 'C:\\Users\\jdoe\\Bids\\${n}' at x`, `/home/jdoe/${n} bad`, `line one\n${n} failed`]) {
      const s = scrub(text, who);
      assert.ok(!s.includes(stem) && !s.includes(n), n + ' left in: ' + s);
    }
    assert.ok(!scrub(`see ${stem} here`, { ...who, words: [n, stem] }).includes(stem), 'a recent file\'s name, from the list of known ones: ' + n);
    assert.ok(!anonymize({ kind: 'problem', text: `it failed on "${n}" today` }, who).text.includes(stem), 'in the person\'s own words, in quotes: ' + n);
  }
});

test('a report keeps only what is needed; the time to the hour; the person\'s words as typed', () => {
  const rep = { kind: 'problem', app: 'PDF Editor', version: '0.9.2', runtime: '44.10.2', windows: '10.0.22631', arch: 'x64', user: 'jdoe', pc: 'DESKTOP-7Q2X',
    memoryMB: { total: 16000, free: 4000 }, uptimeMin: 12, time: '2026-11-06T12:34:56.000Z', text: 'The ruler is upside down on page 3 (I am jdoe)', openFiles: 2,
    screenshot: 'x.png', log: Array.from({ length: 300 }, (_, i) => `line ${i} C:\\Users\\jdoe\\a.pdf`).join('\n') };
  const a = anonymize(rep, who);
  assert.deepEqual(Object.keys(a).sort(), ['app', 'arch', 'kind', 'log', 'memoryMB', 'openFiles', 'runtime', 'text', 'time', 'uptimeMin', 'version', 'windows'].sort());
  assert.equal(a.time, '2026-11-06T12:00:00.000Z');
  assert.equal(a.text, 'The ruler is upside down on page 3 (I am <user>)');
  assert.equal(a.log.split('\n').length, 120);
  assert.ok(!JSON.stringify(a).includes('jdoe') && !JSON.stringify(a).includes('DESKTOP-7Q'));
  assert.equal(anonymize({ kind: 'weird' }).kind, 'crash', 'only two kinds');
});

test('long file names with brackets in the log go whole; a year is not a name', () => {
  // (as seen in a real report - the names here are made up)
  const w = { user: 'jdoe', pc: 'DESKTOP-7Q2X', words: ['2026', 'QS', 'Falcon Tower'] };
  const log = [
    '2026-11-09T08:20:25.760Z renderer: opened PRJ0441-ABC-SP-P09-CO-XYZ-ARC-WIR-001641[0]_WIR for Completion for 2nd Coat plaster prior to Primer Application for Facade works at Building C1-010 (P08).pdf: 3 pages, 10.2 MB',
    '2026-11-09T09:26:57.475Z renderer: opened PRJ0441-ABC-SP-P08-CO-XYZ-ARC-WIR-002809[0]_WIR for  Primer Application prior to proceed with Balcony Waterproofing at Falcon Tower.pdf: 12 pages, 39.5 MB',
    '2026-11-09T10:32:43.460Z renderer: Site Visit Photos (Week 12) - Level 5.pdf: 9 pages, 9.4 MB',
    '2026-11-09T13:02:12.474Z [render0] Cannot enlarge memory, requested 2147491840 bytes, but the limit is 2147483648 bytes!',
  ].join('\n');
  const s = scrub(log, w);
  for (const bad of ['PRJ0441', 'WIR', 'Completion', 'Balcony', 'Falcon', 'Site Visit', 'Week 12', 'Level 5']) assert.ok(!s.includes(bad), bad + ' left in: ' + s);
  assert.equal((s.match(/<file>/g) || []).length, 3, s);
  assert.ok(s.includes('opened <file>: 3 pages, 10.2 MB') && s.includes(': 9 pages, 9.4 MB'), 'what the line says stays: ' + s);
  assert.ok(s.startsWith('2026-11-09T08:20:25.760Z') && s.includes('2026-11-09T13:02:12.474Z'), 'the times keep their year: ' + s);
  assert.ok(s.includes('Cannot enlarge memory, requested 2147491840 bytes'), s);
});

test('Linux: the app\'s place goes, its code locations stay; files under /run/media and /opt go', () => {
  assert.equal(scrub('at load (/opt/greenline-pdf-editor/resources/app/electron/main.cjs:12:5)', who), 'at load (<app>/electron/main.cjs:12:5)');
  assert.equal(scrub('at load (/tmp/.mount_GreenlAb12Cd/resources/app/electron/main.cjs:3:1)', who), 'at load (<app>/electron/main.cjs:3:1)');
  for (const t of ["ENOENT '/run/media/jdoe/USB Key/Tower B.pdf'", 'saved /opt/jobs/Falcon/x.pdf', "/media/jdoe/Disk/Bids/a.pdf"]) assert.ok(!/jdoe|Tower|Falcon|Bids/.test(scrub(t, who)), t + ' -> ' + scrub(t, who));
});

// A18 (PLAN-I18N 2.6): "Request a language" goes through Report a problem. Its first line is fixed
// English ("Language request: <name>") and survives anonymising, so the receiver's list (first line
// of the text) and a GitHub issue title read it; no log goes with it; the company build's file
// carries request / language as fields.
test('a language request: no log, the request as fields, the first line kept when anonymised', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const Module = require('node:module') as { _load: (name: string, ...rest: unknown[]) => unknown };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anon-lang-'));
  const logF = path.join(dir, 'app.log');
  fs.writeFileSync(logF, 'opened C:\\Users\\jdoe\\Tender\\Bid.pdf\nsecret log line\n');
  const orig = Module._load;
  Module._load = function (this: unknown, name: string, ...rest: unknown[]) { return name === 'electron' ? { app: { getPath: () => dir }, utilityProcess: {} } : orig.call(this, name, ...rest); };
  let R: { problem(text: string, png: unknown, extra: unknown): Promise<unknown> };
  try {
    R = require('../electron/reports.cjs').create({ version: '0.15.0', readSettings: () => ({}), writeSettings() {}, log() {}, logFile: () => logF, source: () => '', appName: 'PDF Editor', send() {}, endpoint: '' });
  } finally { Module._load = orig; }
  await R.problem('Language request: Urdu\nFor the site team in Karachi.\n(interface: en)', null, { openFiles: 1, request: 'language', language: 'Urdu' });
  const out = path.join(dir, 'reports-outbox');
  const files = fs.readdirSync(out).filter((n) => n.endsWith('.json'));
  assert.equal(files.length, 1);
  const rep = JSON.parse(fs.readFileSync(path.join(out, files[0]), 'utf8'));
  assert.ok(!rep.log, 'no log with a language request');
  assert.equal(rep.request, 'language');
  assert.equal(rep.language, 'Urdu');
  const a = anonymize(rep, who);
  assert.equal(String(a.text).split('\n')[0], 'Language request: Urdu');
  assert.ok(!a.log && !('request' in a), 'anonymised: no log, unknown fields dropped');
  fs.rmSync(dir, { recursive: true, force: true });
});
// A27: the public build's language-request form says exactly what anon.cjs keeps of a problem report
test('the public build\'s language-request wording matches what is sent', async () => {
  const { readFileSync } = await import('node:fs');
  const rep = { kind: 'problem', app: 'PDF Editor', version: '0.15.0', runtime: '44', windows: '10.0', arch: 'x64', user: 'jdoe', pc: 'DESKTOP-7Q2X', memoryMB: { total: 8, free: 2 }, uptimeMin: 3, time: new Date().toISOString(), text: 'Language request: Urdu', openFiles: 0, request: 'language', language: 'Urdu' };
  const kept = Object.keys(anonymize(rep, who)).sort();
  assert.deepEqual(kept, ['app', 'arch', 'kind', 'memoryMB', 'openFiles', 'runtime', 'text', 'time', 'uptimeMin', 'version', 'windows']);
  const src = readFileSync('src/ui/Dialogs.tsx', 'utf8');
  const m = /PUBLIC_REQUEST_HINT = \(\) => t\('([^']+)'\)/.exec(src);
  assert.ok(m, 'the public wording is in Dialogs.tsx');
  const h = m![1];
  for (const w of ['your words', 'app and Windows versions', 'memory', 'hour']) assert.ok(h.includes(w), 'says: ' + w);
  for (const w of ['user name', 'PC name', 'log', 'picture']) if (h.includes(w)) assert.match(h, new RegExp('no ' + w), 'does not claim ' + w);
});