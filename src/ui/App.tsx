// PDF Editor: frame, ribbon, document tabs, panels, and every action.
import { exportRunning, type ExportFormat } from './ExportDlg';
import { loadFonts } from './fontlist';
import { lockedBigNotice } from './bigLocked';
import { UpdateCard, useUpdates } from './Updates';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { gcc, baseName, dirName, joinPath, type AppInfo, type Recovery, type TabMove, type UpdatedInfo, type GatherResult } from './api';
import { startEngines, rendererFor, renderers, mu, editor as editWorker, batcher, muBatch, pinCount, pinLog, type StuckNotice, type MemoryAsk } from './engines';
import { PdfDoc, replaceRecovery, onCrash, wasPlannedRestart, wasStuckRestart, plannedRestartLostWork, restartEditingEngine, type Scale } from './doc';
import { previewCache, tiles } from './tiles';
import type { PrintSettings } from './PrintDlg';
import { Viewer, markClip, type ViewerApi, type ViewerEvent, type SelItem, type Hit, type PlaceItem } from './Viewer';
import { Ribbon, TAB_NAMES, type RibbonTab, type RibbonCmd } from './Ribbon';
import { ToolSearch, type ExtraCmd, type FoundCmd } from './ToolSearch';
import { AiPanel, forgetAiFor, type AiSettings } from './AiPanel';
import { SidePanel, forgetThumbScroll, type SideKind } from './Side';
import { LangChooser } from './Lang';
import { PropsPanel, panelEditsDone } from './PropsPanel';
import { Ico } from './icons';
import { type Toast } from './Modal';
import { TOOLS, toolStyle, MEASURE_TOOLS, HOW_HINT, type ToolId, type Style, type MeasureHow } from './tools';
import { builtinStamps, stampWords, fillFields, designSize, dataUrlToBytes, type StampDef, type StampWords } from './stamps';
import type { ScanSource } from './StampScan';
import { STANDARD_SCALES, PT_M, dist, fmtLen, scaleText, type MeasureFmt } from './geom';
import { measureNumber, perimeterNumber, bySheetTable, measureRow, headRow, MEASURE_HEAD, MEASURE_WIDTHS } from './measurexl';
import { charsToWords, wordsToTable, toTsv, toHtml } from './table';
import { ocrPage, ocrLangOf, type OcrLang } from './ocr';
import { writeXlsx } from './xlsxwrite';
import * as D from './Dialogs';
import { dragged, dropPages, pagesLabel } from './pagedrag';
import { followPages, cleanSettings } from './pagesel';
import { copyTargetRefused, setPathPlatform } from './dlgutil';
import type { Pt, Rect, AnnotData, AnnotSpec } from '../engine/mu';
import { APP_NAME, WORD_LEAD, WORD_REST } from './brand';
import { t, tn, nt, td, fmtDateTime, latinKey, dir, iso } from '../i18n';
import { T } from '../i18n/T';

