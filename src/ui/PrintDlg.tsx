// Print: our own panel (printer, pages, paper, size, markups) with a true preview of each sheet.
import type { Rect } from '../engine/mu';
// The engine makes the file for the printer (each page already placed on its sheet, vector),
// Chromium's PDF engine sends it to the printer.
import { NumIn } from './numin';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, type Toast } from './Modal';
import { Ico } from './icons';
import { gcc } from './api';
import { editor, mu, muFile, muBatch, muBatchCancel } from './engines';
import { fileArg, type FileRef } from '../engine/rpc';
import type { FileSpec, PdfDoc } from './doc';
import { t, tn, tc } from '../i18n';
import { T } from '../i18n/T';

/** the printer driver's own preferences window exists only on Windows */
const WINDOWS = /Windows/i.test(navigator.userAgent);
import { PAPERS, paperName, sheetLayout, PRINT_BIG, printShare, type PrintOpts } from '../engine/printlayout';
import { toRanges, paperSheets, copyTargetRefused, pickPages, rangeNote, enterPrints } from './dlgutil';
import { PagePick } from './PagePick';
import { choiceFor, pickPrinter, rememberFor, viewOf, type PrinterCaps, type PrinterChoice } from './printcaps';
import { handOff, handoffRunning } from './printjobs';

export interface PrintSettings {
  /** (up to 0.8.5: the printer used last, offered at every start - now only for the run it was
   *  chosen in, kept by the main process; a saved one is ignored) */
  printer?: string;
  /** (0.15.1) paper, sides and colour chosen for each printer - only where they differ from that
   *  printer's own defaults (see printcaps.ts). The single paper / duplex / color below were kept
   *  for all printers up to 0.15.0: no longer used */
  printers?: Record<string, PrinterChoice>;
  paper?: string; // a PAPERS name, or 'page' (each page on a sheet of its own size)
  orient?: PrintOpts['orient'];
  scale?: PrintOpts['scale'];
  pct?: number;
  marginMm?: number;
  markups?: boolean;
  color?: boolean;
  duplex?: 'simplex' | 'longEdge' | 'shortEdge';
  /** sheets as they are, as pictures, or pictures only for the heavy ones (auto) */
  send?: 'auto' | 'vector' | 'picture';
}

interface Props {
  doc: PdfDoc;
  /** the files open in this window's tabs: never written over by Save as PDF */
  openPaths: string[];
  page: number;
  /** an area marked with the Snapshot tool on that page: offered first ("The marked area") */
  area?: Rect | null;
  pageSel: number[];
  settings: PrintSettings;
  save(s: PrintSettings): void;
  close(): void;
  toast(t: string, k?: Toast['kind'], a?: Toast['action'], ms?: number): number;
  /** ends a busy note (the print handed over in the background); without it a short note instead */
  endToast?(id: number, text?: string, kind?: Toast['kind']): void;
  fail(e: unknown): void;
}

type Which = 'all' | 'current' | 'view' | 'area' | 'selected' | 'range';
interface Printer { name: string; displayName: string; description: string; isDefault: boolean; status: number }

const MM = 72 / 25.4;
/** a print past this share of the file is made by the batch engine (PLAN 10.12; tests lower it:
 *  localStorage pdfed-print-big, bytes) */
