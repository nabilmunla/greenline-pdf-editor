// Reading a PDF's text back through both engines (PLAN-I18N Part B): MuPDF, which edits and saves, and
// PDFium, which the app's Find, copy and text selection go through. A text must read the same in both.
import '../src/engine/mupdf-pre.mjs';
import fs from 'node:fs';

const mupdf = await import('mupdf');
const pf = await import('../src/engine/pdfium');
let started = false;
async function start() {
  if (started) return;
  const wasm = fs.readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
  await pf.startPdfium(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
  started = true;
}

/** MuPDF: the page's text, a line a line (markups' drawings included when `annots`) */
export function muText(bytes: Uint8Array, page = 0, annots = true): string {
  const d = mupdf.Document.openDocument(bytes, 'application/pdf');
  try {
    const st = annots ? d.loadPage(page).toDisplayList(true).toStructuredText('') : d.loadPage(page).toStructuredText('');
    const lines: string[] = [];
    let cur = '';
    st.walk({
      beginLine() { cur = ''; },
      onChar(c: string) { cur += c; },
      endLine() { lines.push(cur); },
    });
    return lines.join('\n');
  } finally { d.destroy(); }
}

let n = 0;
/** PDFium: the page's text as the app's Find and copy see it */
export async function pdfiumText(bytes: Uint8Array, page = 0): Promise<string> {
  await start();
  const id = 'i18n-read-' + n++;
  pf.openDoc(id, bytes);
  try { return pf.pageText(id, page); } finally { pf.closeDoc(id); }
}
/** PDFium's Find: how many hits a text has on the file */
export async function pdfiumFind(bytes: Uint8Array, needle: string): Promise<number> {
  await start();
  const id = 'i18n-find-' + n++;
  const info = pf.openDoc(id, bytes);
  try { return pf.find(id, needle, 0, info.pages.length).length; } finally { pf.closeDoc(id); }
}

/** a text with its spaces and line breaks taken out, for "it is there, in this order" */
export const squash = (s: string) => s.replace(/\s+/g, '');
/** the replacement character: a letter the reader could not map back */
export const LOST = /�/g;
export const lostCount = (s: string) => (s.match(LOST) || []).length;