export type ThemeMode = 'system' | 'light' | 'dark';
const resolveTheme = (m: ThemeMode) => (m !== 'system' ? m : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export interface ChestItem { id: string; name: string; tool: ToolId; style: Partial<Style>; place?: { stampId?: string } }

export interface Settings {
  /** measuring: unit and decimals for new measurements */
  measureFmt?: MeasureFmt;
  /** how an Area / Perimeter is drawn: corners, a rectangle, a circle */
  measureHow?: MeasureHow;
  reopenAfterRestart?: string[] | null;
  /** the interface language chosen (PLAN-I18N 2.6): absent until chosen or dismissed - then the chooser shows */
  uiLang?: string;
  author?: string;
  theme?: ThemeMode;
  styles?: Partial<Record<ToolId, Partial<Style>>>;
  stamps?: StampDef[];
  /** what the ready-made stamps say in the PDF: English or the interface language (not set: the interface's) */
  stampWords?: StampWords;
  signatures?: { id: string; image: string; w: number; h: number }[];
  chest?: ChestItem[];
  recent?: string[];
  snap?: boolean;
  /** lines drawn straight (0 / 45 / 90°) without holding Shift - F8 */
  ortho?: boolean;
  /** Crosshair (F6) and Magnifier (F7) while drawing; the magnifier's zoom (x the view's) */
  cross?: boolean;
  loupe?: boolean;
  loupeZoom?: number;
  wheelZoom?: boolean;
  /** Apply redaction also removes stamps, signatures and form fields under the boxes - default off (0.14.3 F1) */
  redactMarkups?: boolean;
  keepTool?: boolean;
  /** links shown with a faint blue mark (on screen only, never printed or saved) - default on, 14.5 */
  linkMarks?: boolean;
  /** last print settings */
  print?: PrintSettings;
  /** the markup / tool settings panel on the right (false: closed) */
  propsPanel?: boolean;
  ocrLang?: OcrLang;
  /** export to Word / Excel: last choices */
  export?: { sheets?: 'joined' | 'pages'; ocr?: boolean; dropStamps?: boolean; open?: boolean };
  backups?: boolean;
  ai?: AiSettings;
}

export type Dialog =
  | { k: 'password'; path: string; err?: string; doc: PdfDoc }
  | { k: 'calibrate'; page: number; a: Pt; b: Pt }
  | { k: 'scale'; page: number }
  | { k: 'viewport'; page: number; rect: Rect }
  | { k: 'stamps'; scan?: ScanSource }
  | { k: 'copypages'; items: SelItem[] }
  | { k: 'signature' }
  | { k: 'merge'; files?: string[]; trees?: GatherResult[] }
  | { k: 'split' }
  | { k: 'extract' }
  | { k: 'rotate' }
  | { k: 'toPictures' }
  | { k: 'link'; page: number; rect: Rect; edit?: { k: number; uri: string | null; page: number } }
  | { k: 'fromPictures'; files: string[] }
  | { k: 'insert'; at: number; mode?: 'insert' | 'replace' }
  | { k: 'compress'; files?: string[] }
  | { k: 'marks'; batch: boolean }
  | { k: 'protect' }
  | { k: 'ocr'; pages?: number[] }
  | { k: 'batch-ocr' }
  | { k: 'batch-flatten' }
  | { k: 'redact-search' }
  | { k: 'props' }
  | { k: 'print'; page: number; area?: Rect }
  | { k: 'counttag'; page: number }
  | { k: 'settings' }
  | { k: 'count' }
  | { k: 'moved' }
  | { k: 'whatsnew'; back?: boolean }
  | { k: 'licences' }
  | { k: 'report'; shot: string | null; /** a language request (PLAN-I18N 2.6), not a problem */ lang?: boolean }
  | { k: 'ai-keys' }
  | { k: 'crop'; page: number; rect: Rect }
  | { k: 'table'; rows: string[][]; page: number; rect: Rect; docId: string }
  | { k: 'export'; format: ExportFormat }
  | { k: 'sheets' }
  | { k: 'about' };

let toastSeq = 1;

/** dialogs that work on the file in front when they were opened */
const FOR_THE_FILE = new Set<Dialog['k']>(['calibrate', 'scale', 'viewport', 'copypages', 'split', 'extract', 'rotate', 'toPictures', 'link', 'table', 'insert', 'protect', 'ocr', 'redact-search', 'props', 'print', 'crop', 'export', 'sheets']);
const forTheFile = (x: Dialog | null) => !!x && (FOR_THE_FILE.has(x.k) || (x.k === 'marks' && !x.batch));

/** tabs closed whose engine clean-up is still running */
const closing = new Set<Promise<unknown>>();

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  // the first-start language chooser (PLAN-I18N 2.6): until a language is chosen or it is dismissed
  const [langAsk, setLangAsk] = useState(false);
  const [settings, setSettingsState] = useState<Settings>({});
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState('');
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [docs, setDocs] = useState<PdfDoc[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ver, setVer] = useState(0);
  const [rtab, setRtab] = useState<RibbonTab>('home');
  const [tool, setToolState] = useState<ToolId>('select');
  const [sel, setSel] = useState<SelItem[]>([]);
  // the selected markups' data: the ribbon's Style group edits them (as the side panel does)
  const [selItems, setSelItems] = useState<AnnotData[]>([]);
  const [pageSel, setPageSel] = useState<number[]>([]);
  const [side, setSide] = useState<SideKind | null>('pages');
  /** every ribbon button (filled by the Ribbon; read by Find a tool) */
  const ribbonCmds = useRef<(() => RibbonCmd[]) | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<'ask' | 'translate'>('ask');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const dialogRef = useRef<Dialog | null>(null);
  dialogRef.current = dialog;
  /** Explorer > Combine with PDF Editor: the Merge dialog with those files. More arriving later
   *  join an open Merge dialog; another dialog open (a password, a running job) is not replaced -
   *  they wait until it closes. One file on its own just opens. */
  const combineWaiting = useRef<string[]>([]);
  /** folders from Explorer's "Combine PDFs with ..." (walked: trees) waiting the same way (14.10) */
  const combineTrees = useRef<GatherResult[]>([]);
  /** to the open Merge dialog - one just opened may not listen yet: asked again for up to 3 s */
  const toMerge = (files: string[], trees: GatherResult[], tries: number) => {
    if (!files.length && !trees.length) return;
    if (!window.dispatchEvent(new CustomEvent('gcc-merge-add', { detail: { files, trees }, cancelable: true }))) return;
    if (dialogRef.current?.k !== 'merge') combineFiles(files, trees);
    else if (tries < 20) window.setTimeout(() => toMerge(files, trees, tries + 1), 150);
    else { combineWaiting.current.push(...files); combineTrees.current.push(...trees); }
  };
  const combineFiles = (files: string[], trees: GatherResult[] = []) => {
    const d = dialogRef.current;
    const withPdfs = trees.filter((t) => t.count > 0);
    if (trees.length && !withPdfs.length && !files.length) { toast(trees.length === 1 ? t('No PDFs in that folder (or in its sub-folders).') : t('No PDFs in those folders.'), 'info', undefined, 8000); return; }
    if (d?.k === 'merge') { toMerge(files, withPdfs, 0); return; }
    if (d) {
      const n = files.length + withPdfs.reduce((s, t) => s + t.count, 0);
      if (n) toast(tn(n, 'Combine: {n} file from Explorer – the Merge dialog opens when this dialog is closed.', 'Combine: {n} files from Explorer – the Merge dialog opens when this dialog is closed.'), 'info', undefined, 8000);
      combineWaiting.current.push(...files);
      combineTrees.current.push(...withPdfs);
      return;
    }
    const all = [...new Set([...combineWaiting.current.splice(0), ...files])];
    const ts = [...combineTrees.current.splice(0), ...withPdfs];
    // (marked open at once: a second batch before the next render joins it, not replaces it)
    // (a folder opens the dialog even with one PDF in it: the person asked to combine)
    if (all.length > 1 || ts.length) { const nd: Dialog = { k: 'merge', files: all, trees: ts }; dialogRef.current = nd; setDialog(nd); } else void openPaths(all).catch(fail);
  };
  useEffect(() => {
    if (dialog) return;
    // the next password-protected file waiting for its prompt
    const w = waitingPw.current.shift();
    if (w) { const d: Dialog = { k: 'password', path: w.path, doc: w.doc }; dialogRef.current = d; setDialog(d); return; }
    if (combineWaiting.current.length || combineTrees.current.length) combineFiles([]);
  }, [dialog]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const upd = useUpdates();
  const [updated, setUpdated] = useState<UpdatedInfo | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pageNo, setPageNo] = useState(0);
  const [status, setStatus] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [place, setPlace] = useState<PlaceItem | null>(null);
  const [countGroup, setCountGroup] = useState('Count 1');
  const [menu, setMenu] = useState<{ x: number; y: number; page: number; at: Pt; text: string | null } | null>(null);
  /** the area marked with the Snapshot tool (it stays: right-click it to print, copy or save it) */
  const [marked, setMarked] = useState<{ docId: string; page: number; rect: Rect } | null>(null);
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [recovery, setRecovery] = useState<Recovery[]>([]);
  const [commentFocus, setCommentFocus] = useState(0);
  const [dragTab, setDragTab] = useState<string | null>(null);
  /** a tab being dragged: reordered along the strip, or out of it (to another window / a new one) */
  const [tabDrag, setTabDrag] = useState<{ id: string; x: number; y: number; out: boolean } | null>(null);
  /** a tab from another window is held over this one */
  const [dropHere, setDropHere] = useState(false);
  const [tabList, setTabList] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const tabHover = useRef(0);
  const viewer = useRef<ViewerApi | null>(null);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const doc = docs.find((d) => d.id === activeId) || null;
  const S = useRef(settings);
  S.current = settings;
  const styleSave = useRef(0);
  // (a style change still waiting to be written goes now if the window closes)
  useEffect(() => {
    const f = () => { if (styleSave.current) { window.clearTimeout(styleSave.current); styleSave.current = 0; void gcc.setSettings({ styles: S.current.styles }).catch(() => {}); } };
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, []);
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const pageNoRef = useRef(0);
  pageNoRef.current = pageNo;
  // handle for the automated tests (and for support: F12 console)
  // an engine had to be restarted (out of memory on a monster file): the window carried on
  useEffect(() => onCrash((kind) => {
    if (kind === 'edit' && wasStuckRestart()) {
      if (docsRef.current.length) toast('The editing engine was restarted. Your files were reopened from the last automatic copy – changes from the last minute or two may need redoing; undo starts again.', 'err', undefined, 15000);
    }
    else if (kind === 'edit' && wasPlannedRestart()) {
      // ("all there" only when every file's unsaved work was copied first)
      if (plannedRestartLostWork()) toast('The editing engine was refreshed, but the latest changes of a file could not be kept for it (no room for the automatic copy?) – check your last changes; undo starts again from here.', 'err', undefined, 12000);
      else if (docsRef.current.length) toast('The editing engine was refreshed. Your work is all there; undo starts again from here.', 'info', undefined, 8000);
    }
    else if (kind === 'edit' && docsRef.current.length) toast('The editing engine ran out of memory and was restarted. Your files were reopened from the last automatic copy – changes from the last minute or so may need redoing; undo starts again.', 'info', undefined, 12000);
    setVer((v) => v + 1);
  }), []);
  // (tests: a tab dropped at a screen point, as a drag out of the strip ends)
  const moveRef = useRef<(id: string, x: number, y: number) => Promise<void>>(async () => {});
  moveRef.current = async (id, x, y) => { const d = docsRef.current.find((k) => k.id === id); if (d) await moveTab(d, await gcc.tabTarget(x, y), x, y); };
  useEffect(() => { (window as unknown as { __gcc: unknown }).__gcc = { moveTo: (id: string, x: number, y: number) => moveRef.current(id, x, y), docs: () => docsRef.current, active: () => docsRef.current.find((d) => d.id === activeRef.current) || null, viewer: () => viewer.current, tiles, pinCount, pinLog, engines: { mu, renderers, editor: editWorker, batcher, muBatch }, ocr: (lang: OcrLang) => { const d = docsRef.current.find((x) => x.id === activeRef.current)!; return ocrPage(d.id, 0, d.pages[0].w, d.pages[0].h, { lang }); },
    // (the layout check, tests/e2e-i18n-layout.mjs: every screen reached the same way in every language)
    dialog: (d: Dialog | null) => setDialog(d), ribbonTab: (r: RibbonTab) => setRtab(r), side: (s: SideKind | null) => setSide(s), langAsk: (b: boolean) => setLangAsk(b), toastT: (k: string, v: Record<string, unknown>) => toast(td(k, v), 'info', undefined, 60000), toast: (s: string, kind?: Toast['kind']) => toast(s, kind, undefined, 60000) }; }, []);

  // ---------------------------------------------------------------- start-up

  // Greenline's user counter: the first-start pop-up, once per start, when nothing else is open
  // (nothing is sent until it is answered; the company build has no counter: active is false)
  // (first, once, the notice of a company copy that moved to Greenline - the pop-up follows it, never under it)
  const countAsked = useRef(false);
  const movedAsked = useRef<'no' | 'asking' | 'done'>('no');
  const [movedStep, setMovedStep] = useState(0); // (changes when the notice question is answered: the effect runs again)
  useEffect(() => {
    if (!ready || dialog) return;
    if (movedAsked.current === 'no') {
      movedAsked.current = 'asking';
      const next = () => { movedAsked.current = 'done'; setMovedStep((v) => v + 1); };
      void gcc.updateMovedClaim().then((show) => { if (show) setDialog((cur) => cur || { k: 'moved' }); next(); }).catch(next);
      return;
    }
    if (movedAsked.current !== 'done' || countAsked.current) return;
    countAsked.current = true;
    void gcc.countClaim().then((ask) => { if (ask) setDialog((cur) => cur || { k: 'count' }); }).catch(() => {});
  }, [ready, dialog, movedStep]);

  useEffect(() => {
    void (async () => {
      try {
        const i = await gcc.info();
        // (file names compared as this system does: case matters except on Windows)
        setPathPlatform(i.platform);
        // (a damaged entry in the settings file must not blank the window - nothing on screen could put it right)
        const raw = (await gcc.settings()) as Settings & { $stale?: boolean };
        const s = cleanSettings(raw);
        delete (s as { $stale?: boolean }).$stale;
        // the settings file was in use (an antivirus scan): a stand-in copy came - read again in a
        // moment, before anything is built on its lists (a stamp saved would replace them all)
        if (raw.$stale) {
          void (async () => {
            for (let k = 0; k < 15; k++) {
              await new Promise((r) => window.setTimeout(r, 2000));
              const t = (await gcc.settings().catch(() => null)) as (Settings & { $stale?: boolean }) | null;
              if (t && !t.$stale) { const c = cleanSettings(t); delete (c as { $stale?: boolean }).$stale; setSettingsState(c); return; }
            }
          })();
        }
        setInfo(i);
      setLangAsk(!!i.langAsk);
        setSettingsState(s);
        setThemeMode(s.theme || 'system');
        await startEngines();
        setReady(true);
        void loadFonts();
        setRecovery(await gcc.recoveryList());
        void gcc.updateAfterStart().then((x) => { if (x) setUpdated(x); }).catch(() => {});
        // after a restart for an update: the files that were open come back
        const again = Array.isArray(s.reopenAfterRestart) ? s.reopenAfterRestart.filter((x) => typeof x === 'string') : [];
        if (again.length) void gcc.setSettings({ reopenAfterRestart: null }).catch(() => {});
        const toOpen = [...again.filter((x) => !i.open.includes(x)), ...i.open];
        if (toOpen.length) void openPaths(toOpen).catch(fail);
      } catch (e) {
        setFatal(String((e as Error).message || e));
      }
    })();
    gcc.onOpen((files) => void openPaths(files).catch(fail));
    // another window changed the settings: taken in here, so this window's next write of a whole
    // list (recent files, stamps, signatures, Tool chest) keeps what the other one added or removed
    gcc.onSettings?.((patch) => { setSettingsState((s) => ({ ...s, ...cleanSettings(patch as Partial<Settings>) })); if ('uiLang' in patch) setLangAsk(false); });
    gcc.onAdopt((p) => void adopt(p));
    gcc.onTabHover((on) => setDropHere(on));
    // Explorer > Combine with PDF Editor: the Merge dialog with those files (one file: just open it)
    gcc.onCombine((files, trees) => combineFiles(files, trees || []));
    gcc.ready();
    // the window's close button: with several files open, close just this one or all of them
    // (the graphics memory may have been reset: Windows unlocked or woken up, or a canvas lost and
    // restored - pages already drawn came back blank; drawn again)
    gcc.onRedraw?.(() => tiles.reset());
    document.addEventListener('contextrestored', () => tiles.reset(), true);
    gcc.onClosing((o) => void (async () => {
      const ds = docsRef.current;
      const ex = exportRunning.docId ? ds.find((x) => x.id === exportRunning.docId) : null;
      if (ex && !(await stopExport(ex.name))) { gcc.closeCancelled(); return; }
      // (a restart for an update closes everything - "just this file" makes no sense there)
      if (ds.length > 1 && !o.restart) {
        const cur = ds.find((d) => d.id === activeRef.current) || ds[0];
        const r = await gcc.confirm({ message: tn(ds.length, '{n} file is open', '{n} files are open'), detail: t('Close all of them, or just this file?'), buttons: [t('Close all'), t('Close only {name}', { name: cur.name }), t('Cancel')] });
        if (r === 2) { gcc.closeCancelled(); return; }
        if (r === 1) { await closeDoc(cur); gcc.closeCancelled(); return; }
      }
      if (!(await closeAll())) { gcc.closeCancelled(); return; }
      // a restart for an update reopens the files afterwards - listed once they are saved: a file
      // that got its name at the "Save changes?" question (a merged one, restored work) comes back too
      const paths = o.restart ? ds.map((d) => d.path).filter((x): x is string => !!x) : [];
      if (paths.length) await gcc.setSettings({ reopenAfterRestart: paths }).catch((e: unknown) => gcc.log('reopen list: ' + e));
      gcc.closed();
    })().catch((e) => { fail(e); gcc.closeCancelled(); }));
  }, []);

  useEffect(() => {
    const apply = () => { const r = resolveTheme(themeMode); document.documentElement.dataset.theme = r; void gcc.setTheme(r); };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  useEffect(() => { void gcc.setTitle(doc ? `${doc.name}${doc.dirty ? ' •' : ''} – ${APP_NAME}` : APP_NAME); }, [doc, ver]);

  /** settings changed: shown at once, written to disk; a write that fails says so (a stamp or a
   *  drawn signature looked saved - and was gone after a restart). Resolves false when not saved. */
  const saveSettings = useCallback((patch: Partial<Settings>): Promise<boolean> => {
    setSettingsState((s) => ({ ...s, ...patch }));
    return gcc.setSettings(patch as Record<string, unknown>).then(() => true, (e: unknown) => {
      gcc.log('settings: ' + e);
      toast(t("Your settings couldn't be saved on this PC ({err}). They stay until {app} is closed.", { err: String((e as Error)?.message || e), app: APP_NAME }), 'err', undefined, 10000);
      return false;
    });
  }, []);

  // ---------------------------------------------------------------- toasts

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], ms = 4500) => {
    const id = toastSeq++;
    // (the same message again while it shows: one, not a stack of copies)
    setToasts((t) => [...t.filter((x) => x.kind === 'busy' || x.text !== text).slice(-4), { id, text, kind, action }]);
    if (kind !== 'busy') window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
    return id;
  }, []);
  const updToast = (id: number, patch: Partial<Toast>) => setToasts((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  // an engine the app gave up on (it kept stopping): said, and left up for a while
  useEffect(() => {
    const f = (e: Event) => toast(String((e as CustomEvent).detail || t('An engine keeps stopping.')), 'err', undefined, 60000);
    window.addEventListener('gcc-engine-gaveup', f);
    return () => window.removeEventListener('gcc-engine-gaveup', f);
  }, [toast]);

  // an engine that has stopped answering (PLAN 10.4): the person decides - the editing engine holds
  // the undo history and the batch engine a running job, so neither is restarted unasked
  useEffect(() => {
    const over = (e: Event) => setToasts((t) => t.filter((x) => x.key !== String((e as CustomEvent).detail)));
    const f = (e: Event) => {
      const { engine, kind, ms, restart } = (e as CustomEvent<StuckNotice>).detail;
      const for_ = ms >= 90_000 ? tn(Math.round(ms / 60_000), '{n} minute', '{n} minutes') : tn(Math.round(ms / 1000), '{n} second', '{n} seconds');
      const name = td(engine).toLowerCase();
      const text = kind === 'edit'
        ? t('The {engine} has not answered for {time}. Restarting it reopens your files from the last automatic copy: changes from the last minute or two and the undo history will be lost.', { engine: name, time: for_ })
        : t('The {engine} has not answered for {time}. Restarting it stops the job it is running.', { engine: name, time: for_ });
      setToasts((cur) => [...cur.filter((x) => x.key !== engine), { id: toastSeq++, text, kind: 'err', key: engine, actions: [{ label: t('Keep waiting'), run: () => {} }, { label: t('Restart it'), run: restart }] }]);
    };
    window.addEventListener('gcc-engine-stuck', f);
    window.addEventListener('gcc-engine-stuck-over', over);
    return () => { window.removeEventListener('gcc-engine-stuck', f); window.removeEventListener('gcc-engine-stuck-over', over); };
  }, []);

  // the editing engine's memory is nearly used up (PLAN 10.5): asked, never restarted unasked - the
  // undo history would go. "Not now" leaves a line in the status bar, which asks again when clicked.
  const [memLow, setMemLow] = useState(false);
  const askMemory = useCallback(() => {
    setToasts((cur) => [...cur.filter((x) => x.key !== 'memory'), {
      id: toastSeq++, kind: 'err', key: 'memory',
      text: t('The editing engine is nearly out of memory. Restart it now? Your changes are kept; undo starts again.'),
      actions: [
        { label: t('Restart now'), run: () => { restartEditingEngine().then(() => setMemLow(false), (e: unknown) => toast(String((e as Error)?.message || e), 'err', undefined, 12000)); } },
        { label: t('Not now'), run: () => {} },
      ],
    }]);
  }, [toast]);
  useEffect(() => {
    const f = () => { setMemLow(true); askMemory(); };
    window.addEventListener('gcc-engine-memory', f);
    return () => window.removeEventListener('gcc-engine-memory', f);
  }, [askMemory]);
  // (a new editing engine has all its memory again)
  useEffect(() => onCrash((kind) => { if (kind === 'edit') setMemLow(false); }), []);

  // ---------------------------------------------------------------- the selection's style (ribbon)

  useEffect(() => {
    let live = true;
    if (!doc || !sel.length) { setSelItems([]); return; }
    // (only the pages of the selection)
    void Promise.all([...new Set(sel.map((x) => x.page))].map((pg) => doc.annots(pg))).then((lists) => {
      if (live) setSelItems(lists.flat().filter((a) => sel.some((x) => x.page === a.page && x.id === a.id)));
    }).catch(() => { if (live) setSelItems([]); });
    return () => { live = false; };
  }, [doc, sel, ver]);
  /** a style change for the selected markups (a function: each its own, e.g. text keeps its font) */
  const editSel = (patch: Partial<AnnotSpec> | ((a: AnnotData) => Partial<AnnotSpec>)) => {
    if (!doc) return;
    // (the selection as it is now - the data can be a moment behind it; redactions and form
    // fields aren't styled from here)
    const now = selItems.filter((a) => sel.some((x) => x.page === a.page && x.id === a.id) && a.type !== 'Redact' && a.type !== 'Widget');
    const list = now.filter((a) => !a.locked);
    if (!list.length) { if (now.length) toast(t('Locked – unlock it first.'), 'info'); return; }
    doc.update(list.map((a) => ({ page: a.page, id: a.id, patch: typeof patch === 'function' ? patch(a) : patch })), t('Change style')).catch((e) => toast(String((e as Error).message || e), 'err'));
  };
  const endToast = (id: number, text?: string, kind: Toast['kind'] = 'ok') => {
    if (!text) { setToasts((t) => t.filter((x) => x.id !== id)); return; }
    updToast(id, { text, kind });
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  };
  const fail = (e: unknown) => { gcc.log(String((e as Error)?.stack || e)); toast(String((e as Error)?.message || e), 'err', undefined, 8000); };

  /** run something long with a busy note */
  // once: the same job asked for again while it runs (a double-click on a dialog's Apply / Insert /
  // Merge, Ctrl+S pressed twice on one file) is not done twice. (Not for page turns and the like:
  // pressing Rotate twice means twice.) A text names the job (default: the label - two open
  // files with the same name had one label, and the second one's save was skipped without a word).
  const running = useRef(new Set<string>());
  const busy = async <T,>(label: string, fn: (set: (t: string) => void) => Promise<T>, once: boolean | string = false): Promise<T | undefined> => {
    const key = typeof once === 'string' ? once : label;
    if (once && running.current.has(key)) return undefined;
    if (once) running.current.add(key);
    const id = toast(label, 'busy');
    try {
      const r = await fn((t) => updToast(id, { text: t }));
      endToast(id);
      return r;
    } catch (e) {
      endToast(id);
      fail(e);
      return undefined;
    } finally { if (once) running.current.delete(key); }
  };

  // ---------------------------------------------------------------- documents

  // the selection never points at markups that are gone (undo, redo, a paste undone...): acting
  // on them failed with "That markup no longer exists"
  useEffect(() => {
    const d = docsRef.current.find((x) => x.id === activeRef.current);
    if (!d || !sel.length) return;
    let live = true;
    void Promise.all([...new Set(sel.map((s) => s.page))].map((pg) => d.annots(pg).then((l) => [pg, l] as const))).then((lists) => {
      if (!live) return;
      const ok = sel.filter((s) => lists.some(([pg, l]) => pg === s.page && l.some((a) => a.id === s.id)));
      if (ok.length !== sel.length) setSel(ok);
    }).catch(() => { /* the next change looks again */ });
    return () => { live = false; };
  }, [ver]);
  const watch = (d: PdfDoc) => d.on(() => setVer((v) => v + 1));

  const addRecent = (p: string) => {
    const r = [p, ...(S.current.recent || []).filter((x) => x.toLowerCase() !== p.toLowerCase())].slice(0, 15);
    void saveSettings({ recent: r });
  };

  /** files being opened now, and password-protected ones waiting for their prompt (lower-case
   *  paths): asked to open again meanwhile (a second double-click in Explorer, the same file twice
   *  in one list), a file got two tabs that saved over each other */
  const opening = useRef(new Set<string>());
  const waitingPw = useRef<{ path: string; doc: PdfDoc }[]>([]);
  /** a password prompt - one at a time: several protected files opened together each get theirs
   *  in turn (only the last one was asked; the others were silently not opened) */
  const askPassword = (path: string, doc: PdfDoc) => {
    if (dialogRef.current) { waitingPw.current.push({ path, doc }); return; }
    const d: Dialog = { k: 'password', path, doc };
    dialogRef.current = d;
    setDialog(d);
  };
  const pwPending = (p: string) => {
    const k = p.toLowerCase();
    const cur = dialogRef.current;
    return (cur?.k === 'password' && cur.path.toLowerCase() === k) || waitingPw.current.some((w) => w.path.toLowerCase() === k);
  };

  async function openPaths(paths0: string[]): Promise<PdfDoc | null> {
    // pictures (opened, dropped, sent from Explorer): offered as a new PDF made of them
    const pics = paths0.filter((x) => D.PICTURE_RE.test(x));
    const paths = paths0.filter((x) => !D.PICTURE_RE.test(x));
    if (pics.length) {
      // (another window open here: said, not dropped silently)
      const busyWith = dialogRef.current && dialogRef.current.k !== 'fromPictures';
      if (busyWith) toast(tn(pics.length, '{n} picture not taken – close the open window first, then drop it again (or File > New from pictures).', '{n} pictures not taken – close the open window first, then drop them again (or File > New from pictures).'), 'info', undefined, 8000);
      else setDialog((d) => (d?.k === 'fromPictures' ? { k: 'fromPictures', files: [...d.files, ...pics.filter((x) => !d.files.includes(x))] } : d ? d : { k: 'fromPictures', files: pics }));
    }
    if (!paths.length) return null;
    await startEngines();
    let last: PdfDoc | null = null;
    for (const p of paths) {
      const open = docsRef.current.find((d) => d.path && d.path.toLowerCase() === p.toLowerCase());
      if (open) { last = open; continue; }
      const key = p.toLowerCase();
      if (opening.current.has(key) || pwPending(p)) continue;
      opening.current.add(key);
      // the same file by another name (Y:\Tenders\x.pdf and \\server\share\Tenders\x.pdf): its tab
      const twin = await openTwin(p).catch(() => null);
      if (twin) { opening.current.delete(key); last = twin; continue; }
      const d = await busy(t('Opening {name}…', { name: baseName(p) }), async () => {
        const st = await gcc.stat(p);
        const doc = new PdfDoc(p);
        // the engines read the file on demand: a 500 MB file is not loaded whole
        // (if it can't be opened, the engines let go of it - Windows would keep it locked)
        const r = await doc.load({ path: p }).catch(async (e) => { await doc.close().catch(() => {}); throw e; });
        if (r === 'password') { askPassword(p, doc); return null; }
        doc.readOnly = !!st && !st.writable;
        doc.mtime = st?.mtime || 0;
        // back to where it was last left
        const v = await gcc.viewGet(p).catch(() => null);
        if (v && v.anchor && v.anchor.page < doc.pages.length) {
          doc.view.fit = v.fit;
          doc.view.z = v.z || 0; // the exact zoom it had (in fit modes too: a refit keeps the spot)
          doc.view.anchor = v.anchor;
          doc.view.restore = true;
        }
        if (st) previewCache.set(doc.id, fingerprint(p + '|' + st.size + '|' + Math.round(st.mtime)));
        return doc;
      }).finally(() => opening.current.delete(key));
      if (d) { addDoc(d); last = d; addRecent(p); }
    }
    if (last && !holdFront()) setActiveId(last.id);
    return last;
  }

  /** which file each open tab is (asked once per path) */
  const fileIds = useRef(new Map<string, { path: string; real: string; fid: string }>());
  async function openTwin(p: string): Promise<PdfDoc | null> {
    const others = docsRef.current.filter((d) => d.path);
    if (!others.length) return null;
    const st = await gcc.stat(p);
    if (!st || (!st.real && !st.fid)) return null;
    for (const d of others) {
      let id = fileIds.current.get(d.id);
      if (!id || id.path !== d.path) {
        const s2 = await gcc.stat(d.path!).catch(() => null);
        id = { path: d.path!, real: s2?.real || '', fid: s2?.fid || '' };
        fileIds.current.set(d.id, id);
      }
      // (the resolved paths decide when both have one: the volume:file number comes as a plain
      // number, which on a big NTFS disk is rounded - two files next to each other in a folder
      // can share it, and the second one opened showed the first one's tab. The number only
      // where a path could not be resolved)
      if (st.real && id.real ? st.real === id.real : !!st.fid && st.fid === id.fid) return d;
    }
    return null;
  }

  /** a dialog working on the file in front is open: a file opened meanwhile (from Explorer, a tab
   *  from another window) waits behind it - in front, the dialog's crop / scale / pages went to it */
  /** a file brought to the front together with a dialog for it (A.ocrOf): that dialog stays */
  const dialogFor = useRef<string | null>(null);
  const holdFront = () => forTheFile(dialogRef.current) && docsRef.current.some((x) => x.id === activeRef.current);

  function addDoc(d: PdfDoc) {
    if (docsRef.current.includes(d)) return;
    watch(d);
    // (the ref at once: the next file of the same list is checked against it before React draws)
    docsRef.current = [...docsRef.current, d];
    setDocs((ds) => (ds.includes(d) ? ds : [...ds, d]));
    if (holdFront()) toast(t('{name} is open in a new tab.', { name: d.name }), 'info');
    else {
      setActiveId(d.id);
      setSel([]);
      setPageSel([]);
    }
    if (d.lossy) toast(t('{name} was damaged; it was repaired while opening. Save to keep the repaired copy.', { name: d.name }), 'info', undefined, 8000);
    if (d.lockedBig) toast(lockedBigNotice(d.name, d.lockedBig), 'info', undefined, 14000);
    if (d.heavy) toast(t('{name} is an extremely heavy drawing (millions of separate line pieces). They were joined into fewer lines so it can be drawn at all - same drawing, very dense hatching may look a touch darker. The first picture can take half a minute.', { name: d.name }), 'info', undefined, 12000);
    if (d.readOnly) toast(t('{name} is read-only here – use Save as to keep changes.', { name: d.name }), 'info');
  }

  /** a file whose password is known (moved here from another window) */
  async function openWithPassword(path: string, pw: string): Promise<PdfDoc | null> {
    await startEngines();
    const st = await gcc.stat(path);
    const d = new PdfDoc(path);
    const r = await d.load({ path }, pw).catch(async (e) => { await d.close().catch(() => {}); throw e; });
    if (r === 'password') { await d.close().catch(() => {}); return null; }
    d.readOnly = !!st && !st.writable;
    d.mtime = st?.mtime || 0;
    addDoc(d);
    return d;
  }

  /** the password typed: the file opens (a few seconds for a big one). Enter pressed again
   *  meanwhile does nothing; closing the prompt meanwhile means the file is not wanted after all */
  // (per file: a prompt closed while its file loads doesn't hold up the next one's Enter)
  const pwLoading = useRef(new Set<PdfDoc>());
  async function passwordEntered(pw: string) {
    const dlg = dialogRef.current;
    if (dlg?.k !== 'password' || pwLoading.current.has(dlg.doc)) return;
    const { doc: d, path } = dlg;
    pwLoading.current.add(d);
    const tid = toast(t('Opening {name}…', { name: baseName(path) }), 'busy');
    let r: 'ok' | 'password';
    try { r = await d.load({ path }, pw); }
    catch (e) {
      // (the file gone, damaged...: said, and the engines let go of it - Windows would keep it locked)
      endToast(tid);
      await d.close().catch(() => {});
      setDialog((x) => (x?.k === 'password' && x.doc === d ? null : x));
      fail(e);
      return;
    } finally { pwLoading.current.delete(d); }
    endToast(tid);
    const now = dialogRef.current;
    if (now?.k !== 'password' || now.doc !== d) { await d.close().catch(() => {}); return; }
    if (r === 'password') { setDialog({ ...now, err: t('That password is not right.') }); return; }
    setDialog(null);
    const st = await gcc.stat(path);
    d.readOnly = !!st && !st.writable;
    addDoc(d);
    addRecent(path);
  }

  async function openDialog() {
    const files = await gcc.openDialog({ title: t('Open PDF') });
    if (files.length) await openPaths(files);
  }

  /** unsaved work back in a tab, from its recovery copy (left after a crash, or written to move
   *  the file here from another window) */
  async function restoreRec(r: { key: string; file: string; path: string | null; name: string; time?: number; base?: { path: string; size: number; mtime: number } | null; fileMtime?: number }, password?: string): Promise<PdfDoc | null> {
    await startEngines();
    // a copy of the recovery file is opened (the engines read it while the tab is open)
    let d: PdfDoc;
    if (r.base) {
      const st = await gcc.stat(r.base.path);
      if (!st || st.size !== r.base.size || Math.round(st.mtime) !== Math.round(r.base.mtime)) { toast(t("{name} was changed since, so the unsaved work can't be put back on it.", { name: r.name }), 'err'); return null; }
      d = new PdfDoc(null, r.name);
      if ((await d.load({ path: r.base.path, size: r.base.size, delta: await gcc.toTemp(r.file) }, password, true)) === 'password') { await d.close().catch(() => {}); throw new Error(t('{name} needs its password.', { name: r.name })); }
      addDoc(d);
    } else d = await loadNew(await gcc.toTemp(r.file), r.name, true, password);
    let path = r.path;
    // a whole copy (smaller files): its file was saved by something else after the copy was made -
    // saving over it would throw that away (the "changes only" copy above is refused the same way)
    if (!r.base && path && r.time) {
      const st = await gcc.stat(path).catch(() => null);
      // (the file's own time as it was then, when the copy says - both from the file server's clock;
      // a share whose clock runs ahead of this PC's made an untouched file look changed)
      if (st && (r.fileMtime ? Math.round(st.mtime) !== Math.round(r.fileMtime) : st.mtime > r.time + 2000)) {
        path = null;
        toast(t('{name} was changed since this unsaved work was kept, so it comes back as a new file – Save asks where to keep it.', { name: baseName(r.path!) }), 'info', undefined, 10000);
      }
    }
    d.path = path; d.name = r.name; d.dirty = true;
    // a recovery copy of its own first: if the app stops again before the next change,
    // the work is still there (the old one goes only once the new one is written)
    await replaceRecovery(d, r.key);
    setRecovery((x) => x.filter((y) => y.key !== r.key));
    return d;
  }

  // ---------------------------------------------------------------- tabs between windows

  /** a tab dragged out of the window (or "Move to new window"): its file opens in the other window
   *  - or a new one - and its tab here closes. Unsaved work goes along (undo starts again there). */
  async function moveTab(d: PdfDoc, target: number | null, x: number, y: number) {
    if (target === null && docsRef.current.length < 2) return;
    await settle(d);
    const page = d.id === activeRef.current ? pageNoRef.current : d.view.anchor?.page ?? 0;
    // (a file opened with its password goes with it: the other window opens it the same way)
    const p: TabMove = { path: d.path, name: d.name, page, readOnly: d.readOnly, password: d.password };
    const ok = await busy(t('Moving {name}…', { name: d.name }), async () => {
      if (d.dirty || !d.path) {
        await d.writeRecoveryNow(true);
        if (!d.lastRecovery) throw new Error(t('Could not keep the unsaved work for the move.'));
        p.rec = { key: d.id, file: d.lastRecovery.file, base: d.lastRecovery.base };
      } else if (d.view.anchor) await gcc.viewSet(d.path, { anchor: d.view.anchor, z: d.view.z, fit: d.view.fit, pages: d.pages.length }).catch(() => {});
      return gcc.tabMove(p, target, x, y);
    });
    if (!ok) { if (ok === false) toast(t('{name} could not be opened in the other window; it stays here.', { name: d.name }), 'err'); return; }
    // moved: this tab goes without asking (its work is in the other window now)
    d.dirty = false;
    await closeDoc(d, true);
    // a window whose last tab joined another window closes
    if (!docsRef.current.length && target !== null) gcc.closed();
  }
  /** a file arriving from another window */
  async function adopt(p: TabMove & { transfer: number }) {
    let d: PdfDoc | null = null;
    try {
      // the same file open here already: a clean copy here gives way to the one with changes;
      // changes on both sides - the move is refused (nothing is lost)
      const here = p.path ? docsRef.current.find((x) => x.path && x.path.toLowerCase() === p.path!.toLowerCase()) : null;
      if (here && p.rec) {
        if (here.dirty) { toast(t('{name} is open here with unsaved changes of its own – save or close one of them first.', { name: p.name }), 'err', undefined, 8000); gcc.adopted(p.transfer, false); return; }
        await closeDoc(here, true);
      }
      if (here && !p.rec) d = here;
      else if (p.rec) {
        d = await restoreRec({ ...p.rec, path: p.path, name: p.name }, p.password);
        if (d && p.readOnly) d.readOnly = true;
        if (d) toast(t('{name} moved here with its unsaved changes – undo starts again from here.', { name: p.name }), 'info', undefined, 6000);
      } else if (p.path) {
        d = p.password ? await openWithPassword(p.path, p.password) : await openPaths([p.path]);
      }
    } catch (e) { fail(e); }
    gcc.adopted(p.transfer, !!d);
    const pg = d ? Math.min(p.page, d.pages.length - 1) : 0;
    if (d && !holdFront()) {
      setActiveId(d.id);
      if (pg > 0) window.setTimeout(() => viewer.current?.goTo(pg), 150);
    } else if (d && pg > 0 && !d.view.restore) {
      // (waiting behind a dialog: it opens at its page when shown, not at page 1)
      d.view.anchor = { page: pg, x: 0, y: 0 };
      d.view.restore = true;
    }
  }

  /** a new tab from a file the app made (merge result, dragged pages...): no path until saved */
  async function newFromFile(file: string, name: string, temp = true) {
    const d = await loadNew(file, name, temp);
    // unsaved from the start, and its only other copy is a temp file (gone after a crash): a
    // recovery copy now - setting it as changed by hand skipped the automatic one
    void d.writeRecoveryNow().catch((e) => gcc.log('recovery of a new tab: ' + e));
    return d;
  }
  async function loadNew(file: string, name: string, temp = true, password?: string) {
    const d = new PdfDoc(null, name);
    if ((await d.load({ path: file }, password, temp)) === 'password') { await d.close().catch(() => {}); throw new Error(t('{name} needs its password.', { name })); }
    d.dirty = true;
    addDoc(d);
    return d;
  }

  async function saveDoc(d: PdfDoc, as = false): Promise<boolean> {
    try {
      // a save of this tab still running (Ctrl+S on a big file, then closing it): waited for, then
      // saved again only if something is still unsaved - it was skipped with no word, and "Save"
      // in the close question closed nothing (F26)
      const inFlight = d.saveRunning;
      if (inFlight) {
        await inFlight.catch(() => false);
        await new Promise((r) => setTimeout(r, 0));   // (its busy mark is let go of first)
        if (!d.dirty && !as) return true;
      }
      // (a comment just typed is in the file, and the file is "saved" afterwards, not still changed)
      await settle(d);
      if (!as && d.path && !d.readOnly) {
        // a digitally signed file that this save would rewrite: asked first (a copy keeps the
        // signed original as it is)
        if (await d.breaksSignatures()) {
          const r = await gcc.confirm({ message: t('“{name}” is digitally signed', { name: d.name }), detail: t('Pages were deleted, something was redacted or text was edited, so saving rewrites the file and its digital signatures will no longer be valid.\n\nSave a copy under another name to keep the signed file as it is.'), buttons: [t('Save a copy…'), t('Save anyway'), t('Cancel')], type: 'warning' });
          if (r === 2) return false;
          if (r === 0) return saveDoc(d, true);
        }
        const ok = await busy(t('Saving {name}…', { name: d.name }), () => d.save(), 'save:' + d.id);
        if (ok) { toast(t('Saved {name}', { name: d.name }), 'ok', undefined, 2000); return true; }
        // (failed, or Cancel when asked whether to save over someone else's version: nothing written)
        if (ok === undefined || ok === null) return false;
        // (its file is not there any more or can't be written: said, or Ctrl+S just opened Save as)
        toast(t("{name} can't be saved where it was (renamed, moved or deleted, its drive not connected, or read-only) – choose where to keep it.", { name: d.name }), 'info', undefined, 8000);
      }
      const target = await gcc.saveDialog({ title: t('Save as'), path: d.path ? joinPath(dirName(d.path), d.name.replace(/\.pdf$/i, '') + (d.readOnly && !as ? ' (edited)' : '') + '.pdf') : undefined, name: d.name });
      if (!target) return false;
      const other = docsRef.current.find((x) => x !== d && x.path && x.path.toLowerCase() === target.toLowerCase());
      if (other) { toast(t('That file is open in another tab – close it first.'), 'err'); return false; }
      const ok = await busy(t('Saving {name}…', { name: baseName(target) }), () => d.save(target), 'save:' + d.id);
      if (ok) { addRecent(target); toast(t('Saved {name}', { name: baseName(target) }), 'ok', undefined, 2500); setVer((v) => v + 1); }
      return !!ok;
    } catch (e) { fail(e); return false; }
  }

  /** what is still being typed is part of the file before it is saved, closed or moved: a
   *  comment in the right panel (saved when its box loses focus - a middle-click on the tab
   *  doesn't take the focus away) and a text box on the page; then the engine's answers to
   *  those changes, which is when the file counts as changed */
  async function settle(d: PdfDoc) {
    const f = document.activeElement as HTMLElement | null;
    if (f?.closest?.('.props')) f.blur();
    await d.finishEditing?.().catch(() => {});
    await panelEditsDone(d);
    // (Set scale / Calibrate close at once; the scale reaches the file a moment later)
    await D.scalesWritten();
  }

  /** close one tab; force: the "save?" question was already answered for it */
  async function closeDoc(d: PdfDoc, force = false): Promise<boolean> {
    // an export of this file under way: stopped only if the person says so
    if (exportRunning.docId === d.id && !(await stopExport(d.name))) return false;
    // a text box or comment still being typed in: its text counts as a change to ask about
    await settle(d);
    if (d.dirty && !force) {
      setActiveId(d.id);
      activeRef.current = d.id;
      const r = await gcc.confirm({ message: t('Save changes to {name}?', { name: d.name }), detail: t("Your changes are lost if you don't save them."), buttons: [t('Save'), t("Don't save"), t('Cancel')] });
      if (r === 2) return false;
      if (r === 0 && !(await saveDoc(d))) return false;
    }
    // remember where it was left: it reopens at the same page, spot and zoom
    if (d.path && d.view.anchor) void gcc.viewSet(d.path, { anchor: d.view.anchor, z: d.view.z, fit: d.view.fit, pages: d.pages.length }).catch(() => {});
    forgetAiFor(d.id);
    forgetThumbScroll(d.id);
    // the tab goes at once; the engines let go of the file in the background
    const pc = d.close().catch((e) => gcc.log('close: ' + e));
    closing.add(pc);
    void pc.finally(() => closing.delete(pc));
    // (the refs, not this render's activeId: the question above may have switched tabs, and
    // closing several tabs in a row runs before React draws again - the refs are kept current here)
    const ds = docsRef.current;
    const i = ds.indexOf(d);
    const rest = ds.filter((x) => x !== d);
    const cur = activeRef.current;
    const next = cur === d.id || !rest.some((x) => x.id === cur) ? rest[Math.min(Math.max(i, 0), rest.length - 1)]?.id ?? null : cur;
    docsRef.current = rest;
    activeRef.current = next;
    setDocs((all) => all.filter((x) => x !== d));
    setActiveId(next);
    setSel([]);
    return true;
  }

  /** an export is running: stop it? (closing its file, or the window) */
  async function stopExport(name: string): Promise<boolean> {
    if (!exportRunning.docId) return true;
    const r = await gcc.confirm({ message: t('{name} is being exported', { name }), detail: t('Stop the export and close? Nothing is saved from it.'), buttons: [t('Stop and close'), t('Cancel')] });
    if (r !== 0) return false;
    exportRunning.stop?.();
    setDialog((x) => (x?.k === 'export' ? null : x));
    // (the export ends at its next step; its file is let go)
    for (let i = 0; i < 40 && exportRunning.docId; i++) await new Promise((res) => setTimeout(res, 100));
    return true;
  }

  /** close several tabs; unsaved ones are asked about together (save all / don't save / each) */
  async function closeMany(list: PdfDoc[]): Promise<boolean> {
    for (const d of list) await settle(d);
    const dirty = list.filter((d) => d.dirty);
    let force = false;
    if (dirty.length > 1) {
      const r = await gcc.confirm({ message: tn(dirty.length, '{n} file has unsaved changes', '{n} files have unsaved changes'), detail: dirty.map((d) => '• ' + d.name).join('\n'), buttons: [t('Save all'), t("Don't save"), t('Ask for each'), t('Cancel')] });
      if (r === 3) return false;
      if (r === 0) for (const d of dirty) { setActiveId(d.id); activeRef.current = d.id; if (!(await saveDoc(d))) return false; }
      force = r === 0 || r === 1;
    }
    for (const d of list) if (!(await closeDoc(d, force))) return false;
    return true;
  }

  async function closeAll(): Promise<boolean> {
    if (!(await closeMany([...docsRef.current]))) return false;
    // recovery copies of "don't save" files must be gone before the app ends
    await Promise.race([Promise.all([...closing]), new Promise((r) => setTimeout(r, 4000))]);
    return true;
  }

  async function movePagesIn(d: PdfDoc, from: number[], to: number) {
    const rest = [...Array(d.pages.length).keys()].filter((i) => !from.includes(i));
    const at = rest.filter((i) => i < to).length;
    const order = [...rest.slice(0, at), ...from, ...rest.slice(at)];
    if (order.every((v, i) => v === i)) return;
    await busy(t('Moving pages…'), () => d.arrange(order, t('Move pages')));
    // (the chosen pages go with them: followPages below)
  }

  // ---------------------------------------------------------------- tools & styles

  // (measuring tools share one number format: unit and decimals)
  const style = useMemo(() => ({ ...toolStyle(tool, settings.styles?.[tool]), fmt: settings.measureFmt }), [tool, settings.styles, settings.measureFmt]);
  const setTool = useCallback((tl: ToolId) => {
    // (0.8.4's Rectangle area tool - from a Tool Chest item or Find a tool - is the Area tool
    // drawing rectangles now)
    let how = S.current.measureHow || 'points';
    if (tl === 'm-rectarea') { tl = 'm-area'; how = 'rect'; void saveSettings({ measureHow: how }); }
    setToolState(tl);
    setMenu(null);
    if (tl !== 'select') setSel([]);
    if (tl === 'm-area' || tl === 'm-perimeter') setStatus(HOW_HINT[how]);
    else if (TOOLS[tl].hint) setStatus(TOOLS[tl].hint);
    if (MEASURE_TOOLS.includes(tl) && tl !== 'm-calibrate' && doc && !doc.scaleAt(pageNo)) toast(t('This page has no scale yet – measurements show paper size. Use Calibrate or Scale first.'), 'info', { label: t('Set scale'), run: () => setDialog({ k: 'scale', page: viewer.current?.page() ?? 0 }) }, 7000);
  }, [doc, pageNo]);
  const setToolStyle = (t: ToolId, patch: Partial<Style>) => {
    if ('fmt' in patch) {
      const { fmt, ...rest } = patch;
      void saveSettings({ measureFmt: fmt });
      if (!Object.keys(rest).length) return;
      patch = rest;
    }
    // (shown at once; written once the change stops - a slider dragged wrote the whole settings
    // file, stamps and signatures included, at every step)
    const styles = { ...(S.current.styles || {}), [t]: { ...(S.current.styles?.[t] || {}), ...patch } };
    S.current = { ...S.current, styles };
    setSettingsState((s) => ({ ...s, styles }));
    window.clearTimeout(styleSave.current);
    styleSave.current = window.setTimeout(() => { styleSave.current = 0; void saveSettings({ styles: S.current.styles }); }, 300);
  };

  /** the stamp picked last (the Tool Chest keeps it with the stamp tool) */
  const lastStamp = useRef<string | null>(null);
  /** a saved stamp's or signature's picture as bytes - a damaged one (not a picture, cut short)
   *  is said, instead of the click doing nothing */
  const pictureOf = (url: string, stampName?: string) => {
    try { const b = dataUrlToBytes(url); if (b?.length) return b; } catch { /* below */ }
    toast(stampName !== undefined ? t('The picture of the stamp "{name}" can\'t be read – add it again (Stamp or Signature).', { name: stampName }) : t("The picture of this signature can't be read – add it again (Stamp or Signature)."), 'err', undefined, 7000);
    return null;
  };
  const allStamps = () => [...builtinStamps(stampWords(S.current.stampWords)), ...(S.current.stamps || [])];
  function useStamp(s: StampDef) {
    const name = S.current.author || info?.user || '';
    if (s.design) {
      const des = fillFields(s.design, name);
      const [w, h] = designSize(des);
      setPlace({ spec: { type: 'Stamp', design: des, kind: 'stamp', subject: s.name }, w, h });
    } else if (s.image) {
      const image = pictureOf(s.image, s.name);
      if (!image) return;
      setPlace({ spec: { type: 'Stamp', image, kind: 'stamp', subject: s.name }, w: s.w || 120, h: s.h || 60, real: !!s.real });
    }
    lastStamp.current = s.id;
    setTool('stamp');
  }
  function useSignature(sig: { image: string; w: number; h: number }) {
    const image = pictureOf(sig.image);
    if (!image) return;
    setPlace({ spec: { type: 'Stamp', image, kind: 'signature', subject: 'Signature' }, w: sig.w, h: sig.h });
    setTool('signature');
  }
  async function pickImage() {
    const f = await gcc.openDialog({ title: t('Choose a picture'), single: true, filters: [{ name: t('Pictures'), extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }] });
    if (!f.length) return;
    let bytes: Uint8Array;
    let bmp: ImageBitmap;
    // (a picture moved or deleted meanwhile is said too - the read was outside this, and nothing happened)
    try { bytes = await gcc.read(f[0]); }
    catch (e) { toast(t("{name} can't be read: {err}", { name: baseName(f[0]), err: String((e as Error)?.message || e) }), 'err', undefined, 7000); return; }
    try { bmp = await createImageBitmap(new Blob([bytes as unknown as BlobPart])); }
    catch { toast(t("That picture can't be read (TIFF and some BMP files) – save it as PNG or JPEG and try again."), 'err', undefined, 7000); return; }
    const k = Math.min(1, 300 / Math.max(bmp.width, bmp.height));
    setPlace({ spec: { type: 'Stamp', image: bytes, kind: 'image', subject: baseName(f[0]) }, w: bmp.width * k, h: bmp.height * k });
    bmp.close();
    setTool('image');
  }

  // ---------------------------------------------------------------- actions on the open file

  const targetPages = (): number[] => (pageSel.length ? [...pageSel].sort((a, b) => a - b) : [viewer.current?.page() ?? pageNo]);

  const A = {
    open: () => openDialog().catch(fail),
    fail,
    openPaths,
    save: () => doc && saveDoc(doc),
    saveAs: () => doc && saveDoc(doc, true),
    close: () => doc && closeDoc(doc).catch(fail),
    print: () => { if (doc) { const pg = viewer.current?.page() ?? pageNo; void (doc.finishEditing?.() ?? Promise.resolve()).catch(() => {}).then(() => setDialog({ k: 'print', page: pg })); } },
    undo: async () => { if (doc) { if (await doc.undoTyping?.().catch(() => false)) { setSel([]); return; } await doc.undo().catch(fail); setSel([]); } },
    redo: async () => { if (doc) { if (await doc.redoTyping?.().catch(() => false)) return; await doc.redo().catch(fail); setSel([]); } },
    setTool,
    zoomIn: () => viewer.current?.zoomBy(1.25),
    zoomOut: () => viewer.current?.zoomBy(0.8),
    setZoom: (z: number) => viewer.current?.setZoom(z),
    fit: (m: 'width' | 'page') => viewer.current?.fit(m),
    goTo: (p: number, r?: number[]) => viewer.current?.goTo(p, r),
    /** centre the view on a point of a page, zoom unchanged (the box on a thumbnail) */
    panTo: (p: number, x: number, y: number) => viewer.current?.goTo(p, [x, y, x, y], true),
    rotate: async (delta: number) => { if (!doc) return; await busy(t('Rotating…'), () => doc.rotate(targetPages(), delta)); },
    rotateDlg: () => { if (doc) setDialog({ k: 'rotate' }); },
    deletePages: async () => {
      if (!doc) return;
      const ps = targetPages();
      if (ps.length >= doc.pages.length) { toast(t('A PDF needs at least one page.'), 'err'); return; }
      const r = await gcc.confirm({ message: ps.length === 1 ? t('Delete page {n}?', { n: ps[0] + 1 }) : tn(ps.length, 'Delete {n} page?', 'Delete {n} pages?'), detail: t('You can undo this with Ctrl+Z.'), buttons: [t('Delete'), t('Cancel')] });
      if (r !== 0) return;
      await busy(t('Deleting pages…'),() => doc.deletePages(ps));
      setPageSel([]);
    },
    duplicate: async () => {
      if (!doc) return;
      const ps = targetPages();
      const order: number[] = [];
      for (let i = 0; i < doc.pages.length; i++) { order.push(i); if (ps.includes(i)) order.push(i); }
      await busy(t('Duplicating…'), () => doc.arrange(order, t('Duplicate pages')));
    },
    movePages: async (from: number[], to: number) => { if (doc) await movePagesIn(doc, from, to); },
    /** at = the position the new page(s) go to (default: after the current page) */
    insertBlank: async (at?: number) => { if (!doc) return; const pos = at ?? (viewer.current?.page() ?? 0) + 1; const pg = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, pos - 1))]; await busy(t('Inserting…'), () => doc.insertBlank(pos, pg.w, pg.h)); },
    insertFile: (at?: number) => doc && setDialog({ k: 'insert', at: at ?? (viewer.current?.page() ?? 0) + 1 }),
    /** pages of this file swapped for pages of another (revised sheets) */
    replacePages: () => doc && setDialog({ k: 'insert', at: (viewer.current?.page() ?? 0) + 1, mode: 'replace' }),
    // (the pages typed like in Print; saved now or opened as a tab; taken out of this file or not)
    extract: () => doc && setDialog({ k: 'extract' }),
    /** links between the sheets of a drawing set and a Sheets bookmark group (PLAN 7.6) */
    linkSheets: () => doc && setDialog({ k: 'sheets' }),
    /** an area of a page as shown (page + markups) at s pixels per point */
    areaPicture: (d: PdfDoc, page: number, r: Rect, s: number) => areaPicture(d, page, r, s),
    /** pages as PNG / JPG files */
    toPictures: () => doc && setDialog({ k: 'toPictures' }),
    /** a new PDF made of pictures / scans */
    fromPictures: (files: string[] = []) => setDialog({ k: 'fromPictures', files }),
    /** the page in view (0-based) */
    currentPage: () => viewer.current?.page() ?? pageNo,
    /** bring an open file's tab to the front */
    showDoc: (id: string) => { if (docsRef.current.some((d) => d.id === id)) { setActiveId(id); activeRef.current = id; } },
    split: () => doc && setDialog({ k: 'split' }),
    merge: () => setDialog({ k: 'merge' }),
    compress: () => setDialog({ k: 'compress', files: doc?.path ? [doc.path] : [] }),
    exportWord: () => doc && setDialog({ k: 'export', format: 'docx' }),
    exportExcel: () => doc && setDialog({ k: 'export', format: 'xlsx' }),
    /** one table off a big drawing: drag a box, just that area goes to Excel */
    tableArea: () => { if (!doc) return; setDialog(null); setTool('table'); toast(t('Drag a box around the table – only what is inside it goes to Excel.'), 'info', undefined, 6000); },
    marks: (batch = false) => setDialog({ k: 'marks', batch }),
    protect: () => doc && setDialog({ k: 'protect' }),
    removePassword: async () => {
      if (!doc) return;
      if (!doc.password) { toast(t('This file has no open password.'), 'info'); return; }
      const target = doc.readOnly || !doc.path ? await gcc.saveDialog({ name: doc.name }) : doc.path;
      if (!target) return;
      if (target === doc.path && await doc.breaksSignatures(target, { decrypt: true })) {
        const r = await gcc.confirm({ message: t('“{name}” is digitally signed', { name: doc.name }), detail: t('Removing the password rewrites the file, so its digital signatures will no longer be valid.'), buttons: [t('Remove the password'), t('Cancel')], type: 'warning' });
        if (r !== 0) return;
      }
      const ok = await busy(t('Removing the password…'), () => doc.save(target, { decrypt: true }));
      if (ok) { doc.password = undefined; toast(t('Password removed.'), 'ok'); }
    },
    sanitize: async () => {
      if (!doc) return;
      const r = await gcc.confirm({ message: t('Remove hidden information?'), detail: t('Removes document properties (author, title…), scripts and unused content, then saves a copy. Markups are kept.'), buttons: [t('Choose where to save…'), t('Cancel')] });
      if (r !== 0) return;
      const target = await gcc.saveDialog({ name: doc.name.replace(/\.pdf$/i, '') + ' (clean).pdf' });
      if (!target) return;
      // (over the open PDF itself or another open tab: that tab would still hold the old one - #25)
      const no = copyTargetRefused(target, doc.path, docsRef.current.map((x) => x.path).filter((x): x is string => !!x));
      if (no) { toast(no, 'err'); return; }
      const f = await busy(t('Cleaning…'), () => doc.fileForSave({ sanitize: true, clearMetadata: true }));
      if (!f) return;
      try { await gcc.commit(f, target, { noBackup: true }); } catch (e) { void gcc.dropTemp([f]); fail(e); return; }
      toast(t('Saved {name}', { name: baseName(target) }), 'ok');
    },
    props: () => doc && setDialog({ k: 'props' }),
    ai: (which: 'ask' | 'translate' | 'setup') => {
      if (which === 'setup') { setDialog({ k: 'ai-keys' }); return; }
      if (!doc) { toast(t('Open a PDF first.'), 'info'); return; }
      setAiTab(which);
      setAiOpen(true);
    },
    /** pages: start with these pages chosen (the Pages panel's menu) */
    ocr: (pages?: number[]) => doc && setDialog({ k: 'ocr', pages }),
    /** OCR of a given tab (a toast's button: made before that tab was the one in front) */
    ocrOf: (id: string) => {
      if (!docsRef.current.some((x) => x.id === id)) return;
      // (brought to the front with its dialog: the tab change below must not close that dialog)
      dialogFor.current = activeRef.current !== id ? id : null;
      setActiveId(id); activeRef.current = id; setDialog({ k: 'ocr' });
    },
    batchOcr: () => setDialog({ k: 'batch-ocr' }),
    batchFlatten: () => setDialog({ k: 'batch-flatten' }),
    applyRedactions: async () => {
      if (!doc) return;
      const n = (await doc.allAnnots()).filter((a) => a.type === 'Redact').length;
      if (!n) { toast(t('Nothing is marked for redaction. Use Redact area or Redact text first.'), 'info'); return; }
      const markups = !!settings.redactMarkups;
      const r = await gcc.confirm({ message: tn(n, 'Apply {n} redaction?', 'Apply {n} redactions?'), detail: markups ? t('Everything under the marks is removed from the file for good: text, pictures and line work, and stamps, signatures and form fields. A black box stays in its place. (Ctrl+Z works until you close the file.)') : t('Everything under the marks is removed from the file for good: text, pictures and line work. A black box stays in its place. (Ctrl+Z works until you close the file.)'), buttons: [t('Apply'), t('Cancel')], type: 'warning' });
      if (r !== 0) return;
      // (only when it worked: after a failure "applied" sent people off to save a file that still had the text)
      const done = await busy(t('Redacting…'), () => doc.applyRedactions({ black: true, markups }));
      if (done === undefined) return;
      toast(t('Redactions applied. Save to make them permanent in the file.'), 'ok');
    },
    redactSearch: () => doc && setDialog({ k: 'redact-search' }),
    flatten: async (what: 'all' | 'selected' | 'comments' | 'stamps' | 'measure' | 'forms') => {
      if (!doc) return;
      const ask = { all: t('Flatten all markups?'), selected: t('Flatten the selected markups?'), comments: t('Flatten all comments and drawings?'), stamps: t('Flatten all stamps and signatures?'), measure: t('Flatten all measurements?'), forms: t('Flatten the form fields?') }[what];
      const r = await gcc.confirm({ message: ask, detail: t('Flattened markups become part of the page: they can no longer be moved, changed or deleted. (Ctrl+Z works until you close the file.)'), buttons: [t('Flatten'), t('Cancel')] });
      if (r !== 0) return;
      const all = await doc.allAnnots();
      let items: SelItem[] | null = null;
      let opts: { widgets?: boolean; types?: string[] } = {};
      if (what === 'selected') items = sel;
      if (what === 'stamps') items = all.filter((a) => a.type === 'Stamp').map((a) => ({ page: a.page, id: a.id }));
      if (what === 'measure') items = all.filter((a) => a.kind?.startsWith('measure-')).map((a) => ({ page: a.page, id: a.id }));
      if (what === 'comments') items = all.filter((a) => a.type !== 'Stamp' && a.type !== 'Widget' && !a.kind?.startsWith('measure-') && a.type !== 'Redact').map((a) => ({ page: a.page, id: a.id }));
      if (what === 'forms') { items = null; opts = { widgets: true, types: ['Widget'] }; }
      if (what === 'all') opts = { widgets: false };
      if (items && !items.length) { toast(t('Nothing to flatten.'), 'info'); return; }
      const n = await busy(t('Flattening…'), () => doc.flatten(items, opts));
      setSel([]);
      if (n != null) toast(tn(n, 'Flattened {n} markup.', 'Flattened {n} markups.'), 'ok');
    },
    stamps: () => setDialog({ k: 'stamps' }),
    signature: () => setDialog({ k: 'signature' }),
    image: pickImage,
    useStamp,
    scale: () => doc && setDialog({ k: 'scale', page: viewer.current?.page() ?? 0 }),
    /** the selected markups (a stamp, a title-block note) onto other pages */
    copyToPages: () => {
      if (!doc) return;
      if (!sel.length) { toast(t('Select the stamp or markups to copy first.'), 'info'); return; }
      if (doc.pages.length < 2) { toast(t('This file has only one page.'), 'info'); return; }
      setDialog({ k: 'copypages', items: sel });
    },
    /** size of all measurement numbers in this file (new ones too): k = 1 is the automatic size */
    labelScale: async (k: number) => {
      if (!doc || !(k > 0)) return;
      const old = Number(doc.data.labelK) || 1;
      if (Math.abs(k - old) < 1e-6) return;
      await busy(t('Label size…'), async () => {
        // one undo step: the file's setting and every number already there (kept unclamped -
        // drawn between 2 and 72 pt - so 300 % then back to 100 % gives the sizes back)
        const list = (await doc.allAnnots()).filter((a) => a.kind?.startsWith('measure-') && a.kind !== 'measure-count' && !a.locked);
        await doc.update(list.map((a) => ({ page: a.page, id: a.id, patch: { labelSize: Math.round(Math.max(0.2, Math.min(720, (a.labelSize ?? 10) * (k / old))) * 100) / 100 } })), t('Label size'), { labelK: k });
      });
      setVer((v) => v + 1);
    },
    /** the selected measurements' numbers (and arrows) made bigger or smaller: factor 1.5 = half
     *  as big again, each from its own size (one undo); the file's size for new ones stays */
    labelScaleSel: async (f: number) => {
      if (!doc || !(f > 0) || Math.abs(f - 1) < 1e-6) return;
      // (read now, not the selection's cached data: a second change straight after the first scaled from the old size)
      const all = (await Promise.all([...new Set(sel.map((x) => x.page))].map((pg) => doc.annots(pg)))).flat();
      const list = all.filter((a) => sel.some((x) => x.page === a.page && x.id === a.id) && a.kind?.startsWith('measure-') && a.kind !== 'measure-count' && !a.locked);
      if (!list.length) return;
      await doc.update(list.map((a) => ({ page: a.page, id: a.id, patch: { labelSize: Math.round(Math.max(0.2, Math.min(720, (a.labelSize ?? 10) * f)) * 100) / 100 } })), t('Label size'));
      setVer((v) => v + 1);
    },
    exportMeasurements: async () => {
      if (!doc) return;
      const all = (await doc.allAnnots()).filter((a) => a.kind?.startsWith('measure-'));
      if (!all.length) { toast(t('No measurements in this file yet.'), 'info'); return; }
      // the number as a number, its unit in the next cell (measurexl.ts); the label as written
      // on the drawing beside them
      // (an area's perimeter in its own columns beside it)
      // (Page = the label, PDF page = the physical page: measurexl.ts measureRow)
      const rows = [headRow(MEASURE_HEAD), ...all.map((a) => measureRow({
        page: a.page, label: doc.pages[a.page]?.label, type: (a.subject || a.kind || '').replace('measure-', ''),
        num: measureNumber(a, (pg, x, y) => doc.scaleAt(pg, x, y)), perimeter: perimeterNumber(a, (pg, x, y) => doc.scaleAt(pg, x, y)),
        contents: a.contents, group: a.group, author: a.author, date: a.modified ? fmtDateTime(new Date(a.modified), undefined, 'file') : '',
      }))];
      const counts = new Map<string, number>();
      for (const a of all) if (a.kind === 'measure-count') counts.set(a.group || nt('Count'), (counts.get(a.group || nt('Count')) || 0) + 1);
      const target = await gcc.saveDialog({ title: t('Save measurements'), name: doc.name.replace(/\.pdf$/i, '') + ' measurements.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
      if (!target) return;
      try { await gcc.write(target, writeXlsx([
        { name: t('Measurements'), rows, header: 1, widths: MEASURE_WIDTHS },
        { name: t('Counts'), rows: [[{ v: t('Count'), s: 'h' }, { v: t('Number'), s: 'h' }], ...[...counts].map(([k, v]) => [k, v])] as never, header: 1, widths: [24, 10] },
        // items down, sheets across (the page label, else the PDF page), totals at the right and bottom
        bySheetTable(all.map((a) => ({
          page: a.page, label: doc.pages[a.page]?.label, kind: a.kind!, group: a.group,
          num: a.kind === 'measure-count' ? null : measureNumber(a, (pg, x, y) => doc.scaleAt(pg, x, y)), perimeter: perimeterNumber(a, (pg, x, y) => doc.scaleAt(pg, x, y)),
        }))),
      ]), { noBackup: true }); } catch (e) { fail(e); return; }
      toast(t('Saved {name}', { name: baseName(target) }), 'ok', { label: t('Open'), run: () => void gcc.openExternal(target).catch(fail) });
    },
    togglePanel: () => saveSettings({ propsPanel: S.current.propsPanel === false }),
    /** how Area / Perimeter draw their shape (corners, rectangle, circle) - remembered */
    setHow: (h: MeasureHow) => { void saveSettings({ measureHow: h }); setStatus(HOW_HINT[h]); },
    /** the Counts & totals panel (left) */
    totals: () => setSide('totals'),
    /** the Layers panel (left): the file's layers on and off (PLAN 7.8) */
    layers: () => setSide('layers'),
    /** count more of a name (from the Counts & totals panel) */
    countWith: (g: string) => { setCountGroup(g); setTool('m-count'); setStatus(t('Counting "{name}" – click each one.', { name: g })); },
    setCounting: (g: string) => setCountGroup(g),
    /** Count by tag: the tags written on the drawing found and counted in one go */
    countByTag: () => { if (doc) setDialog({ k: 'counttag', page: viewer.current?.page() ?? pageNo }); },
    toggleSnap: () => saveSettings({ snap: !(S.current.snap ?? true) }),
    toggleOrtho: () => saveSettings({ ortho: !S.current.ortho }),
    toggleCross: () => saveSettings({ cross: !S.current.cross }),
    toggleLoupe: () => saveSettings({ loupe: !S.current.loupe }),
    loupeZoom: (n: number) => saveSettings({ loupeZoom: n }),
    settings: () => setDialog({ k: 'settings' }),
    whatsNew: () => setDialog({ k: 'whatsnew' }),
    /** Help > Report a problem: the window is captured first (before the dialog covers it) */
    report: async () => { const shot = await gcc.reportCapture().catch(() => null); setDialog({ k: 'report', shot }); },
    requestLanguage: () => setDialog({ k: 'report', shot: null, lang: true }),
    about: () => setDialog({ k: 'about' }),
    find: () => { setSide('search'); window.setTimeout(() => (document.querySelector('.search-in') as HTMLInputElement | null)?.focus(), 30); },
    crop: () => setTool('crop'),
    chestUse: (c: ChestItem) => {
      // (an item from another version can name a tool this one doesn't have: drawing with it blanked the window)
      if (!TOOLS[c.tool]) { toast(t('"{name}" is for a tool this version doesn\'t have.', { name: c.name }), 'err'); return; }
      // (measurement number formats are one setting for all measuring, not part of a chest item -
      // a saved cloud reset the decimals)
      const { fmt: _f, ...st } = c.style as typeof c.style & { fmt?: unknown };
      void _f;
      // (0.8.4's Rectangle area items draw with the Area tool now: their look goes with them)
      setToolStyle(c.tool === 'm-rectarea' ? 'm-area' : c.tool, st);
      if (c.tool === 'm-rectarea') void saveSettings({ measureHow: 'rect' });
      if (c.place?.stampId) { const st = allStamps().find((s) => s.id === c.place!.stampId); if (st) { useStamp(st); return; } }
      setTool(c.tool);
    },
    chestAdd: () => {
      // a stamp goes in with the stamp it places (an empty stamp tool only said "Pick a stamp first");
      // a signature or picture can't (they aren't kept with the tool)
      let place: ChestItem['place'];
      if (tool === 'stamp') {
        const sd = lastStamp.current ? allStamps().find((x) => x.id === lastStamp.current) : null;
        if (!sd) { toast(t('Pick a stamp first (Stamp), then add it to the Tool Chest.'), 'info'); return; }
        place = { stampId: sd.id };
      } else if (tool === 'signature' || tool === 'image') { toast(t("Signatures and pictures can't go in the Tool Chest – drawing tools and stamps can."), 'info'); return; }
      const sname = place ? allStamps().find((x) => x.id === place!.stampId)?.name : null;
      const name = sname ? 'Stamp: ' + sname : TOOLS[tool].label + ' ' + ((S.current.chest || []).filter((c) => c.tool === tool).length + 1);
      const { fmt: _f, ...st } = style;
      void _f;
      void saveSettings({ chest: [...(S.current.chest || []), { id: Math.random().toString(36).slice(2), name, tool, style: st, ...(place ? { place } : {}) }] });
      toast(t('Added "{name}" to the Tool Chest.', { name }), 'ok');
    },
    chestRemove: (id: string) => saveSettings({ chest: (S.current.chest || []).filter((c) => c.id !== id) }),
  };
  type Actions = typeof A;

  // ---------------------------------------------------------------- viewer events

  const onViewerEvent = useCallback(async (e: ViewerEvent) => {
    const d = docsRef.current.find((x) => x.id === activeId);
    switch (e.type) {
      case 'page': setPageNo(e.page); break;
      case 'zoom': setZoom(e.z); break;
      case 'status': setStatus(e.text); break;
      case 'note': toast(e.text, 'info', undefined, 8000); break;
      case 'error': toast(e.text, 'err'); break;
      case 'created': break;
      case 'comment': setSel([{ page: e.page, id: e.id }]); if (S.current.propsPanel === false) void saveSettings({ propsPanel: true }); setCommentFocus((n) => n + 1); break;
      case 'menu': setMenu({ x: e.x, y: e.y, page: e.page, at: e.at, text: e.text }); break;
      case 'calibrate': setDialog({ k: 'calibrate', page: e.page, a: e.a, b: e.b }); break;
      case 'viewport': setDialog({ k: 'viewport', page: e.page, rect: e.rect }); setToolState('select'); setStatus(TOOLS.select.hint ?? ''); break;
      case 'crop': setDialog({ k: 'crop', page: e.page, rect: e.rect }); setToolState('select'); setStatus(TOOLS.select.hint ?? ''); break;
      case 'unmark': setMarked(null); break;
      case 'snapshot': if (d) { setMarked({ docId: d.id, page: e.page, rect: e.rect }); await snapshot(d, e.page, e.rect); } break;
      case 'table': if (d) await copyTable(d, e.page, e.rect); break;
      case 'link': if (d) setDialog({ k: 'link', page: e.page, rect: e.rect }); break;
      case 'linkAt': {
        if (!d) break;
        // the smallest link under the click (one inside another: the inner one)
        const ls = await mu<{ k: number; rect: Rect; uri: string | null; page: number }[]>('linksOf', d.id, e.page).catch(() => []);
        // (the engine was busy and another file came to the front meanwhile: not that file's link)
        if (activeRef.current !== d.id) break;
        const at = ls.filter((l) => e.pt[0] >= l.rect[0] - 1 && e.pt[0] <= l.rect[2] + 1 && e.pt[1] >= l.rect[1] - 1 && e.pt[1] <= l.rect[3] + 1)
          .sort((a, b) => (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]) - (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1]))[0];
        if (at) setDialog({ k: 'link', page: e.page, rect: at.rect, edit: { k: at.k, uri: at.uri, page: at.page } });
        else setStatus(t('No link there – drag a box to make one.'));
        break;
      }
      case 'ocr-area': if (d) await readArea(d, e.page, e.rect); break;
      case 'stamp-grab': if (d) await grabStamp(d, e.page, e.rect); break;
    }
  }, [activeId]);

  /** an area of a page as it is shown - the page and its markups - at s pixels per point */
  async function areaPicture(d: PdfDoc, page: number, r: Rect, s: number): Promise<OffscreenCanvas> {
    const x = Math.round(r[0] * s), y = Math.round(r[1] * s), w = Math.max(1, Math.round((r[2] - r[0]) * s)), h = Math.max(1, Math.round((r[3] - r[1]) * s));
    await d.ensurePage(page);
    const base = await rendererFor(d.id, page).call<ImageBitmap>('tile', [d.id, page, s, x, y, w, h]);
    const hl = await editWorker.call<ImageBitmap | null>('annotTile', [d.id, page, s, x, y, w, h, [], 'hl']);
    const ann = await editWorker.call<ImageBitmap | null>('annotTile', [d.id, page, s, x, y, w, h, [], 'rest']);
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d')!;
    g.drawImage(base, 0, 0);
    if (hl) { g.globalCompositeOperation = 'multiply'; g.drawImage(hl, 0, 0); g.globalCompositeOperation = 'source-over'; }
    if (ann) g.drawImage(ann, 0, 0);
    base.close?.(); hl?.close?.(); ann?.close?.();
    return c;
  }

  /** the area as a PNG picture, sharp enough to paste into Word / Outlook / Excel */
  async function areaPng(d: PdfDoc, page: number, r: Rect) {
    const s = Math.min(4, 6000 / Math.max(r[2] - r[0], r[3] - r[1]), Math.max(2, 1200 / Math.max(r[2] - r[0], r[3] - r[1])));
    const c = await areaPicture(d, page, r, s);
    return { png: new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()), w: c.width, h: c.height };
  }
  const saveAreaPng = async (png: Uint8Array) => { const dest = await gcc.saveDialog({ name: 'snapshot.png', filters: [{ name: t('PNG picture'), extensions: ['png'] }] }); if (dest) await gcc.write(dest, png, { noBackup: true }).then(() => toast(t('Saved {name}', { name: baseName(dest) }), 'ok'), fail); };
  async function snapshot(d: PdfDoc, page: number, r: Rect) {
    await busy(t('Copying picture…'), async () => {
      const { png, w, h } = await areaPng(d, page, r);
      await gcc.copyImage(png);
      toast(t('Picture copied ({w} × {h} px) – paste it into Word, Outlook or Excel. The area stays marked: right-click it to print or save it (Esc unmarks it).', { w, h }), 'ok', {
        label: t('Save as PNG…'), run: () => saveAreaPng(png),
      }, 8000);
    });
  }

  /** a stamp on a scanned page (or one placed as a markup): the area as shown, at about 400 dpi -> cleaned */
  async function grabStamp(d: PdfDoc, page: number, r: Rect) {
    if (Math.max(r[2] - r[0], r[3] - r[1]) < 20) { toast(t('Drag a box round the whole stamp.'), 'info'); return; }
    const bmp = await busy(t('Taking the stamp…'), async () => {
      const s = Math.min(400 / 72, 3300 / Math.max(1, r[2] - r[0], r[3] - r[1]));
      await d.drawReady();
      return { b: (await areaPicture(d, page, r, s)).transferToImageBitmap(), s };
    });
    if (!bmp) return;
    setTool('select');
    setDialog({ k: 'stamps', scan: { bmp: bmp.b, name: 'Stamp', ptPerPx: 1 / bmp.s } });
  }

  async function copyTable(d: PdfDoc, page: number, r: Rect) {
    const rows = await busy(t('Reading the table…'), async (set) => {
      await d.ensurePage(page);
      await d.drawReady();
      const chars = await rendererFor(d.id, page).call<{ c: string; b: number[] }[]>('charsIn', [d.id, page, r]);
      let words = charsToWords(chars);
      if (words.filter((w) => w.text.trim()).length < 2) {
        set(t('No text in that area – reading it (OCR)…'));
        words = (await ocrPage(d.id, page, d.pages[page].w, d.pages[page].h, { lang: ocrLangOf(S.current.ocrLang), rect: r })).map((w) => ({ text: w.text, box: w.box }));
      }
      return wordsToTable(words);
    });
    if (!rows || !rows.length) { if (rows) toast(t('No text found in that area.'), 'info'); return; }
    await gcc.copyText(toTsv(rows), toHtml(rows));
    // (another file came to the front while it was read - OCR takes seconds: copied, but the
    // dialog would offer to save the other file's area)
    if (activeRef.current !== d.id || !docsRef.current.includes(d)) { toast(t('Table from {name}, page {page} copied – paste it into Excel.', { name: d.name, page: page + 1 }), 'ok', undefined, 7000); return; }
    setDialog({ k: 'table', rows, page, rect: r, docId: d.id });
  }

  async function readArea(d: PdfDoc, page: number, r: Rect) {
    const text = await busy(t('Reading…'), async () => {
      await d.ensurePage(page);
      await d.drawReady();
      const chars = await rendererFor(d.id, page).call<{ c: string; b: number[] }[]>('charsIn', [d.id, page, r]);
      let words = charsToWords(chars);
      if (words.length < 1) words = (await ocrPage(d.id, page, d.pages[page].w, d.pages[page].h, { lang: ocrLangOf(S.current.ocrLang), rect: r })).map((w) => ({ text: w.text, box: w.box }));
      return wordsToTable(words).map((row) => row.filter(Boolean).join('  ')).join('\n');
    });
    if (text == null) return;
    if (!text.trim()) { toast(t('No text found in that area.'), 'info'); return; }
    await gcc.copyText(text);
    toast(t('Copied: {text}', { text: text.length > 160 ? text.slice(0, 160) + '…' : text }), 'ok', undefined, 7000);
  }

  // ---------------------------------------------------------------- keys

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (document.querySelector('.scrim')) return;
      const key = latinKey(e);
      // find a tool (Alt+Q)
      if (e.altKey && !e.ctrlKey && !e.shiftKey && key === 'q') { e.preventDefault(); (document.querySelector('.tsearch input') as HTMLInputElement | null)?.focus(); return; }
      // support: screen/layout facts to the clipboard (Ctrl+Alt+Shift+D)
      if (e.ctrlKey && e.altKey && e.shiftKey && key === 'd') {
        e.preventDefault();
        const v = document.querySelector('.viewer') as HTMLElement | null;
        const pg = document.querySelector('.pg') as HTMLElement | null;
        const R = (el: Element | null) => { if (!el) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((x) => Math.round(x)); };
        const diag = JSON.stringify({
          version: info?.version, dpr: devicePixelRatio, screen: [screen.width, screen.height, screen.availWidth, screen.availHeight], inner: [innerWidth, innerHeight], outer: [outerWidth, outerHeight],
          viewer: v && { client: [v.clientWidth, v.clientHeight], scroll: [v.scrollLeft, v.scrollTop, v.scrollWidth, v.scrollHeight], rect: R(v) },
          page0: R(pg), zoom: doc?.view.z, fit: doc?.view.fit, pages: doc?.pages.slice(0, 2), docs: docs.length,
          body: R(document.body), html: [document.documentElement.clientWidth, document.documentElement.clientHeight],
          chain: (() => { const out: string[] = []; let el: HTMLElement | null = v; while (el && out.length < 8) { const r = el.getBoundingClientRect(); out.push(`${el.className.toString().split(' ')[0] || el.tagName}:${Math.round(r.top)}+${Math.round(r.height)}`); el = el.parentElement; } return out.join(' < '); })(),
        });
        void gcc.copyText(diag).catch(fail);
        toast(diag, 'info', undefined, 60000);
        return;
      }
      if (e.ctrlKey && !e.altKey) {
        if (key === 'o') { e.preventDefault(); void A.open(); return; }
        if (key === 's') { e.preventDefault(); void (e.shiftKey ? A.saveAs() : A.save()); return; }
        if (key === 'w' || key === 'f4') { e.preventDefault(); void A.close(); return; }
        if (key === 'p') { e.preventDefault(); void A.print(); return; }
        if (key === 'f') { e.preventDefault(); A.find(); return; }
        if (key === 'tab') { e.preventDefault(); const i = docs.findIndex((d) => d.id === activeId); const n = docs[(i + (e.shiftKey ? -1 : 1) + docs.length) % docs.length]; if (n) setActiveId(n.id); return; }
        // (a check box, list or colour just used - the ribbon's or the side panel's - has no undo
        // of its own: Ctrl+Z takes back the change it made; text fields keep their own undo)
        const control = t && (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && /^(checkbox|radio|range|color|button)$/i.test((t as HTMLInputElement).type)));
        if (typing && !control) return;
        if (key === 'z') { e.preventDefault(); void (e.shiftKey ? A.redo() : A.undo()); return; }
        if (key === 'y') { e.preventDefault(); void A.redo(); return; }
        if (typing) return;
        if (key === '=' || key === '+') { e.preventDefault(); A.zoomIn(); return; }
        if (key === '-') { e.preventDefault(); A.zoomOut(); return; }
        if (key === '0') { e.preventDefault(); A.fit('page'); return; }
        if (key === '1') { e.preventDefault(); A.setZoom(96 / 72); return; }
        if (key === '2') { e.preventDefault(); A.fit('width'); return; }
        return;
      }
      // next / previous search hit - also from the search box itself (where Ctrl+F leaves you)
      // (not from a text box or comment being typed in: the view jumped away from the text)
      if (e.key === 'F3' && !e.altKey && !e.metaKey && (!typing || (e.target as HTMLElement)?.closest?.('.search-in, .find-in, .search'))) { e.preventDefault(); if (hits.length) setHitIndex((i) => (i + (e.shiftKey ? hits.length - 1 : 1)) % hits.length); return; }
      if (typing || e.altKey || e.metaKey) return;
      if (e.key === 'Escape' && marked) setMarked(null);
      if (e.key === 'F9') { e.preventDefault(); void A.toggleSnap(); return; }
      if (e.key === 'F8') { e.preventDefault(); void A.toggleOrtho(); return; }
      if (e.key === 'F6') { e.preventDefault(); void A.toggleCross(); return; }
      if (e.key === 'F7') { e.preventDefault(); void A.toggleLoupe(); return; }
      if (e.key === 'F4') { e.preventDefault(); void A.togglePanel(); return; }
      if (e.key === 'PageDown' || e.key === 'PageUp') { /* native scrolling */ return; }
      if (e.key === 'Home' && !sel.length) { e.preventDefault(); A.goTo(0); return; }
      if (e.key === 'End' && !sel.length) { e.preventDefault(); if (doc) A.goTo(doc.pages.length - 1); return; }
      // Area / Perimeter: P, R, O pick how the shape is drawn (corners, rectangle, circle) - as
      // in the Estimation app's take-off - instead of the Pencil and Rectangle tools
      if ((tool === 'm-area' || tool === 'm-perimeter') && !e.shiftKey && (key === 'p' || key === 'r' || key === 'o')) {
        e.preventDefault();
        A.setHow(key === 'p' ? 'points' : key === 'r' ? 'rect' : 'circle');
        return;
      }
      if (e.key.length === 1 && !e.shiftKey) {
        const t2 = (Object.keys(TOOLS) as ToolId[]).find((id) => TOOLS[id].key === key);
        if (t2 && doc) { e.preventDefault(); if (t2 === 'stamp') A.stamps(); else setTool(t2); }
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // drop PDFs on the window: files from Explorer open as tabs; pages dragged out of
  // another tab go into the open file (dropped on the page) or become a new tab
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      const paths = Array.from(e.dataTransfer.files).map((f) => gcc.pathOf(f)).filter((p) => /\.pdf$/i.test(p) || D.PICTURE_RE.test(p));
      const ours = paths.filter((p) => dragged.has(p));
      const ext = paths.filter((p) => !dragged.has(p));
      const target = docsRef.current.find((d) => d.id === activeRef.current) || null;
      const onPage = !!(e.target as HTMLElement | null)?.closest?.('.viewer');
      for (const p of ours) {
        const info = dragged.get(p)!;
        try {
          if (onPage && target && info.doc !== target.id) {
            const at = (viewer.current?.page() ?? target.pages.length - 1) + 1;
            await busy(t('Inserting pages…'), async () => target.insertFrom(at, p));
            toast(t('Copied {pages} here, after page {at}.', { pages: pagesLabel(info.pages), at }), 'ok');
          } else if (!(onPage && target && info.doc === target.id)) {
            await newFromFile(p, info.name, false);
          } else {
            // (its own pages let go on its own page - a drag out that came back: nothing changes, and that is said)
            toast(t('Those pages are already in {name} – to move them, drag them in the Pages panel.', { name: target.name }), 'info');
          }
        } catch (er) { fail(er); }
      }
      if (ext.length) void openPaths(ext).catch(fail);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);

  // the pages chosen in the Pages panel stay the same pages when pages are inserted, deleted,
  // moved or undone (they are positions: Rotate went to the blank page inserted before page 4)
  const crevSeen = useRef<{ id: string; crev: number[] } | null>(null);
  useEffect(() => {
    if (!doc) { crevSeen.current = null; return; }
    const prev = crevSeen.current;
    crevSeen.current = { id: doc.id, crev: doc.crev };
    if (prev && prev.id === doc.id && prev.crev !== doc.crev) { const before = prev.crev, after = doc.crev; setPageSel((s) => followPages(s, before, after)); }
  }, [doc, doc?.crev]);

  // search hits are positions on the old pages: drop them when pages change
  useEffect(() => { setHits([]); }, [doc?.baseRev]);

  // selection only lives on the active document
  useEffect(() => {
    setSel([]); setPageSel([]); setHits([]); setToolState('select');
    // (not the last tool's instruction in the status bar)
    setStatus(TOOLS.select.hint ?? '');
    // a menu open for the last file would act on this one (its page 3, its markups)
    setMenu(null); setTabMenu(null);
    // a dialog for the last file (crop, scale, split, print...) would apply its pages to this one:
    // it goes. The window's X > "Close only this file" can close the file under its dialog
    // (files opened meanwhile wait behind it - holdFront - so this is its file being closed)
    const opened = dialogFor.current === activeId;
    dialogFor.current = null;
    setDialog((x) => (!opened && forTheFile(x) && !(x!.k === 'export' && exportRunning.docId) ? null : x));
  }, [activeId]);
  // a dialog opening closes a right-click menu (the menu is drawn above dialogs)
  useEffect(() => { if (dialog) { setMenu(null); setTabMenu(null); } }, [dialog]);
  // the tab's right-click menu: Escape closes it
  useEffect(() => {
    if (!tabMenu) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setTabMenu(null); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [tabMenu]);

  // ---------------------------------------------------------------- tab strip: drag, fit, list

  const tabsBox = useRef<HTMLDivElement | null>(null);
  const tabPtr = useRef<{ id: string; x0: number; y0: number; on: boolean; hover: number } | null>(null);
  const [tabsHidden, setTabsHidden] = useState(0);
  /** past the strip (above or below it by more than a tab's height, or out of the window) */
  const outOfStrip = (x: number, y: number) => {
    const r = tabsBox.current?.getBoundingClientRect();
    return !r || y < r.top - 34 || y > r.bottom + 34 || x < 0 || x > window.innerWidth || y < 0 || y > window.innerHeight;
  };
  function tabDown(e: React.PointerEvent, d: PdfDoc) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.x')) return;
    tabPtr.current = { id: d.id, x0: e.clientX, y0: e.clientY, on: false, hover: 0 };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* fine */ }
  }
  function tabMove(e: React.PointerEvent) {
    const t = tabPtr.current;
    if (!t) return;
    if (!t.on && Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 6) return;
    t.on = true;
    const out = outOfStrip(e.clientX, e.clientY);
    if (!out && stripRef.current) {
      // the place in the row: after every other tab whose middle is left of the pointer
      const ds = docsRef.current;
      const from = ds.findIndex((x) => x.id === t.id);
      const others = [...stripRef.current.querySelectorAll<HTMLElement>('.dtab')].filter((el) => el.dataset.id !== t.id);
      const to = others.filter((el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 < e.clientX; }).length;
      if (from >= 0 && to !== from) { const next = ds.slice(); const [m] = next.splice(from, 1); next.splice(to, 0, m); docsRef.current = next; setDocs(next); }
      if (t.hover) { t.hover = 0; gcc.tabHover(null, null); }
    } else if (out && Date.now() - t.hover > 120) {
      t.hover = Date.now();
      gcc.tabHover(e.screenX, e.screenY);
    }
    setTabDrag({ id: t.id, x: e.clientX, y: e.clientY, out });
  }
  async function tabUp(e: React.PointerEvent, d: PdfDoc) {
    const t = tabPtr.current;
    tabPtr.current = null;
    if (!t || !t.on) return;
    setTabDrag(null);
    if (t.hover) gcc.tabHover(null, null);
    if (!outOfStrip(e.clientX, e.clientY)) return;
    const target = await gcc.tabTarget(e.screenX, e.screenY);
    await moveTab(d, target, e.screenX, e.screenY);
  }
  // where the strip is (another window's tab dropped here is found by it); how many tabs don't fit
  useEffect(() => {
    const el = tabsBox.current, sc = stripRef.current;
    if (!el || !sc) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      gcc.tabStrip({ x: r.left, y: r.top, w: r.width, h: r.height });
      const box = sc.getBoundingClientRect();
      setTabsHidden([...sc.querySelectorAll<HTMLElement>('.dtab')].filter((t) => { const b = t.getBoundingClientRect(); return b.right > box.right + 2 || b.left < box.left - 2; }).length);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    ro.observe(sc);
    window.addEventListener('resize', report);
    sc.addEventListener('scroll', report);
    return () => { ro.disconnect(); window.removeEventListener('resize', report); sc.removeEventListener('scroll', report); };
  }, [docs.length, ready]);
  // the files open here (for files opened from Explorer that are open in some window already)
  const pathsKey = docs.map((d) => d.path || '').join('|');
  /** the start all tab names share (a set of drawings): not shown on the tabs */
  const tabSkip = useMemo(() => sharedStart(docs.map((d) => d.name)), [docs.map((d) => d.name).join('\u0000')]);
  useEffect(() => { gcc.tabPaths(docs.map((d) => d.path).filter((x): x is string => !!x)); }, [pathsKey]);
  // the file shown is always in view on the strip
  useEffect(() => { stripRef.current?.querySelector<HTMLElement>('.dtab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [activeId, docs.length]);
  // the list of open files: Escape closes it
  useEffect(() => {
    if (!tabList) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setTabList(false); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [tabList]);

  // ---------------------------------------------------------------- render

  if (fatal) return <div className="fatal"><h2>{t('{app} could not start', { app: APP_NAME })}</h2><p>{fatal}</p></div>;

  const snapOn = settings.snap ?? true;
  const curScale = doc?.scaleAt(pageNo) ?? null;
  const resolved = resolveTheme(themeMode);

  // ---------------------------------------------------------------- find a tool
  const extraCmds: ExtraCmd[] = [
    { label: nt('Pages'), where: t('Left panel'), title: t('Thumbnails of the pages: select, drag to reorder, rotate, delete'), icon: 'thumbs', disabled: !doc, run: () => setSide('pages') },
    { label: nt('Stamp from page'), where: t('Comment > Stamp'), title: t('Drag a box round a stamp on a scanned page: it is cleaned up (paper removed, straightened) and saved as one of your stamps'), icon: 'stamp', disabled: !doc, run: () => setTool('stamp-grab') },
    { label: nt('Bookmarks'), where: t('Left panel'), title: t("The file's bookmarks (table of contents)"), icon: 'bookmark', disabled: !doc, run: () => setSide('bookmarks') },
    { label: nt('Comments list'), where: t('Left panel'), title: t('Every markup: group, filter, jump to it, replies, status, export to Excel'), icon: 'comments', disabled: !doc, run: () => setSide('comments') },
    { label: nt('Search text'), where: t('Left panel'), title: t('Find words in this file (Ctrl+F)'), icon: 'search', disabled: !doc, run: () => A.find() },
    { label: nt('Report a problem'), where: t('File tab'), title: t('Tell us what went wrong: saved to the reports folder for fixing'), icon: 'report', run: () => void A.report() },
    { label: nt("What's new"), where: t('File tab'), title: t('What changed in this version, in short'), icon: 'info', run: () => A.whatsNew() },
    { label: nt('Undo'), where: t('Title bar'), title: t('Undo (Ctrl+Z)'), icon: 'undo', disabled: !doc?.canUndo, run: () => void A.undo() },
    { label: nt('Redo'), where: t('Title bar'), title: t('Redo (Ctrl+Y)'), icon: 'redo', disabled: !doc?.canRedo, run: () => void A.redo() },
    { label: resolved === 'dark' ? nt('Light theme') : nt('Dark theme'), where: t('Title bar'), title: t('Light or dark colours'), icon: resolved === 'dark' ? 'sun' : 'moon', run: () => { const m = resolved === 'dark' ? 'light' : 'dark'; setThemeMode(m); void saveSettings({ theme: m }); } },
  ];
  /** a tool picked in "Find a tool": its tab comes up, the button is pointed out, and it runs */
  const runFound = (c: FoundCmd) => {
    // (why it can't be used now: "open a file first" was said even with a file open)
    if (c.kind === 'extra') { if (c.disabled) toast(doc ? t("{label} – can't be used right now (it needs something selected, or more pages, or there is nothing to do).", { label: td(c.label) }) : t('{label} – open a file first.', { label: td(c.label) }), 'info'); else c.run(); return; }
    setRtab(c.tab);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const rib = document.querySelector('.ribbon');
      let el: HTMLElement | null = null;
      if (rib) {
        if (c.tool) el = rib.querySelector(`[data-tool="${c.tool}"]`);
        else if (c.check) el = ([...rib.querySelectorAll('label.rchk')] as HTMLElement[]).find((l) => (l.querySelector('[data-en]')?.getAttribute('data-en') ?? l.textContent?.trim()) === c.label) || null;
        else el = rib.querySelector(`[data-cmd="${CSS.escape(c.label)}"]`);
      }
      if (el) {
        const e2 = el;
        e2.classList.remove('found');
        void e2.offsetWidth;
        e2.classList.add('found');
        window.setTimeout(() => e2.classList.remove('found'), 1800);
      }
      if (c.disabled) {
        const name = td(c.label).replace(/…$/, ''), where = TAB_NAMES[c.tab] + (c.group ? ' › ' + td(c.group) : '');
        toast(doc ? t("{name} is on {where} – can't be used right now (it needs something selected, or more pages, or there is nothing to do).", { name, where }) : t('{name} is on {where} – open a file first.', { name, where }), 'info');
        return;
      }
      if (c.tool) setTool(c.tool);
      else if (c.check) (el?.querySelector('input') as HTMLInputElement | null)?.click();
      else el?.click();
    }));
  };

  return (
    <div className="app" onPointerDown={() => { if (menu) setMenu(null); if (tabMenu) setTabMenu(null); if (tabList) setTabList(false); }}>
      <div className="frame-top">
        <div className="topbar">
          <div className="brand"><img src="./gmark.svg" alt="" /><span className="word"><b>{WORD_LEAD}</b>{WORD_REST}</span></div>
          <div className="quick">
            <button className="tb-btn" title={t('Open (Ctrl+O)')} onClick={() => void A.open()}><Ico n="open" size={18} /></button>
            <button className="tb-btn" title={t('Save (Ctrl+S)')} disabled={!doc} onClick={() => void A.save()}><Ico n="save" size={18} /></button>
            {/* (Undo keeps the keyboard where it is: a text box being typed in is still open when the
                click comes, so the Undo is the box's own - see PdfDoc.undoTyping) */}
            <button className="tb-btn" title={doc?.canUndo ? t('Undo {what} (Ctrl+Z)', { what: td(doc.undoName).toLowerCase() }) : t('Undo (Ctrl+Z)')} disabled={!doc?.canUndo} onMouseDown={(e) => e.preventDefault()} onClick={() => void A.undo()}><Ico n="undo" size={18} /></button>
            <button className="tb-btn" title={doc?.canRedo ? t('Redo {what} (Ctrl+Y)', { what: td(doc.redoName).toLowerCase() }) : t('Redo (Ctrl+Y)')} disabled={!doc?.canRedo} onClick={() => void A.redo()}><Ico n="redo" size={18} /></button>
          </div>
          <div className="crumb">{doc && <span className="pname">{doc.name}{doc.dirty ? ' •' : ''}</span>}{doc?.readOnly && <span className="ro-badge">{t('Read-only')}</span>}</div>
          <div className="spacer" />
          <ToolSearch commands={ribbonCmds} extras={extraCmds} onRun={runFound} hasDoc={!!doc} />
          <button className="tb-btn" title={resolved === 'dark' ? t('Light theme') : t('Dark theme')} onClick={() => { const m = resolved === 'dark' ? 'light' : 'dark'; setThemeMode(m); void saveSettings({ theme: m }); }}><Ico n={resolved === 'dark' ? 'sun' : 'moon'} size={18} /></button>
          <button className="tb-btn" title={t('Settings')} onClick={() => A.settings()}><Ico n="gear" size={18} /></button>
        </div>
        <div className="rtabs">
          {(['file', 'home', 'comment', 'measure', 'edit', 'organize', 'protect', 'ocr', 'ai', 'batch'] as RibbonTab[]).map((t) => (
            <button key={t} className={'rtab' + (rtab === t ? ' on' : '') + (t === 'file' ? ' file' : '')} onClick={() => setRtab(t)}>{TAB_NAMES[t]}</button>
          ))}
        </div>
      </div>
      <Ribbon
        tab={rtab} setTab={setRtab} doc={doc} tool={tool} style={style} A={A as unknown as Actions}
        setToolStyle={(p) => setToolStyle(tool, p)} settings={settings} saveSettings={saveSettings}
        zoom={zoom} countGroup={countGroup} setCountGroup={setCountGroup} recent={settings.recent || []} sel={sel} selItems={selItems} editSel={editSel}
        commands={ribbonCmds}
      />
      <div className={'dtabs' + (dropHere ? ' drop-here' : '')} ref={tabsBox}>
        <div className="dtabs-scroll" ref={stripRef} onWheel={(e) => { const el = stripRef.current; if (el && e.deltaY && el.scrollWidth > el.clientWidth) el.scrollLeft += e.deltaY * (dir() === 'rtl' ? -1 : 1); }}>
        {docs.map((d) => (
          <div key={d.id} data-id={d.id} className={'dtab' + (d.id === activeId ? ' on' : '') + (dragTab === d.id ? ' dragover' : '') + (tabDrag?.id === d.id ? ' dragging' : '')} onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); void closeDoc(d); } else if (e.button === 0) setActiveId(d.id); }} title={d.path || d.name}
            onPointerDown={(e) => tabDown(e, d)} onPointerMove={tabMove} onPointerUp={(e) => void tabUp(e, d).catch(fail)} onPointerCancel={() => { tabPtr.current = null; setTabDrag(null); gcc.tabHover(null, null); }}
            onLostPointerCapture={() => { if (tabPtr.current && !tabPtr.current.on) tabPtr.current = null; }}
            onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, id: d.id }); }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return;
              e.preventDefault();
              if (dragTab !== d.id) {
                setDragTab(d.id);
                window.clearTimeout(tabHover.current);
                // hovering a tab with pages: switch to it, so they can be dropped where wanted
                tabHover.current = window.setTimeout(() => setActiveId(d.id), 450);
              }
            }}
            onDragLeave={() => { window.clearTimeout(tabHover.current); setDragTab(null); }}
            onDrop={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              window.clearTimeout(tabHover.current);
              setDragTab(null);
              const paths = Array.from(e.dataTransfer.files).map((f) => gcc.pathOf(f)).filter((p) => /\.pdf$/i.test(p));
              for (const p of paths) {
                try {
                  // dropped on the tab itself: at the end of that file (its own pages: moved there)
                  const info = dragged.get(p);
                  const own = info?.doc === d.id;
                  const last = own && info!.pages.every((pg, k) => pg === d.pages.length - info!.pages.length + k);
                  if (await dropPages(d, p, d.pages.length, (pg, to) => movePagesIn(d, pg, to))) {
                    const what = pagesLabel(info!.pages);
                    toast(own ? (last ? tn(info!.pages.length, '{pages} is already at the end of {name}.', '{pages} are already at the end of {name}.', { pages: what[0].toUpperCase() + what.slice(1), name: d.name }) : t('Moved {pages} to the end of {name}.', { pages: what, name: d.name })) : t('Added {pages} at the end of {name}.', { pages: what, name: d.name }), own && last ? 'info' : 'ok');
                  } else await busy(t('Inserting…'),() => d.insertFrom(d.pages.length, p));
                } catch (er) { fail(er); }
              }
            }}>
            <Ico n="file" size={15} className="dtab-ic" />
            <TabName name={d.name} skip={tabSkip} />
            {d.dirty && <span className="dirty" title={t('Unsaved changes')} />}
            <button className="x" title={t('Close (Ctrl+W)')} onMouseDown={(e) => { e.stopPropagation(); }} onClick={(e) => { e.stopPropagation(); void closeDoc(d).catch(fail); }}><Ico n="close" size={13} /></button>
          </div>
        ))}
        <button className="dtab-add" title={t('Open a PDF (Ctrl+O)')} onClick={() => void A.open()}><Ico n="plus" size={15} /></button>
        </div>
        {docs.length > 1 && (
          <button className={'dtab-list' + (tabList ? ' on' : '')} title={t('All open files ({n})', { n: docs.length })} onPointerDown={(e) => e.stopPropagation()} onClick={() => setTabList((v) => !v)}>
            <Ico n="chev" size={14} />{tabsHidden > 0 && <span className="n">{docs.length}</span>}
          </button>
        )}
      </div>
      {tabList && docs.length > 1 && (
        <div className="cmenu tablist" ref={(el) => { el?.querySelector<HTMLElement>('button.on')?.scrollIntoView({ block: 'nearest' }); }} style={{ top: (tabsBox.current?.getBoundingClientRect().bottom ?? 120) + 2, right: 10 }} onPointerDown={(e) => e.stopPropagation()}>
          {docs.map((d) => (
            <button key={d.id} className={d.id === activeId ? 'on' : ''} title={d.path || d.name} onClick={() => { setActiveId(d.id); setTabList(false); }}>
              <Ico n="file" size={14} /><span className="nm" dir="auto">{d.name}</span>{d.dirty && <span className="dirty" title={t('Unsaved changes')} />}
            </button>
          ))}
        </div>
      )}
      {tabDrag?.out && (() => {
        const d = docs.find((x) => x.id === tabDrag.id);
        return d ? <div className="tab-ghost" style={{ left: tabDrag.x + 10, top: tabDrag.y + 12 }}><Ico n="file" size={14} /><div><div className="nm" dir="auto">{d.name}</div><div className="hint">{docs.length > 1 ? t("Let go: a window of its own – or onto another window's tabs") : t("Let go onto another window's tabs")}</div></div></div> : null;
      })()}
      {langAsk && doc && <LangChooser variant="bar" sysLang={info?.sysLang} hasDoc onDone={() => setLangAsk(false)} onAsk={() => A.requestLanguage()} />}
      <div className="work">
        <div className="sheet">
          {doc ? (
            <div className="workarea">
              <div className="rail">
                {([['pages', 'thumbs', t('Pages')], ['bookmarks', 'bookmark', t('Bookmarks')], ['comments', 'comments', t('Comments list')], ['totals', 'count', t('Counts & totals')], ['layers', 'layers', t('Layers')], ['search', 'search', t('Search (Ctrl+F)')]] as [SideKind, string, string][]).map(([k, ic, ttl]) => (
                  <button key={k} className={'rail-btn' + (side === k ? ' on' : '')} title={ttl} onClick={() => setSide(side === k ? null : k)}><Ico n={ic} /></button>
                ))}
              </div>
              {side && (
                <SidePanel
                  kind={side} doc={doc} docs={docs} rev={ver} page={pageNo} pageSel={pageSel} setPageSel={setPageSel}
                  goTo={A.goTo} sel={sel} setSel={setSel} A={A as unknown as Actions}
                  hits={hits} setHits={setHits} hitIndex={hitIndex} setHitIndex={setHitIndex}
                  onClose={() => setSide(null)} toast={toast}
                />
              )}
              <div className="center">
                <Viewer
                  key={doc.id} doc={doc} rev={ver} tool={tool} setTool={setTool} style={style} place={place}
                  countGroup={countGroup} snapOn={snapOn} orthoOn={!!settings.ortho} crossOn={!!settings.cross} loupeOn={!!settings.loupe} loupeZoom={settings.loupeZoom ?? 3} marked={marked && doc && marked.docId === doc.id ? { page: marked.page, rect: marked.rect } : null} wheelZoom={!!settings.wheelZoom} linkMarks={settings.linkMarks ?? true} keepTool={!!settings.keepTool || ['highlight', 'underline', 'strike', 'squiggly', 'pencil', 'm-count', 'redact-area', 'redact-text', 'area-highlight', 'm-length', 'm-polylength', 'm-area', 'm-rectarea', 'm-perimeter', 'm-angle', 'edit-text'].includes(tool)}
                  sel={sel} setSel={setSel} hits={hits} hitIndex={hitIndex} onEvent={(e) => void onViewerEvent(e).catch(fail)} apiRef={viewer} readOnly={false}
                  how={settings.measureHow || 'points'}
                />
                {(tool === 'm-area' || tool === 'm-perimeter') && <HowBar how={settings.measureHow || 'points'} set={A.setHow} />}
              </div>
              {aiOpen ? (
                <AiPanel doc={doc} page={pageNo} pageSel={pageSel} goTo={(p) => A.goTo(p)} tab={aiTab} setTab={setAiTab} settings={settings} saveSettings={saveSettings} toast={toast}
                  openFile={(f, n) => (/[\\/]PDF Editor[\\/]work[\\/]/.test(f) ? newFromFile(f, n) : openPaths([f]))} onClose={() => setAiOpen(false)} onKeys={() => setDialog({ k: 'ai-keys' })} />
              ) : settings.propsPanel !== false && (
                <PropsPanel key={doc.id} how={settings.measureHow || 'points'} doc={doc} rev={ver} sel={sel} setSel={setSel} tool={tool} style={style} setToolStyle={(p) => setToolStyle(tool, p)} A={A as unknown as Actions} focusComment={commentFocus} onClose={() => saveSettings({ propsPanel: false })} toast={toast} author={settings.author || info?.user || ''} />
              )}
            </div>
          ) : (<>
            {langAsk && <LangChooser variant="card" sysLang={info?.sysLang} hasDoc={false} onDone={() => setLangAsk(false)} onAsk={() => A.requestLanguage()} />}
            <Start ready={ready} recent={settings.recent || []} recovery={recovery} A={A as unknown as Actions} onRestore={async (r) => {
              // (a busy note while it opens; a second click doesn't restore it twice; a failure is said)
              if (await busy(t('Restoring {name}…', { name: r.name }), () => restoreRec(r), 'restore:' + r.key)) toast(t('Restored your unsaved work – save it to keep it.'), 'ok');
            }} onDiscard={async (r) => { await gcc.recoveryClear(r.key); setRecovery((x) => x.filter((y) => y.key !== r.key)); }} />
          </>)}
        </div>
      </div>
      <div className="statusbar">
        {doc ? (
          <>
            <span className="s">
              <PageBox page={pageNo} count={doc.pages.length} label={doc.pages[pageNo]?.label} labelOf={(i) => doc.pages[i]?.label} onGo={(p) => A.goTo(p)} />
            </span>
            <span className="s">
              <button className="sb-btn" onClick={() => A.zoomOut()} title={t('Zoom out (Ctrl -)')}>−</button>
              <ZoomBox z={zoom} onSet={(z) => A.setZoom(z)} />
              <button className="sb-btn" onClick={() => A.zoomIn()} title={t('Zoom in (Ctrl +)')}>+</button>
              <button className="sb-btn" onClick={() => A.fit('width')} title={t('Fit width (Ctrl+2)')}><Ico n="fitw" size={14} /></button>
              <button className="sb-btn" onClick={() => A.fit('page')} title={t('Fit page (Ctrl+0)')}><Ico n="fitp" size={14} /></button>
            </span>
            <span className="s"><button className={'sb-btn' + (curScale ? ' set' : '')} title={t('Scale of this page – click to change')} onClick={() => A.scale()}>{curScale ? t('Scale: {scale}', { scale: scaleText(curScale) }) : t('Scale: not set')}</button></span>
            <span className="s"><button className={'sb-btn' + (snapOn ? ' set' : '')} title={t('Snap to line ends, middles and markup corners (F9). Hold Ctrl to skip snapping for one click.')} onClick={() => A.toggleSnap()}><Ico n="magnet" size={14} /> {snapOn ? t('Snap on') : t('Snap off')}</button></span>
            <span className="s"><button className={'sb-btn' + (settings.ortho ? ' set' : '')} title={t('Ortho (F8): lines and corners go straight - 0, 45 or 90° - without holding Shift')} onClick={() => A.toggleOrtho()}><Ico n="ortho" size={14} /> {settings.ortho ? t('Ortho on') : t('Ortho off')}</button></span>
            <span className="s grow st" title={status || undefined}>{status}</span>
            {memLow && <span className="s"><button className="sb-btn" title={t('Click to restart the editing engine. Your changes are kept; undo starts again.')} onClick={askMemory}>{t('Editing engine nearly out of memory')}</button></span>}
            <span className="s">{doc.dirty ? t('Unsaved changes') : doc.path ? t('Saved') : ''}</span>
          </>
        ) : (
          <span className="s">{APP_NAME} {info?.version}</span>
        )}
      </div>
      <div className="toasts">
        {toasts.map((tt) => (
          <div key={tt.id} className={'toast ' + (tt.kind || '')}>
            <span className="bar" style={{ background: tt.kind === 'err' ? 'var(--danger)' : tt.kind === 'ok' ? 'var(--ok)' : 'var(--gold-300)' }} />
            {tt.kind === 'busy' && <span className="dot busy" />}
            <span className="grow">{tt.text}</span>
            {/* (not while a dialog is open: "Set scale", "Open"… would replace it and what was typed in it) */}
            {tt.actions?.map((a) => <button key={a.label} className="tbtn" onClick={() => { a.run(); setToasts((x) => x.filter((y) => y.id !== tt.id)); }}>{a.label}</button>)}
            {tt.action && <button className="tbtn" disabled={!!dialog} title={dialog ? t('Close the dialog first') : undefined} onClick={() => { tt.action!.run(); setToasts((x) => x.filter((y) => y.id !== tt.id)); }}>{tt.action.label}</button>}
            {tt.kind !== 'busy' && <button className="tbtn" onClick={() => setToasts((x) => x.filter((y) => y.id !== tt.id))}>×</button>}
          </div>
        ))}
        <UpdateCard u={upd} updated={updated} onDone={() => setUpdated(null)} />
      </div>
      {tabMenu && (() => {
        const ds = docs;
        const i = ds.findIndex((x) => x.id === tabMenu.id);
        const d = ds[i];
        if (!d) return null;
        const item = (label: string, run: () => unknown, dis = false) => <button disabled={dis} onClick={() => { setTabMenu(null); void run(); }}>{label}</button>;
        return (
          <div className="cmenu" style={{ left: Math.min(tabMenu.x, window.innerWidth - 230), top: tabMenu.y }} onPointerDown={(e) => e.stopPropagation()}>
            {item(t('Close'), () => closeDoc(d))}
            {item(t('Close others'), () => closeMany(ds.filter((x) => x !== d)), ds.length < 2)}
            {item(t('Close tabs to the right'), () => closeMany(ds.slice(i + 1)), i >= ds.length - 1)}
            {item(t('Close all'), () => closeMany([...ds]))}
            <div className="sep" />
            {item(t('Move to a new window'), () => moveTab(d, null, window.screenX + 60, window.screenY + 60), ds.length < 2)}
            <div className="sep" />
            {item(t('Show in folder'), async () => { if (d.path && !(await gcc.showInFolder(d.path))) toast(t('Not shown: open the file again from File > Open to show its folder.'), 'err'); }, !d.path)}
            {item(t('Copy file path'), () => d.path && gcc.copyText(d.path).then(() => toast(t('Path copied.'), 'ok')), !d.path)}
          </div>
        );
      })()}
      {menu && doc && <ContextMenu m={menu} doc={doc} sel={sel} A={A as unknown as Actions} close={() => setMenu(null)} setSel={setSel} viewer={viewer} toast={toast} setTool={setTool} hl={toolStyle('highlight', settings.styles?.highlight)}
        area={marked && marked.docId === doc.id && marked.page === menu.page && menu.at[0] >= marked.rect[0] && menu.at[0] <= marked.rect[2] && menu.at[1] >= marked.rect[1] && menu.at[1] <= marked.rect[3] ? {
          print: () => setDialog({ k: 'print', page: marked.page, area: marked.rect }),
          copy: () => busy(t('Copying picture…'), async () => { const { png } = await areaPng(doc, marked.page, marked.rect); await gcc.copyImage(png); toast(t('Picture copied – paste it into Word, Outlook or Excel.'), 'ok'); }),
          save: async () => { const r = await busy(t('Making the picture…'), () => areaPng(doc, marked.page, marked.rect)); if (r) await saveAreaPng(r.png); },
          unmark: () => setMarked(null),
        } : null} />}
      {dialog && (
        <D.Dialogs
          // (a dialog closing itself closes only itself: a job it started - OCR after its X, an
          // insert, a merge - can end after another dialog came up in its place: a password
          // prompt or Combine's files waiting for it to close. They were closed with it, unseen)
          dialog={dialog} setDialog={(d) => { const mine = dialog; setDialog(d ?? ((cur) => (cur === mine ? null : cur))); }} doc={doc} docs={docs} settings={settings} saveSettings={saveSettings}
          A={A as unknown as Actions} toast={toast} endToast={endToast} busy={(l, f) => busy(l, f, true)} fail={fail} passwordEntered={passwordEntered} author={settings.author || info?.user || ''}
          useStamp={useStamp} useSignature={useSignature} newFromFile={newFromFile} info={info}
          pageSel={pageSel}
        />
      )}
    </div>
  );
}

