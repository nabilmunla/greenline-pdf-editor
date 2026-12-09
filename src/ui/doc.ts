// One open PDF (one tab). MuPDF (editing worker) holds the document of record; the
// PDFium workers hold a copy for drawing, refreshed when page content changes.
import { gcc, baseName, dirName, joinPath } from './api';
import { mu, muFile, muBatch, renderers, editor, onEngineRestart, pinHeavyPage, clearPins, wasStuckKill, killEngine } from './engines';
import type { EngineClient } from '../engine/rpc';
import { tiles } from './tiles';
import { offOf } from '../engine/off';
import { forgetDragged } from './pagedrag';
import { fileArg, isEngineDown, engineDown, type FileRef } from '../engine/rpc';
import { samePath } from './dlgutil';
import { t } from '../i18n';
import type { LinkView } from './linkview';
import type { LockedBig } from '../engine/mu';
import type { AnnotData, PageInfo, AnnotSpec, Rect, Pt, TBlock, TextStyle, PageMark, MarkContext, SaveOpts, OutNode, LayerInfo } from '../engine/mu';

export type { AnnotData, PageInfo, AnnotSpec, Rect, Pt };

/** a PDF on disk as the engines read it: a file, or a file + a file of changes after it */
export interface FileSpec { path: string; size?: number; delta?: string; mtime?: number; extra?: ({ path: string; size: number } | { bytes: Uint8Array })[] }
const toArg = (f: FileSpec | Uint8Array) => (f instanceof Uint8Array ? f.slice() : fileArg(f.path, { size: f.size, delta: f.delta, mtime: f.mtime, ...(f.extra ? { extra: f.extra } : {}) }));
/** temp files of a source (ours; the user's file never is) */
const tempsOf = (f: FileSpec | null | undefined) => (f ? [f.delta, f.path, ...(f.extra ?? []).map((x) => ('path' in x ? x.path : ''))].filter((x): x is string => !!x) : []);

/** open documents (so they can be reopened when an engine had to restart) */
const openDocs = new Set<PdfDoc>();
onEngineRestart(async (c, kind) => {
  // (the person restarted an editing engine that had stopped answering: the message says what it cost)
  if (wasStuckKill(c) && kind === 'edit') stuckRestart = true;
  if (kind === 'batch') return;
  for (const d of openDocs) {
    try {
      // (the merged line work of heavy pages lived in the editing engine: attached again on the next look)
      if (kind === 'edit') { d.lookAgain(); await d.reopenAfterCrash(); }
      else await d.reopenIn(c);
    } catch (e) { gcc.log('reopen after engine restart: ' + e); }
  }
  tiles.retry();
  for (const f of crashListeners) f(kind);
});
const crashListeners = new Set<(kind: 'render' | 'edit') => void>();
/** the editing engine asked for a planned restart: fresh recovery copies first, then let it go */
let planned = false;
/** a file with unsaved work had no fresh recovery copy at the planned restart (disk full...) */
let plannedLoss = false;
editor.onNotice = (n) => {
  if (n !== 'recycle') return;
  void (async () => {
    for (const d of openDocs) { try { await d.writeRecoveryNow(); } catch (e) { plannedLoss ||= d.dirty; gcc.log('recycle recovery: ' + e); } }
    // (a big file's copy takes seconds: changes made meanwhile are written once more, or the
    // restarted engine would reopen without them)
    for (const d of openDocs) { if (d.dirty && d.changedSince()) { try { await d.writeRecoveryNow(); } catch (e) { plannedLoss = true; gcc.log('recycle recovery: ' + e); } } }
    planned = true;
    gcc.log('editing engine: planned restart');
    await editor.call('exitNow').catch(() => {});
  })();
};
/** the person restarted the editing engine because it stopped answering (PLAN 10.4) */
let stuckRestart = false;
/** true once after such a restart (its own message: what was lost) */
export const wasStuckRestart = () => { const s = stuckRestart; stuckRestart = false; return s; };
/**
 * The person agreed to restart the editing engine (PLAN 10.5: its memory is nearly used up): a recovery
 * copy of every changed file first (as every minute), then the engine is ended and the files reopen
 * from those copies through the path a crash uses - still marked changed, nothing of the person's
 * overwritten, the undo history gone. A copy that cannot be written: nothing is restarted, and the
 * error says which file and why.
 */
export async function restartEditingEngine(): Promise<void> {
  // (every changed file in the first round; in the second only what changed while a big file's copy took seconds)
  for (const again of [false, true]) {
    for (const d of [...openDocs]) {
      if (!d.dirty || (again && !d.changedSince())) continue;
      try { await d.writeRecoveryNow(); } catch (e) { throw new Error(t('The automatic copy of {name} could not be written ({why}), so the engine was not restarted. Save your files, then try again.', { name: d.name, why: String((e as Error)?.message || e).slice(0, 120) })); }
    }
  }
  planned = true;
  gcc.log('editing engine: restarted by request');
  await killEngine(editor);
}

/** true once after a planned restart (no "ran out of memory" message) */
export const wasPlannedRestart = () => { const p = planned; planned = false; return p; };
/** after a planned restart: true once if some unsaved work could not be kept for it */
export const plannedRestartLostWork = () => { const l = plannedLoss; plannedLoss = false; return l; };
/** told when an engine had to restart (the app shows a message for the editing engine) */
export const onCrash = (f: (kind: 'render' | 'edit') => void) => { crashListeners.add(f); return () => { crashListeners.delete(f); }; };

let seq = 1;
/** unique revision numbers (page content / markup layer) */
let revSeq = 1;
const nextRev = () => ++revSeq;

/** what a content change did to the pages (so untouched pages keep their pictures) */
export type Change = { all: true } | { none: true } | { pages: number[] } | { order: number[]; n?: number } | { insert: number; count: number } | { remove: number; count: number };

/** the page list after replacing `targets` (a run, or one for one) by `nNew` pages: old page
 *  index, or -1 for a new one (same as mu.replacePages) */
export function replaceOrder(n0: number, targets: number[], nNew: number): number[] {
  const both = Math.min(targets.length, nNew);
  const swapped = new Set(targets.slice(0, both));
  const drop = new Set(targets.slice(both));
  const last = targets[targets.length - 1];
  const out: number[] = [];
  for (let i = 0; i < n0; i++) {
    if (!drop.has(i)) out.push(swapped.has(i) ? -1 : i);
    if (i === last) for (let k = both; k < nNew; k++) out.push(-1);
  }
  return out;
}

/** the change that undoes `ch` (n = number of pages before undoing) */
function invert(ch: Change, n: number): Change {
  if ('order' in ch) {
    // after = order.map(i => before[i]); before[j] = after[first k with order[k] === j] (a page that
    // was deleted comes back new: -1)
    const back: number[] = [];
    const before = ch.n ?? Math.max(...ch.order, -1) + 1;
    for (let j = 0; j < before; j++) back.push(ch.order.indexOf(j));
    return { order: back };
  }
  if ('insert' in ch) return { remove: ch.insert, count: ch.count };
  if ('remove' in ch) return { insert: ch.remove, count: ch.count };
  void n;
  return ch;
}

export interface Scale {
  /** metres per PDF point (across the page, X - and both ways unless ky is set) */
  k: number;
  label: string;
  /** imperial display */
  imperial?: boolean;
  /** a different scale up and down the page (Y), metres per point - e.g. a section drawn with
   *  its heights exaggerated, or a sheet printed stretched */
  ky?: number;
  labelY?: string;
  /** the page's turn when it was set: a page turned a quarter since has across and up-down swapped */
  rot?: number;
}
export { orientScale } from './geom';
export interface Viewport { rect: Rect; scale: Scale; name: string }
export interface DocData {
  scales?: Record<string, Scale>;
  viewports?: Record<string, Viewport[]>;
  [k: string]: unknown;
}

import { orientScale, inViewport } from './geom';

/** a file this big is always written in full by the editing engine (mu.ts STREAM_SAVE), even
 *  when only changes were asked for */
const FULL_REWRITE = 350e6;
/** calls that bring pages in from another file (after them the engine may look at pages: mu.lookFrom) */
const INSERTS = new Set(['insertFrom', 'insertFromOpen', 'replacePages']);
/** Extract from a file this big, or of pages with this many markup objects, goes in steps to disk
 *  (mu.extractSteps; PLAN 10.3b) */
const EXTRACT_BIG = 64 * 2 ** 20, EXTRACT_MARKUPS = 20000;

