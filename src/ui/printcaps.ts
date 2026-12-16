// The printer's own settings in the Print panel (0.15.1, P2). Up to 0.15.0 the panel kept one paper,
// one "Sides" and one colour for all printers: picking the network copier still showed what was last
// used on the small office printer, and never the copier's own defaults (its black & white, its A3).
//
// What is kept where:
//  - for each printer (settings.print.printers[name]): paper, sides and colour - and only where the
//    person chose something other than that printer's own default, so a default changed later in
//    Windows (Printing preferences) is followed for everything not chosen here;
//  - for all printers (settings.print): what is about the document - orientation, size, margin,
//    markups, "Send as";
//  - the printer itself: for this run only (main process), unless Windows' default printer has been
//    changed since it was chosen.
// Trays, quality and finishing stay with the printer's own preferences (Electron can't ask for a tray).
import { PAPERS } from '../engine/printlayout';

export type Duplex = 'simplex' | 'longEdge' | 'shortEdge';
export interface PaperSize { name: string; w: number; h: number }
/** what main's print:caps answers (electron/winprint.cjs parseCaps); sizes in points */
export interface PrinterCaps {
  papers: PaperSize[];
  paper: PaperSize | null;
  trays?: string[];
  tray?: string | null;
  canDuplex: boolean | null;
  canColor: boolean | null;
  duplex: Duplex | null;
  color: boolean | null;
}
/** what was chosen for one printer (only where it differs from the printer's default) */
export interface PrinterChoice { paper?: string; duplex?: Duplex; color?: boolean }
export interface PrinterView { papers: string[]; canDuplex: boolean; canColor: boolean }

/** at most this many printers remembered (the settings file stays small) */
const KEEP_PRINTERS = 40;
/** a paper of the list the size of `p` (either way round, within 2 mm) */
const same = (a: { w: number; h: number }, b: { w: number; h: number }) => {
  const tol = (2 * 72) / 25.4;
  return Math.abs(Math.min(a.w, a.h) - Math.min(b.w, b.h)) <= tol && Math.abs(Math.max(a.w, a.h) - Math.max(b.w, b.h)) <= tol;
};
const paperOf = (p: { w: number; h: number } | null | undefined) => (p ? PAPERS.find((x) => same(x, p))?.name ?? null : null);

/** what the panel offers for this printer: its papers (of the panel's list), two-sided, colour.
 *  Not known (not Windows, or not read yet): everything, as before */
export function viewOf(caps: PrinterCaps | null | undefined): PrinterView {
  const all = PAPERS.map((x) => x.name);
  if (!caps) return { papers: all, canDuplex: true, canColor: true };
  const takes = PAPERS.filter((x) => caps.papers.some((p) => same(x, p))).map((x) => x.name);
  return { papers: takes.length ? takes : all, canDuplex: caps.canDuplex !== false, canColor: caps.canColor !== false };
}

/** the printer's own defaults, as the panel's values */
export function defaultsOf(caps: PrinterCaps | null | undefined): Required<PrinterChoice> {
  const v = viewOf(caps);
  const own = paperOf(caps?.paper);
  const paper = own && v.papers.includes(own) ? own : v.papers.includes('A4') ? 'A4' : v.papers[0];
  return {
    paper,
    duplex: v.canDuplex ? caps?.duplex ?? 'simplex' : 'simplex',
    color: v.canColor ? caps?.color ?? true : false,
  };
}

/** what the panel shows for a printer: what was chosen for it (where it still can be), else its defaults */
export function choiceFor(caps: PrinterCaps | null | undefined, saved?: PrinterChoice | null): Required<PrinterChoice> {
  const v = viewOf(caps);
  const d = defaultsOf(caps);
  return {
    paper: saved?.paper && (saved.paper === 'page' || v.papers.includes(saved.paper)) ? saved.paper : d.paper,
    duplex: v.canDuplex && saved?.duplex ? saved.duplex : d.duplex,
    color: v.canColor && typeof saved?.color === 'boolean' ? saved.color : d.color,
  };
}

/** the per-printer memory after a print: what differs from the printer's own default is kept,
 *  the rest dropped (its default, now and if it is changed later). Defaults not known: all kept. */
export function rememberFor(all: Record<string, PrinterChoice> | undefined, printer: string, caps: PrinterCaps | null | undefined, chosen: Required<PrinterChoice>): Record<string, PrinterChoice> {
  const out: Record<string, PrinterChoice> = { ...(all || {}) };
  if (!printer) return out;
  delete out[printer];
  const d = caps ? defaultsOf(caps) : null;
  const mine: PrinterChoice = {};
  if (!d || chosen.paper !== d.paper) mine.paper = chosen.paper;
  if (!d || chosen.duplex !== d.duplex) mine.duplex = chosen.duplex;
  if (!d || chosen.color !== d.color) mine.color = chosen.color;
  // (the one used last goes last: the oldest are dropped first)
  if (Object.keys(mine).length) out[printer] = mine;
  const names = Object.keys(out);
  for (const n of names.slice(0, Math.max(0, names.length - KEEP_PRINTERS))) delete out[n];
  return out;
}

/** the printer the panel opens on: the one picked in it already; else the one chosen earlier in
 *  this run - unless Windows' default printer was changed since; else Windows' default; else the first */
export function pickPrinter(list: { name: string; isDefault: boolean }[], cur: string, session: { name: string; def: string } | string | null | undefined): string {
  if (cur && list.some((x) => x.name === cur)) return cur;
  const def = list.find((x) => x.isDefault)?.name ?? '';
  const s = typeof session === 'string' ? { name: session, def } : session;
  if (s?.name && list.some((x) => x.name === s.name) && (!def || !s.def || s.def === def)) return s.name;
  return (list.find((x) => x.isDefault) || list[0])?.name || '';
}
