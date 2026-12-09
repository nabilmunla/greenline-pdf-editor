// Fonts from the PC (Windows' font folder) for text that the 14 built-in PDF fonts can't show:
// other typefaces (Calibri, Segoe UI, ...), Arabic and other scripts. Embedded in the PDF (subset
// on saving), so every PDF program shows the text the same way.
import * as mupdf from 'mupdf';
import * as hb from 'harfbuzzjs';
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join, basename, delimiter } from 'node:path';
import { createHash } from 'node:crypto';

/** files for regular, bold, italic, bold italic (Windows names; then stand-ins on test machines) */
const FAMILIES: [string, string[], string[]?][] = [
  ['Arial', ['arial.ttf', 'arialbd.ttf', 'ariali.ttf', 'arialbi.ttf'], ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LiberationSans-Italic.ttf', 'LiberationSans-BoldItalic.ttf']],
  ['Arial Narrow', ['arialn.ttf', 'arialnb.ttf', 'arialni.ttf', 'arialnbi.ttf']],
  ['Bahnschrift', ['bahnschrift.ttf']],
  ['Calibri', ['calibri.ttf', 'calibrib.ttf', 'calibrii.ttf', 'calibriz.ttf'], ['Carlito-Regular.ttf', 'Carlito-Bold.ttf', 'Carlito-Italic.ttf', 'Carlito-BoldItalic.ttf']],
  ['Candara', ['candara.ttf', 'candarab.ttf', 'candarai.ttf', 'candaraz.ttf']],
  ['Century Gothic', ['gothic.ttf', 'gothicb.ttf', 'gothici.ttf', 'gothicbi.ttf']],
  ['Comic Sans MS', ['comic.ttf', 'comicbd.ttf', 'comici.ttf', 'comicz.ttf']],
  ['Consolas', ['consola.ttf', 'consolab.ttf', 'consolai.ttf', 'consolaz.ttf']],
  ['Constantia', ['constan.ttf', 'constanb.ttf', 'constani.ttf', 'constanz.ttf']],
  ['Corbel', ['corbel.ttf', 'corbelb.ttf', 'corbeli.ttf', 'corbelz.ttf']],
  ['Courier New', ['cour.ttf', 'courbd.ttf', 'couri.ttf', 'courbi.ttf'], ['LiberationMono-Regular.ttf', 'LiberationMono-Bold.ttf', 'LiberationMono-Italic.ttf', 'LiberationMono-BoldItalic.ttf']],
  ['Franklin Gothic', ['framd.ttf', 'frabk.ttf', 'framdit.ttf', 'frabkit.ttf']],
  ['Garamond', ['gara.ttf', 'garabd.ttf', 'garait.ttf']],
  ['Georgia', ['georgia.ttf', 'georgiab.ttf', 'georgiai.ttf', 'georgiaz.ttf']],
  ['Segoe UI', ['segoeui.ttf', 'segoeuib.ttf', 'segoeuii.ttf', 'segoeuiz.ttf']],
  ['Tahoma', ['tahoma.ttf', 'tahomabd.ttf']],
  ['Times New Roman', ['times.ttf', 'timesbd.ttf', 'timesi.ttf', 'timesbi.ttf'], ['LiberationSerif-Regular.ttf', 'LiberationSerif-Bold.ttf', 'LiberationSerif-Italic.ttf', 'LiberationSerif-BoldItalic.ttf']],
  ['Trebuchet MS', ['trebuc.ttf', 'trebucbd.ttf', 'trebucit.ttf', 'trebucbi.ttf']],
  ['Verdana', ['verdana.ttf', 'verdanab.ttf', 'verdanai.ttf', 'verdanaz.ttf'], ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSans-Oblique.ttf', 'DejaVuSans-BoldOblique.ttf']],
  // Arabic typefaces
  ['Dubai', ['dubai-regular.ttf', 'dubai-bold.ttf']],
  ['Sakkal Majalla', ['majalla.ttf', 'majallab.ttf']],
  ['Simplified Arabic', ['simpo.ttf', 'simpbdo.ttf']],
  ['Traditional Arabic', ['trado.ttf', 'tradbdo.ttf']],
  ['Arabic Typesetting', ['arabtype.ttf']],
  // Malayalam (and the other Indian scripts): one file a style, a collection since Windows 11 ('|': the face's name)
  ['Nirmala UI', ['nirmala.ttf', 'nirmalab.ttf'], ['nirmala.ttc|Nirmala UI', 'nirmala.ttc|Nirmala UI Bold']],
  // the app's own (assets/fonts): the last in the fallback list, so these scripts show on any PC
  ['Noto Sans Arabic', ['NotoSansArabic-Regular.ttf', 'NotoSansArabic-Bold.ttf']],
  ['Noto Sans Malayalam', ['NotoSansMalayalam-Regular.ttf', 'NotoSansMalayalam-Bold.ttf']],
  // test machines only (Linux): Arabic stand-in
  ['DejaVu Sans', ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSans-Oblique.ttf', 'DejaVuSans-BoldOblique.ttf']],
];
/** the built-in PDF families, and the font used for them when shaping is needed */
export const BASE_TTF: Record<string, string> = { Helv: 'Arial', TiRo: 'Times New Roman', Cour: 'Courier New' };
/** who to ask for a character the chosen font doesn't have */
const FALLBACK = ['Arial', 'Tahoma', 'Segoe UI', 'Times New Roman', 'Sakkal Majalla', 'DejaVu Sans', 'Noto Sans Arabic', 'Noto Sans Malayalam'];

let index: Map<string, string> | null = null;
/** the folder with the app's own fonts (the build's assets folder: names with a build code) */
let bundled = '';
export function setBundledFonts(dir: string) { bundled = dir; index = null; scripts = null; }
function fontDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.PDFED_FONT_DIRS) dirs.push(...process.env.PDFED_FONT_DIRS.split(delimiter).filter(Boolean));
  if (process.platform === 'win32') {
    dirs.push(join(process.env.WINDIR || 'C:\\Windows', 'Fonts'));
    if (process.env.LOCALAPPDATA) dirs.push(join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
  } else dirs.push('/usr/share/fonts', '/usr/local/share/fonts', join(process.env.HOME || '/root', '.fonts'));
  return dirs;
}
function scan(): Map<string, string> {
  if (index) return index;
  index = new Map();
  // (first: the same font on every PC, also where Windows has a copy of its own)
  if (bundled) try { for (const n of readdirSync(bundled)) { const m = /^(NotoSans(?:Arabic|Malayalam)-(?:Regular|Bold))(?:-[\w-]{8})?\.ttf$/.exec(n); if (m) index.set(m[1].toLowerCase() + '.ttf', join(bundled, n)); } } catch { /* none */ }
  const walk = (d: string, depth: number) => {
    let names: string[];
    try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      const p = join(d, n);
      if (/\.(ttf|otf|ttc)$/i.test(n)) { if (!index!.has(n.toLowerCase())) index!.set(n.toLowerCase(), p); continue; }
      if (depth < 4 && !n.includes('.')) { try { if (statSync(p).isDirectory()) walk(p, depth + 1); } catch { /* skip */ } }
    }
  };
  for (const d of fontDirs()) walk(d, 0);
  return index;
}

function fileFor(family: string, bold: boolean, italic: boolean): string | null {
  const f = FAMILIES.find((x) => x[0].toLowerCase() === family.toLowerCase());
  if (!f) return null;
  const idx = scan();
  const want = (bold ? 1 : 0) + (italic ? 2 : 0);
  // the style asked for, then the nearest one there is
  const order = [want, want & 1, want & 2, 0].filter((v, i, a) => a.indexOf(v) === i);
  for (const list of [f[1], f[2] || []]) {
    for (const k of order) {
      if (!list[k]) continue;
      const [n, face] = list[k].split('|');
      const p = idx.get(n.toLowerCase());
      if (p && (!face || faceNames(p).includes(face))) return face ? p + '|' + face : p;
    }
  }
  return null;
}

/** a font's tables (tag -> offset, length), from its directory at `at` */
function tablesAt(read: (pos: number, n: number) => Buffer, at: number): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  const n = read(at + 4, 2).readUInt16BE(0), dir = read(at + 12, 16 * n);
  for (let i = 0; i < n; i++) out.set(dir.toString('latin1', 16 * i, 16 * i + 4), [dir.readUInt32BE(16 * i + 8), dir.readUInt32BE(16 * i + 12)]);
  return out;
}
/** where each font of a collection starts (a plain font: one, at 0) */
function facesAt(read: (pos: number, n: number) => Buffer): number[] {
  const h = read(0, 12);
  if (h.toString('latin1', 0, 4) !== 'ttcf') return [0];
  const n = h.readUInt32BE(8), l = read(12, 4 * n);
  return Array.from({ length: n }, (_, i) => l.readUInt32BE(4 * i));
}
/** reads parts of a font file, without taking all of it in (collections are up to 40 MB) */
function withFile<T>(p: string, f: (read: (pos: number, n: number) => Buffer) => T): T {
  const fd = openSync(p, 'r');
  try { return f((pos, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, pos); return b; }); } finally { closeSync(fd); }
}
const named = new Map<string, string[]>();
/** the full names of the fonts in a collection, in its order */
function faceNames(p: string): string[] {
  let out = named.get(p);
  if (out) return out;
  try {
    out = withFile(p, (read) => facesAt(read).map((at) => {
      const t = tablesAt(read, at).get('name');
      if (!t) return '';
      const b = read(t[0], t[1]), n = b.readUInt16BE(2), st = b.readUInt16BE(4);
      for (let i = 0; i < n; i++) {
        const r = 6 + 12 * i, len = b.readUInt16BE(r + 8), off = st + b.readUInt16BE(r + 10);
        // (Windows, English, full name)
        if (b.readUInt16BE(r) === 3 && b.readUInt16BE(r + 4) === 0x409 && b.readUInt16BE(r + 6) === 4) return Buffer.from(b.subarray(off, off + len)).swap16().toString('utf16le');
      }
      return '';
    }));
  } catch { out = []; }
  named.set(p, out);
  return out;
}
/** one font of a collection as a font file of its own (a PDF takes single fonts only) */
export function ttcFace(ttc: Uint8Array, i: number): Uint8Array {
  const src = Buffer.from(ttc.buffer, ttc.byteOffset, ttc.byteLength);
  const read = (pos: number, n: number) => src.subarray(pos, pos + n);
  const at = facesAt(read)[i];
  const t = [...tablesAt(read, at)];
  const head = 12 + 16 * t.length;
  const out = Buffer.alloc(t.reduce((n, [, [, len]]) => n + ((len + 3) & ~3), head));
  src.copy(out, 0, at, at + head);
  let pos = head;
  t.forEach(([, [off, len]], k) => {
    src.copy(out, pos, off, off + len);
    out.writeUInt32BE(pos, 12 + 16 * k + 8);
    pos += (len + 3) & ~3;
  });
  return new Uint8Array(out.buffer, out.byteOffset, out.length);
}
/** a font's bytes: the file, or the named font of a collection */
function readFont(key: string): Uint8Array {
  const [p, face] = key.split('|');
  const b = new Uint8Array(readFileSync(p));
  return face ? ttcFace(b, faceNames(p).indexOf(face)) : b;
}

