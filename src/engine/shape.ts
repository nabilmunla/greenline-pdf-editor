// Text layout with real fonts: Arabic joined and right-to-left, mixed with English and numbers
// (Unicode bidi), any typeface. HarfBuzz shapes, bidi-js orders, lines wrap at spaces.
// Positions are in em (font size 1); the caller scales.
import * as hb from 'harfbuzzjs';
import bidiFactory from 'bidi-js';
import { SLANT, type FontRef } from './fonts';

const bidi = bidiFactory();
// One HarfBuzz buffer for every run: harfbuzzjs (1.6.4) has no destroy() and frees a buffer only
// when the JS object is collected - which does not happen inside a layout loop (wrapping shapes
// every candidate prefix), so a buffer per run filled the wasm memory. Shaping is synchronous, so
// one buffer, reset before each run, is safe.
let shapeBuf: hb.Buffer | null = null;

/** u: the text this glyph stands for (a ligature: several letters; a further glyph of its letter group: '');
 *  c: its letter group (the glyphs of one group are side by side) */
export interface Glyph { f: FontRef; gid: number; c: number; x: number; dx: number; dy: number; adv: number; u: string; rtl: boolean }
export interface Line { glyphs: Glyph[]; width: number; text: string; rtl: boolean }

const isSpace = (c: string) => c === ' ' || c === '\t' || c === ' ';
const MARK = /\p{M}/u;
/** a mark without a width of its own, and the direction marks */
const NSM = /[\p{Mn}\p{Cf}]/u;
/** strong right-to-left text anywhere (Arabic, Hebrew, ...) */
export const RTL_RE = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;

/** which font draws each UTF-16 position: the first in the stack that has the character */
function fontsFor(text: string, s: number, e: number, stack: FontRef[]): FontRef[] {
  const out: FontRef[] = new Array(e - s);
  let prev: FontRef | null = null;
  for (let i = s; i < e; i++) {
    const cp = text.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    let f: FontRef;
    // marks stay with their letter; spaces and punctuation with the text around them
    if (prev && (MARK.test(ch) || isSpace(ch) || cp === 0x200c || cp === 0x200d)) f = prev;
    else f = stack.find((x) => x.has(cp)) || stack[0];
    out[i - s] = f;
    if (cp > 0xffff) { out[i - s + 1] = f; i++; }
    prev = f;
  }
  return out;
}

interface Run { s: number; e: number; level: number; f: FontRef; sc: number }

/** the script of each UTF-16 position, as far as shaping needs it: a South Asian script by its block, 0 for
 *  all others; spaces, digits and signs go with the letters before them (at the start: after them).
 *  HarfBuzz shapes a run as one script - its first letter's: a Malayalam word after a Latin one in the
 *  same font (Nirmala UI) was drawn without its joined letters */
function scriptsFor(text: string, s: number, e: number): number[] {
  const out: number[] = [];
  let cur = -1;
  for (let i = s; i < e; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x0900 && c < 0x0e00) cur = c >> 7;
    else if (/[\p{L}\p{M}]/u.test(text[i])) cur = MARK.test(text[i]) ? cur : 0;
    out.push(cur);
  }
  const first = out.find((x) => x >= 0) ?? 0;
  return out.map((x) => (x < 0 ? first : x));
}

