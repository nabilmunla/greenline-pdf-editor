// The scan-reading data for Malayalam and Russian (PLAN-I18N B9): the files are the recorded ones, hold what
// Tesseract's LSTM engine reads, are copied into the app, and no package is made without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
/** entries of a traineddata file: their number in it -> where they start (Tesseract's order: 17 the LSTM
 *  model, 21 its letters, 22 its recoder) */
function entries(b: Buffer): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < b.readInt32LE(0); i++) { const o = Number(b.readBigInt64LE(4 + 8 * i)); if (o >= 0) out.set(i, o); }
  return out;
}

for (const l of ['mal', 'rus']) {
  test(`${l}: the recorded file, with the parts the app reads`, () => {
    const gz = fs.readFileSync(`assets/ocr/${l}.traineddata.gz`), src = fs.readFileSync('assets/ocr/SOURCES.txt', 'utf8');
    assert.ok(src.includes(sha(gz)), 'its SHA-256 is in SOURCES.txt');
    const raw = gunzipSync(gz), e = entries(raw);
    assert.ok(src.includes(sha(raw)), 'and of what it unpacks to');
    for (const k of [17, 21, 22]) assert.ok(e.has(k), 'part ' + k);
    assert.ok([...e.values()].every((o) => o < raw.length), 'nothing cut short');
  });
}

test('rus: checked once against the whole published file (scripts/check-ocr-source.mjs)', async () => {
  const src = fs.readFileSync('assets/ocr/SOURCES.txt', 'utf8');
  assert.match(src, /checked against the whole file on \d+ \w+ \d{4}/);
  // (the script's own rule builds what is shipped: a whole file made up from it gives it back)
  const { lstmOnly, blobId, FROM, BLOB, SIZE } = await import('../scripts/check-ocr-source.mjs');
  assert.ok(src.includes(BLOB) && src.includes(SIZE.toLocaleString('en-US')));
  assert.equal(blobId(Buffer.from('hello\n')), 'ce013625030ba8dba906f756967f9e9ca394464a', 'the git blob hash, as git says it');
  const shipped = gunzipSync(fs.readFileSync('assets/ocr/rus.traineddata.gz')), n = shipped.readInt32LE(0), head = 4 + 8 * n;
  const whole = Buffer.concat([Buffer.alloc(FROM), shipped.subarray(head)]);
  whole.writeInt32LE(n, 0);
  for (let i = 0; i < n; i++) { const o = Number(shipped.readBigInt64LE(4 + 8 * i)); whole.writeBigInt64LE(BigInt(o < 0 ? 300 + i : o - head + FROM), 4 + 8 * i); }
  assert.ok(lstmOnly(whole).equals(shipped));
});

test('the data is copied into the app, named in the notices, and a package without it is refused', () => {
  execFileSync(process.execPath, ['scripts/copy-assets.mjs']);
  for (const l of ['mal', 'rus']) assert.equal(sha(fs.readFileSync(`public/ocr/lang/${l}.traineddata.gz`)), sha(fs.readFileSync(`assets/ocr/${l}.traineddata.gz`)), l);
  assert.match(fs.readFileSync('public/THIRD-PARTY-NOTICES.txt', 'utf8'), /Tesseract language data \(Malayalam, Russian\)[^\n]*\n\s*Licence: Apache License 2\.0/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-pack-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x","version":"0.0.0"}');
    const r = spawnSync(process.platform === 'win32' ? 'py' : 'python3', [path.resolve('scripts/pack.py'), path.join(dir, 'out')], { cwd: dir, encoding: 'utf8' });
    if (r.error) return; // (no Python here)
    assert.notEqual(r.status, 0);
    for (const l of ['mal', 'rus']) assert.ok(r.stderr.includes(`dist/ocr/lang/${l}.traineddata.gz`), 'pack.py misses ' + l + ': ' + r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});