// Ties assets/ocr/rus.traineddata.gz to its source: the whole published file is fetched once (19.9 MB,
// tesseract-ocr/tessdata at the pinned commit), its git blob hash compared with the repository's own
// listing, the byte range of SOURCES.txt cut from it and the container built again - both must be what
// the app ships, byte for byte. The whole file is deleted after. Run by hand only: nothing else fetches it.
//   node scripts/check-ocr-source.mjs
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const COMMIT = 'ced78752cc61322fb554c280d13360b35b8684e4';
export const SIZE = 19920885, BLOB = '8b71c2d3814369d85f8ca75e7a265aaa3d3ab9ae';
export const FROM = 14867407; // (the LSTM parts run from here to the end of the file)
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
/** the git blob hash of a file's bytes */
export const blobId = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
/** the container with only the parts from `FROM` on: the same table, the parts before it marked absent */
export function lstmOnly(whole) {
  const n = whole.readInt32LE(0), head = 4 + 8 * n, t = Buffer.alloc(head);
  t.writeInt32LE(n, 0);
  for (let i = 0; i < n; i++) { const o = Number(whole.readBigInt64LE(4 + 8 * i)); t.writeBigInt64LE(o >= FROM ? BigInt(o - FROM + head) : -1n, 4 + 8 * i); }
  return Buffer.concat([t, whole.subarray(FROM)]);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/check-ocr-source.mjs')) {
  const src = readFileSync('assets/ocr/SOURCES.txt', 'utf8');
  const shipped = gunzipSync(readFileSync('assets/ocr/rus.traineddata.gz'));
  const dir = mkdtempSync(join(tmpdir(), 'rus-check-')), file = join(dir, 'rus.traineddata');
  let bad = 0;
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
  try {
    const list = await (await fetch(`https://api.github.com/repos/tesseract-ocr/tessdata/contents/?ref=${COMMIT}`)).json();
    const it = list.find((x) => x.name === 'rus.traineddata');
    ok(it.sha === BLOB && it.size === SIZE, `the repository lists ${it.size} bytes, git blob ${it.sha}`);
    const r = await fetch(`https://raw.githubusercontent.com/tesseract-ocr/tessdata/${COMMIT}/rus.traineddata`);
    if (!r.ok || Number(r.headers.get('content-length')) > SIZE + 1e6) throw new Error('not the file expected: ' + r.status);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    const whole = readFileSync(file);
    ok(whole.length === SIZE && blobId(whole) === BLOB, `the whole file: ${whole.length} bytes, git blob ${blobId(whole)}, sha256 ${sha256(whole)}`);
    const range = whole.subarray(FROM);
    ok(src.includes(sha256(range)), `its bytes ${FROM}-${SIZE - 1}: sha256 ${sha256(range)} is the one in SOURCES.txt`);
    const made = lstmOnly(whole);
    ok(src.includes(sha256(made)) && made.equals(shipped), `the container made from it: sha256 ${sha256(made)}, byte for byte what the app ships`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  console.log(bad ? bad + ' FAILED' : 'all passed; the whole file is deleted');
  process.exit(bad ? 1 : 0);
}