/** glyphs of text[s..e) in visual order, x from 0 (spaces at its end left off, unless kept) */
function shapeRange(text: string, levels: Uint8Array, s: number, e: number, stack: FontRef[], keepSpaces = false): { glyphs: Glyph[]; width: number } {
  if (!keepSpaces) while (e > s && isSpace(text[e - 1])) e--;
  if (e <= s) return { glyphs: [], width: 0 };
  const fonts = fontsFor(text, s, e, stack), scripts = scriptsFor(text, s, e);
  const runs: Run[] = [];
  for (let i = s; i < e; i++) {
    const lv = levels[i], f = fonts[i - s], sc = scripts[i - s];
    const last = runs[runs.length - 1];
    if (last && last.level === lv && last.f === f && last.sc === sc) last.e = i + 1;
    else runs.push({ s: i, e: i + 1, level: lv, f, sc });
  }
  // visual order of the runs (bidi rule L2): from the highest level down to the lowest odd one,
  // reverse every stretch of runs at that level or above
  const maxL = Math.max(...runs.map((r) => r.level));
  const minOdd = Math.min(...runs.map((r) => r.level).filter((l) => l % 2 === 1), maxL + 1);
  for (let lv = maxL; lv >= minOdd && lv > 0; lv--) {
    for (let i = 0; i < runs.length;) {
      if (runs[i].level >= lv) {
        let j = i;
        while (j < runs.length && runs[j].level >= lv) j++;
        runs.splice(i, j - i, ...runs.slice(i, j).reverse());
        i = j;
      } else i++;
    }
  }
  const glyphs: Glyph[] = [];
  let x = 0;
  for (const r of runs) {
    const buf = shapeBuf ??= new hb.Buffer();
    buf.reset();
    buf.addText(text, r.s, r.e - r.s);
    buf.guessSegmentProperties();
    buf.setDirection(r.level % 2 ? hb.Direction.RTL : hb.Direction.LTR);
    // (right to left: a mark's glyph stands for the mark, not for its letter's whole group - each reads
    // back as itself)
    buf.setClusterLevel(r.level % 2 ? hb.ClusterLevel.MONOTONE_CHARACTERS : hb.ClusterLevel.MONOTONE_GRAPHEMES);
    hb.shape(r.f.hb, buf);
    const inf = buf.getGlyphInfos();
    const pos = buf.getGlyphPositions();
    const k = 1 / r.f.upem;
    // the letters behind each glyph: its cluster up to the next cluster (first glyph of a cluster)
    const cls = [...new Set(inf.map((g) => g.cluster))].sort((p, q) => p - q);
    const seen = new Set<number>();
    for (let i = 0; i < inf.length; i++) {
      const p = pos[i];
      const c = inf[i].cluster;
      let u = '';
      if (!seen.has(c)) { seen.add(c); const nx = cls[cls.indexOf(c) + 1]; u = text.slice(c, nx === undefined ? r.e : nx); }
      glyphs.push({ f: r.f, gid: inf[i].codepoint, c, x, dx: p.xOffset * k, dy: p.yOffset * k, adv: p.xAdvance * k, u, rtl: r.level % 2 === 1 });
      x += p.xAdvance * k;
    }
  }
  return { glyphs, width: x };
}

/** the bidi levels of a paragraph, and whether it runs right to left (its first letter) */
export function paraLevels(text: string): { levels: Uint8Array; rtl: boolean } {
  const emb = bidi.getEmbeddingLevels(text);
  return { levels: emb.levels, rtl: (emb.paragraphs[0]?.level ?? 0) % 2 === 1 };
}

/** a piece of a paragraph in one style, shaped as it is (rich text: a line is several pieces) */
export function shapePiece(text: string, levels: Uint8Array, s: number, e: number, stack: FontRef[]): { glyphs: Glyph[]; width: number } {
  return shapeRange(text, levels, s, e, stack, true);
}

/** width in em of one line of text (no wrapping) */
export function measureLine(text: string, stack: FontRef[]): number {
  if (!text) return 0;
  const lv = bidi.getEmbeddingLevels(text);
  return shapeRange(text, lv.levels, 0, text.length, stack).width;
}

/**
 * Lines of `text` wrapped to `avail` em (Infinity: only at line breaks). Each paragraph takes its
 * direction from its first letter (Arabic: right to left).
 */
