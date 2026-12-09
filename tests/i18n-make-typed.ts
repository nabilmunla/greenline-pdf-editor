// Writes made-up PDFs with lines typed by the app's own code (for the e2e files, which are plain Node):
//   npx tsx tests/i18n-make-typed.ts '[{"file":"a.pdf","lines":["..."]}]'
import fs from 'node:fs';
import { useTestFonts } from './i18n-texts.ts';
useTestFonts();
await import('../src/engine/mupdf-pre.mjs');
const mupdf = await import('mupdf');
const mu = await import('../src/engine/mu');
for (const f of JSON.parse(process.argv[2]) as { file: string; lines: string[] }[]) {
  const d = new mupdf.PDFDocument();
  d.insertPage(-1, d.addPage([0, 0, 595, 842], 0, {}, ''));
  mu.open('m', d.saveToBuffer('').asUint8Array().slice());
  f.lines.forEach((t, i) => mu.addText('m', 0, t, [60, 80 + i * 60], { size: 20, color: [0, 0, 0], family: 'sans' } as never));
  fs.writeFileSync(f.file, mu.save('m', {}) as unknown as Uint8Array);
  mu.close('m');
}