export class PdfDoc {
  id = 'd' + seq++ + '-' + Math.random().toString(36).slice(2, 7);
  path: string | null;
  name: string;
  pages: PageInfo[] = [];
  baseRev = 0;
  /** content revision per page: tiles are keyed by it, so a page keeps its pictures when
   *  other pages change or it moves (negative = the page as it was in the file) */
  crev: number[] = [];
  annRev: number[] = [];
  dirty = false;
  /** pages whose line work was merged on opening (millions of strokes): drawing them takes time */
  heavy = 0;
  /** goes up with every change: a save only marks the file saved if nothing changed meanwhile */
  private changes = 0;
  /** set by the page view while a text box is being typed in: puts the text in */
  finishEditing?: () => Promise<void>;
  /** set by the page view: Undo (the title bar's) while a text box is typed in - true when that
   *  was the undo (a box just made goes, with its own steps) */
  undoTyping?: () => Promise<boolean>;
  /** set by the page view: Redo while a shape is being drawn - true when it put a point back */
  redoTyping?: () => Promise<boolean>;
  readOnly = false;
  password?: string;
  size = 0;
  mtime = 0;
  repaired = false;
  /** repaired, and something was missing (see OpenResult.lossy): the user is told */
  lossy = false;
  /** a protected and / or signed file over 1.2 GB: saving into it may run out of memory (PLAN 10.7b) - the window says so on open */
  lockedBig: LockedBig | '' = '';
  hasForms = false;
  /** carries a digital signature (saves append to it where they can, so it stays valid) */
  signed = false;
  data: DocData = {};
  canUndo = false;
  canRedo = false;
  undoName = '';
  redoName = '';
  private annotCache = new Map<number, AnnotData[]>();
  private allCache: AnnotData[] | null = null;
  private charCache = new Map<string, { text: string; box: Float32Array }>();
  private blockCache = new Map<string, TBlock[]>();
  private listeners = new Set<() => void>();
  private recTimer: number | null = null;
  private changedSinceRecovery = false;
  /** changed since the last recovery copy was made */
  changedSince() { return this.changedSinceRecovery; }
  /** where the editing engine reads the document from (after a save: the saved file) */
  src: FileSpec | Uint8Array | null = null;
  /** what the drawing engines have open */
  private drawSrc: FileSpec | Uint8Array | null = null;
  /** temp files owned by this document (removed when it closes) */
  private temps = new Set<string>();
  /** temp files the editing engine still reads after a Save as moved the document's name on (a
   *  merged or new tab saved elsewhere: the engine keeps reading its temp source until the tab
   *  closes or the file is opened again). Never dropped with a drawing copy - they were, and a heavy
   *  page looked at after the save, or a restarted engine, found its file gone (0.12, 40 files
   *  combined and saved) */
  private engineReads = new Set<string>();
  closed = false;
  lastRecovery: { file: string; base: { path: string; size: number; mtime: number } | null } | null = null;
  /** view state kept per tab */
  view = {
    z: 0, sx: 0, sy: 0, page: 0, fit: 'width' as 'width' | 'page' | 'none',
    /** the point at the top-left of the view, in page coordinates (kept up to date by the viewer) */
    anchor: null as { page: number; x: number; y: number } | null,
    /** opened with the view it had when it was last closed: go back there */
    restore: false,
  };

  constructor(path: string | null, name?: string) {
    this.path = path;
    this.name = name || (path ? baseName(path) : t('Untitled.pdf'));
  }