/** short stable hash for cache file names */
function fingerprint(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

export type AppActions = ReturnType<typeof makeTypeHelper>;
function makeTypeHelper() { return {} as Record<string, (...a: any[]) => any>; }

/**
 * The page box. A file with page labels (i, ii, 1, 2…) shows the label; what is typed is read the
 * same way: a page's label first ("2" is the page labelled 2, "iii" the one labelled iii), else the
 * page at that place (5 = the 5th page). It used to show "2" and take a typed 2 as the 2nd page
 * (labelled ii), ignore labels typed in, and change to the place number on a click.
 */
export function pageFromTyped(t: string, count: number, labelOf: (i: number) => string | undefined): number | null {
  const v = t.trim();
  if (!v) return null;
  const low = v.toLowerCase();
  for (let i = 0; i < count; i++) { const l = labelOf(i); if (l != null && l.trim().toLowerCase() === low) return i; }
  if (!/^\d+$/.test(v)) return null;
  const n = parseInt(v, 10);
  return n >= 1 && n <= count ? n - 1 : null;
}
function PageBox({ page, count, label, labelOf, onGo }: { page: number; count: number; label?: string; labelOf(i: number): string | undefined; onGo(p: number): void }) {
  const [v, setV] = useState('');
  const [edit, setEdit] = useState(false);
  const shown = label && label !== String(page + 1) ? label : String(page + 1);
  return (
    <span className="pagebox" title={shown !== String(page + 1) ? t('Page {n} of {count} (labelled {label})', { n: page + 1, count, label: shown }) : undefined}>
      <T k="Page {box} of {count}" v={{
        box: <input className="pb-in" value={edit ? v : shown} onFocus={(e) => { setEdit(true); setV(shown); requestAnimationFrame(() => e.target.select()); }} onBlur={() => setEdit(false)} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const n = pageFromTyped(v, count, labelOf); if (n != null) onGo(n); (e.target as HTMLInputElement).blur(); } }} />,
        count,
      }} />
    </span>
  );
}