export function layoutText(text: string, avail: number, stack: FontRef[]): Line[] {
  const out: Line[] = [];
  for (const para of text.split(/\r\n|\r|\n/)) {
    if (!para) { out.push({ glyphs: [], width: 0, text: '', rtl: out.length ? out[out.length - 1].rtl : false }); continue; }
    const emb = bidi.getEmbeddingLevels(para);
    const rtl = (emb.paragraphs[0]?.level ?? 0) % 2 === 1;
    const width = (s: number, e: number) => shapeRange(para, emb.levels, s, e, stack).width;
    let start = 0;
    while (start < para.length) {
      // skip spaces at the start of a wrapped line
      if (start > 0) while (start < para.length && isSpace(para[start])) start++;
      if (start >= para.length) break;
      let end = para.length;
      if (avail !== Infinity && width(start, end) > avail) {
        // the furthest break (after a space) that still fits
        let best = -1;
        for (let i = start + 1; i < para.length; i++) {
          if (isSpace(para[i - 1]) && !isSpace(para[i])) {
            if (width(start, i) <= avail) best = i; else break;
          }
        }
        if (best > start) end = best;
        else {
          // one word longer than the line: as many letters as fit (at least one) - broken only
          // between whole letters: a letter keeps its marks (harakat, accents), a surrogate pair or
          // an emoji stays one (a haraka starting the next line was drawn on its own)
          const ends = letterEnds(para, start);
          end = ends[0] ?? para.length;
          for (const i of ends) { if (width(start, i) <= avail) end = i; else break; }
        }
      }
      const sh = shapeRange(para, emb.levels, start, end, stack);
      out.push({ glyphs: sh.glyphs, width: sh.width, text: para.slice(start, end).trimEnd(), rtl });
      start = end;
    }
  }
  return out;
}

/**
 * A word of a right-to-left line in the order it is seen, left to right (Unicode bidi, the line
 * right to left): its letters run backwards, numbers and Latin inside it keep their own order -
 * "٢٠٢٤" stays "٢٠٢٤" (reversing the whole word stored it as "٤٢٠٢": copied and searched wrong).
 */
export function visualOrder(text: string): string {
  const lv = bidi.getEmbeddingLevels(text, 'rtl');
  const chars = text.split('');
  for (const [s, e] of bidi.getReorderSegments(text, lv)) {
    const part = chars.slice(s, e + 1).reverse();
    for (let i = 0; i < part.length; i++) chars[s + i] = part[i];
  }
  // (a surrogate pair reversed with the letters is put back the right way round)
  return chars.join('').replace(/([\udc00-\udfff])([\ud800-\udbff])/g, '$2$1');
}

/** where each whole letter (grapheme: a letter with its marks) after `start` ends, in order */
let graphemes: Intl.Segmenter | null | undefined;
function letterEnds(text: string, start: number): number[] {
  if (graphemes === undefined) { try { graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); } catch { graphemes = null; } }
  const out: number[] = [];
  if (graphemes) {
    for (const s of graphemes.segment(text)) { const e = s.index + s.segment.length; if (e > start) out.push(e); }
    return out;
  }
  // (no segmenter: code points, marks and joiners kept with the letter before)
  for (let i = start; i < text.length;) {
    i += text.codePointAt(i)! > 0xffff ? 2 : 1;
    while (i < text.length && (MARK.test(text[i]) || text[i] === '\u200d')) i++;
    out.push(i);
  }
  return out;
}

function hex4(n: number): string { return n.toString(16).padStart(4, '0'); }
const f3 = (v: number) => +v.toFixed(3);
const f5 = (v: number) => +v.toFixed(5);

/** what a glyph's letters are in its font's list. Right-to-left runs are marked /ReversedChars: readers
 *  turn the whole run round, the letters behind one glyph too - a lam-alef stored as "لا" came out "ال",
 *  so it is stored the other way round */
export function glyphText(g: Glyph): string { return g.rtl && g.u.length > 1 ? [...g.u].reverse().join('') : g.u; }

/** a glyph's width as the file has it: MuPDF writes whole thousandths, cut, not rounded. Taken as the font
 *  gives it, each glyph came up to a thousandth early, and the letters after it with it - a line drawn in one
 *  piece was not the one drawn in several (D1) */
const fileAdv = (f: FontRef, gid: number) => Math.trunc(Math.fround(f.mu.advanceGlyph(gid) * 1000)) / 1000;

/** the glyphs of one TJ: the numbers between them put each where it was shaped */
function tj(run: Glyph[], x: number, size: number): string {
  const at = (gl: Glyph) => x + (gl.x + gl.dx) * size;
  const parts: string[] = [];
  let pen = at(run[0]);
  run.forEach((gl) => {
    // TJ numbers move the pen left (thousandths of the font size)
    const adj = f3(((pen - at(gl)) / size) * 1000);
    if (Math.abs(adj) > 0.005) { parts.push(String(adj)); pen -= (adj / 1000) * size; }
    parts.push(`<${hex4(gl.gid)}>`);
    pen += fileAdv(gl.f, gl.gid) * size;
  });
  return parts.join('');
}