/** letters a font must have to count for a script of the interface languages */
const SCRIPT_LETTERS: Record<string, string> = { ar: 'ابتجدرسعكلمنهويءةى', ml: 'അകഖണതനപമരലവസളൻർൽാിുെ്', ru: 'АБЖЯабжяёъ' };
let scripts: Record<string, string[]> | null = null;
/** each family's scripts, of Arabic, Malayalam and Cyrillic (read from the fonts' letter tables only) */
export function fontScripts(): Record<string, string[]> {
  if (scripts) return scripts;
  scripts = {};
  for (const fam of availableFamilies()) {
    const [p, face] = fileFor(fam, false, false)!.split('|');
    try {
      scripts[fam] = withFile(p, (read) => {
        const t = tablesAt(read, facesAt(read)[face ? faceNames(p).indexOf(face) : 0]).get('cmap')!;
        const has = cmapHas(read(t[0], t[1]));
        return Object.keys(SCRIPT_LETTERS).filter((k) => [...SCRIPT_LETTERS[k]].every((c) => has(c.codePointAt(0)!)));
      });
    } catch { scripts[fam] = []; }
  }
  return scripts;
}
/** which characters a letter table (cmap) has: its Unicode segments (format 4), as all these fonts have */
function cmapHas(b: Buffer): (cp: number) => boolean {
  const n = b.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const s = b.readUInt32BE(4 + 8 * i + 4);
    if (b.readUInt16BE(4 + 8 * i) !== 3 && b.readUInt16BE(4 + 8 * i) !== 0) continue;
    if (b.readUInt16BE(s) !== 4) continue;
    const k = b.readUInt16BE(s + 6) / 2, end = s + 14, start = end + 2 * k + 2, delta = start + 2 * k, off = delta + 2 * k;
    return (cp) => {
      for (let j = 0; j < k; j++) {
        if (cp > b.readUInt16BE(end + 2 * j)) continue;
        const a = b.readUInt16BE(start + 2 * j);
        if (cp < a) return false;
        const ro = b.readUInt16BE(off + 2 * j);
        const g = ro ? b.readUInt16BE(off + 2 * j + ro + 2 * (cp - a)) : cp;
        return ro ? g !== 0 : ((g + b.readUInt16BE(delta + 2 * j)) & 0xffff) !== 0;
      }
      return false;
    };
  }
  return () => false;
}