function ZoomBox({ z, onSet }: { z: number; onSet(z: number): void }) {
  const pct = Math.round((z * 72 / 96) * 100);
  const [v, setV] = useState('');
  const [edit, setEdit] = useState(false);
  return <input className="zb-in" value={edit ? v : pct + '%'} onFocus={(e) => { setEdit(true); setV(String(pct)); requestAnimationFrame(() => e.target.select()); }} onBlur={() => setEdit(false)} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseFloat(v); if (n > 0) onSet((n / 100) * 96 / 72); (e.target as HTMLInputElement).blur(); } }} title={t('Zoom')} />;
}

function Start({ ready, recent, recovery, A, onRestore, onDiscard }: { ready: boolean; recent: string[]; recovery: Recovery[]; A: Record<string, any>; onRestore(r: Recovery): void; onDiscard(r: Recovery): void }) {
  return (
    <div className="start">
      <div className="start-inner">
        <div className="start-hero">
          <img src="./gmark.svg" alt="" />
          <div>
            <h1><b>{WORD_LEAD}</b>{WORD_REST}</h1>
            <p>{t('Open a PDF, or drop files here. Several files open side by side in tabs.')}</p>
          </div>
        </div>
        {recovery.length > 0 && (
          <div className="recover">
            <h3>{t('Unsaved work from last time')}</h3>
            {recovery.map((r) => (
              <div key={r.key} className="rec-row">
                <Ico n="file" />
                <span className="grow"><b>{iso(r.name)}</b><span className="faint"> · {fmtDateTime(new Date(r.time))}</span></span>
                <button className="btn sm primary" onClick={() => onRestore(r)}>{t('Restore')}</button>
                <button className="btn sm ghost" onClick={() => onDiscard(r)}>{t('Discard')}</button>
              </div>
            ))}
          </div>
        )}
        <div className="start-actions">
          <button className="bigbtn" disabled={!ready} onClick={() => A.open()}><Ico n="open" size={26} /><span>{t('Open PDF')}<small>Ctrl+O</small></span></button>
          <button className="bigbtn" disabled={!ready} onClick={() => A.merge()}><Ico n="merge" size={26} /><span>{t('Combine files')}<small>{t('Merge several PDFs into one')}</small></span></button>
          <button className="bigbtn" disabled={!ready} onClick={() => A.compress()}><Ico n="compress" size={26} /><span>{t('Reduce file size')}<small>{t('Shrink heavy PDFs')}</small></span></button>
          <button className="bigbtn" disabled={!ready} onClick={() => A.marks(true)}><Ico n="stamp" size={26} /><span>{t('Stamp & number files')}<small>{t('Headers, page numbers, Bates, stamps')}</small></span></button>
          <button className="bigbtn" disabled={!ready} onClick={() => A.batchOcr()}><Ico n="ocr" size={26} /><span>{t('Make scans searchable')}<small>{t('OCR in four languages')}</small></span></button>
        </div>
        {recent.length > 0 && (
          <div className="recent">
            <h3>{t('Recent files')}</h3>
            {recent.map((p) => (
              <button key={p} className="rec-file" onClick={() => A.openPaths([p])} title={p}>
                <Ico n="file" size={18} /><span className="nm">{baseName(p)}</span><span className="pt">{dirName(p)}</span>
              </button>
            ))}
          </div>
        )}
        {!ready && <p className="faint">{t('Starting the PDF engines…')}</p>}
      </div>
    </div>
  );
}