/** tests only: the letters drawn without the marking below - the same picture, pixel for pixel (tests/i18n-ink.ts) */
let marking = true;
export function setMarkingForTests(on: boolean): void { marking = on; }

/**
 * Content-stream operators that draw one line: glyph runs per font, positioned exactly as shaped.
 * `name(f)` gives the resource name of a font; (x, y) is the left end of the baseline; the text
 * space is upright (y up). `slant(f)`: that font's letters lean right (italic with no italic face -
 * a skewed text matrix, 0.14.3 F2).
 *
 * `says(f, gid, u)`: the letters the font's list (ToUnicode) gives for a glyph - `u` noted if it had none.
 * What the lists cannot say is marked with its text (ActualText), a letter group at a time: several glyphs
 * for one group (Malayalam's vowel signs around their letter), a glyph noted with other letters, and a
 * right-to-left word with marks above or below (each mark is a piece of its own in the file, and the
 * readers put the pieces in another order). Those glyphs are drawn with the font's silent twin -
 * name(f, true): a font object without those letters - as MuPDF mixes the marked text with the letters it knows. MuPDF and
 * PDFium each read such a group once (0.15 B4; a whole line marked so was read twice by PDFium).
 */
export function lineOps(line: Line, x: number, y: number, size: number, name: (f: FontRef, silent?: boolean) => string, slant?: (f: FontRef) => boolean, says?: (f: FontRef, gid: number, u: string, silent?: boolean) => string): string[] {
  if (!line.glyphs.length) return [];
  const ops: string[] = [];
  let cur = '';
  const font = (f: FontRef, silent: boolean) => { const n = name(f, silent); if (n !== cur) { cur = n; ops.push(`/${n} ${f3(size)} Tf`); } };
  const show = (run: Glyph[]) => `1 0 ${slant?.(run[0].f) ? SLANT : 0} 1 ${f5(x + (run[0].x + run[0].dx) * size)} ${f5(y + run[0].dy * size)} Tm [${tj(run, x, size)}] TJ`;
  // right to left: drawn left to right, marked as reversed - text extraction and search then
  // read the words the right way round (as PDF programs expect it, PDF 1.4 "ReversedChars")
  const put = (rtl: boolean, op: string) => ops.push(rtl ? `/ReversedChars BMC ${op} EMC` : op);
  const all = says && marking ? pieces(line.glyphs, says) : [{ g: line.glyphs, text: '' }];
  for (const p of all) {
    const g = p.g;
    if (p.text) {
      // (a line's first from the left being a mark, MuPDF took it for the end of the line above: a space
      // before it, which is after it - at the line's end - as read)
      const text = (p === all[0] && MARK.test(p.text[0]) ? ' ' : '') + p.text;
      let hex = 'feff';
      for (let k = 0; k < text.length; k++) hex += hex4(text.charCodeAt(k));
      font(g[0].f, true);
      // one piece for the glyphs on the baseline (in pieces, a gap was read into the group), marks with
      // an offset after it
      // (MuPDF gives each letter of the text the place of one glyph, a mark no width, and reads a space or
      // a line break where they do not follow: glyphs of no width stand in for the marks, and for the
      // letters more than there are glyphs)
      const none = blankOf(g[0].f), noneAdv = fileAdv(g[0].f, none);
      const base = g.filter((gl) => gl.dy === 0), flat: Glyph[] = [];
      let pen = (base[0] || g[0]).x, k = 0, before = '';
      for (const ch of text) {
        if (k < base.length && !NSM.test(ch) && ch !== ' ') { flat.push(base[k]); pen = base[k].x + base[k].adv; k++; }
        else {
          // (the same letter twice at one place counts as drawn twice, bold: 0.12 em on)
          if (ch === before) pen += 0.12;
          flat.push({ ...g[0], gid: none, x: pen - noneAdv, dx: 0, dy: 0 });
        }
        before = ch;
      }
      flat.push(...base.slice(k));
      // (MuPDF takes a text's direction from what the glyphs are said to be, not from the marked text: in
      // the twin's list they are the right-to-left mark)
      if (g[0].rtl) for (const gl of [...flat, ...g]) says!(gl.f, gl.gid, '\u200f', true);
      const runs = [flat, ...g.filter((gl) => gl.dy !== 0).map((gl) => [gl])];
      put(g[0].rtl, `/Span <</ActualText <${hex}>>> BDC ${runs.map(show).join(' ')} EMC`);
    } else {
      for (let i = 0; i < g.length;) {
        // a run: same font, same direction, no vertical offset (marks with an offset stand alone)
        let j = i + 1;
        if (g[i].dy === 0) while (j < g.length && g[j].f === g[i].f && g[j].rtl === g[i].rtl && g[j].dy === 0) j++;
        font(g[i].f, false);
        put(g[i].rtl, show(g.slice(i, j)));
        i = j;
      }
    }
  }
  return ops;
}