/** the families found on this PC (the built-in three come first in the interface) */
export function availableFamilies(): string[] {
  return FAMILIES.filter((f) => f[0] !== 'DejaVu Sans' || process.platform !== 'win32').filter((f) => !!fileFor(f[0], false, false)).map((f) => f[0]);
}

export interface FontRef {
  key: string;          // file path
  family: string;
  mu: mupdf.Font;
  hb: hb.Font;
  upem: number;
  asc: number;          // in em
  desc: number;         // in em (positive)
  bold: boolean;
  italic: boolean;
  /** the real style it has (asked bold, file regular) */
  has(cp: number): boolean;
}
const loaded = new Map<string, FontRef | null>();

export function loadFont(family: string, bold = false, italic = false): FontRef | null {
  const file = fileFor(family, bold, italic);
  if (!file) return null;
  if (loaded.has(file)) return loaded.get(file)!;
  let ref: FontRef | null = null;
  try {
    const bytes = readFont(file);
    // (a font of a collection goes by its own name; the app's own without the build's code)
    const m = new mupdf.Font(file.split('|')[1]?.replace(/ /g, '') || basename(file).replace(/\.\w+$/, '').replace(/^(NotoSans\w+-(?:Regular|Bold))-.*/, '$1'), bytes);
    const face = new hb.Face(new hb.Blob(bytes));
    const f = new hb.Font(face);
    const upem = face.upem || 1000;
    const ext = f.hExtents();
    const cache = new Map<number, boolean>();
    ref = {
      key: file, family, mu: m, hb: f, upem, bold, italic,
      asc: ext && ext.ascender ? ext.ascender / upem : 0.9,
      desc: ext && ext.descender ? Math.abs(ext.descender) / upem : 0.2,
      has(cp: number) {
        let v = cache.get(cp);
        if (v === undefined) { v = m.encodeCharacter(cp) > 0; cache.set(cp, v); }
        return v;
      },
    };
    (ref as FontRef & { bytes: Uint8Array }).bytes = bytes;
  } catch { ref = null; }
  loaded.set(file, ref);
  return ref;
}
export function fontBytes(f: FontRef): Uint8Array { return (f as FontRef & { bytes: Uint8Array }).bytes; }

