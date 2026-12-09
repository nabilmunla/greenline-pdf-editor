/// <reference types="node" />
// File access for the engines (they run as Node processes): PDFs are read on demand -
// only the bytes a page needs - so a 300 MB file costs a few MB of memory, not 300 MB.
//
// A source is bytes, or a file on disk, optionally "a file plus changes": the first `size`
// bytes of `path` followed by the bytes of `delta` (MuPDF's incremental save of the open
// document = the original file + appended changes, so only the appended part is written).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { t } from '../i18n';

/** mtime: the base file as it was when the changes (delta) were written against it - a file saved
 *  over in between is refused (its start is not what the changes belong to) */
export interface FileSrc { path: string; size?: number; delta?: string; mtime?: number; extra?: ExtraPart[] }
/**
 * More parts after the file (and its changes): what the drawing engines see on top of the
 * document - heavy pages' merged line work (display only, never saved): stream files written
 * once, and small pieces (object headers, the page objects, the cross-reference) inline.
 */
export type ExtraPart = { path: string; size: number } | { bytes: Uint8Array };
export type Src = Uint8Array | FileSrc;
export const isFileSrc = (s: unknown): s is FileSrc => !!s && typeof s === 'object' && !ArrayBuffer.isView(s) && typeof (s as FileSrc).path === 'string';

/** what the engines read a document from (no file system in the engines themselves) */
export interface Reader { readonly size: number; read(buf: Uint8Array, off: number, len: number, pos: number): number; close(): void }

interface Part { fd: number; start: number; len: number; buf?: Uint8Array }

/** a source read in pieces; several files back to back */
export class VFile implements Reader {
  readonly parts: Part[] = [];
  readonly size: number;
  /** the file (the base, when there are changes after it) as it was when opened - from the open
   *  handle itself, so it describes exactly the bytes read (a stat by name taken later could
   *  describe a file another program had saved meanwhile) */
  readonly opened: { size: number; mtime: number };
  /** the last bytes of that file as read when opened (changedUnder - 0.14.3 fix) */
  private tail: Uint8Array = new Uint8Array(0);
  private closed = false;
  constructor(src: FileSrc) {
    const fds: number[] = [];
    try {
      const a = fs.openSync(src.path, 'r');
      fds.push(a);
      const st = fs.fstatSync(a);
      const full = st.size;
      this.opened = { size: st.size, mtime: st.mtimeMs };
      this.tail = tailAt(a, st.size);
      if (src.delta && src.mtime != null && Math.abs(st.mtimeMs - src.mtime) > 1) throw new Error(t('The file was changed meanwhile'));
      // (a base shorter than the changes were written against: something else was saved there -
      // the changes would be spliced in at the wrong place)
      if (src.delta && src.size != null && full < src.size) throw new Error(t('The file was changed meanwhile'));
      const baseLen = src.delta ? Math.min(full, src.size ?? full) : full;
      this.parts.push({ fd: a, start: 0, len: baseLen });
      let at = baseLen;
      if (src.delta) {
        const b = fs.openSync(src.delta, 'r');
        fds.push(b);
        const len = fs.fstatSync(b).size;
        this.parts.push({ fd: b, start: at, len });
        at += len;
      }
      for (const x of src.extra ?? []) {
        if ('bytes' in x) { this.parts.push({ fd: -1, start: at, len: x.bytes.length, buf: x.bytes }); at += x.bytes.length; continue; }
        const f = fs.openSync(x.path, 'r');
        fds.push(f);
        // (a part shorter than said: the copy is broken - refused, as a changed base is)
        if (fs.fstatSync(f).size < x.size) throw new Error(t('A drawing part is missing ({name})', { name: path.basename(x.path) }));
        this.parts.push({ fd: f, start: at, len: x.size });
        at += x.size;
      }
    } catch (e) {
      for (const f of fds) try { fs.closeSync(f); } catch { /* */ }
      throw e;
    }
    this.size = this.parts.reduce((s, p) => s + p.len, 0);
  }
  /**
   * The file was rewritten in place by another program while open here (0.14.3 fix): the handle
   * now reads the new bytes at the old offsets - anything made from it is a damaged file. A file
   * saved over the usual way (a new file put at its name) is not seen here: the handle still reads
   * the old one. Only touched (same bytes, new time): not changed.
   */
  changedUnder(): boolean {
    if (this.closed) return false;
    const fd = this.parts[0].fd;
    const st = fs.fstatSync(fd);
    if (st.size !== this.opened.size) return true;
    if (Math.abs(st.mtimeMs - this.opened.mtime) <= 1) return false;
    const now = tailAt(fd, st.size);
    return now.length !== this.tail.length || now.some((b, i) => b !== this.tail[i]);
  }
  /** read len bytes at pos into buf[off..]; returns bytes read (short only at the end) */
  read(buf: Uint8Array, off: number, len: number, pos: number): number {
    if (this.closed) return 0;
    let done = 0;
    for (const p of this.parts) {
      if (done >= len) break;
      const at = pos + done;
      if (at >= p.start + p.len || at < p.start) continue;
      const want = Math.min(len - done, p.start + p.len - at);
      let got = 0;
      if (p.buf) { buf.set(p.buf.subarray(at - p.start, at - p.start + want), off + done); got = want; }
      while (got < want) {
        const n = fs.readSync(p.fd, buf, off + done + got, want - got, at - p.start + got);
        if (n <= 0) break; // file shorter than expected
        got += n;
      }
      done += got;
      if (got < want) break;
    }
    return done;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.parts) if (p.fd >= 0) try { fs.closeSync(p.fd); } catch { /* already closed */ }
  }
}

/** the last 4096 bytes of an open file of `size` bytes */
function tailAt(fd: number, size: number): Uint8Array {
  const n = Math.min(4096, size);
  const b = new Uint8Array(n);
  let got = 0;
  while (got < n) { const r = fs.readSync(fd, b, got, n - got, size - n + got); if (r <= 0) break; got += r; }
  return b.subarray(0, got);
}

export const workDir = () => path.join(os.tmpdir(), 'PDF Editor', 'work');

let tmpSeq = 0;
/** a fresh temp file path (its folder exists) */
export function tempPath(name = 'file.pdf'): string {
  const d = path.join(workDir(), process.pid + '-' + Date.now().toString(36) + '-' + (++tmpSeq));
  fs.mkdirSync(d, { recursive: true });
  return path.join(d, name.replace(/[\\/:*?"<>|]/g, '_'));
}

/** write a view (e.g. straight out of the engine's memory) in pieces - no extra copy */
export function writeView(p: string, view: Uint8Array, from = 0) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const fd = fs.openSync(p, 'w');
  try {
    const CH = 16 << 20;
    for (let o = from; o < view.length; o += CH) {
      const end = Math.min(view.length, o + CH);
      let w = o;
      while (w < end) w += fs.writeSync(fd, view, w, end - w);
    }
  } finally { fs.closeSync(fd); }
}

/** remove temp files we made (only inside our work folder) */
export function removeTemp(paths: string[]) {
  const root = path.resolve(workDir()) + path.sep;
  for (const p of paths) {
    if (!p) continue;
    const f = path.resolve(p);
    if (!f.startsWith(root)) continue;
    try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch { /* still open somewhere: cleaned at next start */ }
  }
}

export function statOf(p: string): { size: number; mtime: number } | null {
  try { const s = fs.statSync(p); return { size: s.size, mtime: s.mtimeMs }; } catch { return null; }
}