/** a glyph that shows nothing: one with no width and no shape (by its letter, else one of the first three,
 *  which are kept for this), or the space. No width alone says nothing of it: the joiners are an upright
 *  stroke or a cross in most fonts - a line was drawn at every Arabic mark (D1) */
const blanks = new WeakMap<FontRef, number>();
function blankOf(f: FontRef): number {
  let g = blanks.get(f);
  if (g === undefined) {
    const empty = (k: number) => k > 0 && f.mu.advanceGlyph(k) === 0 && f.hb.glyphToPath(k) === '';
    g = [...[0x200b, 0x2060, 0xfeff, 0x200c, 0x200d, 0x34f].map((cp) => f.mu.encodeCharacter(cp)), 1, 2].find(empty) ?? f.mu.encodeCharacter(0x20);
    blanks.set(f, g);
  }
  return g;
}

/** a line's glyphs cut where they must be marked with their text (`text`, as read left to right; '':
 *  the fonts' lists say it) */
function pieces(g: Glyph[], says: (f: FontRef, gid: number, u: string) => string): { g: Glyph[]; text: string }[] {
  const out: { g: Glyph[]; text: string }[] = [];
  const same = (a: Glyph, b: Glyph) => a.f === b.f && a.rtl === b.rtl;
  for (let i = 0; i < g.length;) {
    let e = i + 1, text = '';
    const word = (k: number) => g[k].rtl && !isSpace(g[k].u);
    if (word(i)) while (e < g.length && same(g[i], g[e]) && word(e)) e++;
    if (g.slice(i, e).some((x) => x.rtl && x.dy !== 0)) text = g.slice(i, e).map(glyphText).join('');
    else {
      e = i + 1;
      while (e < g.length && same(g[i], g[e]) && g[e].c === g[i].c) e++;
      const u = e === i + 1 ? glyphText(g[i]) : '';
      if (!u || says(g[i].f, g[i].gid, u) !== u) text = e === i + 1 ? u : g[i].rtl ? [...g.slice(i, e).map((x) => x.u).join('')].reverse().join('') : g.slice(i, e).map((x) => x.u).join('');
    }
    // (a joiner or non-joiner after it goes with the group: PDFium read a space before one on its own)
    if (text && !g[i].rtl) while (e < g.length && same(g[i], g[e]) && /^\p{Cf}+$/u.test(g[e].u)) text += g[e++].u;
    const last = out[out.length - 1];
    if (!text && last && !last.text) last.g.push(...g.slice(i, e)); else out.push({ g: g.slice(i, e), text });
    i = e;
  }
  return out;
}

/** a ToUnicode CMap: glyph id -> the letters it stands for (copy / search give real letters) */
export function toUnicodeCMap(map: Map<number, string>): string {
  const entries = [...map.entries()].filter(([, u]) => u).sort((a, b) => a[0] - b[0]);
  const out = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def', '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange'];
  for (let i = 0; i < entries.length; i += 100) {
    const part = entries.slice(i, i + 100);
    out.push(`${part.length} beginbfchar`);
    for (const [g, u] of part) { let h = ''; for (let k = 0; k < u.length; k++) h += hex4(u.charCodeAt(k)); out.push(`<${hex4(g)}> <${h}>`); }
    out.push('endbfchar');
  }
  out.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
  return out.join('\n');
}
