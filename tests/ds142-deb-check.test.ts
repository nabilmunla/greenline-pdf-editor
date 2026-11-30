// 0.14.2 fix (D21): on Linux a downloaded .deb was handed to the package
// installer without its checksum being checked again at that moment (the AppImage was); the check is
// now one function used by both, and a .deb that does not match is not opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = join(import.meta.dirname, '..');
function loadUpdater(): { fileMatches?: (file: string, sha: string) => boolean } {
  const M = Module as unknown as { _load: (name: string, ...rest: unknown[]) => unknown };
  const orig = M._load;
  M._load = function (this: unknown, name: string, ...rest: unknown[]) { return name === 'electron' ? { app: { getPath: () => tmpdir() }, utilityProcess: {}, powerMonitor: {} } : orig.call(this, name, ...rest); };
  try { return createRequire(join(ROOT, 'electron', 'x.cjs'))('./updater.cjs'); } finally { M._load = orig; }
}

test('D21: the checksum check: a matching file passes, one byte changed fails', () => {
  const { fileMatches } = loadUpdater();
  assert.equal(typeof fileMatches, 'function', 'updater.cjs exports fileMatches');
  const dir = mkdtempSync(join(tmpdir(), 'ds142-deb-'));
  try {
    const f = join(dir, 'pkg.deb');
    // (more than one piece of 1 MiB: the file is read in pieces)
    const bytes = Buffer.alloc((1 << 20) + 12345);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
    writeFileSync(f, bytes);
    const sha = createHash('sha256').update(bytes).digest('hex');
    assert.equal(fileMatches!(f, sha), true);
    bytes[700000] ^= 1;
    writeFileSync(f, bytes);
    assert.equal(fileMatches!(f, sha), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('D21: the .deb is checked before xdg-open, and a mismatch returns false', () => {
  const src = readFileSync(join(ROOT, 'electron', 'updater.cjs'), 'utf8');
  const fn = src.slice(src.indexOf('function applyLinux('));
  const deb = fn.slice(fn.indexOf("if (p.kind === 'deb')"), fn.indexOf('process.env.APPIMAGE'));
  const check = deb.indexOf('fileMatches('), open = deb.indexOf("spawn('xdg-open'");
  assert.ok(check > 0, 'the .deb branch checks the file');
  assert.ok(open > check, 'before the installer is opened');
  assert.match(deb.slice(check, open), /return false/, 'a mismatch returns false');
  // (the AppImage branch uses the same check)
  assert.ok(fn.slice(fn.indexOf('process.env.APPIMAGE')).indexOf('fileMatches(') > 0, 'the AppImage branch uses it too');
});
