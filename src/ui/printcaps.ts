// What the Print panel remembers for each printer (0.15.1, P2). Up to 0.15.0 the panel kept one paper,
// one "Sides" and one colour for all printers: picking the network copier still showed what was last
// used on the small office printer.
//
// What is kept where:
//  - for each printer (settings.print.printers[name]): the paper, sides and colour last printed with
//    on it;
//  - for all printers (settings.print): what is about the document - orientation, size, margin,
//    markups, "Send as" - and the paper / sides / colour printed with last on any printer: what a
//    printer nothing was printed on yet starts with (as up to 0.15.0);
//  - the printer itself: for this run only (main process), unless Windows' default printer has been
//    changed since it was chosen.
// (0.15.1 also read each printer's own papers, sides, colour and defaults from Windows - through
// PowerShell, which endpoint security software (Sophos "Lockdown") answers by closing the app: Ctrl+P
// closed it on company PCs. Taken out in 0.15.2: the panel offers every paper, sides and colour, as
// up to 0.15.0. Trays, quality and finishing stay with the printer's own preferences.)
import { PAPERS } from '../engine/printlayout';

export type Duplex = 'simplex' | 'longEdge' | 'shortEdge';
/** what was chosen for one printer (0.15.1 kept only some of the three: the rest from the seed) */
export interface PrinterChoice { paper?: string; duplex?: Duplex; color?: boolean }

/** at most this many printers remembered (the settings file stays small) */
const KEEP_PRINTERS = 40;
const DUPLEX: Duplex[] = ['simplex', 'longEdge', 'shortEdge'];
const paperOk = (p: unknown): p is string => typeof p === 'string' && (p === 'page' || PAPERS.some((x) => x.name === p));

/** what the panel shows for a printer, field by field: what was printed with on it, else what was
 *  printed with last on any printer (`seed`: settings.print's single values), else A4, one-sided, colour */
export function choiceFor(saved: PrinterChoice | null | undefined, seed: PrinterChoice | null | undefined): Required<PrinterChoice> {
  const pick = <K extends keyof PrinterChoice>(k: K, ok: (v: unknown) => boolean, d: Required<PrinterChoice>[K]): Required<PrinterChoice>[K] =>
    (ok(saved?.[k]) ? saved![k] : ok(seed?.[k]) ? seed![k] : d) as Required<PrinterChoice>[K];
  return {
    paper: pick('paper', paperOk, 'A4'),
    duplex: pick('duplex', (v) => DUPLEX.includes(v as Duplex), 'simplex'),
    color: pick('color', (v) => typeof v === 'boolean', true),
  };
}

/** the per-printer memory after a print on `printer`: its paper, sides and colour (the one printed on
 *  last goes last: the oldest are dropped first, past 40 printers) */
export function rememberFor(all: Record<string, PrinterChoice> | undefined, printer: string, chosen: Required<PrinterChoice>): Record<string, PrinterChoice> {
  const out: Record<string, PrinterChoice> = { ...(all || {}) };
  if (!printer) return out;
  delete out[printer];
  out[printer] = { paper: chosen.paper, duplex: chosen.duplex, color: chosen.color };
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