function ContextMenu({ m, doc, sel, A, close, setSel, viewer, toast, setTool, area, hl }: { hl: Style; m: { x: number; y: number; page: number; at: Pt; text: string | null }; doc: PdfDoc; sel: SelItem[]; A: Record<string, any>; close(): void; setSel(s: SelItem[]): void; viewer: React.MutableRefObject<ViewerApi | null>; toast: (t: string, k?: Toast['kind']) => void; setTool(t: ToolId): void; area?: { print(): unknown; copy(): unknown; save(): unknown; unmark(): unknown } | null }) {
  const [list, setList] = useState<AnnotData[]>([]);
  // (only the pages of the selection - reading every page of a long file made the menu's Lock /
  // Rotate / Edit come a second late)
  useEffect(() => {
    let live = true;
    void Promise.all([...new Set(sel.map((s) => s.page))].map((pg) => doc.annots(pg)))
      .then((lists) => { if (live) setList(lists.flat().filter((a) => sel.some((s) => s.id === a.id && s.page === a.page))); })
      .catch(() => { /* the menu shows the plain choices */ });
    return () => { live = false; };
  }, [sel]);
  const locked = list.length > 0 && list.every((a) => a.locked);
  const item = (label: string, run: () => unknown, dis = false, key?: string) => <button disabled={dis} onClick={() => { close(); void Promise.resolve().then(run).catch((e) => toast(String((e as Error)?.message || e), 'err')); }}>{label}{key && <span className="k">{key}</span>}</button>;
  const rotatable = list.length === 1 && ['FreeText', 'Stamp', 'Square', 'Circle'].includes(list[0].type) && !list[0].callout?.length;
  const style: React.CSSProperties = { left: Math.min(m.x, window.innerWidth - 230), top: Math.min(m.y, window.innerHeight - 330) };
  // (then kept inside the window by its real size: a longer language, a bigger scaling or the choices
  // that come a moment later make it taller than the 330 px assumed - its last item was cut off)
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.top = Math.max(4, Math.min(m.y, window.innerHeight - r.height - 4)) + 'px';
    el.style.left = Math.max(4, Math.min(m.x, window.innerWidth - r.width - 4)) + 'px';
  });
  // Escape closes it (before the page's own Escape: that would also drop the selection)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
  return (
    <div className="cmenu" ref={box} style={style} onPointerDown={(e) => e.stopPropagation()}>
      {area && <>
        {item(t('Print this area…'), area.print)}
        {item(t('Copy as picture'), area.copy)}
        {item(t('Save as picture…'), area.save)}
        {item(t('Unmark the area'), area.unmark, false, 'Esc')}
        <div className="sep" />
      </>}
      {m.text && <>
        {item(t('Copy text'), () => gcc.copyText(m.text!), false, 'Ctrl+C')}
        {item(t('Highlight'), () => viewer.current?.markSelection('Highlight', hl))}
        <div className="sep" />
      </>}
      {sel.length > 0 ? <>
        {/* corners of an outline / a line by corners: where the right-click was */}
        {list.length === 1 && !locked && (() => {
          const c = viewer.current?.corners(m.page, list[0].id, m.at);
          if (!c || !c.editable) return null;
          return <>
            {c.corner >= 0 ? item(t('Delete this corner'), () => viewer.current?.deleteCorner(m.page, list[0].id, c.corner), !c.canDelete, t('Alt+click')) : item(t('Add a corner here'), () => viewer.current?.addCorner(m.page, list[0].id, m.at))}
            {c.open && item(t('Continue this line'), () => viewer.current?.continueLine(m.page, list[0].id, m.at))}
            {c.corner >= 0 && c.canContinueFrom && item(t('Continue from this corner'), () => viewer.current?.continueLine(m.page, list[0].id, m.at, c.corner))}
            <div className="sep" />
          </>;
        })()}
        {item(t('Copy'), () => viewer.current?.copyMarkups(false), false, 'Ctrl+C')}
        {item(t('Cut'), () => viewer.current?.copyMarkups(true), locked, 'Ctrl+X')}
        {item(t('Duplicate'), () => viewer.current?.duplicate(), false, 'Ctrl+D')}
        {doc.pages.length > 1 && item(t('Copy to other pages…'), () => A.copyToPages())}
        <div className="sep" />
        {item(locked ? t('Unlock') : t('Lock'), () => doc.update(sel.map((s) => ({ ...s, patch: { locked: !locked } })), locked ? t('Unlock') : t('Lock')))}
        {rotatable && item(t('Rotate 90° right'), () => doc.update([{ ...sel[0], patch: { angle: ((list[0].angle || 0) + 90) % 360 } }], t('Rotate')))}
        {rotatable && item(t('Rotate 90° left'), () => doc.update([{ ...sel[0], patch: { angle: ((list[0].angle || 0) + 270) % 360 } }], t('Rotate')))}
        {list.length === 1 && list[0].type === 'FreeText' && item(t('Edit text'), () => viewer.current?.editAnnot(list[0].page, list[0].id), locked)}
        {item(t('Flatten'), () => A.flatten('selected'))}
        <div className="sep" />
        {item(t('Delete'), async () => { const n = await doc.remove(sel); if (n < sel.length) toast(t('Locked markups were not deleted.'), 'info'); setSel([]); }, locked, 'Del')}
      </> : <>
        {markClip.cur && item(t('Paste markups here'), () => viewer.current?.pasteMarkups({ page: m.page, p: m.at }))}
        {item(t('Paste picture'), async () => {
          const png = await gcc.pasteImage();
          if (!png) { toast(t('There is no picture on the clipboard.'), 'info'); return; }
          const bmp = await createImageBitmap(new Blob([png as unknown as BlobPart]));
          const k = Math.min(1, 300 / Math.max(bmp.width, bmp.height));
          const w = bmp.width * k * 0.75, h = bmp.height * k * 0.75;
          await doc.create(m.page, { type: 'Stamp', image: png, rect: [m.at[0], m.at[1], m.at[0] + w, m.at[1] + h], kind: 'image', subject: 'Picture' });
        })}
        {item(t('Add comment here'), async () => { const a = await doc.create(m.page, { type: 'Text', rect: [m.at[0], m.at[1], m.at[0] + 20, m.at[1] + 20], icon: 'Comment', color: [1, 0.9, 0.15], contents: '' }); setSel([{ page: m.page, id: a.id }]); })}
        <div className="sep" />
        {item(t('Rotate page right'), () => doc.rotate([m.page], 90))}
        {item(t('Rotate page left'), () => doc.rotate([m.page], 270))}
        {item(t('Zoom to fit page'), () => viewer.current?.fit('page'))}
      </>}
    </div>
  );
}