  on(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  emit() { for (const f of this.listeners) f(); }

  /** the part of each page in view, in page coordinates (the viewer keeps it up to date; the
   *  Pages panel draws it as a box on the thumbnails). Separate from emit(): no app re-render. */
  visRects = new Map<number, Rect>();
  private viewListeners = new Set<() => void>();
  onView(f: () => void) { this.viewListeners.add(f); return () => { this.viewListeners.delete(f); }; }
  viewChanged() { for (const f of this.viewListeners) f(); }

  /**
   * Open in the engines: from a file (read on demand, never loaded whole) or bytes.
   * `temp`: the file is ours (a merge result, a recovery copy...) and goes when the tab closes.
   */
  async load(src: FileSpec | Uint8Array, password?: string, temp = false): Promise<'ok' | 'password'> {
    const user = await gcc.user(); // (the author's name, else the Windows user - not the whole settings file)
    const r = await mu<{ pages: PageInfo[]; needsPassword: boolean; repaired: boolean; lossy?: boolean; fixedTurn?: boolean; heavy?: number; look?: boolean; hasForms: boolean; size?: number; lockedBig?: LockedBig }>('open', this.id, toArg(src), password, user);
    if (r.needsPassword) return 'password';
    // 0.14.3 fix: a throw after the editing engine opened it (its data, its history, the drawing
    // engines) left the file open in every engine - closed here (errors ignored), then rethrown
    try {
      if (temp && !(src instanceof Uint8Array)) for (const t of tempsOf(src)) this.temps.add(t);
      this.src = src;
      this.password = password;
      this.pages = r.pages;
      this.repaired = r.repaired;
      this.lossy = !!r.lossy;
      this.lockedBig = r.lockedBig ?? '';
      this.heavy = r.heavy || 0;
      this.hasForms = r.hasForms;
      this.signed = !!(r as { signed?: boolean }).signed;
      this.annRev = r.pages.map(() => 0);
      // (3.2: heavy pages are looked at before the drawing engines read them)
      this.look = false;
      if (r.look) this.startLooking();
      this.crev = r.pages.map((_, k) => -(k + 1));
      this.size = src instanceof Uint8Array ? src.length : r.size ?? 0;
      // a repaired file: give PDFium MuPDF's clean copy (PDFium may choke on the broken one)
      // (also a file whose pages MuPDF had to straighten, and a protected one)
      if (r.repaired || r.fixedTurn || password) await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, true));
      // (heavy pages drawn from merged line work: the file as it is + that, on top)
      else if (r.heavy) await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, false));
      else await this.redraw(src);
      this.data = await mu<DocData>('getData', this.id);
      await this.refreshHistory();
      openDocs.add(this);
      // (in the log a problem report carries: which file was open when an engine went down)
      gcc.log(`opened ${this.name}: ${r.pages.length} pages, ${Math.round(this.size / 1e5) / 10} MB${r.heavy ? `, ${r.heavy} heavy pages simplified` : ''}${r.repaired ? (r.lossy ? ', repaired (damaged)' : ', repaired (index only)') : ''}`);
      return 'ok';
    } catch (e) {
      await Promise.all([...renderers.map((w) => w.call('close', [this.id]).catch(() => {})), mu('close', this.id).catch(() => {})]);
      throw e;
    }
  }

  /**
   * Open `src` in every drawing engine; the previous drawing copy (if ours) goes.
   * looksSame: it draws exactly like the copy before (only invisible text changed): pictures
   * already asked for are kept, not thrown away.
   */
  private async redraw(src: FileSpec | Uint8Array, looksSame = false) {
    // the tab was closed meanwhile: its engines already let go of it - not opened in them again
    // (it stayed open there for good), and the copy made for it goes
    if (this.closed) { this.dropCopy(src); return; }
    const prev = this.drawSrc;
    if (!looksSame) tiles.bump(this.id);
    // (PLAN 14.2: until it is the drawing copy, the files this one names are not deleted by a
    // dropMerged answer that comes meanwhile)
    if (!(src instanceof Uint8Array)) this.opening.add(src);
    try { await Promise.all(renderers.map((w) => w.call('open', [this.id, toArg(src), this.password]))); }
    // (not opened: the copy is never used - deleted, it was left in the work folder; #11. The files
    // it shares with the copy still in use stay)
    catch (e) { if (this.closed) { this.dropCopy(src); return; } this.dropCopy(src, true); throw e; }
    // (nothing awaited from here to `drawSrc = src` below: no dropMerged answer comes in between)
    finally { this.opening.delete(src as FileSpec); }
    if (this.closed) {
      await Promise.all(renderers.map((w) => w.call('close', [this.id]).catch(() => {})));
      this.dropCopy(src);
      return;
    }
    if (!looksSame) tiles.bump(this.id);
    this.drawSrc = src;
    if (!(src instanceof Uint8Array)) for (const t of tempsOf(src)) if (t !== this.srcPath()) this.temps.add(t);
    if (prev && !(prev instanceof Uint8Array)) {
      const keep = new Set(src instanceof Uint8Array ? [] : tempsOf(src));
      const gone = tempsOf(prev).filter((t) => this.temps.has(t) && !keep.has(t) && !this.keptTemps.has(t) && t !== this.srcPath() && !this.engineReads.has(t));
      // (PLAN 14.1: a merged copy goes with its entry in the editing engine - not while an Undo
      // shows it again; the others go now)
      const plain = gone.filter((t) => !this.displayTemps.has(t)), merged = gone.filter((t) => this.displayTemps.has(t));
      for (const t of plain) this.temps.delete(t);
      if (plain.length) void gcc.dropTemp(plain);
      if (merged.length) void this.dropMerged(merged);
    }
    if (this.drawStale) {
      // the drawing engines had an older copy for a while (a redraw after a change failed):
      // pictures made from it carry the new names - every page is drawn afresh
      this.drawStale = false;
      const old = this.crev;
      this.crev = this.pages.map(nextRev);
      tiles.dropRevs(this.id, new Set(old));
      this.charCache.clear();
      // (links too: read from the older copy meanwhile - #10)
      this.linkCache.clear();
      this.baseRev++;
      this.emit();
    }
  }
  /** drawing copies being opened in the drawing engines now (PLAN 14.2): from the start of `redraw`
   *  until `drawSrc = src` - made outside the redraw queue (simplify, refreshDrawing, reopenIn) too */
  private opening = new Set<FileSpec>();
  /**
   * PLAN 14.1: merged copies the drawing copy no longer names. The editing engine lets go of the
   * entries no page shows now; those files go - in the same turn as its answer (before any other
   * await). Kept, or the call failed (engine restarting, tab closing): the file stays in `temps` -
   * named by a later copy, or removed on close.
   * PLAN 14.2: the window gives up its own claim first. The `merges` entries naming these files are
   * taken out in the turn of the call, so no `attachDisplay` can be posted after `dropDisplay` for
   * a file about to go; those the engine did not free go back under their key if it is still free.
   * A freed file that a drawing copy being opened (or the current one, 14.2b) names is not deleted:
   * it stays in `temps` (let go by a later copy, or on close).
   */
  private async dropMerged(paths: string[]) {
    const want = new Set(paths);
    const taken: [string, { streams: number[]; file: { path: string; size: number } }][] = [];
    for (const [k, m] of this.merges) if (want.has(m.file.path)) { taken.push([k, m]); this.merges.delete(k); }
    const freed = await mu<string[]>('dropDisplay', this.id, paths).catch(() => [] as string[]);
    // (same turn as the answer, nothing awaited from here to the end)
    const f = new Set(freed);
    for (const [k, m] of taken) if (!f.has(m.file.path) && !this.merges.has(k)) this.merges.set(k, m);
    const held = new Set<string>();
    for (const s of this.opening) for (const t of tempsOf(s)) held.add(t);
    // (PLAN 14.2b: nor one the current drawing copy names - a copy made before the engine ran dropDisplay)
    for (const t of tempsOf(this.drawSrc instanceof Uint8Array ? null : this.drawSrc)) held.add(t);
    const go = freed.filter((t) => !held.has(t));
    for (const t of go) { this.temps.delete(t); this.displayTemps.delete(t); }
    if (go.length) void gcc.dropTemp(go);
  }
  private srcPath() { return this.src && !(this.src instanceof Uint8Array) ? this.src.path : ''; }
  /** a drawing copy that is not going to be used: its temp files go (never the document's own file) */
  private dropCopy(src: FileSpec | Uint8Array, open = false) {
    if (src instanceof Uint8Array) return;
    // (open: the tab is still open - not the files its current drawing copy or its other copies hold)
    const held = open ? new Set([...this.temps, ...this.keptTemps, ...this.displayTemps, ...tempsOf(this.drawSrc instanceof Uint8Array ? null : this.drawSrc), ...[...this.opening].filter((s) => s !== src).flatMap((s) => tempsOf(s))]) : null;
    const t = tempsOf(src).filter((x) => x !== this.srcPath() && !this.engineReads.has(x) && !held?.has(x));
    if (t.length) void gcc.dropTemp(t);
  }
  /** the drawing engines may not have the latest content (a redraw after a change failed):
   *  the next redraw gives every page new pictures */
  private drawStale = false;
  /** changes that show (not invisible OCR text) applied in MuPDF whose pictures are not yet
   *  asked for under new names: while one is under way a new drawing copy may already hold it */
  private changing = 0;

  private drawTimer: number | null = null;
  private drawJob: Promise<void> | null = null;
  private redrawSoon() {
    if (this.drawTimer) clearTimeout(this.drawTimer);
    this.drawTimer = window.setTimeout(() => { this.drawTimer = null; void this.runRedraw(); }, 800);
  }
  private cancelRedrawSoon() { if (this.drawTimer) { clearTimeout(this.drawTimer); this.drawTimer = null; } }
  private runRedraw(): Promise<void> {
    const prev = this.drawJob;
    const job = (async () => {
      await prev;
      if (this.closed) return;
      // only invisible text changed since the engines' copy (OCR): either copy draws the same
      // pictures, so those under way are kept (thrown away, nothing asked for them again - pages
      // stayed unsharp until the view moved). Not while a change that shows is under way or
      // after a failed redraw: the new copy may then hold more than the pictures' names say.
      // (decided as the copy is asked for: a change asked for after it is not in it)
      const same = this.changing === 0 && !this.drawStale;
      try { await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, false), same); } catch (e) { gcc.log('redraw: ' + e); }
      this.charCache.clear();
    })();
    this.drawJob = job;
    void job.finally(() => { if (this.drawJob === job) this.drawJob = null; });
    return job;
  }
  /** the drawing engines have every change (before reading text, searching...) */
  async drawReady() {
    if (this.drawTimer) { this.cancelRedrawSoon(); await this.runRedraw(); return; }
    await this.drawJob;
  }

  /** the file the drawing engines read was saved over (their copy is then out of date) */
  private sourceReplaced = false;
  /** one drawing engine was restarted: it gets what the others have open */
  async reopenIn(c: EngineClient) {
    if (this.sourceReplaced || this.drawStale || !this.drawSrc) { await this.refreshDrawing(); return; }
    await c.call('open', [this.id, toArg(this.drawSrc), this.password]);
  }

  /** give all drawing engines the current state again */
  async refreshDrawing() {
    await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, false));
    this.sourceReplaced = false;
  }

  /**
   * The editing engine was restarted (it ran out of memory): the document comes back from
   * the last recovery copy, or from its file. Undo history is gone.
   */
  async reopenAfterCrash() {
    let rec = this.lastRecovery;
    // (0.14.3 fix: with the base's time - a base saved over meanwhile is refused, not spliced onto)
    let from: FileSpec | Uint8Array | null = rec ? (rec.base ? { path: rec.base.path, size: rec.base.size, mtime: rec.base.mtime, delta: rec.file } : { path: rec.file }) : this.src;
    if (!from) return;
    const user = await gcc.user(); // (the author's name, else the Windows user - not the whole settings file)
    let r: { pages: PageInfo[]; needsPassword: boolean };
    try { r = await mu<{ pages: PageInfo[]; needsPassword: boolean }>('open', this.id, toArg(from), this.password, user); }
    catch (e) {
      // the recovery copy is refused (its base was saved over...): the tab must not be left with no
      // document - its file instead (0.14.2 fix)
      if (!rec || !this.src) throw e;
      gcc.log('reopen: the recovery copy could not be opened, the file is used: ' + e);
      rec = null;
      this.lastRecovery = null;
      from = this.src;
      r = await mu<{ pages: PageInfo[]; needsPassword: boolean }>('open', this.id, toArg(from), this.password, user);
    }
    if (r.needsPassword) return;
    if (rec) this.src = from; // the recovery file stays until this tab closes
    // (a whole recovery copy may number its objects anew: its merges are made again - PLAN 4.1)
    if (rec && !rec.base) this.merges.clear();
    // work brought back from the recovery copy is not in the file: unsaved, whatever happens
    // next (a redraw that failed below left it "saved" - closing asked nothing and deleted the copy)
    this.dirty = !!rec || this.dirty;
    // (a change too: the copy can be a minute older than what was on screen - the count tool's
    // next number, worked out from its last mark, must be counted again)
    this.changes++;
    this.pages = r.pages;
    // (the file's objects are numbered afresh: the Bookmarks panel reads its list again - an edit
    // made from the old one pointed at other objects)
    this.marksRev++;
    this.crev = r.pages.map(nextRev);
    this.annRev = r.pages.map(nextRev);
    this.annotCache.clear();
    this.allCache = null;
    this.charCache.clear();
    this.blockCache.clear();
    // (the links of the document as it was before the restart: read again - #12)
    this.linkCache.clear();
    this.baseRev++;
    // (the old pictures are never asked for again)
    tiles.drop(this.id + '|');
    try {
      this.data = await mu<DocData>('getData', this.id);
      await this.refreshDrawing();
    } catch (e) {
      // the tab stays usable: the drawing engines get the document with the next change / restart
      gcc.log('reopen after the editing engine restarted: ' + e);
      this.drawStale = true;
    }
    await this.refreshHistory().catch(() => {});
    this.emit();
  }

  async close() {
    if (this.recTimer) clearTimeout(this.recTimer);
    this.cancelRedrawSoon();
    openDocs.delete(this);
    // nothing more drawn for it: queued tiles dropped, late ones refused, its pictures and notes go
    tiles.closeDoc(this.id);
    clearPins(this.id);
    this.closed = true;
    // (nobody waits for a page of a closed file)
    this.releaseLookWaiters();
    await gcc.recoveryClear(this.id).catch(() => {});
    await this.dropKept();
    await Promise.all([...renderers.map((w) => w.call('close', [this.id]).catch(() => {})), mu('close', this.id).catch(() => {})]);
    if (this.temps.size || this.engineReads.size) await gcc.dropTemp([...this.temps, ...this.engineReads]).catch(() => {});
    gcc.docsClosed();
    // the JS side: the per-document caches, the listeners and the bytes the tab was opened from
    // (a file-backed source is only a path). The object itself is kept by whoever still holds it.
    this.annotCache.clear();
    this.allCache = null;
    this.charCache.clear();
    this.blockCache.clear();
    this.linkCache.clear();
    this.listeners.clear();
    this.viewListeners.clear();
    this.visRects.clear();
    if (this.src instanceof Uint8Array) this.src = null;
    if (this.drawSrc instanceof Uint8Array) this.drawSrc = null;
    forgetDragged(this.id);
  }

  // -------------------------------------------------------------- tiles

  baseKey(page: number) { return `${this.id}|${this.baseRev}|${page}`; }
  annKey(page: number) { return `${this.id}|a${this.annRev[page] ?? 0}|${page}`; }

  // -------------------------------------------------------------- markups

  /** a page the file does not have (any more): a panel or a view still pointing at a page that
   *  was deleted, or at the page of the file before - nothing on it, no engine asked
   *  (0.8.4's report: "invalid page number: 2" on a one-page file) */
  private gonePage(page: number) { return !(page >= 0 && page < this.pages.length); }
  async annots(page: number): Promise<AnnotData[]> {
    if (this.gonePage(page)) return [];
    let a = this.annotCache.get(page);
    if (!a) {
      a = await mu<AnnotData[]>('annots', this.id, page);
      // (the last 200 pages looked at: a scroll through thousands of marked-up pages kept them all -
      // sweep S12; a page let go is asked for again)
      if (this.annotCache.size >= 200) this.annotCache.delete(this.annotCache.keys().next().value!);
    } else this.annotCache.delete(page);
    this.annotCache.set(page, a);
    return a;
  }
  cachedAnnots(page: number) { return this.annotCache.get(page); }

  async allAnnots(): Promise<AnnotData[]> {
    if (!this.allCache) this.allCache = await mu<AnnotData[]>('allAnnots', this.id);
    return this.allCache;
  }

  private touched(pages: Iterable<number>) {
    const old = new Set<string>();
    for (const p of pages) {
      if (this.annRev[p] != null) old.add(this.annRev[p] + '|' + p);
      this.annRev[p] = nextRev();
      this.annotCache.delete(p);
    }
    // the markup pictures of the old revisions are never asked for again
    tiles.dropAnn(this.id, old);
    this.allCache = null;
    this.changed();
  }
  /** goes up with every change (a count tool can tell nothing else changed since its last mark) */
  get changeCount() { return this.changes; }

  private changed() {
    this.dirty = true;
    this.changes++;
    this.changedSinceRecovery = true;
    this.scheduleRecovery();
    void this.refreshHistory().then(() => this.emit()).catch(() => {});
  }

  async refreshHistory() {
    const h = await mu<{ undo: string[]; redo: string[] }>('history', this.id);
    this.canUndo = h.undo.length > 0;
    this.canRedo = h.redo.length > 0;
    this.undoName = h.undo[h.undo.length - 1] || '';
    this.redoName = h.redo[h.redo.length - 1] || '';
  }

  async create(page: number, spec: AnnotSpec): Promise<AnnotData> {
    const a = await mu<AnnotData>('createAnnot', this.id, page, spec);
    this.touched([page]);
    return a;
  }
  async createMany(items: { page: number; spec: AnnotSpec }[], name?: string): Promise<AnnotData[]> {
    if (!items.length) return [];
    const r = await mu<AnnotData[]>('createAnnots', this.id, items, name);
    this.touched(new Set(items.map((i) => i.page)));
    return r;
  }
  /** change markups; `data`: the file's own settings changed in the same undo step */
  /** join: part of the step before (one Undo for both) */
  async update(items: { page: number; id: number; patch: Partial<AnnotSpec> }[], name?: string, data?: Partial<DocData>, join = false): Promise<AnnotData[]> {
    if (!items.length && !data) return [];
    const run = async () => {
      const all = data ? { ...this.data, ...data } : undefined;
      const r = await mu<AnnotData[]>('updateAnnots', this.id, items, name, all, join);
      if (all) { this.data = all; this.changed(); }
      return r;
    };
    // (with the file's settings: in their turn - 0.14.3 fix)
    const r = data ? await this.inDataTurn(run) : await run();
    this.touched(new Set(items.map((i) => i.page)));
    return r;
  }
  async move(items: { page: number; id: number }[], dx: number, dy: number) {
    const r = await mu<AnnotData[]>('moveAnnots', this.id, items, dx, dy);
    this.touched(new Set(items.map((i) => i.page)));
    return r;
  }
  async resize(page: number, id: number, to: Rect) {
    const r = await mu<AnnotData>('resizeAnnot', this.id, page, id, to);
    this.touched([page]);
    return r;
  }
  /** copies of markups on other pages of this file (per source page: the pages and each page's
   *  shift) - one undo step */
  async copyToPages(groups: { items: { page: number; id: number }[]; targets: { page: number; dx: number; dy: number }[] }[]): Promise<AnnotData[]> {
    const r = await mu<AnnotData[]>('copyToPages', this.id, groups);
    this.touched(new Set(groups.flatMap((g) => g.targets.map((t) => t.page))));
    return r;
  }
  /** copies of markups from this or another open file onto a page, shifted by (dx, dy) */
  async paste(fromId: string, items: { page: number; id: number }[], page: number, dx: number, dy: number): Promise<AnnotData[]> {
    const r = await mu<AnnotData[]>('copyAnnots', fromId, items, this.id, page, dx, dy);
    this.touched([page]);
    return r;
  }
  /** cut: copies of these markups kept aside (the engine's hidden clipboard file) - returns
   *  the file's name and where the copies are, to paste from after the originals are deleted */
  async clipStore(items: { page: number; id: number }[]): Promise<{ docId: string; items: { page: number; id: number }[] }> {
    return { docId: '\u0000clip', items: await mu<{ page: number; id: number }[]>('clipStore', this.id, items) };
  }
  async remove(items: { page: number; id: number }[]): Promise<number> {
    const n = await mu<number>('deleteAnnots', this.id, items);
    this.touched(new Set(items.map((i) => i.page)));
    return n;
  }
  async setField(page: number, id: number, value: string | boolean) {
    const r = await mu<AnnotData>('setField', this.id, page, id, value);
    this.touched([page]);
    return r;
  }

  // -------------------------------------------------------------- content changes (redraw base)

  /** after anything that changes page content or the page list. `quiet`: what is shown changed,
   *  the file did not (layers switched for display - PLAN 7.8): the drawing engines get a new
   *  copy and every page is drawn afresh, but nothing is marked changed (no "unsaved", no recovery
   *  copy, no undo step) and heavy pages keep what was merged for them */
  private async contentChanged(pages: PageInfo[] | undefined, ch: Change, quiet = false) {
    // Invisible text (OCR) changes no picture, no page size and no markup: only the text is new
    // (read again from the drawing engines, keyed by baseRev). They get it a moment later, once
    // for a run of pages, instead of after every page (text, search and copy wait for it).
    // (This re-read the whole page list and gave every page new markup pictures - per OCR page.)
    if ('none' in ch) {
      if (pages) this.pages = pages;
      this.baseRev++;
      this.charCache.clear();
      this.blockCache.clear();
      this.redrawSoon();
      this.changed();
      return;
    }
    const before = this.pages.length;
    if (pages) this.pages = pages;
    else this.pages = await mu<PageInfo[]>('pageInfos', this.id);
    if (!quiet) this.lookChanged(ch);
    this.baseRev++;
    // what the drawing engines show: the file + only the changed parts (small, quick).
    // MuPDF has the change already: if this fails (a drawing engine went down meanwhile...) the
    // document still counts as changed below - it was left half done: new page list, old
    // pictures, not "changed" (closing asked nothing, no recovery copy)
    this.cancelRedrawSoon();
    await this.drawJob;
    let failed: unknown = null;
    // (this redraw is the draw job: links, text... asked for meanwhile wait for the new copy - 0.14.3 fix)
    const draw = (async () => { await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, false)); })();
    const job = draw.catch(() => {});
    this.drawJob = job;
    try { await draw; } catch (e) { failed = e; }
    if (this.drawJob === job) this.drawJob = null;
    // which pages keep their pictures
    const old = this.crev.slice();
    const n = this.pages.length;
    let next: number[];
    if ('order' in ch) next = ch.order.map((i) => (i >= 0 ? old[i] : undefined) ?? nextRev());
    else if ('remove' in ch) next = [...old.slice(0, ch.remove), ...old.slice(ch.remove + ch.count)];
    else if ('insert' in ch) next = [...old.slice(0, ch.insert), ...Array.from({ length: n - before }, nextRev), ...old.slice(ch.insert)];
    else if ('pages' in ch) { next = old.slice(); for (const p of ch.pages) next[p] = nextRev(); }
    else next = this.pages.map(nextRev);
    if (next.length !== n) next = this.pages.map(nextRev);
    this.crev = next;
    const keep = new Set(next);
    tiles.dropRevs(this.id, new Set(old.filter((r) => !keep.has(r))));
    this.charCache.clear();
    this.blockCache.clear();
    this.annotCache.clear();
    // markup layers: page numbers may have shifted, so every page gets a fresh one (and the
    // old markup pictures, never asked for again, go)
    this.annRev = this.pages.map(nextRev);
    tiles.drop(this.id + '|a');
    this.allCache = null;
    if (quiet) this.emit(); else this.changed();
    if (failed) {
      // the drawing engines may still have the copy from before: they get the document again
      // and every page is drawn afresh (also when an engine restarts first: reopenIn)
      this.drawStale = true;
      void this.runRedraw();
      gcc.log('redraw after a change: ' + failed);
      // (an engine that went down is restarted and said so on its own; the change itself is in)
      if (!isEngineDown(failed)) throw failed;
    }
  }

  async content<T>(method: string, ch: Change, ...args: unknown[]): Promise<T> {
    // (a change that shows is under way until its pictures are asked for under new names: a
    // drawing copy made meanwhile may already hold it - see runRedraw)
    const shows = !('none' in ch);
    if (shows) this.changing++;
    try {
      const r = await mu<T>(method, this.id, ...args);
      // (pages from another file may be heavy sheets: the engine looks at them from now on, and so
      // does the window - before the new copy below is drawn; PLAN 10.10b)
      if (!this.look && INSERTS.has(method) && (await mu<boolean>('looking', this.id).catch(() => false))) this.startLooking();
      // (page scales and viewports are kept by page number: they moved with the pages)
      if ('order' in ch || 'insert' in ch || 'remove' in ch || 'all' in ch) this.data = await mu<DocData>('getData', this.id).catch(() => this.data);
      // kept with the undo step: undo/redo then redraw only what this changed
      void mu('noteChange', this.id, 'insert' in ch ? { insert: ch.insert, count: (Array.isArray(r) ? (r as unknown[]).length : this.pages.length) - this.pages.length } : 'order' in ch ? { ...ch, n: this.pages.length } : ch).catch(() => {});
      await this.contentChanged(Array.isArray(r) && r.length && (r[0] as PageInfo).w !== undefined && (r[0] as PageInfo).label !== undefined ? (r as unknown as PageInfo[]) : undefined, ch);
      return r;
    } finally { if (shows) this.changing--; }
  }

  // ---------------------------------------------------------------- layers (PLAN 7.8)
  /** the file's layers, with what is shown now */
  layers() { return mu<LayerInfo[]>('layers', this.id); }
  /** layers shown other than the file says (OCG number -> shown): what a batch job is given */
  layerOverlay() { return mu<Record<number, boolean> | null>('layerOverlay', this.id); }
  private layerJob: Promise<unknown> = Promise.resolve();
  /**
   * Show / hide layers (OCG object number -> shown; the whole state each time, null: as the file
   * says). Display only: no undo step, the file not marked changed; the drawing engines get a new
   * copy and every page is drawn again. Returns whether anything now differs from the file.
   */
  setLayers(map: Record<number, boolean> | null): Promise<boolean> {
    const run = async () => {
      if (this.closed) return false;
      this.changing++;
      try {
        const differs = await mu<boolean>('setLayersShown', this.id, map);
        await this.contentChanged(undefined, { all: true }, true);
        return differs;
      } finally { this.changing--; }
    };
    const job = this.layerJob.then(run, run);
    this.layerJob = job.catch(() => {});
    return job;
  }
  /** the layers as shown now become the file's own state: one undo step (nothing differs: nothing happens) */
  async saveLayerState(): Promise<boolean> {
    if (!(await mu<boolean>('layerStateSet', this.id))) return false;
    const r = await this.content<PageInfo[] | null>('saveLayerState', { all: true });
    return !!r;
  }

  rotate(pages: number[], delta: number) { return this.content<PageInfo[]>('rotatePages', { pages }, pages, delta); }
  // ---------------------------------------------------------------- heavy pages (PLAN 3.2)
  /**
   * Pages whose content may be millions of little strokes are looked at just before the drawing
   * engines first read them (drawn, searched, their text read) - not when the file opens (that
   * read every page's content objects: 25,800 reads for a 490-page set; merging one sheet held
   * the file shut for 8-10 s). A heavy one is merged in the batch engine meanwhile (the page
   * shows "Preparing..."), the editing engine attaches it for display, the drawing engines get
   * a new copy; then the page is drawn.
   */
  private look = false;
  private looked = new Set<number>();
  /** callers waiting for a page to be looked at (each page resolves on its own: text on a light
   *  page doesn't wait for a neighbour's 8-10 s merge - PLAN 4.1) */
  private lookWaiters = new Map<number, (() => void)[]>();
  private lookQueue = new Set<number>();
  /** pages queued, being looked at or merging (asked again meanwhile: only a waiter is added) */
  private lookPending = new Set<number>();
  /** bumped when the page list changes or the file is opened again: a look or merge started
   *  before it is for pages that may now be elsewhere - those page numbers are looked at again */
  private lookGen = 0;
  private lookRun: Promise<void> | null = null;
  /** heavy pages waiting for their merge (and the new drawing copy), in order */
  private mergeQueue: { page: number; key: string; streams: number[]; size: number; local?: boolean; gen: number; rev: number }[] = [];
  private shownQueue = new Map<number, { gen: number; rev: number }>();
  /** per page, bumped when its content changes in place (a 'pages' change: an edit, a rotation):
   *  a look or merge started before it is for the old content - that page is looked at again
   *  (Phase 6 sweep: it was marked looked when the old merge ended, and its new content drawn
   *  unmerged - attachDisplay had rightly refused the stale merge) */
  private pageRev = new Map<number, number>();
  private rev(p: number) { return this.pageRev.get(p) ?? 0; }
  private mergeRun: Promise<void> | null = null;
  /** pages being merged now (shown as such) */
  readonly preparing = new Set<number>();
  /** merges made so far, by content (object numbers and size: a stale entry - objects renumbered
   *  by a full save - can't match another content): attached again after the editing engine
   *  restarted; emptied when the file is opened again from a new copy */
  private merges = new Map<string, { streams: number[]; file: { path: string; size: number } }>();
  /** the merged copies this document made (runMerges): they go with their entry in the editing
   *  engine (dropMerged - PLAN 14.1) */
  private displayTemps = new Set<string>();
  /** PLAN 14.3: the copies Simplify made. Their entry in the editing engine lives until the file
   *  is closed (nothing brings a simplified page back by itself), so the file does too: a later
   *  drawing copy not naming one does not delete it; they go on close with the rest of `temps` */
  private keptTemps = new Set<string>();
  /** pages are looked at before the drawing engines read them: from opening a file big enough, or
   *  (PLAN 10.10b) from an insert that may have brought a heavy sheet into a light one */
  private startLooking() {
    this.look = true;
    // (PLAN 5.4: PDFED_OFF=prelook - known before the first save, which can't wait to ask)
    void Promise.resolve(gcc.off?.()).then((v) => { this.noPrelook = offOf(v).has('prelook'); }, () => {});
    tiles.setGate(this.id, { ready: (p) => { if (this.looked.has(p)) return true; this.askLook(p); return false; }, busy: (p) => this.preparing.has(p) });
  }
  /** the editing engine restarted: every page is looked at again (its attachments are gone) */
  lookAgain() { this.looked.clear(); this.lookGen++; }
  /** pages changed (moved, added, removed, replaced): what's at those numbers is looked at again
   *  (a heavy page moved to a page number already looked at was drawn unmerged) */
  private lookChanged(ch: Change) {
    if ('none' in ch) return;
    if ('pages' in ch) { for (const p of ch.pages) { this.looked.delete(p); this.pageRev.set(p, this.rev(p) + 1); } return; }
    this.looked.clear();
    this.lookGen++;
  }
  private markLooked(p: number) {
    this.looked.add(p);
    this.lookPending.delete(p);
    const w = this.lookWaiters.get(p);
    if (w) { this.lookWaiters.delete(p); for (const f of w) f(); }
    // (the window's tiles of this page waited at the gate: the tile queue is told, once per
    // batch. Nothing else may start them - the first screen of a file is all held for its look,
    // and with no tile in flight none ends to pump the queue: blank until a scroll. Phase 5)
    if (!this.gatePing) {
      this.gatePing = true;
      queueMicrotask(() => { this.gatePing = false; if (!this.closed) tiles.gateChanged(); });
    }
  }
  private gatePing = false;
  /** PDFED_OFF=prelook (PLAN 5.4) */
  private noPrelook = false;
  /**
   * PLAN 5.4 (Q6): a save the editing engine writes in full holds it for seconds to minutes (a 490-page
   * drawing set: 24 s), and a page not yet looked at waited behind it - nothing drawn there until the save
   * ended. One look at every such page goes ahead of the save (one call, ~0.5 s for 490 pages): the
   * light ones are drawn meanwhile. The heavy ones (and pages showing merged line work) are left as
   * they were - looked at, merged and drawn after the save, the ordinary way: never drawn unmerged,
   * no merge beside a save. An answer for an older page list is not taken (lookGen).
   */
  private prelook() {
    const pages: number[] = [];
    for (let p = 0; p < this.pages.length; p++) if (!this.looked.has(p)) pages.push(p);
    if (!pages.length) return;
    const gen = this.lookGen, t0 = performance.now(), revs = pages.map((p) => this.rev(p));
    void mu<{ candidates: { page: number }[]; shown: number[] }>('heavyCandidates', this.id, pages).then((r) => {
      // (the bench reads this line: the look's time apart from the save's)
      gcc.log(`pre-save look: ${pages.length} pages, ${r.candidates.length + r.shown.length} left for after the save, ${Math.round(performance.now() - t0)} ms`);
      if (gen !== this.lookGen || this.closed) return;
      const wait = new Set(r.candidates.map((c) => c.page).concat(r.shown));
      pages.forEach((p, k) => { if (!wait.has(p) && !this.looked.has(p) && this.rev(p) === revs[k]) this.markLooked(p); });
    }, (e) => gcc.log('pre-save look: ' + e));
  }
  /** the page may be read by the drawing engines (looked at; merged if heavy) */
  ensurePage(page: number): Promise<void> { return this.ensurePages([page]); }
  /** the tile gate's ask: the look of page p, nobody waiting on it (the gate is asked at every pump -
   *  a waiter each time piled up while a merge ran; Phase 6 sweep). markLooked tells the queue */
  private askLook(p: number) {
    if (this.closed || this.lookPending.has(p)) return;
    this.lookPending.add(p);
    this.lookQueue.add(p);
    this.startLook();
  }
  ensurePages(pages: Iterable<number>): Promise<void> {
    if (!this.look || this.closed) return Promise.resolve();
    const waits: Promise<void>[] = [];
    for (const p of pages) {
      if (this.looked.has(p)) continue;
      if (!this.lookPending.has(p)) { this.lookPending.add(p); this.lookQueue.add(p); }
      waits.push(new Promise<void>((r) => { const l = this.lookWaiters.get(p); if (l) l.push(r); else this.lookWaiters.set(p, [r]); }));
    }
    if (!waits.length) return Promise.resolve();
    this.startLook();
    return Promise.all(waits).then(() => undefined);
  }
  private startLook() {
    if (!this.lookQueue.size) return;
    if (!this.lookRun) {
      this.lookRun = (async () => {
        // (the pages asked for together - a screenful, a range to search - in one look)
        await new Promise((r) => setTimeout(r, 0));
        while (this.lookQueue.size && !this.closed) {
          const batch = [...this.lookQueue];
          this.lookQueue.clear();
          await this.lookAt(batch);
        }
      })().finally(() => { this.lookRun = null; if (this.closed) this.releaseLookWaiters(); else this.startLook(); });
    }
  }
  /** pages whose look or merge was overtaken by a change of the page list: looked at again */
  private lookAgainAt(pages: number[]) {
    for (const p of pages) { this.looked.delete(p); this.lookPending.add(p); this.lookQueue.add(p); }
    this.startLook();
  }
  private releaseLookWaiters() { for (const p of [...this.lookWaiters.keys()]) this.markLooked(p); }
  /** which of these pages are heavy: the others are drawn at once; the heavy ones go to the merge run */
  private async lookAt(pages: number[]) {
    type C = { page: number; key: string; streams: number[]; size: number; local?: boolean };
    const gen = this.lookGen, revs = new Map(pages.map((p) => [p, this.rev(p)]));
    const r = await mu<{ candidates: C[]; shown: number[] }>('heavyCandidates', this.id, pages).catch((e) => { gcc.log('heavy look: ' + e); return { candidates: [] as C[], shown: [] as number[] }; });
    if (gen !== this.lookGen) { this.lookAgainAt(pages); return; }
    // (a page whose content changed meanwhile: the answer is for its old content)
    const changed = pages.filter((p) => this.rev(p) !== revs.get(p));
    const wait = new Set(r.candidates.map((c) => c.page).concat(r.shown, changed));
    for (const p of pages) if (!wait.has(p)) this.markLooked(p);
    if (changed.length) { for (const p of changed) this.lookPending.delete(p); this.lookAgainAt(changed); }
    const cands = r.candidates.filter((c) => !changed.includes(c.page)), shownNow = r.shown.filter((p) => !changed.includes(p));
    if (!cands.length && !shownNow.length) return;
    for (const c of cands) { this.preparing.add(c.page); this.mergeQueue.push({ ...c, gen, rev: revs.get(c.page)! }); }
    for (const p of shownNow) this.shownQueue.set(p, { gen, rev: revs.get(p)! });
    tiles.gateChanged();
    // (not awaited: the next pages are looked at while this one merges)
    if (!this.mergeRun) this.mergeRun = this.runMerges().finally(() => { this.mergeRun = null; });
  }
  private async runMerges() {
    while ((this.mergeQueue.length || this.shownQueue.size) && !this.closed) {
      const batch = this.mergeQueue.splice(0);
      const shown = [...this.shownQueue];
      this.shownQueue.clear();
      let redraw = shown.length > 0;
      try {
        let src: FileSpec | null | undefined;
        for (const c of batch) {
          if (this.closed) return;
          if (c.local) {
            // (PLAN 10.10: its line work is not in the file as opened - made or changed in this
            // session - so the batch engine can't read it: merged in the editing engine, which
            // attaches it itself. Not kept in `merges`: those numbers are this session's only)
            const t0 = performance.now();
            const f = await mu<{ path: string; size: number } | null>('mergeLocal', this.id, c.page).catch((e) => { gcc.log('heavy page ' + (c.page + 1) + ': ' + e); return null; });
            if (f) {
              this.temps.add(f.path);
              this.displayTemps.add(f.path);
              gcc.log(`heavy page ${c.page + 1} merged for display in ${Math.round(performance.now() - t0)} ms (editing engine: changed in this session)`);
              redraw = true;
              await pinHeavyPage(this.id, c.page);
            }
            continue;
          }
          const key = c.key + '@' + c.size;
          let m = this.merges.get(key);
          if (!m) {
            src ??= await mu<FileSpec | null>('sourceOf', this.id).catch(() => null);
            const t0 = performance.now();
            const f = src ? await muBatch<{ path: string; size: number } | null>('mergeForDisplay', toArg(src), c.streams, false).catch((e) => { gcc.log('heavy page ' + (c.page + 1) + ': ' + e); return null; }) : null;
            if (f) { this.temps.add(f.path); this.displayTemps.add(f.path); m = { streams: c.streams, file: f }; this.merges.set(key, m); gcc.log(`heavy page ${c.page + 1} merged for display in ${Math.round(performance.now() - t0)} ms`); }
          }
          if (m && (await mu<boolean>('attachDisplay', this.id, c.page, c.key, m.streams, m.file).catch(() => false))) {
            redraw = true;
            await pinHeavyPage(this.id, c.page); // (7.3: before any engine reads the merged page)
          }
        }
        // (a new drawing copy with the merged line work, before those pages are drawn)
        if (redraw && !this.closed) await this.runRedraw();
      } catch (e) {
        // (drawn as they are - never left waiting)
        gcc.log('heavy pages: ' + e);
      } finally {
        // (pages moved meanwhile: those numbers are looked at again; the merges made are kept)
        const again: number[] = [];
        for (const c of batch) { this.preparing.delete(c.page); if (c.gen === this.lookGen && c.rev === this.rev(c.page)) this.markLooked(c.page); else { this.lookPending.delete(c.page); again.push(c.page); } }
        for (const [p, { gen, rev }] of shown) if (gen === this.lookGen && rev === this.rev(p)) this.markLooked(p); else { this.lookPending.delete(p); again.push(p); }
        if (again.length && !this.closed) this.lookAgainAt(again);
        tiles.gateChanged();
      }
    }
  }

  /** a page too heavy for the drawing engines: its line work simplified (strokes merged) */
  async simplify(page: number) {
    // (display only: the drawing engines get simplified line work for it, the file is not changed -
    // nothing to save, nothing to undo)
    const ok = await mu<boolean>('simplifyPage', this.id, page);
    if (ok) {
      // (PLAN 14.3: the files the engine holds that this window did not merge are Simplify's)
      for (const t of await mu<string[]>('displayFiles', this.id).catch(() => [] as string[])) if (!this.displayTemps.has(t)) this.keptTemps.add(t);
      await pinHeavyPage(this.id, page);
    }
    await this.redraw(await mu<FileSpec>('drawSnapshot', this.id, false));
    const old = this.crev[page];
    this.crev = this.crev.slice();
    this.crev[page] = nextRev();
    tiles.dropRevs(this.id, new Set([old]));
    this.emit();
    return ok;
  }
  arrange(order: number[], name?: string) { return this.content<PageInfo[]>('arrangePages', { order }, order, name); }
  deletePages(pages: number[]) { const del = new Set(pages); return this.content<PageInfo[]>('deletePages', { order: this.pages.map((_, i) => i).filter((i) => !del.has(i)) }, pages); }
  insertBlank(at: number, w: number, h: number, count = 1) { return this.content<PageInfo[]>('insertBlank', { insert: at, count }, at, w, h, count); }
  /** pages of another PDF (a file path, or bytes) */
  insertFrom(at: number, from: string | Uint8Array, pages?: number[]) { return this.content<PageInfo[]>('insertFrom', { insert: at, count: 0 }, at, typeof from === 'string' ? fileArg(from) : from, pages); }
  /** a new link over `rect`: to a web / e-mail address, or a page of this file */
  addLink(page: number, rect: Rect, t: { uri?: string; page?: number }) { return this.content<PageInfo[]>('addLink', { pages: [page] }, page, rect, t); }
  /** link k of the page (as mu.linksOf lists them) pointed elsewhere, or deleted (t null) */
  setLink(page: number, k: number, t: { uri?: string; page?: number } | null) { return this.content<PageInfo[]>('setLink', { pages: [page] }, page, k, t); }
  /** goes up when the bookmarks change (an edit, its undo / redo) */
  marksRev = 0;
  /** the bookmarks written anew (one undo step): see mu.setOutline */
  async setOutline(items: OutNode[], name: string): Promise<OutNode[]> {
    const r = await mu<OutNode[]>('setOutline', this.id, items, name);
    this.marksRev++;
    this.changed();
    return r;
  }
  /**
   * Link the sheets (PLAN 7.5): links over the references and the "Sheets" bookmark group (null:
   * bookmarks left as they are) - one undo step; a rerun replaces what the last one made. Nothing
   * to write: nothing changes (no step, the file not marked changed).
   */
  async linkSheets(links: { page: number; box: Rect; target: number }[] | null, marks: { page: number; title: string }[] | null) {
    this.changing++;
    try {
      const r = await mu<{ links: number; skipped: number; removed: number; bookmarks: number; pages: PageInfo[] | null; touched: number[] }>('linkSheets', this.id, links, marks);
      if (!r.pages) return r;
      // (links draw nothing: only the pages whose links changed get a new copy in the drawing engines)
      const ch: Change = r.touched.length ? { pages: r.touched } : { none: true };
      void mu('noteChange', this.id, ch).catch(() => {});
      await this.contentChanged(r.pages, ch);
      if (marks) this.marksRev++;
      this.linkCache.clear();
      this.changed();
      return r;
    } finally { this.changing--; }
  }
  /** pages of another file open here, as it is now (unsaved changes included) */
  insertFromOpen(at: number, src: PdfDoc, pages?: number[]) { return this.content<PageInfo[]>('insertFromOpen', { insert: at, count: 0 }, at, src.id, pages); }
  /** pages replaced by pages of another file (open here, or a path): see mu.replacePages */
  replacePages(targets: number[], from: { open: PdfDoc } | { path: string; password?: string }, pages?: number[]) {
    const nNew = pages?.length ?? ('open' in from ? from.open.pages.length : -1);
    const ch: Change = nNew === targets.length ? { pages: targets } : nNew > 0 ? { order: replaceOrder(this.pages.length, targets, nNew), n: this.pages.length } : { all: true };
    return this.content<PageInfo[]>('replacePages', ch, targets, 'open' in from ? { open: from.open.id } : { bytes: fileArg(from.path), password: from.password }, pages);
  }
  crop(pages: number[], rect: Rect) { return this.content<PageInfo[]>('cropPages', { pages }, pages, rect); }
  flatten(items: { page: number; id: number }[] | null, opts: { widgets?: boolean; types?: string[] } = {}) {
    return this.content<number>('flatten', items ? { pages: [...new Set(items.map((i) => i.page))] } : { all: true }, items, opts);
  }
  /** markups: stamps, signatures and form fields under the marks go too (the setting, 0.14.3 F1) */
  async applyRedactions(opts: { black?: boolean; lineArt?: boolean; markups?: boolean } = {}) {
    const pages = [...new Set((await this.allAnnots()).filter((a) => a.type === 'Redact').map((a) => a.page))];
    return this.content<number>('applyRedactions', { pages }, opts);
  }
  replaceText(page: number, area: Rect[], text: string, origin: Pt, style: TextStyle, dir: Pt, fontBytes?: Uint8Array) { return this.content<void>('replaceText', { pages: [page] }, page, area, text, origin, style, dir, fontBytes); }
  /** OCR text is invisible: the page looks the same, its pictures stay */
  /** join: one undo step with the page before (one OCR run) */
  addTextLayer(page: number, words: { text: string; box: Rect }[], join = false) { return this.content<number>('addTextLayer', { none: true }, page, words, true, join); }
  markPages(marks: PageMark[], ctx: MarkContext) {
    const from = Math.max(0, ctx.pageFrom ?? 0), to = Math.min(this.pages.length, ctx.pageTo ?? this.pages.length);
    const pages = ctx.pages ?? Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
    return this.content<number>('markPages', { pages }, marks, ctx);
  }

  /**
   * The pages as a new PDF in a temp file (path). From a big file, or pages with many markups
   * (links: a CAD set has hundreds of thousands), in steps and to disk as Combine does (PLAN
   * 10.3b): copied at once they could take the editing engine past its memory. `job`: a name
   * editor.cancel(job) can stop it by (that way only).
   */
  async extract(pages: number[], job = 'extract:' + this.id + ':' + Date.now()): Promise<string> {
    const big = this.size > EXTRACT_BIG || (await mu<number>('markupCount', this.id, pages)) > EXTRACT_MARKUPS;
    if (big) return (await mu<FileRef>('extractBig', job, this.id, pages)).$file.path;
    return (await muFile<FileRef>('extract', this.id, pages)).$file.path;
  }

  async undo() { await this.step('undo'); }
  async redo() { await this.step('redo'); }
  private async step(dir: 'undo' | 'redo') {
    // (may change what pages show: under way like a page change - see runRedraw)
    this.changing++;
    try {
      const r = await mu<{ ok: boolean; kind: 'a' | 'c' | 'm'; pages: PageInfo[] | null }>(dir, this.id);
      // nothing more to undo / redo (the engine let go of its list): the button goes grey - it
      // stayed on and did nothing, silently
      if (!r.ok) { await this.refreshHistory(); this.emit(); return; }
      await this.afterHistory(r);
    } finally { this.changing--; }
  }
  private async afterHistory(r: { kind: 'a' | 'c' | 'm'; pages: PageInfo[] | null; change?: Change; dir?: 'undo' | 'redo' }) {
    // (bookmarks only: nothing on the pages changed)
    if (r.kind === 'm') { this.marksRev++; this.changed(); return; }
    this.data = await mu<DocData>('getData', this.id);
    if (r.kind === 'c') await this.contentChanged(r.pages ?? undefined, r.change ? (r.dir === 'undo' ? invert(r.change, this.pages.length) : r.change) : { all: true });
    else this.touched(this.pages.map((_, i) => i));
  }

  // -------------------------------------------------------------- text

  async chars(page: number) {
    if (this.gonePage(page)) return { text: '', box: new Float32Array(0) };
    await this.ensurePage(page);
    await this.drawReady();
    const k = this.baseRev + ':' + page;
    let c = this.charCache.get(k);
    if (!c) {
      c = await renderers[0].call<{ text: string; box: Float32Array }>('chars', [this.id, page]);
      this.charCache.set(k, c);
      if (this.charCache.size > 40) this.charCache.delete(this.charCache.keys().next().value as string);
    }
    return c;
  }
  async rangeRects(page: number, start: number, count: number) {
    if (this.gonePage(page)) return [];
    await this.ensurePage(page);
    await this.drawReady();
    return renderers[0].call<number[][]>('rangeRects', [this.id, page, start, count]);
  }
  private linkCache = new Map<string, { rect: number[]; url?: string; page?: number; view?: LinkView }[]>();
  /** links on a page (asked once per page and content version, not on every scroll) */
  async links(page: number) {
    if (this.gonePage(page)) return [];
    // (the drawing engines have every change first, as for chars: a list read from their old copy
    // while a failed redraw was retried was kept as the new one - 0.14.2 fix)
    await this.drawReady();
    const k = this.baseRev + ':' + page;
    let l = this.linkCache.get(k);
    if (!l) {
      await this.ensurePage(page);
      // (a read that failed - an engine starting afresh - is not kept as "no links": asked again
      // next time the page is shown, sweep S9)
      let ok = true;
      l = await renderers[0].call<{ rect: number[]; url?: string; page?: number; view?: LinkView }[]>('links', [this.id, page]).catch(() => { ok = false; return []; });
      if (ok) this.linkCache.set(k, l);
      if (this.linkCache.size > 200) this.linkCache.delete(this.linkCache.keys().next().value as string);
    }
    return l;
  }

  async blocks(page: number) {
    if (this.gonePage(page)) return [];
    const k = this.baseRev + ':' + page;
    let b = this.blockCache.get(k);
    if (!b) {
      b = await mu<TBlock[]>('textBlocks', this.id, page);
      this.blockCache.set(k, b);
      // (the last 40 pages, like the characters: Edit text over a long file kept them all)
      if (this.blockCache.size > 40) this.blockCache.delete(this.blockCache.keys().next().value as string);
    }
    return b;
  }

  // -------------------------------------------------------------- data kept in the PDF

  /** changes to the file's own settings, one after another (setData and update with data): each
   *  builds on the one before - two at once each sent the data without the other's change (0.14.3 fix) */
  private dataJob: Promise<unknown> = Promise.resolve();
  /** run `job` after the settings changes before it; a refused one does not stop the ones after */
  private inDataTurn<T>(job: () => Promise<T>): Promise<T> {
    const r = this.dataJob.then(job);
    this.dataJob = r.catch(() => {});
    return r;
  }
  setData(patch: Partial<DocData>, name?: string): Promise<void> {
    return this.inDataTurn(async () => {
      // (taken in once the editing engine has it, as update() does: a refused call left a scale the
      // file does not have - 0.14.2 fix)
      const data = { ...this.data, ...patch };
      await mu('setData', this.id, data, name);
      this.data = data;
      this.changed();
    });
  }
  /** document properties (title, author...): a change like any other - unsaved, in the
   *  recovery copy, seen by a save already running (Document properties set `dirty` by hand) */
  async setMeta(meta: Record<string, string>) {
    await mu('setMeta', this.id, meta);
    this.changed();
  }
  scaleAt(page: number, x?: number, y?: number): Scale | null {
    // a scale with no usable factor (0.7.x could save k: null, or a file edited elsewhere) is
    // treated as no scale - not as 0 m per point or NaN in every measurement
    const ok = (sc: Scale | null | undefined) => sc && Number.isFinite(sc.k) && sc.k > 0 && (sc.ky == null || (Number.isFinite(sc.ky) && sc.ky > 0)) ? sc : null;
    if (x != null && y != null) {
      const vps = this.data.viewports?.[String(page)] || [];
      for (const v of vps) if (inViewport(v, x, y, this.pages[page]) && ok(v.scale)) return orientScale(v.scale, this.pages[page]?.rot ?? 0);
    }
    return orientScale(ok(this.data.scales?.[String(page)]) ?? ok(this.data.scales?.['*']) ?? null, this.pages[page]?.rot ?? 0);
  }

  // -------------------------------------------------------------- save

  /** the document as it would be saved, in a temp file (print, save a copy...) */
  async fileForSave(o: SaveOpts = {}): Promise<string> { return (await muFile<FileRef>('save', this.id, o)).$file.path; }

  /** saving now (to its own file, or `to`) rewrites this signed file, so its digital signatures
   *  stop being valid (pages deleted, something redacted, text edited, a password change) */
  async breaksSignatures(to?: string, o: SaveOpts = {}): Promise<boolean> {
    if (!this.signed) return false;
    const sameFile = !to || to === this.path;
    return !!(await mu<boolean>('breaksSignatures', this.id, { incremental: sameFile && !o.password && !o.decrypt, ...o }).catch(() => false));
  }

  /** save to its own file (or `to`); returns false if the user has to pick a place */
  /** the copy a restored tab came from, kept because its own first copy failed (F12): dropped with
   *  its first good copy, a save or closing - or it was offered once more at the next start */
  keptRecovery: string | null = null;
  private async dropKept() {
    const k = this.keptRecovery;
    if (!k) return;
    this.keptRecovery = null;
    await gcc.recoveryClear(k).catch(() => { this.keptRecovery = k; });
  }
  /** the save of this tab that is running: a second save (Ctrl+S on a big file, then "Save" in the
   *  close question) waits for it instead of being skipped with no word (F26) */
  private saving: Promise<boolean | null> | null = null;
  get saveRunning() { return this.saving; }
  /** null: the person said Cancel when asked (nothing written, the tab stays unsaved) */
  save(to?: string, o: SaveOpts = {}): Promise<boolean | null> {
    const p: Promise<boolean | null> = this.saveNow(to, o).finally(() => { if (this.saving === p) this.saving = null; });
    this.saving = p;
    return p;
  }
  private async saveNow(to?: string, o: SaveOpts = {}): Promise<boolean | null> {
    await this.finishEditing?.().catch(() => {});
    const target = to || this.path;
    if (!target) return false;
    const gen = this.changes;
    let st: Awaited<ReturnType<typeof gcc.stat>> | undefined;
    if (!to) {
      st = await gcc.stat(target);
      // gone (renamed or moved in Explorer, its folder too, deleted): a place is picked - saving
      // made a new copy at the old name (even the old folder again) and said "Saved", while the
      // file the person has now kept its old content
      if (!st || !st.writable) return false;
    }
    // (the same file under another spelling - case, / or \, "." steps - is the same file: #9)
    const sameFile = !to || (!!this.path && samePath(to, this.path));
    // 0.14.3 F4: saved by someone else after this tab opened it (or last saved it) - asked first
    if (sameFile && !(await this.okToSaveOver(target, st))) return null;
    const opts ={ incremental: sameFile && !o.password && !o.decrypt, ...o };
    // written straight into the target's folder (hidden name), then swapped in: a 300 MB file
    // is not written to the temp folder first and copied across drives afterwards
    const part = joinPath(dirName(target), '.~' + baseName(target) + '.' + Math.random().toString(36).slice(2, 8) + '.part');
    // (PLAN 5.4: sent just before the save - ahead of it in the editing engine's queue)
    if (this.look && !this.closed && !this.noPrelook && (!opts.incremental || this.size > FULL_REWRITE)) this.prelook();
    let f: FileRef;
    try { f = await editor.call<FileRef>('save', [this.id, opts], part); }
    catch (e) {
      void gcc.dropTemp([part]);
      if (/memory|Aborted/i.test(String(e))) throw e;
      // (PLAN 10.6: too big to open again - the temp folder would only write it all a second time)
      if (/could not be opened again/.test(String(e))) throw e;
      // (PLAN 10.7b: a big protected or signed file ran out of memory - the temp folder would only do it again)
      if (/too big to save here/.test(String(e))) throw e;
      // (0.14.3 fix: the file was rewritten under the open tab - the temp folder would read the same stale bytes)
      if (/changed by another program while it was open here/.test(String(e))) throw e;
      // the editing engine went down while saving: trying again at once reached the new engine
      // before it had the file open again ("Document is not open" was all the person saw)
      if (isEngineDown(e)) throw engineDown(new Error(t('Saving was cut short: the editing engine had to start again. Nothing was written - save again in a moment.')));
      f = await muFile<FileRef>('save', this.id, opts); // that folder refused: the temp folder, as before
    }
    const r = await gcc.commit(f.$file.path, target);
    const wasSource = !!this.srcPath() && samePath(this.srcPath(), target);
    if (wasSource || (this.drawSrc && !(this.drawSrc instanceof Uint8Array) && samePath(this.drawSrc.path, target))) this.sourceReplaced = true;
    this.path = target;
    this.name = baseName(target);
    this.size = r.size;
    this.mtime = r.mtime;
    this.readOnly = false;
    // a change made while saving is not in the file: it stays unsaved (and in the recovery copy)
    if (this.changes === gen) await this.savedClean();
    if (o.decrypt) {
      // the password is off the saved file, but the open document is still the protected one:
      // the next save (changes appended to it) put the password back. What is open becomes the
      // saved file (undo history starts again)
      this.password = undefined;
      await this.reopenFrom({ path: target });
      const lost = this.changes !== gen;
      if (this.dirty) await this.savedClean();
      // (as below: a change made while it was saving is not in the file, and what is open now is
      // the file - it went without a word, the file marked saved)
      if (lost) { this.emit(); throw new Error(t('The password was removed from {name}, but the changes made while it was saving were not kept (it was opened again from the saved file). Please make them again.', { name: this.name })); }
    } else if (r.inPlace && wasSource) {
      // another program holds the file, so it was overwritten in place - under the engines
      // still reading it: open the saved file afresh (undo history starts again; what is open
      // is then exactly the file)
      await this.reopenFrom({ path: target });
      const lost = this.changes !== gen;
      if (this.dirty) await this.savedClean();
      // a change made while it was saving is not in the file, and what is open now is the file:
      // that change is gone - said so (it vanished without a word, the file marked saved)
      if (lost) { this.emit(); throw new Error(t('{name} was saved, but another program is holding it, so it was opened again from the saved file - the changes made while it was saving were not kept. Please make them again.', { name: this.name })); }
    } else {
      // the saved file is now what a restarted engine would reopen; the source the editing engine
      // reads is kept until the tab closes (a temp one was dropped with the next drawing copy)
      const was = this.src && !(this.src instanceof Uint8Array) ? this.src : null;
      if (was && !samePath(was.path, target)) for (const t of tempsOf(was)) this.engineReads.add(t);
      this.src = { path: target };
      // a change landed while saving (the tab stays unsaved) and the recovery copy holds only the
      // changes against the file just written: that copy is refused from now on ("changed
      // meanwhile") - dropped, and a new one started at once (0.14.2 fix). A base kept
      // next to the recovery file (.base.pdf) is still good and stays.
      if (this.changes !== gen && this.lastRecovery?.base && samePath(this.lastRecovery.base.path, target)) {
        this.lastRecovery = null;
        this.savedEpoch++;
        this.changedSinceRecovery = true;
        void this.writeRecoveryNow().catch((e) => { gcc.log('recovery after a save: ' + e); if (!this.closed && this.dirty) this.scheduleRecovery(); });
      }
    }
    this.emit();
    return true;
  }

  /**
   * The file on disk is not the one this tab opened or last saved - its size or time differ: saved
   * by someone else (a colleague, a sync tool) - so saving would throw their version away. Asked
   * first; false = Cancel. Not asked when nothing is known of it (a tab put back after a crash) or
   * when it is the file the editing engine reads, rewritten in place: that save is refused (E1).
   */
  private async okToSaveOver(target: string, st?: Awaited<ReturnType<typeof gcc.stat>>): Promise<boolean> {
    if (!this.mtime) return true;
    if (st === undefined) st = await gcc.stat(target).catch(() => null);
    if (!st || (st.size === this.size && Math.abs(st.mtime - this.mtime) <= 1)) return true;
    if (await mu<boolean>('changedUnder', this.id).catch(() => false)) return true;
    const r = await gcc.confirm({ message: t('This file was changed by someone else after you opened it. Save over their version?'), buttons: [t('Save over it'), t('Cancel')], type: 'warning' });
    return r === 0;
  }

  /** open again from a file (after it was overwritten in place) */
  private async reopenFrom(src: FileSpec) {
    const user = await gcc.user(); // (the author's name, else the Windows user - not the whole settings file)
    const r = await mu<{ pages: PageInfo[] }>('open', this.id, toArg(src), this.password, user);
    this.src = src;
    this.pages = r.pages;
    // (a new copy: objects renumbered - every page looked at again, no merge of the old numbering
    // attached - PLAN 4.1; the engine now holds the new file's merges, none yet)
    this.looked.clear();
    this.lookGen++;
    this.merges.clear();
    // (renumbered by the full save: the Bookmarks panel reads its list again)
    this.marksRev++;
    this.crev = r.pages.map(nextRev);
    this.annRev = r.pages.map(nextRev);
    this.annotCache.clear();
    this.allCache = null;
    this.charCache.clear();
    this.blockCache.clear();
    // (the links of the file before the save: read again - #12, IMPROVEMENTS addendum)
    this.linkCache.clear();
    this.baseRev++;
    // (the old pictures are never asked for again)
    tiles.drop(this.id + '|');
    await this.redraw(src);
    await this.refreshHistory();
  }

  /** a recovery copy of unsaved work right now (before a planned engine restart; to move the
   *  file to another window - force: a file with no path of its own yet, even unchanged) */
  /** a save caught every change: nothing unsaved, no recovery copy (and none still being written
   *  takes its place - savedEpoch, DeepSeek 0.13.2 #5) */
  private async savedClean() {
    this.dirty = false;
    this.changedSinceRecovery = false;
    this.lastRecovery = null;
    this.savedEpoch++;
    // (the file is written: a copy that cannot be removed now is not a failed save - the steps
    // after it, the reopen of Remove password or of a held file, still run; IMPROVEMENTS #12)
    try { await gcc.recoveryClear(this.id); } catch (e) { gcc.log('recovery clear after a save: ' + e); }
    await this.dropKept();
  }
  private savedEpoch = 0;

  async writeRecoveryNow(force = false) {
    if (this.closed || (!this.dirty && !force)) return;
    // (cleared before writing: a change made while the copy is written keeps it set)
    this.changedSinceRecovery = false;
    const epoch = this.savedEpoch;
    try {
      const file = await gcc.recoveryPath(this.id);
      const r = await mu<{ base: { path: string; size: number; mtime: number } | null }>('writeRecovery', this.id, file, 64e6);
      // (a save landed while this copy was written: the copy is of the state before it - not what a
      // restarted engine must reopen; the save has cleared the copy away)
      if (this.savedEpoch !== epoch) { if (!this.dirty) await gcc.recoveryClear(this.id); return; }
      await gcc.recoveryMeta(this.id, { path: this.path, name: this.name, base: r.base, fileMtime: this.mtime || undefined });
      if (this.savedEpoch !== epoch) { if (!this.dirty) await gcc.recoveryClear(this.id); return; }
      this.lastRecovery = { file, base: r.base };
    } catch (e) { this.changedSinceRecovery = true; throw e; }
    await this.dropKept();
  }

  private scheduleRecovery() {
    if (this.recTimer) return;
    this.recTimer = window.setTimeout(async () => {
      this.recTimer = null;
      if (this.closed || !this.dirty || !this.changedSinceRecovery) return;
      try {
        // written by the engine straight to disk; for a huge file only the changes
        await this.writeRecoveryNow();
        if (this.closed || !this.dirty) await gcc.recoveryClear(this.id);
      } catch (e) {
        // (not written - disk full, the folder held, the engine restarting: tried again later, not
        // only after the next change; the work was otherwise only in memory - F47)
        gcc.log('recovery: ' + e);
        if (!this.closed && this.dirty) this.scheduleRecovery();
      }
    }, this.size > 150e6 ? 120_000 : 45_000);
  }
}

/** a tab restored from the Start screen: a recovery copy of its own first, and the old copy (key
 *  `oldKey`) deleted only once the new one is written - it was deleted even when the new one
 *  failed, and the work then lived only in memory (F12). Says whether the old copy was dropped. */
export async function replaceRecovery(d: PdfDoc, oldKey: string): Promise<boolean> {
  try { await d.writeRecoveryNow(); } catch (e) { gcc.log('recovery after restore (the old copy is kept): ' + e); d.keptRecovery = oldKey; return false; }
  await gcc.recoveryClear(oldKey);
  return true;
}