/** how far slanted letters lean: tan 12 degrees, the usual synthetic oblique (0.14.3 F2) */
export const SLANT = 0.2126;
/** italic asked for and this font has no italic face of its own (Tahoma, the Arabic fonts): its
 *  upright letters are drawn slanted - a skewed text matrix, plain PDF, the same font embedded */
export function slanted(f: FontRef, italic: boolean): boolean {
  if (!italic) return false;
  try { return !f.mu.isItalic(); } catch { return false; }
}

/** the chosen font first, then the ones that cover Arabic and other scripts */
export function fontStack(family: string, bold: boolean, italic: boolean): FontRef[] {
  const out: FontRef[] = [];
  const add = (f: FontRef | null) => { if (f && !out.some((x) => x.key === f.key)) out.push(f); };
  add(loadFont(BASE_TTF[family] || family, bold, italic));
  for (const fb of FALLBACK) add(loadFont(fb, bold, italic));
  return out;
}

/** a Malayalam vowel sign drawn on both sides of its letter: its right half is a glyph of its own, outside
 *  the letters' boxes as MuPDF gives them - its width in font sizes (0: another character) */
export function halfSign(font: mupdf.Font, c: string): number {
  if (c < '\u0D4A' || c > '\u0D4C') return 0;
  const g = font.encodeCharacter(c === '\u0D4C' ? 0x0d57 : 0x0d3e);
  return g > 0 ? font.advanceGlyph(g) : 0.6;
}

/** a font from given bytes (text edits: the font closest to the line being edited) */
export function fontFromBytes(name: string, bytes: Uint8Array): FontRef | null {
  // (by the bytes themselves: two different fonts with one name and one size - a subset and its
  // edited copy - must not share an entry)
  const key = 'bytes:' + name + ':' + createHash('sha1').update(bytes).digest('hex');
  if (loaded.has(key)) return loaded.get(key)!;
  let ref: FontRef | null = null;
  try {
    const m = new mupdf.Font(name, bytes);
    const face = new hb.Face(new hb.Blob(bytes));
    const f = new hb.Font(face);
    const upem = face.upem || 1000;
    const ext = f.hExtents();
    const cache = new Map<number, boolean>();
    ref = { key, family: name, mu: m, hb: f, upem, bold: false, italic: false, asc: ext.ascender / upem || 0.9, desc: Math.abs(ext.descender) / upem || 0.2, has(cp: number) { let v = cache.get(cp); if (v === undefined) { v = m.encodeCharacter(cp) > 0; cache.set(cp, v); } return v; } };
    (ref as FontRef & { bytes: Uint8Array }).bytes = bytes;
  } catch { ref = null; }
  loaded.set(key, ref);
  return ref;
}