export { type Scale };
// helpers used by dialogs
export const scaleFromCalibration = (a: Pt, b: Pt, real: number, unit: string): Scale => {
  const m = unit === 'mm' ? real / 1000 : unit === 'cm' ? real / 100 : unit === 'ft' ? real * 0.3048 : unit === 'in' ? real * 0.0254 : real;
  const k = m / Math.max(1e-9, dist(a, b));
  const ratio = k / PT_M;
  return { k, label: `Calibrated (≈1:${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)})`, imperial: unit === 'ft' || unit === 'in' };
};
export { STANDARD_SCALES, fmtLen };

/** a tab's file name: when it doesn't fit, the middle goes ("Spec sec…n 07.pdf") - names that
 *  start alike stay told apart. `skip`: the start every open tab's name shares ("PRJ-12-ARC-DWG-"
 *  of a set of drawings) - left out, so the part that differs shows ("…1001 Rev C.pdf"; every tab
 *  of a set read "PRJ-12-ARC…ev C.pdf") */
/** how much of the start every name shares, ended where a word / part ends (a space, - _ . or a
 *  digit-to-letter change is not looked for: only separators) - 0 when under 8 characters or for
 *  one tab; at least 6 characters of each name are left */
export function sharedStart(names: string[]): number {
  if (names.length < 2) return 0;
  let n = names.reduce((m, x) => Math.min(m, x.length), Infinity);
  for (const x of names) { let i = 0; while (i < n && x[i].toLowerCase() === names[0][i].toLowerCase()) i++; n = i; }
  // back to just after a separator, so no word is cut
  while (n > 0 && !/[\s\-_.,]/.test(names[0][n - 1])) n--;
  if (n < 8 || names.some((x) => x.length - n < 6)) return 0;
  return n;
}