const printBigFrom = () => { try { return Number(localStorage.getItem('pdfed-print-big')) || PRINT_BIG; } catch { return PRINT_BIG; } };
/** 0:42 */
const secs = (ms: number) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export function PrintDlg(p: Props) {
  const { doc } = p;
  const n = doc.pages.length;
  const S = p.settings;
  const [printers, setPrinters] = useState<Printer[] | null>(null);
  const [printer, setPrinter] = useState('');
  const [copies, setCopies] = useState(1);
  const [collate, setCollate] = useState(true);
  const [which, setWhich] = useState<Which>(p.area ? 'area' : p.pageSel.length > 1 ? 'selected' : 'all');
  const [range, setRange] = useState(() => `${p.page + 1}`);
  const [subset, setSubset] = useState<'all' | 'odd' | 'even'>('all');
  const [reverse, setReverse] = useState(false);
  const [markups, setMarkups] = useState(S.markups ?? true);
  // (paper, colour and sides are the printer's: set once it is known - its own defaults, or what
  // was chosen for it; up to 0.15.0 one set for all printers, from the printer used last)
  const [paper, setPaper] = useState('A4');
  const [orient, setOrient] = useState<PrintOpts['orient']>(S.orient || 'auto');
  const [scale, setScale] = useState<PrintOpts['scale']>(S.scale || 'fit');
  const [pct, setPct] = useState(S.pct || 100);
  const [marginMm, setMarginMm] = useState(S.marginMm ?? 5);
  const [color, setColor] = useState(true);
  const [duplex, setDuplex] = useState<NonNullable<PrintSettings['duplex']>>('simplex');
  const [send, setSend] = useState<NonNullable<PrintSettings['send']>>(S.send || 'auto');
  /** Cancel pressed while the pictures are being made (or a big print file is) */
  const stop = useRef(false);
  /** the busy note shown now is a step Cancel can stop (the notes are translated: they can't be told by their words) */
  const stoppable = useRef(false);
  /** the batch engine's print job under way (a big selection): Cancel stops it there */
  const bigJob = useRef<string | null>(null);
  /** when the current step started (the busy note counts the seconds: a long hand-over to the
   *  printer looked like nothing was happening) */
  const [since, setSince] = useState(0);
  const [, tick] = useState(0);
  const [sheet, setSheet] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (!busy) return; const t = window.setInterval(() => tick((x) => x + 1), 1000); return () => window.clearInterval(t); }, [busy]);
  const view = doc.visRects.get(p.page) ?? null;

  useEffect(() => {
    // the printer chosen earlier in this run (unless Windows' default was changed since), else Windows' default printer
    void Promise.all([gcc.printers(), gcc.sessionPrinter().catch(() => null)]).then(([l, last]) => {
      setPrinters(l);
      setPrinter((cur) => pickPrinter(l, cur, last));
    }).catch(() => {});
  }, []);

  // the picked printer's own papers, sides and colour, and its defaults (read from Windows: a few
  // seconds for some drivers). Shown: what was chosen for that printer, else its defaults - for
  // each printer picked, never the one before's (P2). undefined: being read; null: not known.
  const [caps, setCaps] = useState<PrinterCaps | null | undefined>(undefined);
  /** what was changed by hand since this printer was picked: left alone when its settings arrive */
  const touched = useRef(new Set<'paper' | 'duplex' | 'color'>());
  useEffect(() => {
    if (!printer) return;
    touched.current = new Set();
    const saved = S.printers?.[printer];
    const apply = (c: PrinterCaps | null) => {
      const ch = choiceFor(c, saved);
      if (!touched.current.has('paper')) setPaper(ch.paper);
      if (!touched.current.has('duplex')) setDuplex(ch.duplex);
      if (!touched.current.has('color')) setColor(ch.color);
      // (what the printer can't do is never left chosen)
      const v = viewOf(c);
      if (!v.canDuplex) setDuplex('simplex');
      if (!v.canColor) setColor(false);
    };
    let live = true;
    setCaps(undefined);
    apply(null);
    void gcc.printerCaps(printer).catch(() => null).then((c) => { if (!live) return; setCaps(c); apply(c); });
    return () => { live = false; };
  }, [printer]);
  const choosePaper = (v: string) => { touched.current.add('paper'); setPaper(v); };
  const chooseDuplex = (v: NonNullable<PrintSettings['duplex']>) => { touched.current.add('duplex'); setDuplex(v); };
  const chooseColor = (v: boolean) => { touched.current.add('color'); setColor(v); };
  const can = viewOf(caps);

  // the pages, in print order
  const pages = useMemo(() => {
    const l = pickPages({ which, range, subset, n, current: p.page, selected: p.pageSel });
    return reverse ? l.slice().reverse() : l;
  }, [which, range, subset, reverse, n]);
  // (a typed list with a part that can't be used: named under the box, and nothing printed until it is put right - D6)
  const listBad = which === 'range' && !!rangeNote(range, n);

  const paperDef = PAPERS.find((x) => x.name === paper) || null;
  const opts: PrintOpts = {
    pages, region: which === 'view' ? view : which === 'area' ? p.area ?? null : null,
    paper: paper === 'page' ? null : paperDef, orient, scale, pct, margin: marginMm * MM, markups,
    send, gray: !color,
  };
  /** what is about the document: kept for all printers */
  const layout = (): PrintSettings => ({ printers: S.printers, orient, scale, pct, marginMm, markups, send });
  /** printed: the layout, and paper / sides / colour for this printer (what differs from its defaults) */
  const keep = (): PrintSettings => {
    if (printer) void gcc.sessionPrinter(printer, printers?.find((x) => x.isDefault)?.name ?? '').catch(() => {});
    // (its settings not read yet: what was changed by hand is added to what was kept for it; not
    // readable at all: all three kept for it)
    const now = { paper, duplex, color };
    const kept = caps !== undefined || !printer ? rememberFor(S.printers, printer, caps, now)
      : touched.current.size ? { ...S.printers, [printer]: { ...S.printers?.[printer], ...Object.fromEntries([...touched.current].map((k) => [k, now[k]])) } } : S.printers;
    return { ...layout(), printers: kept };
  };
  useEffect(() => { if (sheet >= pages.length) setSheet(Math.max(0, pages.length - 1)); }, [pages.length]);

  // what the current sheet's page looks like on it
  const cur = pages[sheet];
  const L = cur != null && doc.pages[cur] ? sheetLayout(doc.pages[cur].w, doc.pages[cur].h, opts.region, opts) : null;
  const pageSize = cur != null ? paperName(doc.pages[cur].w, doc.pages[cur].h) : null;
  const sheetName = L ? paperName(L.W, L.H) || `${Math.round(L.W / MM)} × ${Math.round(L.H / MM)} mm` : '';
  const clipped = L && (L.ox < -0.5 || L.oy < -0.5);

  // preview picture (the engine draws exactly what prints)
  const cv = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pv, setPv] = useState({ w: 300, h: 420 });
  const ask = useRef(0);
  // the preview fits the space it has (the dialog follows the window size)
  const [room, setRoom] = useState('');
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth + 'x' + el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const key = JSON.stringify([cur, opts.region, paper, orient, scale, pct, marginMm, markups, color, doc.crev[cur ?? 0], !!busy, room]);
  useEffect(() => {
    if (cur == null || !L) return;
    const el = box.current!;
    const maxW = el.clientWidth - 24, maxH = el.clientHeight - 24;
    const k = Math.min(maxW / L.W, maxH / L.H);
    const w = Math.max(40, Math.round(L.W * k)), h = Math.max(40, Math.round(L.H * k));
    setPv({ w, h });
    const n0 = ++ask.current;
    const d = window.devicePixelRatio || 1;
    const t = window.setTimeout(async () => {
      try {
        const r = await editor.call<{ bmp: ImageBitmap; W: number; H: number; x: number; y: number; s: number } | null>('printSheet', [doc.id, { ...opts, pages: [cur] }, 0, Math.round(Math.max(w, h) * d)]);
        if (n0 !== ask.current || !r || !cv.current) { r?.bmp.close?.(); return; }
        const c = cv.current;
        c.width = Math.round(w * d); c.height = Math.round(h * d);
        const g = c.getContext('2d')!;
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        // Black & white: shown so (the preview was in colour whatever was chosen)
        g.filter = color ? 'none' : 'grayscale(1)';
        g.drawImage(r.bmp, r.x * (c.width / Math.round(r.W * r.s)), r.y * (c.height / Math.round(r.H * r.s)), r.bmp.width * (c.width / Math.round(r.W * r.s)), r.bmp.height * (c.height / Math.round(r.H * r.s)));
        r.bmp.close?.();
        g.filter = 'none';
        // the margin kept clear (fit) - a faint line
        if ((scale === 'fit' || scale === 'shrink') && opts.paper && marginMm > 0) {
          // (the margin as the layout uses it: at most a quarter of the paper's short side)
          const m = L.m * (c.width / r.W);
          g.strokeStyle = 'rgba(30, 120, 140, 0.25)';
          g.setLineDash([4 * d, 4 * d]);
          g.strokeRect(m, m, c.width - 2 * m, c.height - 2 * m);
        }
      } catch { /* the next change asks again */ }
    }, 60);
    return () => window.clearTimeout(t);
  }, [key]);

  const step = (text: string, canStop = false) => { stoppable.current = canStop; setBusy(text); setSince(Date.now()); };
  /**
   * The print file: made by the editing engine from the open document - or, when the pages'
   * share of the file is big, by the batch engine from a copy of it (PLAN 10.12: the print file
   * is a second copy of those pages, and the editing engine would keep the memory it grew to).
   * The copy (drawSnapshot: unsaved changes included) goes when the job ends. A file that needs
   * its password stays in the editing engine (no copy of it on disk) at any size, as before;
   * told to print in parts only if that runs out of memory. null: cancelled.
   */
  const build = async (o: PrintOpts): Promise<FileRef | { bytes: FileRef; pictures: number[] } | null> => {
    const share = printShare(o.pages.length, n, doc.size);
    const limit = printBigFrom();
    // (a password file has no copy on disk, so it stays in the editing engine as before 10.12 at
    // any size - big ones printed before and still do; only if memory really runs out is the
    // person told to print it in parts)
    if (share <= limit || doc.password) {
      try { return await muFile<FileRef | { bytes: FileRef; pictures: number[] }>('printFile', doc.id, o); }
      catch (e) {
        if (!doc.password || !/malloc|realloc|out of memory|memory/i.test(String(e))) throw e;
        const most = Math.max(1, Math.floor((limit / Math.max(1, doc.size)) * n));
        throw new Error(tn(most, 'This file is protected with a password, and {pages} of its pages are too much to print at once. Print it in parts of up to {n} page.', 'This file is protected with a password, and {pages} of its pages are too much to print at once. Print it in parts of up to {n} pages.', { pages: o.pages.length }));
      }
    }
    const job = 'print-' + Math.random().toString(36).slice(2);
    step(tn(o.pages.length, 'Making {n} sheet for a big print…', 'Making {n} sheets for a big print…'), true);
    const src = await mu<FileSpec>('drawSnapshot', doc.id, false);
    const snap = src.delta || src.path;
    bigJob.current = job;
    try {
      if (stop.current) return null;
      // (the layers the window shows other than the file says: the copy knows nothing of them - PLAN 7.8)
      return await muBatch<FileRef | { bytes: FileRef; pictures: number[] }>('printBig', job, fileArg(src.path, { size: src.size, delta: src.delta, mtime: src.mtime }), o, await doc.layerOverlay());
    } catch (e) {
      if (stop.current) return null;
      throw e;
    } finally {
      bigJob.current = null;
      void gcc.dropTemp([snap]).catch(() => {});
    }
  };
  /**
   * The file for the printer (each page on its sheet). Sheets that are heavy for a printer
   * (big scans, dense line work - or all of them, "Pictures") are then made into one picture
   * each by the batch engine, one by one: progress shown, Cancel stops it, the open file stays
   * usable meanwhile. `pictures` = how many went as pictures.
   */
  const make = async (forFile = false): Promise<{ path: string; pictures: number } | null> => {
    const t0 = Date.now();
    // (Save as PDF: sheets as they are unless "Pictures" was chosen - a saved PDF of pictures
    // loses its text and its lines; Auto is about what printers chew on)
    const o = forFile && send === 'auto' ? { ...opts, send: 'vector' as const } : opts;
    const r = await build(o);
    if (!r) return null;
    // (Cancel as the big print's file was finished: nothing goes to the printer)
    if (stop.current) { void gcc.dropTemp(['$file' in r ? r.$file.path : r.bytes.$file.path]).catch(() => {}); return null; }
    if ('$file' in r) { gcc.log(`print: ${pages.length} sheets made in ${Date.now() - t0} ms (${Math.round((r.$file.size ?? 0) / 1024)} KB, as they are)`); return { path: r.$file.path, pictures: 0 }; }
    const vec = r.bytes.$file;
    if (!r.pictures.length) { gcc.log(`print: ${pages.length} sheets made in ${Date.now() - t0} ms (${Math.round((vec.size ?? 0) / 1024)} KB, none heavy)`); return { path: vec.path, pictures: 0 }; }
    const t1 = Date.now();
    // (a sheet at a time, each picture straight to disk - a long job never fills the engine)
    const job = 'print-' + Math.random().toString(36).slice(2);
    await muBatch('printPicBegin', job, { $file: { path: vec.path, size: vec.size } });
    try {
      for (let i = 0; i < r.pictures.length; i++) {
        if (stop.current) return null;
        stoppable.current = true;
        setBusy(t('Making sheet {k} of {n} into a picture…', { k: i + 1, n: r.pictures.length }));
        await muBatch('printPicSheet', job, r.pictures[i], !color);
      }
      if (stop.current) return null;
      stoppable.current = true;
      setBusy(t('Putting the sheets together…'));
      const f = (await muBatch<FileRef>('printPicFinish', job)).$file;
      // (Cancel while it was being written: nothing goes to the printer)
      if (stop.current) { void gcc.dropTemp([f.path]).catch(() => {}); return null; }
      gcc.log(`print: ${pages.length} sheets made in ${t1 - t0} ms, ${r.pictures.length} as pictures in ${Date.now() - t1} ms (${Math.round((vec.size ?? 0) / 1024)} KB -> ${Math.round((f.size ?? 0) / 1024)} KB)`);
      return { path: f.path, pictures: r.pictures.length };
    } finally {
      // (the job let go first: Windows won't delete a file the engine still reads)
      await muBatch('printPicEnd', job).catch(() => {});
      void gcc.dropTemp([vec.path]).catch(() => {});
    }
  };
  /** the same print: this file as it is now, these pages, this printer, these settings */
  const printKey = () => JSON.stringify([doc.id, pages, pages.map((i) => doc.crev[i]), printer, copies, collate, color, duplex, opts.region, paper, orient, scale, pct, marginMm, markups, send]);
  /**
   * Print: the print file is made here (progress, Cancel); then the panel closes and the file is
   * handed to the printer in the background (P1 - up to 0.15.0 the panel waited for Windows to say
   * the job was in the printer's queue: ~170 s on a network copier, and nothing else could be done).
   * A note in the corner says how it went; the same print can't be sent again while it goes.
   */
  const go = async (dialog = false) => {
    if (listBad) return;
    if (!pages.length) { p.toast(t('No pages to print – check the page numbers.'), 'info'); return; }
    const pr = printers?.find((x) => x.name === printer);
    const where = pr?.displayName || printer || t('the printer');
    const key = printKey();
    const still = () => p.toast(t('This print is still being sent to {where} – wait for it before printing it again.', { where }), 'info', undefined, 8000);
    if (handoffRunning(key)) { still(); return; }
    p.save(keep());
    stop.current = false;
    try {
      step(tn(pages.length, 'Preparing {n} page…', 'Preparing {n} pages…'));
      const m = await make();
      if (!m) { setBusy(null); if (stop.current) p.toast(t('The print was stopped.'), 'info'); return; }
      const f = m.path;
      // (the job's paper and orientation: the first sheet's - also with "Same as each page",
      // where it is that page's own size: a print job given no paper size is refused)
      const p0 = doc.pages[pages[0]];
      const first = sheetLayout(p0.w, p0.h, opts.region, opts);
      const job = { deviceName: printer, copies, collate, color, duplex, sheet: { w: first.W, h: first.H }, sheets: pages.length, dialog };
      const how = m.pictures ? (m.pictures === pages.length ? (pages.length === 1 ? t('as a picture') : t('as pictures')) : t('{n} as pictures', { n: m.pictures })) : '';
      const what = copies > 1 ? t('{pages} × {copies}', { pages: tn(pages.length, '{n} page', '{n} pages'), copies }) : tn(pages.length, '{n} page', '{n} pages');
      const started = handOff(key, async () => {
        const t0 = Date.now();
        const r = await gcc.printRun(f, job);
        gcc.log(`print: handed to ${printer || 'the printer'} in ${Date.now() - t0} ms (${r.ok ? 'ok' : r.reason})`);
        return r;
      }, { toast: p.toast, endToast: p.endToast }, {
        busy: dialog ? t('Opening the Windows print dialog…') : t('Sending to the printer…'),
        done: dialog ? t('Sent to the printer.') : how ? t('{what} sent to {where} ({how}).', { what, where, how }) : t('{what} sent to {where}.', { what, where }),
        failed: (reason) => (reason ? t('Printing failed: {reason}.', { reason }) : t('Printing failed.')),
      });
      // (the same print started meanwhile: this file isn't sent a second time)
      if (!started) { void gcc.dropTemp([f]).catch(() => {}); setBusy(null); still(); return; }
      p.close();
    } catch (e) { setBusy(null); p.fail(e); }
  };
  /** the picked printer's own preferences (tray, quality, finishing) - then Print here; where that
   *  window can't open, Windows' print dialog as before */
  const prefs = async () => {
    if (!printer) return;
    stoppable.current = false;
    setBusy(t('Preferences of {name} are open in their own window…', { name: pr?.displayName || printer }));
    let r: { ok: boolean; reason?: string } = { ok: false };
    try { r = await gcc.printPrefs(printer); } catch { r = { ok: false }; }
    setBusy(null);
    if (r.ok) p.toast(t('What you OK in the preferences of {name} applies when you print. Paper, copies, sides and colour are set here.', { name: pr?.displayName || printer }), 'info');
    else await go(true);
  };
  const savePdf = async () => {
    if (!pages.length || listBad) return;
    // (not printed: nothing kept for the printer)
    p.save(layout());
    const to = await gcc.saveDialog({ title: t('Save as PDF (as it would print)'), name: doc.name.replace(/\.pdf$/i, '') + ' (print).pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!to) return;
    // (the open PDF itself: replaced by its print version while its tab still held the old one - F16)
    const no = copyTargetRefused(to, doc.path, p.openPaths);
    if (no) { p.toast(no, 'err'); return; }
    stop.current = false;
    try {
      step(t('Making the PDF…'));
      const m = await make(true);
      if (!m) { setBusy(null); if (stop.current) p.toast(t('Saving the PDF was stopped.'), 'info'); return; }
      await gcc.commit(m.path, to);
      p.close();
      p.toast(t('Saved.'), 'ok', { label: t('Show'), run: () => void gcc.showInFolder(to).catch(p.fail) });
    } catch (e) { setBusy(null); p.fail(e); }
  };

  // Enter = Print, the panel's default button (P3) - with Print's own conditions; not where Enter
  // means something else (dlgutil.enterPrints: a button, a dropdown list, a bad number)
  const canPrint = !busy && pages.length > 0 && !!printers?.length && !listBad;
  const onEnter = useRef<(e: KeyboardEvent) => void>(() => {});
  onEnter.current = (e) => {
    if (!enterPrints(e, '.printdlg') || !canPrint) return;
    e.preventDefault();
    void go(false);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => onEnter.current(e);
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const seg = <T extends string>(v: T, set: (x: T) => void, items: [T, string, string?][]) => (
    <div className="seg full">{items.map(([k, label, title]) => <button key={k} title={title} className={v === k ? 'on' : ''} onClick={() => set(k)}>{label}</button>)}</div>
  );
  const pr = printers?.find((x) => x.name === printer);

  return (
    <Modal title={t('Print')} wide="xl" className="printdlg" onClose={() => { if (!busy) p.close(); }}
      actions={<>
        <button className="btn" disabled={!!busy || listBad} onClick={() => void savePdf().catch(p.fail)} title={t('Save these sheets as a PDF file instead of printing')}><Ico n="save" size={14} /> {t('Save as PDF…')}</button>
        {/* (Windows only: the driver's own window - on Linux CUPS has none to open from here) */}
        {WINDOWS && <button className="btn" disabled={!!busy || !printers?.length || !printer} onClick={() => void prefs()} title={t('The preferences of {name}: tray, quality, stapling… (kept for that printer). Paper, copies, sides and colour are set here.', { name: pr?.displayName || t('the printer picked') })}>{t('Printer preferences…')}</button>}
        <span className="grow" />
        <button className="btn" disabled={!!busy && !stoppable.current} onClick={() => { if (busy) { stop.current = true; stoppable.current = false; setBusy(t('Stopping…')); if (bigJob.current) muBatchCancel(bigJob.current); return; } p.close(); }}>{t('Cancel')}</button>
        <button className="btn primary" disabled={!!busy || !pages.length || !printers?.length || listBad} onClick={() => void go(false)}><Ico n="print" size={14} /> {t('Print')}</button>
      </>}>
      <div className="pd">
        <div className="pd-set">
          <section>
            <h4>{t('Printer')}</h4>
            <select className="input" value={printer} disabled={!printers?.length} onChange={(e) => setPrinter(e.target.value)}>
              {printers === null && <option>{t('Looking for printers…')}</option>}
              {printers?.length === 0 && <option>{t('No printers found')}</option>}
              {printers?.map((x) => <option key={x.name} value={x.name}>{x.isDefault ? t('{name}  (default)', { name: x.displayName }) : x.displayName}</option>)}
            </select>
            {pr?.description && <div className="faint small">{pr.description}</div>}
            {printer && caps === undefined && <div className="faint small"><span className="dot busy" /> {t('Reading the settings of {name}…', { name: pr?.displayName || printer })}</div>}
            <div className="pd-row">
              <label>{t('Copies')}</label>
              <NumIn className="input num" min={1} max={999} int value={copies} onChange={setCopies} />
              {copies > 1 && <label className="check"><input type="checkbox" checked={collate} onChange={(e) => setCollate(e.target.checked)} /> {t('Collate')}</label>}
            </div>
          </section>

          <section>
            <h4>{t('Pages')}</h4>
            <PagePick which={which} onWhich={setWhich} range={range} onRange={setRange} subset={subset} onSubset={setSubset}
              n={n} current={p.page} selectedCount={p.pageSel.length}
              extra={[
                ['view', t('What\'s in view'), t('Only the part of this page on screen, enlarged to the paper')],
                ...(p.area ? [['area', t('The marked area'), t('Only the area marked with the Snapshot tool, enlarged to the paper')] as [Which, string, string]] : []),
              ]}
              note={which === 'view' && !view && <div className="warn small">{t("This page isn't on screen – scroll to it first.")}</div>}
              rowEnd={<label className="check"><input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> {t('Reverse order')}</label>} />
            <div className="pd-row">
              <label>{t('Print')}</label>
              {seg<'y' | 'n'>(markups ? 'y' : 'n', (v) => setMarkups(v === 'y'), [['y', t('Document and markups')], ['n', t('Document only'), t('Leaves comments and markups out (form fields still print)')]])}
            </div>
          </section>

          <section>
            <h4>{t('Paper and size')}</h4>
            <div className="pd-row">
              <label>{t('Paper')}</label>
              <select className="input" value={paper} onChange={(e) => choosePaper(e.target.value)}>
                {/* (the papers this printer takes - all where that isn't known) */}
                {PAPERS.filter((x) => can.papers.includes(x.name) || x.name === paper).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
                <option value="page">{pageSize ? t('Same as each page ({size})', { size: pageSize }) : t('Same as each page')}</option>
              </select>
            </div>
            {paper !== 'page' && (
              <>
                <div className="pd-row"><label>{t('Orientation')}</label>{seg(orient, setOrient, [['auto', t('Auto'), t('Turns the paper to suit each page')], ['portrait', t('Portrait')], ['landscape', t('Landscape')]])}</div>
                <div className="pd-row"><label>{t('Size')}</label>{seg(scale, setScale, [['fit', t('Fit'), t('Fills the paper (inside the margin)')], ['actual', t('Actual size'), t('100 % - drawings stay to scale; may run off the paper')], ['shrink', t('Shrink large'), t('Only pages bigger than the paper are made smaller')], ['custom', '%']])}</div>
                {scale === 'custom' && <div className="pd-row"><label>{t('Scale')}</label><NumIn className="input num" min={1} max={1000} value={pct} onChange={setPct} /> %</div>}
                {(scale === 'fit' || scale === 'shrink') && <div className="pd-row"><label>{t('Margin')}</label><NumIn className="input num" min={0} max={50} step={1} value={marginMm} onChange={setMarginMm} /> mm</div>}
              </>
            )}
          </section>

          <section>
            <h4>{t('Output')}</h4>
            <div className="pd-row"><label>{t('Send as')}</label>{seg(send, setSend, [
              ['auto', t('Auto'), t('Sheets heavy for a printer - big scans, dense drawings - go as one picture each (much quicker to print); the rest exactly as they are')],
              ['vector', t('As they are'), t('Every sheet exactly as it is: sharpest, but big scans and dense drawings can take a long time to print')],
              ['picture', t('Pictures'), t('Every sheet as one picture (300 dpi): quickest for printers, text a touch less sharp (Save as PDF too)')],
            ])}</div>
            <div className="pd-row"><label>{t('Colour')}</label>{seg<'c' | 'g'>(color ? 'c' : 'g', (v) => chooseColor(v === 'c'), can.canColor ? [['c', tc('print choice', 'Colour')], ['g', t('Black & white')]] : [['g', t('Black & white')]])}</div>
            {/* (black & white is the printer's: the preview shows it, a PDF saved here keeps its colours
                - only sheets sent as pictures are made grey) */}
            {!color && <div className="pd-row"><label /><span className="faint small">{send === 'picture' ? t('Save as PDF makes grey pictures of the sheets too.') : t('The printer prints in black & white; Save as PDF keeps the colours.')}</span></div>}
            <div className="pd-row">
              <label>{t('Sides')}</label>
              <select className="input" value={duplex} onChange={(e) => chooseDuplex(e.target.value as typeof duplex)}>
                <option value="simplex">{t('One-sided')}</option>
                {/* (two-sided only on a printer that can) */}
                {can.canDuplex && <><option value="longEdge">{t('Two-sided, flip on long edge')}</option><option value="shortEdge">{t('Two-sided, flip on short edge')}</option></>}
              </select>
            </div>
          </section>
        </div>

        <div className="pd-prev">
          <div className="pd-stage" ref={box}>
            {busy ? <div className="prog"><span className="dot busy" /> {busy}{since && Date.now() - since > 2500 ? <span className="faint"> {secs(Date.now() - since)}</span> : null}</div>
              : pages.length ? <canvas ref={cv} className="pd-sheet" style={{ width: pv.w, height: pv.h }} /> : <div className="faint">{t('No pages to print.')}</div>}
          </div>
          <div className="pd-nav">
            <button className="btn sm icon" disabled={sheet <= 0} onClick={() => setSheet(sheet - 1)} title={t('Previous sheet')}><span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}><Ico n="chevr" size={14} /></span></button>
            <span>{pages.length ? (cur != null ? t('Sheet {k} of {n} · page {page}', { k: sheet + 1, n: pages.length, page: cur + 1 }) : t('Sheet {k} of {n}', { k: sheet + 1, n: pages.length })) : '–'}</span>
            <button className="btn sm icon" disabled={sheet >= pages.length - 1} onClick={() => setSheet(sheet + 1)} title={t('Next sheet')}><Ico n="chevr" size={14} /></button>
          </div>
          {L && <div className="pd-info">
            {L.W > L.H
              ? <T k="{size} page on {sheet} landscape at <1>{pct} %</1>" v={{ size: pageSize || `${Math.round(doc.pages[cur!].w / MM)} × ${Math.round(doc.pages[cur!].h / MM)} mm`, sheet: sheetName, pct: Math.round(L.k * 100) }} tags={{ 1: (s) => <b>{s}</b> }} />
              : <T k="{size} page on {sheet} at <1>{pct} %</1>" v={{ size: pageSize || `${Math.round(doc.pages[cur!].w / MM)} × ${Math.round(doc.pages[cur!].h / MM)} mm`, sheet: sheetName, pct: Math.round(L.k * 100) }} tags={{ 1: (s) => <b>{s}</b> }} />}
            {clipped && <span className="warn"> {t('– larger than the paper: the edges are cut off')}</span>}
            {Math.abs(L.k - 1) > 0.005 && <span className="faint"> {t('· drawn scales no longer apply')}</span>}
          </div>}
          {copies > 1 && pages.length > 0 && <div className="faint small">{(() => {
            const sheets = paperSheets(pages.length, copies, collate, duplex !== 'simplex');
            return collate
              ? (duplex !== 'simplex' ? t('{copies} copies, collated – {n} sheets of paper (two-sided)', { copies, n: sheets }) : t('{copies} copies, collated – {n} sheets of paper', { copies, n: sheets }))
              : (duplex !== 'simplex' ? t('{copies} copies – {n} sheets of paper (two-sided)', { copies, n: sheets }) : t('{copies} copies – {n} sheets of paper', { copies, n: sheets }));
          })()}</div>}
          {!pages.length && which === 'range' && <div className="warn small">{t('Type the pages to print, e.g. 1-5, 8.')}</div>}
          <div className="faint small">{t('Range: {range}', { range: pages.length ? toRanges([...pages].sort((a, b) => a - b)) : '–' })}</div>
        </div>
      </div>
    </Modal>
  );
}
