// Small pure helpers of the dialogs (page lists, where batch results go, typed numbers, PDF
// dates) - kept apart from Dialogs.tsx so they can be tested without a window.
import { t, plain, ltr } from '../i18n';

/** a typed page list in the signs the app reads: an Arabic keyboard's comma, semicolon and digits (Persian
 *  ones too), a long dash or a minus sign; direction marks of a copied example are left out */
export const pageList = (s: string) => plain(s).replace(/[\u200e\u200f\u061c]/g, '').replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15)).replace(/،/g, ',').replace(/؛/g, ';').replace(/[–—−]/g, '-');

/** "1-3, 5, 8-" (also "2 4", "5-3") -> zero-based page indexes, each page once, in the order typed */
export function parseRanges(s: string, n: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (i: number) => { if (!seen.has(i)) { seen.add(i); out.push(i); } };
  for (const part of pageList(s).replace(/\s*-\s*/g, '-').split(/[,;\s]+/)) {
    const tx = part.trim();
    if (!tx) continue;
    const m = tx.match(/^(\d*)-(\d*)$/);
    if (m) {
      let a = m[1] ? parseInt(m[1], 10) : 1, b = m[2] ? parseInt(m[2], 10) : n;
      if (a > b) [a, b] = [b, a];
      for (let i = Math.max(1, a); i <= Math.min(n, b); i++) add(i - 1);
    } else if (/^\d+$/.test(tx)) { const i = parseInt(tx, 10); if (i >= 1 && i <= n) add(i - 1); }
  }
  return out;
}

/** the parts of a typed page list that give no page (PLAN-I18N D6): not understood ("x5"), or not in a file of
 *  n pages ("50", "10-20" in 9). A range that runs past the end ("5-20" in 9) means "to the end": not named. */
export function rangeTrouble(s: string, n: number): { unread: string[]; outside: string[] } {
  const unread: string[] = [], outside: string[] = [];
  for (const part of pageList(s).replace(/\s*-\s*/g, '-').split(/[,;\s]+/)) {
    const tx = part.trim();
    if (!tx) continue;
    const m = tx.match(/^(\d*)-(\d*)$/);
    if (m) {
      let a = m[1] ? parseInt(m[1], 10) : 1, b = m[2] ? parseInt(m[2], 10) : n;
      if (a > b) [a, b] = [b, a];
      if (Math.max(1, a) > Math.min(n, b)) outside.push(tx);
    } else if (/^\d+$/.test(tx)) { const i = parseInt(tx, 10); if (i < 1 || i > n) outside.push(tx); } else unread.push(tx);
  }
  return { unread, outside };
}
/** the line under a page box: what of the list could not be used, or '' (the window's button waits until it is '') */
export function rangeNote(s: string, n: number): string {
  const { unread, outside } = rangeTrouble(s, n);
  return [unread.length ? t('Not understood: {parts}', { parts: ltr(unread.join(', ')) }) : '', outside.length ? t('Not in this file: {parts}', { parts: ltr(outside.join(', ')) }) : ''].filter(Boolean).join(' · ');
}

export type PickWhich ='all' | 'current' | 'view' | 'area' | 'selected' | 'range';
export type PickSubset = 'all' | 'odd' | 'even';

/**
 * The pages a page picker choice means (Print, Search, Rotate), zero-based, in page order (for
 * "Pages…": in the order typed). Odd / even (page numbers, so page 1 is odd) apply to all, selected and
 * typed pages - never to the one page on screen.
 */
export function pickPages(o: { which: PickWhich; range: string; subset: PickSubset; n: number; current: number; selected: number[] }): number[] {
  const { which, n } = o;
  let l: number[];
  if (which === 'all') l = [...Array(Math.max(0, n)).keys()];
  else if (which === 'current' || which === 'view' || which === 'area') return [o.current];
  else if (which === 'selected') l = [...o.selected].sort((a, b) => a - b);
  else l = parseRanges(o.range, n);
  if (o.subset === 'odd') l = l.filter((i) => i % 2 === 0);
  if (o.subset === 'even') l = l.filter((i) => i % 2 === 1);
  return l;
}

/** pages (zero-based) as runs of consecutive pages [from, to), at most `max` each - what the
 *  engine's find takes (search in chosen pages, 14.2) */
export function piecesOf(pages: number[], max = 40): [number, number][] {
  const a = [...new Set(pages)].sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (const p of a) {
    const last = out[out.length - 1];
    if (last && last[1] === p && last[1] - last[0] < max) last[1] = p + 1;
    else out.push([p, p + 1]);
  }
  return out;
}