/** the nearest place at or before `i` where a letter group (letter + its vowel signs / accents) starts:
 *  a name is never cut inside one (Malayalam, Arabic with marks, Russian with an accent) */
function graphemeFloor(s: string, i: number): number {
  if (i <= 0 || i >= s.length) return Math.max(0, Math.min(i, s.length));
  try {
    let at = 0;
    for (const g of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)) { if (g.index > i) break; at = g.index; }
    return at;
  } catch { return i; }
}

function TabName({ name, skip = 0 }: { name: string; skip?: number }) {
  if (skip > 0 && name.length > skip) name = '…' + name.slice(graphemeFloor(name, skip));
  if (name.length <= 16) return <span className="nm" dir="auto">{name}</span>;
  const k = /\.pdf$/i.test(name) ? 8 : 6;
  const at = graphemeFloor(name, name.length - k);
  return <span className="nm split" dir="auto"><span className="h">{name.slice(0, at)}</span><span className="t">{name.slice(at)}</span></span>;
}

/** Area / Perimeter: how the shape is drawn - a strip at the foot of the page (as in the
 *  Estimation app's take-off). Keys P, R, O. */
function HowBar({ how, set }: { how: MeasureHow; set(h: MeasureHow): void }) {
  const items: [MeasureHow, string, string, string][] = [['points', t('Corners'), 'P', t('Click each corner')], ['rect', t('Rectangle'), 'R', t('Two opposite corners (Shift: a square)')], ['circle', t('Circle'), 'O', t('The middle, then the edge')]];
  return (
    <div className="howbar" role="radiogroup" aria-label={t('How the shape is drawn')} onMouseDown={(e) => e.preventDefault()}>
      <span className="howbar-l">{t('Draw as')}</span>
      {items.map(([h, label, key, title]) => (
        <button key={h} type="button" role="radio" aria-checked={how === h} className={how === h ? 'on' : ''} title={t('{name} ({key})', { name: title, key })} onClick={() => set(h)}>
          <Ico n={h === 'points' ? 'polygon' : h === 'rect' ? 'rect' : 'ellipse'} size={14} /> {label} <kbd>{key}</kbd>
        </button>
      ))}
    </div>
  );
}
