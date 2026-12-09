// The big files of e2e-merge, made up (scans of noise: nothing in them, and nothing to squeeze): three
// PDFs of 317, 114 and 133 MB in tests/huge, with the pages that make the set 2,544 pages with
// tests/data/long-spec.pdf. Git-ignored; used when the real ones are not there.
//   node tests/gen/hugeset.mjs [folder]
import { openSync, writeSync, closeSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** xorshift noise: the same bytes every time */
function noise(buf, seed) { let x = seed | 1; for (let i = 0; i + 4 <= buf.length; i += 4) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; buf.writeInt32LE(x | 0, i); } return buf; }

/** a PDF of `pages` pages, one grey picture a page, about `mb` MB, written as it is made */
function make(file, pages, mb) {
  const W = 595, size = Math.floor((mb * 2 ** 20) / pages) - 600, w = 600, h = Math.max(8, Math.floor(size / w));
  const fd = openSync(file + '.part', 'w'), off = [];
  let pos = 0;
  const put = (b) => { const x = typeof b === 'string' ? Buffer.from(b, 'latin1') : b; writeSync(fd, x); pos += x.length; };
  const obj = (n, body) => { off[n] = pos; put(`${n} 0 obj\n${body}\nendobj\n`); };
  put('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  const pic = Buffer.alloc(w * h);
  for (let i = 0; i < pages; i++) {
    const n = 3 + i * 3, c = `q ${W} 0 0 842 0 0 cm /I Do Q`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} 842]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, `<</Length ${c.length}>>stream\n${c}\nendstream`);
    off[n + 2] = pos;
    put(`${n + 2} 0 obj\n<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/BitsPerComponent 8/ColorSpace/DeviceGray/Length ${pic.length}>>stream\n`);
    put(noise(pic, 7919 * (i + 1) + pages));
    put('\nendstream\nendobj\n');
  }
  const start = pos;
  put(`xref\n0 ${off.length}\n0000000000 65535 f \n` + off.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  closeSync(fd);
}

/** the files that are not there are made; `specPages`: the pages of long-spec.pdf */
export async function hugeSet(specPages, dir = join(ROOT, 'tests', 'huge')) {
  const { renameSync } = await import('node:fs');
  mkdirSync(dir, { recursive: true });
  const rest = 2544 - specPages, book = Math.floor((rest * 0.7) / 3), boq = Math.floor((rest - 3 * book) / 2), plumbing = rest - 3 * book - boq;
  for (const [name, pages, mb] of [['book1-317mb.pdf', book, 317], ['boq-114mb.pdf', boq, 114], ['plumbing-133mb.pdf', plumbing, 133]]) {
    const f = join(dir, name);
    if (existsSync(f)) continue;
    make(f, pages, mb);
    renameSync(f + '.part', f);
    console.log(`made ${name}: ${pages} pages, ${(statSync(f).size / 1e6).toFixed(0)} MB`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mupdf = await import('mupdf');
  const { readFileSync } = await import('node:fs');
  await hugeSet(new mupdf.PDFDocument(readFileSync(join(ROOT, 'tests/data/long-spec.pdf'))).countPages(), process.argv[2]);
}