/** [0,1,2,5] -> "1-3, 6" */
export const toRanges = (ps: number[]) => {
  const a = [...new Set(ps)].sort((x, y) => x - y), out: string[] = [];
  for (let i = 0; i < a.length; ) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(i === j ? String(a[i] + 1) : `${a[i] + 1}-${a[j] + 1}`); i = j + 1; }
  return out.join(', ');
};

/**
 * A number typed by a person: "2,5" is 2.5 (a decimal comma), "1:" style junk, "Infinity" and
 * anything outside [min, max] is null.
 */
export function typedNumber(s: string, min = 0, max = Infinity): number | null {
  const tx = s.trim().replace(/\s+/g, '');
  // (one comma and no point: a decimal comma; otherwise commas are thousands)
  const x = /^[^.]*,[^,.]*$/.test(tx) && !/^\d{1,3},\d{3}$/.test(tx) ? tx.replace(',', '.') : tx.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(x)) return null;
  const v = Number(x);
  return Number.isFinite(v) && v > min && v <= max ? v : null;
}

/** a PDF date ("D:20230615093000+04'00'") as people write it: "15 Jun 2023, 09:30"; anything else as it is */
export function pdfDate(s: string | undefined): string {
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec((s || '').trim());
  if (!m) return s || '';
  const mon = [t('Jan'), t('Feb'), t('Mar'), t('Apr'), t('May'), t('Jun'), t('Jul'), t('Aug'), t('Sep'), t('Oct'), t('Nov'), t('Dec')][Number(m[2] || 1) - 1];
  if (!mon) return s || '';
  const day = t('{day} {month} {year}', { day: Number(m[3] || 1), month: mon, year: m[1] });
  return m[4] ? t('{date}, {time}', { date: day, time: `${m[4]}:${m[5] || '00'}` }) : day;
}

// ---------------------------------------------------------------- where batch results go

export type OutMode = 'suffix' | 'folder' | 'replace';

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const dirName = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
const joinPath = (d: string, f: string) => d.replace(/[\\/]+$/, '') + (d.includes('\\') ? '\\' : '/') + f;
/** the system the paths belong to ('win32', 'linux', ...): case matters everywhere but on Windows.
 *  The app's info says it (App sets it when the info comes); until then the window's user agent, as
 *  the print dialog reads it - or, outside a window (tests), Node's own */
let pathPlatform = ((): string => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (ua && !/Node\.js/i.test(ua)) return /Windows/i.test(ua) ? 'win32' : /Mac/i.test(ua) ? 'darwin' : 'linux';
  return (globalThis as { process?: { platform?: string } }).process?.platform || 'win32';
})();
export const setPathPlatform = (p: string | null | undefined) => { if (p) pathPlatform = p; };

/** the same file however it is written: \ or /, "." / ".." steps (F16: "C:\\a\\..\\a\\x.pdf" is
 *  "c:/a/x.pdf") and, on Windows only, case (Linux: PLAN.pdf and plan.pdf are two files). The
 *  share's two leading slashes are kept */
export const samePath = (a: string, b: string, platform = pathPlatform) => {
  const n = (p: string) => {
    const unc = /^[\\/]{2}/.test(p);
    const out: string[] = [];
    for (const s of p.replace(/[\\/]+/g, '/').replace(/\/$/, '').split('/')) { if (s === '.') continue; if (s === '..' && out.length > 1) out.pop(); else out.push(s); }
    const q = (unc ? '//' : '') + out.join('/').replace(/^\/+/, '');
    return platform === 'win32' ? q.toLowerCase() : q;
  };
  return n(a) === n(b);
};

/** a new copy (protected, cleaned, the print version) must not be saved over the open PDF itself or
 *  a file open in another tab - its tab would still hold the old document (F16; 0.14.2 fix).
 *  What to say, or null when the name is fine */
export const copyTargetRefused = (target: string, docPath: string | null | undefined, openPaths: string[]): string | null => {
  if (docPath && samePath(target, docPath)) return t('That is the PDF itself – choose another name.');
  if (openPaths.some((x) => samePath(target, x))) return t('That file is open in another tab – choose another name.');
  return null;
};

export interface OutPlan {
  /** nothing can start: what to change first */
  problem: string | null;
  /** where each file's result goes */
  out: Map<string, string>;
  /** files left out, and why */
  skip: Map<string, string>;
}

