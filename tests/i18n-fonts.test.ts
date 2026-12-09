// Interface fonts for Arabic and Malayalam (PLAN-I18N 2.4): Noto Sans, bundled (SIL OFL 1.1), loaded
// by @font-face for their scripts only (Latin stays Inter), named in the notices with their licence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const css = readFileSync('src/ui/base.css', 'utf8');
const FAMILIES = [
  { family: 'Noto Sans Arabic', ui: 'Noto Sans Arabic UI', range: 'U\\+0600', files: ['NotoSansArabic-Regular.ttf', 'NotoSansArabic-Bold.ttf'] },
  { family: 'Noto Sans Malayalam', ui: 'Noto Sans Malayalam UI', range: 'U\\+0D00', files: ['NotoSansMalayalam-Regular.ttf', 'NotoSansMalayalam-Bold.ttf'] },
];

for (const f of FAMILIES) {
  test(`${f.family}: Regular and Bold bundled, OFL, loaded for its script only`, () => {
    for (const file of f.files) {
      const b = readFileSync('assets/fonts/' + file);
      // (the name table is UTF-16 big-endian: read with the bytes of each pair swapped)
      const names = Buffer.from(b.subarray(0, b.length & ~1)).swap16().toString('utf16le') + b.toString('latin1');
      assert.ok(names.includes(f.family), `${file} is ${f.family}`);
      assert.ok(names.includes('SIL Open Font License'), `${file} says its licence`);
    }
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]).filter((b) => b.includes(`'${f.ui}'`));
    assert.equal(faces.length, 2, 'a Regular and a Bold face');
    for (const b of faces) {
      assert.match(b, new RegExp('unicode-range:[^;]*' + f.range), 'only its own script');
      assert.ok(f.files.some((x) => b.includes('assets/fonts/' + x)), 'from the bundled file');
    }
    assert.match(css, new RegExp(`--font-ui:\\s*'Inter Variable',[^;]*'${f.ui}'`), 'after Inter in the interface font list');
  });

  test(`${f.family}: in the notices with the OFL text`, () => {
    const py = readFileSync('scripts/notices.py', 'utf8');
    assert.match(py, new RegExp(`\\('${f.family} \\(font\\)'[^\\n]*SIL Open Font License 1\\.1`));
    const lic = readFileSync('assets/fonts/OFL-Noto.txt', 'utf8');
    assert.ok(lic.includes('SIL OPEN FONT LICENSE Version 1.1') && lic.includes('The Noto Project Authors'));
    const notices = readFileSync('public/THIRD-PARTY-NOTICES.txt', 'utf8');
    assert.ok(notices.includes(f.family + ' (font)'), 'the notices file is regenerated');
  });
}