/**
 * Where each batch result is written. Never over an original unless "Replace the originals" was
 * chosen: an empty addition to the name, or the originals' own folder, would have put each
 * result in its original's place with no copy kept. Never over another file of the list, nor
 * over a file open in a tab (the tab would not know, and its next save would put the old
 * contents back). Two files of the same name going into one folder - or a name that is
 * another file of the list - get " (2)", " (3)"...
 */
export function planOutputs(files: string[], mode: OutMode, suffix: string, folder: string, open: string[] = []): OutPlan {
  const out = new Map<string, string>(), skip = new Map<string, string>();
  if (mode === 'suffix') {
    if (!suffix.trim()) return { problem: t('Type something to add to the names, e.g. " (new)" - with nothing added, each result would take its original\'s place. To do that, choose "Replace the originals".'), out, skip };
    if (/[\\/:*?"<>|]/.test(suffix)) return { problem: t('What is added to the names can\'t contain \\ / : * ? " < > |'), out, skip };
  }
  if (mode === 'folder' && !folder) return { problem: t('Choose the folder for the new files.'), out, skip };
  const taken: string[] = [];
  for (const f of files) {
    if (mode === 'folder' && samePath(dirName(f), folder)) { skip.set(f, t('it is in that folder already - choose another folder')); continue; }
    const name = baseName(f).replace(/\.pdf$/i, '');
    let tp = mode === 'replace' ? f : mode === 'folder' ? joinPath(folder, name + '.pdf') : joinPath(dirName(f), name + suffix + '.pdf');
    if (mode !== 'replace') for (let k = 2; [...taken, ...files].some((x) => samePath(x, tp)); k++) tp = joinPath(dirName(tp), `${name}${mode === 'suffix' ? suffix : ''} (${k}).pdf`);
    if (open.some((x) => samePath(x, tp))) { skip.set(f, mode === 'replace' ? t('"{name}" is open - close it first, or save the result next to it', { name: baseName(tp) }) : t('"{name}" is open - close it first', { name: baseName(tp) })); continue; }
    taken.push(tp);
    out.set(f, tp);
  }
  return { problem: null, out, skip };
}

/** names made different from each other: "Notes", "Notes (2)", "Notes (3)" (case doesn't count) */
export function uniqueNames(names: string[]): string[] {
  const seen: string[] = [];
  return names.map((n) => {
    let x = n;
    for (let k = 2; seen.includes(x.toLowerCase()); k++) x = `${n} (${k})`;
    seen.push(x.toLowerCase());
    return x;
  });
}

/** printed sheets of paper: two-sided puts two pages on each (a copy starts on a new sheet when collated) */
export function paperSheets(pages: number, copies: number, collate: boolean, twoSided: boolean): number {
  if (!twoSided) return pages * copies;
  return collate ? copies * Math.ceil(pages / 2) : Math.ceil((pages * copies) / 2);
}

/** the key event as enterPrints needs it (a KeyboardEvent, or a test's stand-in) */
export interface EnterKey {
  key: string; target: EventTarget | null; defaultPrevented?: boolean; isComposing?: boolean; repeat?: boolean;
  ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean;
}
/**
 * (0.15.1, P3) Enter in a dialog runs its default button (Print) - unless Enter already means
 * something where the keyboard is: a button (Enter presses that one: Cancel, Save as PDF), a
 * dropdown list (it picks from the list - never printed with a list open), a text area, a link.
 * In a number box Enter takes what was typed: printed only when it is a number the box accepts (the
 * value used is the one shown). In a text box (the pages to print) Enter prints: no box of the Print
 * panel uses it for anything else. With Ctrl / Alt / Shift, held down, or while an input method is
 * composing: nothing. `host`: the dialog's selector (the focus on the page itself counts as in it).
 */
export function enterPrints(e: EnterKey, host: string): boolean {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return false;
  const el = e.target as (HTMLElement & Partial<HTMLInputElement>) | null;
  const tag = String(el?.tagName || '').toUpperCase();
  if (!el || tag === 'BODY' || tag === 'HTML') return true;
  if (!el.closest?.(host)) return false;
  if (tag === 'SELECT' || tag === 'BUTTON' || tag === 'TEXTAREA' || tag === 'A' || el.isContentEditable) return false;
  if (el.getAttribute?.('role') === 'button' || el.getAttribute?.('role') === 'listbox' || el.getAttribute?.('aria-expanded') === 'true') return false;
  if (tag === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    if (['button', 'submit', 'reset', 'file', 'color', 'image'].includes(type)) return false;
    if (type === 'number') {
      const v = el.validity;
      if (String(el.value ?? '').trim() === '' || v?.badInput || v?.rangeUnderflow || v?.rangeOverflow) return false;
    }
  }
  return true;
}
