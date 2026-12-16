// All the dialogs.
import { relabel, isAutoLabel, ptsOf } from './relabel';
import { NumIn } from './numin';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, type Toast } from './Modal';
import { Ico } from './icons';
import { gcc, baseName, dirName, joinPath, type AppInfo, type GatherResult } from './api';
import { mu, muBatch, muBatchCancel, muBatchFile, renderers, onEngineRestart } from './engines';
import { fileArg, type FileRef } from '../engine/rpc';
import { orientScale, type PdfDoc, type Scale, type Viewport } from './doc';
import type { Dialog, Settings } from './App';
import { scaleFromCalibration } from './App';
import { STANDARD_SCALES, PT_M, dist, fmtLen, scalesInText, scaleFor, scaleText, measureValue, LEGACY_FMT, inViewport } from './geom';
import { builtinStamps, stampWords, designSize, STAMP_FONT, type StampDef } from './stamps';
import { StampScanDlg, loadScan, pasteScan, cleanQuick, type ScanSource } from './StampScan';
import { css, hex, fromHex, PALETTE, toolStyle } from './tools';
import { writeXlsx } from './xlsxwrite';
import { excelCell } from './table';
import { ocrPages, ocrLangOf, type OcrLang } from './ocr';
import { OcrLangs } from './OcrLangs';
import { parseRanges, pageList, toRanges, planOutputs, uniqueNames, typedNumber, pdfDate, pickPages, copyTargetRefused, rangeNote, type OutMode, type OutPlan, type PickWhich, type PickSubset } from './dlgutil';
import { PagePick, RangeNote } from './PagePick';
import { fromFiles, fromGather, addFiles, addFolder, filePaths, hasFolders, sortTree, flatten, moveNode, removeNode, findNode, visibleRows, nameCompare, type MFolder, type MRow, type SortBy } from './mergetree';
import { CountDlg, PrivacyRow } from './Count';
import { LangRow } from './Lang';
import { MovedDlg } from './Moved';
import { UpdatesSection, ReportsRow, WhatsNew, notesOf, noteVersions } from './Updates';
import { PrintDlg } from './PrintDlg';
import { CountTagDlg } from './CountTag';
import { ExportDlg, exportArea } from './ExportDlg';
import { AiKeysDialog } from './AiPanel';
import type { PageMark, StampDesign, RGB, Rect } from '../engine/mu';
import { APP_NAME } from './brand';
import { scanPages, planSheets, doneText, noTextLine, nothingFoundText } from './sheetscan';
import { dupLine } from './sheets';
import { t, tc, td, tn, nt, fmtNum, fmtDate, fmtTime, ltr, lang, LANGS } from '../i18n';
import { T } from '../i18n/T';

interface Props {
  dialog: Dialog;
  setDialog(d: Dialog | null): void;
  doc: PdfDoc | null;
  docs: PdfDoc[];
  settings: Settings;
  saveSettings(p: Partial<Settings>): void;
  A: Record<string, any>;
  toast(t: string, k?: Toast['kind'], a?: Toast['action'], ms?: number): number;
  /** ends a busy note (a print handed to the printer in the background) */
  endToast?(id: number, text?: string, kind?: Toast['kind']): void;
  busy<T>(label: string, fn: (set: (t: string) => void) => Promise<T>): Promise<T | undefined>;
  fail(e: unknown): void;
  passwordEntered(pw: string): Promise<void>;
  author: string;
  useStamp(s: StampDef): void;
  useSignature(s: { image: string; w: number; h: number }): void;
  newFromFile(file: string, name: string, temp?: boolean): Promise<PdfDoc>;
  info: AppInfo | null;
  pageSel: number[];
}

export function Dialogs(p: Props) {
  const close = () => p.setDialog(null);
  const d = p.dialog;
  switch (d.k) {
    case 'password': return <PasswordDlg name={baseName(d.path)} err={d.err} onOk={(pw) => void p.passwordEntered(pw).catch(p.fail)} onClose={close} />;
    case 'calibrate': return <CalibrateDlg {...p} page={d.page} a={d.a} b={d.b} />;
    case 'scale': return <ScaleDlg {...p} page={d.page} />;
    case 'viewport': return <ViewportDlg {...p} page={d.page} rect={d.rect} />;
    case 'stamps': return <StampsDlg {...p} scan0={d.scan} />;
    case 'copypages': return <CopyPagesDlg {...p} items={d.items} />;
    case 'signature': return <SignatureDlg {...p} />;
    case 'merge': return <MergeDlg key={(d.files || []).join('|') + '|' + (d.trees || []).map((t) => t.root).join('|')} {...p} files={d.files} trees={d.trees} />;
    case 'split': return <SplitDlg {...p} />;
    case 'extract': return <ExtractDlg {...p} />;
    case 'rotate': return p.doc ? <RotateDlg {...p} /> : null;
    case 'toPictures': return p.doc ? <ToPicturesDlg {...p} /> : null;
    case 'link': return p.doc ? <LinkDlg {...p} page={d.page} rect={d.rect} edit={d.edit} /> : null;
    case 'fromPictures': return <FromPicturesDlg {...p} files={d.files} />;
    case 'insert': return <InsertDlg {...p} at={d.at} mode={d.mode} />;
    case 'compress': return <CompressDlg {...p} files={d.files} />;
    case 'marks': return <MarksDlg {...p} batch={d.batch} />;
    case 'protect': return <ProtectDlg {...p} />;
    case 'ocr': return <OcrDlg {...p} />;
    case 'batch-ocr': return <BatchOcrDlg {...p} />;
    case 'batch-flatten': return <BatchFlattenDlg {...p} />;
    case 'redact-search': return <RedactSearchDlg {...p} />;
    case 'props': return <PropsDlg {...p} />;
    case 'counttag': return p.doc ? <CountTagDlg doc={p.doc} page={d.page} style={p.settings.styles?.['m-count']} close={close} toast={p.toast} fail={p.fail} setCountGroup={(g) => p.A.setCounting(g)} showTotals={() => p.A.totals()} /> : null;
    case 'print': return p.doc ? <PrintDlg doc={p.doc} openPaths={p.docs.map((x) => x.path).filter((x): x is string => !!x)} page={d.page} area={d.area} pageSel={p.pageSel} settings={p.settings.print || {}} save={(s) => p.saveSettings({ print: s })} close={close} toast={p.toast} endToast={p.endToast} fail={p.fail} /> : null;
    case 'settings': return <SettingsDlg {...p} />;
    case 'count': return <CountDlg close={close} fail={p.fail} />;
    case 'moved': return <MovedDlg close={close} />;
    case 'whatsnew': return <WhatsNewDlg {...p} back={!!d.back} />;
    case 'licences': return <LicencesDlg onClose={() => p.setDialog({ k: 'settings' })} />;
    case 'report': return d.lang ? <LangRequestDlg {...p} /> : <ReportDlg {...p} shot={d.shot} />;
    case 'ai-keys': return <AiKeysDialog onClose={close} />;
    case 'crop': return <CropDlg {...p} page={d.page} rect={d.rect} />;
    case 'table': return <TableDlg {...p} rows={d.rows} page={d.page} rect={d.rect} docId={d.docId} />;
    case 'export': return p.doc ? <ExportDlg doc={p.doc} format={d.format} settings={p.settings} saveSettings={p.saveSettings} close={close} toast={p.toast} fail={p.fail} pickArea={() => p.A.tableArea()} /> : null;
    case 'sheets': return p.doc ? <SheetsDlg {...p} /> : null;
    case 'about': return <Modal title={APP_NAME} onClose={close} sub={t('Version {v}', { v: p.info?.version })} actions={<button className="btn primary" onClick={close}>{t('Close')}</button>}><p className="hint">{t('PDF engines: PDFium (Apache-2.0) for drawing, MuPDF (AGPL-3.0) for editing, Tesseract (Apache-2.0) for OCR. Everything runs on this PC.')}</p></Modal>;
  }
  return null;
}

// ---------------------------------------------------------------- helpers

// (page lists: dlgutil.ts - still found here by the other dialogs)
export { parseRanges, toRanges };

const sizeTxt = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');

async function pickPdfs(title = t('Choose PDF files')): Promise<string[]> { return gcc.openDialog({ title }); }
async function pickFolderPdfs(): Promise<string[]> {
  const d = await gcc.dirDialog({ title: t('Choose a folder (PDFs in it and its sub-folders)') });
  return d ? gcc.listPdfs(d, true) : [];
}
/** pictures a PDF can be made of */
export const PICTURE_RE = /\.(jpe?g|jfif|png|tiff?|bmp|gif)$/i;
const PICTURE_FILTERS = [{ name: t('Pictures'), extensions: ['jpg', 'jpeg', 'jfif', 'png', 'tif', 'tiff', 'bmp', 'gif'] }, { name: t('All files'), extensions: ['*'] }];
async function pickPictures(): Promise<string[]> { return (await gcc.openDialog({ title: t('Choose pictures or scans'), filters: PICTURE_FILTERS })).filter((f) => PICTURE_RE.test(f)); }
async function pickFolderPictures(): Promise<string[]> {
  const d = await gcc.dirDialog({ title: t('Choose a folder (the pictures in it)') });
  return d ? gcc.listPdfs(d, false, 'pictures') : [];
}

/** a file's name, always in sight, with its folder after it (cut first, whichever way the window runs) or a short note;
 *  the name reads in its own direction (PLAN-I18N D5, H6) */
function FileName({ name, title, path, note }: { name: string; title?: string; path?: string; note?: React.ReactNode }) {
  return (
    <span className="grow fn two" title={title}>
      <bdi className="fnb">{name}</bdi>
      {(path || note) && <span className="faint fns">·</span>}
      {path && <span className="faint fnd" dir="ltr">{path}</span>}
      {note && <span className="faint fnn">{note}</span>}
    </span>
  );
}

/** locked: a job is running through the list - it can't be changed under it (a file removed
 *  from the list was still processed, and replaced, with its row gone) */
function FileList({ files, setFiles, extra, locked, pictures }: { files: string[]; setFiles(f: string[]): void; extra?: (f: string, i: number) => React.ReactNode; locked?: boolean; pictures?: boolean }) {
  const pick = pictures ? pickPictures : () => pickPdfs();
  const pickDir = pictures ? pickFolderPictures : pickFolderPdfs;
  const move = (i: number, d: number) => { const f = files.slice(); const [x] = f.splice(i, 1); f.splice(Math.max(0, Math.min(f.length, i + d)), 0, x); setFiles(f); };
  return (
    <div className="flist">
      <div className="flist-tools">
        <button className="btn sm" disabled={locked} onClick={async () => setFiles([...files, ...(await pick()).filter((f) => !files.includes(f))])}><Ico n="plus" size={14} /> {pictures ? t('Add pictures') : t('Add files')}</button>
        <button className="btn sm" disabled={locked} onClick={async () => setFiles([...files, ...(await pickDir()).filter((f) => !files.includes(f))])}><Ico n="folder" size={14} /> {t('Add folder')}</button>
        <button className="btn sm ghost" disabled={locked || files.length < 2} onClick={() => setFiles(files.slice().sort((a, b) => baseName(a).localeCompare(baseName(b), undefined, { numeric: true })))}>{t('Sort A–Z')}</button>
        <span className="grow" />
        <span className="faint">{tn(files.length, '{n} file', '{n} files')}</span>
        {files.length > 0 && <button className="btn sm ghost" disabled={locked} onClick={() => setFiles([])}>{t('Clear')}</button>}
      </div>
      <div className="flist-rows">
        {files.length === 0 && <div className="faint pad">{pictures ? t('No pictures yet – add pictures or a folder of them. You can also drop them here.') : t('No files yet – add files or a whole folder. You can also drop PDFs here.')}</div>}
        {files.map((f, i) => (
          <div key={f} className="frow">
            <span className="fi">{i + 1}</span>
            <FileName name={baseName(f)} title={f} path={dirName(f)} />
            {extra?.(f, i)}
            <button className="btn sm icon ghost" title={t('Up')} disabled={locked || i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="btn sm icon ghost" title={t('Down')} disabled={locked || i === files.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="btn sm icon ghost" title={t('Remove')} disabled={locked} onClick={() => setFiles(files.filter((x) => x !== f))}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** files dropped on the window while a dialog with a file list is open go into the list; the
 *  others dropped with them are named (they were dropped without a word) */
function useDropFiles(add: (f: string[]) => void, re: RegExp = /\.pdf$/i, say?: (text: string) => void) {
  useEffect(() => {
    const drop = (e: DragEvent) => {
      if (!document.querySelector('.flist')) return;
      const all = Array.from(e.dataTransfer?.files || []).map((f) => gcc.pathOf(f)).filter(Boolean);
      const paths = all.filter((x) => re.test(x));
      if (!paths.length) return;
      e.preventDefault(); e.stopImmediatePropagation();
      add(paths);
      const left = all.filter((x) => !re.test(x));
      if (left.length && say) {
        const names = left.slice(0, 3).map(baseName).join(', '), more = left.length - 3;
        say(more > 0
          ? (re === PICTURE_RE ? t('Not added: {names} and {more} more – this list takes pictures only.', { names, more }) : t('Not added: {names} and {more} more – this list takes PDF files only.', { names, more }))
          : (re === PICTURE_RE ? t('Not added: {names} – this list takes pictures only.', { names }) : t('Not added: {names} – this list takes PDF files only.', { names })));
      }
    };
    window.addEventListener('drop', drop, true);
    return () => window.removeEventListener('drop', drop, true);
  }, [add, re, say]);
}

function OutputChoice({ mode, setMode, suffix, setSuffix, folder, setFolder, allowReplace, locked, problem }: { mode: OutMode; setMode(m: OutMode): void; suffix: string; setSuffix(s: string): void; folder: string; setFolder(f: string): void; allowReplace?: boolean; locked?: boolean; problem?: string | null }) {
  return (
    <div className="outc">
      <label className="check"><input type="radio" disabled={locked} checked={mode === 'suffix'} onChange={() => setMode('suffix')} /> <T k="Next to each original, adding {suffix} to the name" v={{ suffix: <input className="input xs suf" disabled={locked} value={suffix} onChange={(e) => setSuffix(e.target.value)} /> }} /></label>
      <label className="check"><input type="radio" disabled={locked} checked={mode === 'folder'} onChange={() => setMode('folder')} /> {t('Into a folder:')}
        <button className="btn sm" disabled={locked} onClick={async () => { const d = await gcc.dirDialog({ title: t('Save the new files in…') }); if (d) { setFolder(d); setMode('folder'); } }}>{folder ? baseName(folder) : t('Choose…')}</button>
      </label>
      {allowReplace && <label className="check"><input type="radio" disabled={locked} checked={mode === 'replace'} onChange={() => setMode('replace')} /> {t('Replace the originals (a backup copy is kept)')}</label>}
      {problem && <p className="hint err">{problem}</p>}
    </div>
  );
}
/** where each result goes (planOutputs: never over an original unless "Replace" was chosen, nor
 *  over a file open in this window) */
const planFor = (p: Props, files: string[], mode: OutMode, suffix: string, folder: string): OutPlan =>
  planOutputs(files, mode, suffix, folder, p.docs.map((d) => d.path).filter((x): x is string => !!x));
/** new files that would replace files already there (other than the originals, which "Replace
 *  the originals" backs up): asked once, for all of them, before anything is written */
async function okToReplace(targets: string[]): Promise<boolean> {
  const there: string[] = [];
  // (a place the app may not look at reads as "there": asked, never replaced unasked)
  for (const x of targets) if (await gcc.exists(x).catch(() => true)) there.push(x);
  if (!there.length) return true;
  const r = await gcc.confirm({
    message: there.length === 1 ? t('“{name}” is already there', { name: baseName(there[0]) }) : t('{n} of the new files are already there', { n: there.length }),
    detail: there.slice(0, 8).map((x) => '• ' + baseName(x)).join('\n') + (there.length > 8 ? '\n' + t('…and {n} more', { n: there.length - 8 }) : '') + (there.length === 1 ? '\n\n' + t('Replace it? The file there now is not kept.') : '\n\n' + t('Replace them? The files there now are not kept.')),
    buttons: [t('Replace'), t('Cancel')], type: 'warning',
  });
  return r === 0;
}
/** before a batch job writes anything: where each result goes (rows left out say why), and
 *  "replace them?" asked once - null: nothing starts */
async function startPlan(p: Props, files: string[], mode: OutMode, suffix: string, folder: string, setRes: (r: Record<string, string>) => void): Promise<OutPlan | null> {
  // (and the files open in the app's other windows)
  const elsewhere = await gcc.tabsElsewhere().catch(() => [] as string[]);
  const pl = planOutputs(files, mode, suffix, folder, [...p.docs.map((d) => d.path).filter((x): x is string => !!x), ...elsewhere]);
  if (pl.problem) { p.toast(pl.problem, 'err'); return null; }
  if (mode !== 'replace' && !(await okToReplace([...pl.out.values()]))) return null;
  setRes(Object.fromEntries([...pl.skip].map(([f, why]) => [f, t('left out: {why}', { why })])));
  return pl;
}

// ---------------------------------------------------------------- password

function PasswordDlg({ name, err, onOk, onClose }: { name: string; err?: string; onOk(pw: string): void; onClose(): void }) {
  const [v, setV] = useState('');
  return (
    <Modal title={t('Password needed')} sub={t('“{name}” is protected. Type its open password.', { name })} onClose={onClose}
      actions={<><button className="btn" onClick={onClose}>{t('Cancel')}</button><button className="btn primary" onClick={() => onOk(v)}>{t('Open')}</button></>}>
      {err && <p className="err">{err}</p>}
      <input className="input" type="password" autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onOk(v)} />
    </Modal>
  );
}

// ---------------------------------------------------------------- scale

/** the scale at a point of a page under these settings of the file (as doc.scaleAt) */
function scaleIn(data: PdfDoc['data'], rot: number, page: number, x: number, y: number, pg?: { w: number; h: number; rot: number }): Scale | null {
  for (const v of data.viewports?.[String(page)] || []) if (inViewport(v, x, y, pg)) return orientScale(v.scale, rot);
  return orientScale(data.scales?.[String(page)] ?? data.scales?.['*'] ?? null, rot);
}

/**
 * Change the file's scales or viewports. Measurements already drawn whose number was worked
 * out at the old scale get the new scale's number, in the same undo step (else the sheet, the
 * Excel export and the status bar disagree, and the old number then looks typed by hand); a
 * number someone typed stays. The change is shown at once (picking across, then up-down builds
 * on it) but taken back, and said, if the file can't take it - not left on screen unsaved.
 * Returns how many measurements changed (null: failed).
 */
function setScales(p: Props, patch: Partial<PdfDoc['data']>, name: string): Promise<number | null> {
  const doc = p.doc!;
  const before = doc.data;
  const after = { ...before, ...patch };
  doc.data = after;
  // (one after the other: the up-down (Y) step finds the numbers the across (X) step wrote)
  const run = scaleJob.then(async () => {
    try {
      const items: { page: number; id: number; patch: { contents: string; autoLabel?: boolean } }[] = [];
      for (const a of await doc.allAnnots()) {
        if (!a.kind?.startsWith('measure-') || a.kind === 'measure-count' || a.locked || !a.contents?.trim()) continue;
        const pts = (a.vertices || a.line || []) as [number, number][];
        if (!pts.length) continue;
        const rot = doc.pages[a.page]?.rot ?? 0;
        const fmt = a.fmt ?? LEGACY_FMT;
        const now = measureValue(a.kind, pts, scaleIn(after, rot, a.page, pts[0][0], pts[0][1], doc.pages[a.page]), fmt);
        // the app's own number (marked so, or the number at the old scale - to its last digit: the
        // corners are kept as 32-bit numbers, and a last digit off made it count as typed by hand)
        if (now && now !== a.contents.trim() && isAutoLabel(a, scaleIn(before, rot, a.page, pts[0][0], pts[0][1], doc.pages[a.page]))) items.push({ page: a.page, id: a.id, patch: { contents: now, autoLabel: true } });
      }
      await doc.update(items, name, patch);
      return items.length;
    } catch (e) {
      if (doc.data === after) { doc.data = before; doc.emit(); }
      p.fail(e);
      return null;
    }
  });
  scaleJob = run;
  return run;
}
let scaleJob: Promise<unknown> = Promise.resolve();
/** scale changes still being written (closing or saving waits for them: the dialog closes at once) */
export const scalesWritten = () => scaleJob.then(() => {}, () => {});

/**
 * Set a scale. `make` builds it from a page's current one: across (X) or up-down (Y) only keeps
 * each page's own other direction. Each entry remembers the page's turn (see orientScale).
 */
function applyScale(p: Props, page: number, make: (cur: Scale | null) => Scale, where: 'page' | 'all' | 'pages', both: boolean) {
  const doc = p.doc!;
  const scales = { ...(doc.data.scales || {}) };
  const rotOf = (k: string) => doc.pages[k === '*' ? page : Number(k)]?.rot ?? 0;
  const mk = (k: string, cur: Scale | null): Scale => ({ ...make(cur), rot: rotOf(k) });
  if (where === 'all') {
    if (both) { for (const k of Object.keys(scales)) delete scales[k]; scales['*'] = mk('*', null); }
    else {
      // across / up-down only, all pages: each page gets its own (pages may be turned differently -
      // "across" is across each page as shown); '*' (pages added later) keeps no turn
      const base = scales['*'] ?? null;
      for (let i = 0; i < doc.pages.length; i++) scales[String(i)] = mk(String(i), orientScale(scales[String(i)] ?? base, rotOf(String(i))));
      const star = make(base);
      delete star.rot;
      scales['*'] = star;
    }
  } else {
    for (const i of where === 'pages' && p.pageSel.length ? p.pageSel : [page]) scales[String(i)] = mk(String(i), doc.scaleAt(i));
  }
  const now = orientScale(scales[String(page)] ?? scales['*'] ?? null, rotOf(String(page)));
  const scale = now ? scaleText(now) : '';
  const msg = where === 'all' ? t('Scale {scale} set for all pages', { scale }) : where === 'pages' ? tn(p.pageSel.length, 'Scale {scale} set for {n} page', 'Scale {scale} set for {n} pages', { scale }) : t('Scale {scale} set for page {n}', { scale, n: page + 1 });
  void setScales(p, { scales }, nt('Set scale')).then((n) => { if (n !== null) p.toast(n ? tn(n, '{msg} – {n} measurement updated.', '{msg} – {n} measurements updated.', { msg }) : t('{msg}.', { msg }), 'ok'); });
}
/** Calibrate across (X) done: the next calibration of that file is for up-down (Y), for the same
 *  pages (a calibration much later, or in another file, starts afresh) */
let calibrateNext: { dir: Dir; where: 'page' | 'all' | 'pages'; doc: string; at: number } | null = null;

/** a scale for both directions, or only across (X) / up and down (Y) - drawings stretched one way */
type Dir = 'both' | 'x' | 'y';
function DirChoice({ dir, setDir, hint }: { dir: Dir; setDir(d: Dir): void; hint: string }) {
  return (
    <div className="row"><label>{t('Direction')}</label>
      <div className="seg">
        <button className={dir === 'both' ? 'on' : ''} onClick={() => setDir('both')}>{t('Both ways')}</button>
        <button className={dir === 'x' ? 'on' : ''} title={t('Across the page only')} onClick={() => setDir('x')}>{t('Across (X)')}</button>
        <button className={dir === 'y' ? 'on' : ''} title={t('Up and down the page only')} onClick={() => setDir('y')}>{t('Up-down (Y)')}</button>
      </div>
      {dir !== 'both' && <p className="hint">{hint}</p>}
    </div>
  );
}

function CalibrateDlg(p: Props & { page: number; a: [number, number]; b: [number, number] }) {
  const doc = p.doc!;
  const cur = doc.scaleAt(p.page);
  const [real, setReal] = useState('');
  const [unit, setUnit] = useState('m');
  // the up-down (Y) step after calibrating across (X) in this file: same pages as the X step
  const [next] = useState(() => { const n = calibrateNext; calibrateNext = null; return n && n.doc === doc.id && Date.now() - n.at < 10 * 60e3 ? n : null; });
  const [where, setWhere] = useState<'page' | 'all' | 'pages'>(next && !(next.where === 'pages' && p.pageSel.length < 2) ? next.where : 'page');
  // (a line drawn mostly across suggests X, mostly up-down Y - only when the page already has
  // separate scales; otherwise both ways)
  const dx = Math.abs(p.b[0] - p.a[0]), dy = Math.abs(p.b[1] - p.a[1]);
  const [dir, setDir] = useState<Dir>(() => next?.dir ?? (cur?.ky ? (dx >= dy ? 'x' : 'y') : 'both'));
  const along = dir === 'x' ? dx : dir === 'y' ? dy : dist(p.a, p.b);
  const tooSlanted = dir !== 'both' && along < 0.5 * dist(p.a, p.b);
  const paperMm = (along / 72) * 25.4;
  // ("6,5" is 6.5 - not 6; "Infinity" and the like are refused)
  const len = typedNumber(real, 0, 1e7);
  const ok = () => {
    if (len === null || tooSlanted) return;
    const pick = scaleFromCalibration([0, 0], [along, 0], len, unit);
    applyScale(p, p.page, (c) => scaleFor(c, pick, dir), where, dir === 'both');
    p.setDialog(null);
    p.A.setTool(dir === 'x' ? 'm-calibrate' : 'm-length');
    if (dir === 'x') { calibrateNext = { dir: 'y', where, doc: doc.id, at: Date.now() }; p.toast(t('Across (X) set. Now calibrate up-down (Y): draw a known vertical dimension.'), 'info', undefined, 8000); }
  };
  return (
    <Modal title={t('Calibrate')} see sub={dir === 'x' ? t('The line you drew is {mm} mm on paper across. How long is it really?', { mm: paperMm.toFixed(1) }) : dir === 'y' ? t('The line you drew is {mm} mm on paper up-down. How long is it really?', { mm: paperMm.toFixed(1) }) : t('The line you drew is {mm} mm on paper. How long is it really?', { mm: paperMm.toFixed(1) })} onClose={() => p.setDialog(null)}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" onClick={ok} disabled={len === null || tooSlanted}>{t('Set scale')}</button></>}>
      <div className="row"><label>{t('Real length')}</label>
        <div className="hrow"><input className="input" autoFocus value={real} onChange={(e) => setReal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} placeholder={t('e.g. 6.5')} />
          <select className="input" style={{ width: 90 }} value={unit} onChange={(e) => setUnit(e.target.value)}><option>m</option><option>mm</option><option>cm</option><option>ft</option><option>in</option></select></div>
        {/* (a comma can be a decimal or a thousands one: what was understood is said) */}
        {/,/.test(real) && len !== null && <p className="hint">{t('Read as {len} {unit}.', { len: fmtNum(len, { maximumFractionDigits: 6 }, 'file'), unit })}</p>}
      </div>
      <DirChoice dir={dir} setDir={setDir} hint={tooSlanted ? (dir === 'x' ? t('This line runs mostly up-down - draw a horizontal dimension for this.') : t('This line runs mostly across - draw a vertical dimension for this.')) : dir === 'x' ? t('Only the scale across the page is set; up-down stays as it is.') : cur ? t('Only the scale up and down the page is set; across stays as it is.') : t('No scale yet: this one is used both ways until you set across (X).')} />
      <WhereChoice where={where} setWhere={setWhere} hasSel={p.pageSel.length > 1} />
    </Modal>
  );
}

function WhereChoice({ where, setWhere, hasSel }: { where: 'page' | 'all' | 'pages'; setWhere(w: 'page' | 'all' | 'pages'): void; hasSel: boolean }) {
  return (
    <div className="row"><label>{t('Use it for')}</label>
      <div className="seg">
        <button className={where === 'page' ? 'on' : ''} onClick={() => setWhere('page')}>{t('This page')}</button>
        {hasSel && <button className={where === 'pages' ? 'on' : ''} onClick={() => setWhere('pages')}>{t('Selected pages')}</button>}
        <button className={where === 'all' ? 'on' : ''} onClick={() => setWhere('all')}>{t('All pages')}</button>
      </div>
    </div>
  );
}

function ScaleDlg(p: Props & { page: number }) {
  const doc = p.doc!;
  const cur = doc.scaleAt(p.page);
  const [where, setWhere] = useState<'page' | 'all' | 'pages'>('page');
  const [found, setFound] = useState<string[]>([]);
  const [custom, setCustom] = useState('');
  const [dir, setDir] = useState<Dir>(cur?.ky ? 'x' : 'both');
  useEffect(() => { void doc.chars(p.page).then((c) => setFound(scalesInText(c.text))).catch(() => {}); }, []);
  // X first, then Y: after picking across, the dialog stays for up-down
  const pick = (s: { label: string; k: number; imperial?: boolean }) => {
    applyScale(p, p.page, (c) => scaleFor(c, { k: s.k, label: s.label, imperial: s.imperial }, dir), where, dir === 'both');
    if (dir === 'x') setDir('y'); else p.setDialog(null);
  };
  const isOn = (label: string) => (dir === 'y' ? (cur?.labelY ?? cur?.label) === label : cur?.label === label);
  const vps = doc.data.viewports?.[String(p.page)] || [];
  // 1:N typed: "2,5" is 1:2.5 (not 1:2 under a "1:2,5" label); "Infinity" and the like are refused
  const n = typedNumber(custom, 0, 1e6);
  const useCustom = () => { if (n !== null) pick({ label: '1:' + n, k: PT_M * n }); };
  return (
    <Modal title={t('Drawing scale')} wide sub={<><T k="Page {n}: {scale}." v={{ n: p.page + 1, scale: cur ? <b>{scaleText(cur)}</b> : t('no scale yet') }} /> <T k="Pick the scale printed on the drawing – or use <1>Calibrate</1> on a known dimension (safer when a drawing was printed to fit)." tags={{ 1: (s) => <b>{s}</b> }} /></>} onClose={() => p.setDialog(null)}
      actions={<><button className="btn" onClick={() => { p.setDialog(null); p.A.setTool('m-calibrate'); }}>{t('Calibrate instead…')}</button><button className="btn primary" onClick={() => p.setDialog(null)}>{t('Close')}</button></>}>
      <WhereChoice where={where} setWhere={setWhere} hasSel={p.pageSel.length > 1} />
      <DirChoice dir={dir} setDir={setDir} hint={dir === 'x' ? t('Pick the scale across the page (X); then the one up and down (Y).') : cur ? t('Pick the scale up and down the page (Y) - e.g. the vertical scale of a long section.') : t('No scale yet: this one is used both ways until you set across (X).')} />
      {found.length > 0 && <div className="row"><label>{t('Found on this sheet')}</label><div className="chips">{found.map((f) => { const s = STANDARD_SCALES.find((x) => x.label === f) || { label: f, k: PT_M * parseInt(f.slice(2), 10) }; return <button key={f} className="chip on" onClick={() => pick(s)}>{ltr(f)}</button>; })}</div></div>}
      <div className="row"><label>{t('Metric')}</label><div className="chips">{STANDARD_SCALES.filter((s) => !s.imperial).map((s) => <button key={s.label} className={'chip' + (isOn(s.label) ? ' on' : '')} onClick={() => pick(s)}>{ltr(s.label)}</button>)}</div></div>
      <div className="row"><label>{t('Imperial')}</label><div className="chips">{STANDARD_SCALES.filter((s) => s.imperial).map((s) => <button key={s.label} className={'chip' + (isOn(s.label) ? ' on' : '')} onClick={() => pick(s)}>{ltr(s.label)}</button>)}</div></div>
      <div className="row"><label>{t('Other 1:N')}</label><div className="hrow"><span>1 :</span><input className="input" style={{ width: 120 }} value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') useCustom(); }} /><button className="btn sm" disabled={n === null} onClick={useCustom}>{/,/.test(custom) && n !== null ? t('Use 1:{n}', { n }) : t('Use')}</button></div></div>
      {vps.length > 0 && (
        <div className="row"><label>{t('Viewports on this page')}</label>
          {vps.map((v, i) => <div key={i} className="hrow"><span className="grow">{t('{name} – {scale}', { name: v.name, scale: scaleText(v.scale) })}</span><button className="btn sm ghost" onClick={() => { const all = { ...(doc.data.viewports || {}) }; all[String(p.page)] = vps.filter((_, k) => k !== i); void setScales(p, { viewports: all }, nt('Remove viewport')); p.setDialog(null); }}>{t('Remove')}</button></div>)}
        </div>
      )}
      <p className="hint">{t('The scale is saved inside the PDF, so it\'s there next time you open it.')}</p>
    </Modal>
  );
}

function ViewportDlg(p: Props & { page: number; rect: [number, number, number, number] }) {
  const doc = p.doc!;
  const [name, setName] = useState(t('Detail {n}', { n: (doc.data.viewports?.[String(p.page)]?.length || 0) + 1 }));
  /** a different vertical scale in this box (a section with exaggerated heights): '' = same */
  const [yLabel, setYLabel] = useState('');
  const add = (s: { label: string; k: number; imperial?: boolean }) => {
    const all = { ...(doc.data.viewports || {}) };
    const x: Scale = { k: s.k, label: s.label, imperial: s.imperial };
    const ys = STANDARD_SCALES.find((q) => q.label === yLabel);
    const sc: Scale = { ...(ys ? scaleFor(x, { k: ys.k, label: ys.label }, 'y') : x), rot: doc.pages[p.page]?.rot ?? 0 };
    const v: Viewport = { rect: p.rect, scale: sc, name };
    all[String(p.page)] = [...(all[String(p.page)] || []), v];
    void setScales(p, { viewports: all }, nt('Add viewport')).then((n) => { if (n !== null) p.toast(n ? tn(n, 'Viewport “{name}” at {scale}: measurements inside it use that scale ({n} measurement updated).', 'Viewport “{name}” at {scale}: measurements inside it use that scale ({n} measurements updated).', { name, scale: scaleText(sc) }) : t('Viewport “{name}” at {scale}: measurements inside it use that scale.', { name, scale: scaleText(sc) }), 'ok'); });
    p.setDialog(null);
  };
  return (
    <Modal title={t('Viewport scale')} sub={t('Measurements that start inside this box use its own scale (for details/sections drawn at another scale).')} onClose={() => p.setDialog(null)} wide
      actions={<button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button>}>
      <div className="row"><label>{t('Name')}</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="row"><label>{t('Up-down (Y) scale')}</label>
        <select className="input" style={{ width: 220 }} value={yLabel} onChange={(e) => setYLabel(e.target.value)} title={t('Only for a box drawn with a different vertical scale (e.g. a long section)')}>
          <option value="">{t('Same as across')}</option>
          {STANDARD_SCALES.map((s) => <option key={s.label} value={s.label}>{ltr(s.label)}</option>)}
        </select>
      </div>
      <div className="row"><label>{yLabel ? t('Across (X) scale') : t('Scale')}</label><div className="chips">{STANDARD_SCALES.map((s) => <button key={s.label} className="chip" onClick={() => add(s)}>{ltr(s.label)}</button>)}</div></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- stamps

/** a card that is clicked (a stamp, a signature) can be reached with Tab and used with Enter or
 *  Space too (its own small buttons, such as delete, keep their keys) */
const keyClick = (run: () => void) => ({
  role: 'button', tabIndex: 0,
  onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); run(); } },
});

export function StampPreview({ d, h = 46 }: { d: StampDesign; h?: number }) {
  const [W, H] = designSize(d);
  const c = css(d.color);
  let y = 8;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ height: h, maxWidth: '100%' }}>
      {d.fill && <rect x={1.5} y={1.5} width={W - 3} height={H - 3} fill={css(d.fill, d.fillOpacity ?? 0.12)} />}
      {d.border !== 'none' && <rect x={1} y={1} width={W - 2} height={H - 2} rx={d.border === 'box' ? 0 : 6} fill="none" stroke={c} strokeWidth={2} />}
      {d.border === 'double' && <rect x={4} y={4} width={W - 8} height={H - 8} rx={4} fill="none" stroke={c} strokeWidth={0.8} />}
      {d.lines.map((l, i) => { y += l.size; const el = <text key={i} x={W / 2} y={y + (d.border === 'double' ? 3 : 0) - l.size * 0.12} textAnchor="middle" fontSize={l.size} fontWeight={l.bold ? 700 : 400} fill={c} fontFamily={STAMP_FONT}>{l.text}</text>; y += l.size * 0.18; return el; })}
    </svg>
  );
}

function StampsDlg(p: Props & { scan0?: ScanSource }) {
  const mine = p.settings.stamps || [];
  // (the interface language by its name; a test language has none)
  const words = stampWords(p.settings.stampWords), ownLang = td(LANGS.find((l) => l.code === lang())?.english || nt('Arabic'));
  const [tab, setTab] = useState<'pick' | 'new'>('pick');
  // a picture being made into a stamp (from a file, the clipboard, or a page)
  const [scan, setScan] = useState<ScanSource | null>(p.scan0 ?? null);
  const [lines, setLines] = useState<{ text: string; size: number; bold?: boolean }[]>([{ text: 'CHECKED', size: 18, bold: true }, { text: '{name} – {date}', size: 8 }]);
  const [color, setColor] = useState<RGB>([0.035, 0.19, 0.184]);
  const [border, setBorder] = useState<StampDesign['border']>('double');
  const [name, setName] = useState('');
  const design: StampDesign = { lines, color, border, fill: color, fillOpacity: 0.06 };
  const use = (s: StampDef) => { p.useStamp(s); p.setDialog(null); };
  const saveNew = () => {
    // (a name of only spaces was kept as it was: a blank caption and a blank choice in Stamp on every page)
    const s: StampDef = { id: 'u' + Date.now(), name: name.trim() || lines[0]?.text.trim() || t('Stamp'), design };
    p.saveSettings({ stamps: [...mine, s] });
    setTab('pick');
  };
  const fromFile = async () => {
    const f = await gcc.openDialog({ title: t('A scan or photo of the stamp (or a scanned PDF)'), single: true, filters: [{ name: t('Pictures and scans'), extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp', 'gif', 'pdf'] }] });
    if (!f.length) return;
    try { setScan(await loadScan(f[0])); } catch (e) { const why = String((e as Error)?.message || e); p.toast(/^The source image could not be decoded\.?$/.test(why) ? t('That picture could not be read: it is damaged or not a picture.') : t('That picture could not be read: {why}', { why }), 'err'); }
  };
  const fromClipboard = async () => {
    const s = await pasteScan().catch(() => null);
    if (s) setScan(s); else p.toast(t('There is no picture on the clipboard - copy one first (a screenshot, a picture in an email).'), 'info');
  };
  const fromPage = () => { p.setDialog(null); p.A.setTool('stamp-grab'); };
  const saved = (s: StampDef, place: boolean) => {
    p.saveSettings({ stamps: [...mine, s] });
    setScan(null);
    if (place) use(s);
    else p.toast(t('"{name}" saved - it is in Your stamps.', { name: s.name }), 'ok');
  };
  if (scan) return <StampScanDlg src={scan} onBack={() => (p.scan0 && scan === p.scan0 ? p.setDialog(null) : setScan(null))} onSave={saved} toast={(t, k) => void p.toast(t, k)} />;
  const card = (s: StampDef, own: boolean) => (
    <div key={s.id} className={'scard' + (own ? ' own' : '')} onClick={() => use(s)} title={t('Use {name}', { name: s.name })} {...keyClick(() => use(s))}>
      {s.design ? <StampPreview d={s.design} h={own ? 38 : 46} /> : <img src={s.image} alt="" style={{ height: own ? 40 : 46 }} />}
      {own && <span className="sname">{s.name}</span>}
      {own && <button className="x" title={t('Delete this stamp')} onClick={(e) => { e.stopPropagation(); p.saveSettings({ stamps: mine.filter((x) => x.id !== s.id) }); }}>×</button>}
    </div>
  );
  return (
    <Modal title={t('Stamps')} wide="xl" onClose={() => p.setDialog(null)} actions={<button className="btn" onClick={() => p.setDialog(null)}>{t('Close')}</button>}>
      <div className="seg" style={{ marginBottom: 12 }}><button className={tab === 'pick' ? 'on' : ''} onClick={() => setTab('pick')}>{t('Choose')}</button><button className={tab === 'new' ? 'on' : ''} onClick={() => setTab('new')}>{t('New stamp')}</button></div>
      {tab === 'pick' ? (
        <>
          <div className="row"><label>{t('Ready-made stamps – {name} and {date} are filled in when you place them', { name: '{name}', date: '{date}' })}</label>
            {lang() !== 'en' && <div className="hrow stamp-words"><span className="faint">{t('Words in')}</span><div className="seg sm">
              {(['ui', 'en'] as const).map((w) => <button key={w} className={words === w ? 'on' : ''} onClick={() => p.saveSettings({ stampWords: w })}>{w === 'en' ? t('English') : ownLang}</button>)}</div></div>}
            <div className="sgrid">{builtinStamps(words).map((s) => card(s, false))}</div></div>
          <div className="row"><label>{t('Your stamps')}</label>
            <div className="sgrid">{mine.map((s) => card(s, true))}
              <div className="scard add" onClick={() => setTab('new')} {...keyClick(() => setTab('new'))}><Ico n="plus" /> {t('Design one')}</div>
              <div className="scard add" onClick={() => void fromFile().catch(p.fail)} {...keyClick(() => void fromFile().catch(p.fail))} title={t('A scan or a phone photo of a stamp (picture or scanned PDF): the paper is taken away, the stamp straightened and cropped')}><Ico n="image" /> {t('From a scan or photo')}</div>
              <div className="scard add" onClick={() => void fromClipboard()} {...keyClick(() => void fromClipboard())} title={t('A picture you copied (a screenshot, a picture in an email)')}><Ico n="copy" /> {t('Paste a picture')}</div>
              {p.doc && <div className="scard add" onClick={fromPage} {...keyClick(fromPage)} title={t('Drag a box round a stamp on the open page (a scanned letter, a drawing)')}><Ico n="stamp" /> {t('From a page')}</div>}
            </div>
          </div>
        </>
      ) : (
        <div className="sdesign">
          <div className="sprev"><StampPreview d={design} h={90} /></div>
          {lines.map((l, i) => (
            <div key={i} className="hrow">
              <input className="input" value={l.text} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))} />
              <select className="input" style={{ width: 80 }} value={l.size} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, size: Number(e.target.value) } : x)))}>{[6, 7, 8, 9, 10, 12, 14, 16, 18, 22, 26, 32].map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <label className="check sm"><input type="checkbox" checked={!!l.bold} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, bold: e.target.checked } : x)))} /> {t('Bold')}</label>
              <button className="btn sm ghost" onClick={() => setLines(lines.filter((_, k) => k !== i))} disabled={lines.length < 2}>×</button>
            </div>
          ))}
          <button className="btn sm" onClick={() => setLines([...lines, { text: '', size: 9 }])}>{t('+ Line')}</button>
          <div className="hrow" style={{ marginTop: 10 }}>
            <span className="plab">{t('Colour')}</span>
            {PALETTE.slice(0, 9).map((c, i) => <button key={i} className={'sw' + (hex(c) === hex(color) ? ' on' : '')} style={{ background: css(c) }} onClick={() => setColor(c)} />)}
            <input type="color" value={hex(color)} onChange={(e) => setColor(fromHex(e.target.value))} />
          </div>
          <div className="hrow"><span className="plab">{t('Border')}</span>
            <div className="seg">{(['double', 'rounded', 'box', 'none'] as const).map((b) => <button key={b} className={border === b ? 'on' : ''} onClick={() => setBorder(b)}>{b === 'double' ? t('double') : b === 'rounded' ? t('rounded') : b === 'box' ? t('box') : t('none')}</button>)}</div>
          </div>
          <div className="hrow"><span className="plab">{t('Name')}</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={lines[0]?.text} /></div>
          <p className="hint">{t('Fields: {name} = your name (Settings), {date}, {time}.', { name: '{name}', date: '{date}', time: '{time}' })}</p>
          <div className="actions"><button className="btn" onClick={() => setTab('pick')}>{t('Back')}</button><button className="btn primary" onClick={saveNew}>{t('Save stamp')}</button></div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- copy to pages

/**
 * Where a copy goes on another page: the same distance from the nearest corner of the sheet (a
 * stamp in the bottom-right title block lands in the title block of an A1 and an A3 alike), or
 * the very same place.
 */
export function cornerShift(box: Rect, from: { w: number; h: number }, to: { w: number; h: number }, corner: boolean): [number, number] {
  const right = (box[0] + box[2]) / 2 > from.w / 2, bottom = (box[1] + box[3]) / 2 > from.h / 2;
  let dx = corner && right ? to.w - from.w : 0, dy = corner && bottom ? to.h - from.h : 0;
  // kept on the page (a smaller one: pushed in from the far edge; bigger than the page: from
  // the near one)
  if (box[2] + dx > to.w) dx = to.w - box[2];
  if (box[0] + dx < 0) dx = -box[0];
  if (box[3] + dy > to.h) dy = to.h - box[3];
  if (box[1] + dy < 0) dy = -box[1];
  return [dx, dy];
}

function CopyPagesDlg(p: Props & { items: { page: number; id: number }[] }) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const from = [...new Set(p.items.map((x) => x.page))];
  const [which, setWhich] = useState<'all' | 'list'>('all');
  const [list, setList] = useState('');
  const [corner, setCorner] = useState(true);
  const [running, setRunning] = useState(false);
  const targets = which === 'all' ? [...Array(n).keys()] : parseRanges(list, n);
  // pages that get a copy (with markups on several pages: each of those gets the others' too)
  const count = [...new Set(targets)].filter((t) => !(from.length === 1 && t === from[0])).length;
  // (a part of the list that can't be used: named under the box, the button waits - D6)
  const listBad = which === 'list' && !!rangeNote(list, n);
  const listOnly = which === 'list' && list.trim() && from.length === 1 && targets.length > 0 && targets.every((t) => t === from[0]);
  const go = async () => {
    const pick = [...new Set(targets)];
    // the markups' box on each page they are on (page space as shown)
    const boxes = new Map<number, Rect>();
    /** whose labels are their numbers (measurements: worked out again on each page they land on) */
    const auto = new Map<string, boolean>();
    for (const pg of from) {
      const mine = (await doc.annots(pg)).filter((a) => p.items.some((x) => x.page === pg && x.id === a.id));
      for (const a of mine) { const q = ptsOf(a); auto.set(pg + ':' + a.id, isAutoLabel(a, q.length ? doc.scaleAt(pg, q[0][0], q[0][1]) : null)); }
      const bs = mine.map((a) => (a.box || a.rect) as Rect);
      if (bs.length) boxes.set(pg, [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))]);
    }
    // (one call: all of it is one undo step, also from several pages)
    const groups = from.filter((pg) => boxes.has(pg)).map((pg) => ({
      items: p.items.filter((x) => x.page === pg),
      targets: pick.filter((t) => t !== pg).map((t) => { const [dx, dy] = cornerShift(boxes.get(pg)!, doc.pages[pg], doc.pages[t], corner); return { page: t, dx, dy }; }),
    })).filter((g) => g.targets.length);
    let made = 0;
    setRunning(true);
    try {
      await p.busy(t('Copying…'), async () => {
        if (!groups.length) return;
        const out = await doc.copyToPages(groups);
        made = out.length;
        // (each page's own scale: the copies kept the number of the page they came from)
        const was = groups.flatMap((g) => g.targets.flatMap(() => g.items.map((x) => !!auto.get(x.page + ':' + x.id))));
        await relabel(doc, out, out.length === was.length ? was : undefined, true).catch(() => {});
      });
    } finally { setRunning(false); }
    p.setDialog(null);
    if (made) p.toast(tn(count, 'Copied to {n} page – Ctrl+Z takes them all back.', 'Copied to {n} pages – Ctrl+Z takes them all back.'), 'ok');
  };
  return (
    <Modal title={t('Copy to pages')} onClose={() => p.setDialog(null)} sub={p.items.length === 1 ? t('Puts a copy of it on other pages of this file.') : t('Puts a copy of the {n} markups on other pages of this file.', { n: p.items.length })}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!count || listBad || running} onClick={() => void go().catch(p.fail)}>{tn(count, 'Copy to {n} page', 'Copy to {n} pages')}</button></>}>
      <div className="row"><label>{t('Pages')}</label>
        <label className="check"><input type="radio" checked={which === 'all'} onChange={() => setWhich('all')} /> {from.length === 1 ? t('All other pages ({n})', { n: n - 1 }) : t('All pages ({n})', { n })}</label>
        <label className="check"><input type="radio" checked={which === 'list'} onChange={() => setWhich('list')} /> {t('These pages:')} <input className="input sm pgrange" style={{ width: 160 }} value={list} placeholder={t('e.g. 2-5, 9')} onFocus={() => setWhich('list')} onChange={(e) => { setList(e.target.value); setWhich('list'); }} onKeyDown={(e) => { if (e.key === 'Enter' && count && !listBad && !running) void go().catch(p.fail); }} /></label>
        {which === 'list' && <RangeNote range={list} n={n} />}
        {which === 'list' && list.trim() && !count && <div className="hint err">{listOnly ? t('That is the page it is on - list other pages.') : t('No pages of this file in that list (it has {n}) - e.g. 2-5, 9.', { n })}</div>}
      </div>
      <div className="row"><label>{t('Where on the page')}</label>
        <label className="check"><input type="radio" checked={corner} onChange={() => setCorner(true)} /> {t('Same distance from the nearest corner – right for sheets of other sizes (title blocks)')}</label>
        <label className="check"><input type="radio" checked={!corner} onChange={() => setCorner(false)} /> {t('The very same place')}</label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- signature

function SignatureDlg(p: Props) {
  const sigs = p.settings.signatures || [];
  const [mode, setMode] = useState<'draw' | 'type'>(sigs.length ? 'draw' : 'draw');
  const [typed, setTyped] = useState(p.author);
  const cv = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  // the drawn strokes, kept: a click on another ink colour draws them again in it (the pad used
  // to be wiped, while "Save & place" stayed on and then did nothing)
  const strokes = useRef<[number, number][][]>([]);
  const [has, setHas] = useState(false);
  const [color, setColor] = useState('#0b2a7a');
  const pen = (g: CanvasRenderingContext2D) => { g.strokeStyle = color; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round'; };
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (mode === 'type') {
      if (typed) {
        g.fillStyle = color;
        g.font = '64px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive';
        g.textBaseline = 'middle';
        g.fillText(typed, 20, c.height / 2);
      }
      setHas(!!typed);
      return;
    }
    pen(g);
    for (const s of strokes.current) { g.beginPath(); s.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
    setHas(strokes.current.some((s) => s.length > 1));
  }, [mode, typed, color]);
  const pos = (e: React.PointerEvent): [number, number] => { const r = cv.current!.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]; };
  // (the main button or a pen / finger only; a stroke whose release was lost - pointer cancelled,
  // button let go outside the window - ends instead of drawing on hover)
  const down = (e: React.PointerEvent) => { if (mode !== 'draw' || e.button !== 0) return; drawing.current = true; const g = cv.current!.getContext('2d')!; const p0 = pos(e); strokes.current.push([p0]); pen(g); g.beginPath(); g.moveTo(...p0); (e.target as HTMLElement).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    if (!(e.buttons & 1)) { drawing.current = false; return; }
    const g = cv.current!.getContext('2d')!; const p1 = pos(e); strokes.current[strokes.current.length - 1]?.push(p1); g.lineTo(...p1); g.stroke(); setHas(true);
  };
  const up = () => { drawing.current = false; };
  const clear = () => { strokes.current = []; cv.current!.getContext('2d')!.clearRect(0, 0, 900, 260); setHas(false); };
  /** crop to the ink and save as PNG */
  const save = () => {
    const c = cv.current!;
    const g = c.getContext('2d')!;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0) { p.toast(mode === 'type' ? t('Type your name first.') : t('Draw your signature in the box first.'), 'info'); return; }
    const pad = 6;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
    const o = document.createElement('canvas');
    o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    o.getContext('2d')!.drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    const k = 150 / o.width;
    const sig = { id: 's' + Date.now(), image: o.toDataURL('image/png'), w: o.width * k * 0.75, h: o.height * k * 0.75 };
    p.saveSettings({ signatures: [...sigs, sig] });
    p.useSignature(sig);
    p.setDialog(null);
  };
  const importImg = async () => {
    const f = await gcc.openDialog({ title: t('Signature picture or scan'), single: true, filters: [{ name: t('Pictures and scans'), extensions: ['png', 'jpg', 'jpeg', 'bmp', 'webp', 'pdf'] }] });
    if (!f.length) return;
    // the same clean-up as stamps: paper taken away (also under uneven light), the ink's own
    // colour, cropped to the signature
    // (an unreadable file: said in plain words, not the picture decoder's own message)
    const r = await p.busy(t('Cleaning the signature…'), async () => {
      try { return await cleanQuick(await loadScan(f[0]), 900); } catch (e) { const why = String((e as Error)?.message || e); p.toast(/^The source image could not be decoded\.?$/.test(why) ? t('That picture could not be read: it is damaged or not a picture.') : t('That picture could not be read: {why}', { why }), 'err'); return undefined; }
    });
    if (r === null) p.toast(t('No signature found in that picture (it looks blank).'), 'info');
    if (!r) return;
    const k = 150 / r.w;
    const sig = { id: 's' + Date.now(), image: r.url, w: r.w * k * 0.75, h: r.h * k * 0.75 };
    p.saveSettings({ signatures: [...sigs, sig] });
    p.useSignature(sig);
    p.setDialog(null);
  };
  return (
    <Modal title={t('Signature')} wide onClose={() => p.setDialog(null)} sub={t('Kept on this PC only. Placed as a picture you can move until you flatten it.')}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!has} onClick={save}>{t('Save & place')}</button></>}>
      {sigs.length > 0 && (
        <div className="row"><label>{t('Your signatures – click one to place it')}</label>
          <div className="sgrid">{sigs.map((s) => (
            <div key={s.id} className="scard sig" onClick={() => { p.useSignature(s); p.setDialog(null); }} {...keyClick(() => { p.useSignature(s); p.setDialog(null); })} title={t('Place this signature')}>
              <img src={s.image} alt="" />
              <button className="x" title={t('Delete this signature')} onClick={(e) => { e.stopPropagation(); p.saveSettings({ signatures: sigs.filter((x) => x.id !== s.id) }); }}>×</button>
            </div>
          ))}</div>
        </div>
      )}
      <div className="hrow">
        <div className="seg"><button className={mode === 'draw' ? 'on' : ''} onClick={() => setMode('draw')}>{t('Draw')}</button><button className={mode === 'type' ? 'on' : ''} onClick={() => setMode('type')}>{tc('signature', 'Type')}</button></div>
        <button className="btn sm" onClick={() => void importImg().catch(p.fail)}><Ico n="image" size={14} /> {t('From a picture / scan')}</button>
        <span className="grow" />
        {['#0b2a7a', '#000000', '#09302f'].map((c) => <button key={c} className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} onClick={() => setColor(c)} />)}
        <button className="btn sm ghost" onClick={clear}>{t('Clear')}</button>
      </div>
      {mode === 'type' && <input className="input" style={{ marginTop: 8 }} value={typed} onChange={(e) => setTyped(e.target.value)} />}
      <canvas ref={cv} width={900} height={260} className="sigpad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} />
    </Modal>
  );
}

// ---------------------------------------------------------------- merge

function MergeDlg(p: Props & { files?: string[]; trees?: GatherResult[] }) {
  // (from Explorer's Combine: those files and folders; otherwise the files open now)
  const [tree, setTree] = useState<MFolder>(() => {
    const given = !!(p.files?.length || p.trees?.length);
    // (one folder alone: its contents at the top - the folder itself is the whole job)
    if (!p.files?.length && p.trees?.length === 1) return fromGather(p.trees[0].tree);
    let t = fromFiles(given ? p.files || [] : p.docs.filter((d) => d.path).map((d) => d.path!));
    for (const g of p.trees || []) t = addFolder(t, g.tree);
    return t;
  });
  const files = useMemo(() => filePaths(tree), [tree]);
  const folders = hasFolders(tree);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [sortBy, setSortBy] = useState<SortBy | ''>('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [marks, setMarks] = useState(true);
  /** a merge under way: the list can't change under it (files added then were left out, silently) */
  const busyRef = useRef(false);
  const later = (n: number) => p.toast(tn(n, '{n} file not added – a merge is running. Add it when it has finished.', '{n} files not added – a merge is running. Add them when it has finished.'), 'info', undefined, 7000);
  const sayCapped = (gs: GatherResult[]) => {
    const capped = gs.filter((g) => g.capped), unread = gs.reduce((n, g) => n + g.unreadable.length, 0);
    if (capped.length) p.toast(t('Only the first {n} PDFs of a folder were taken (or it went more than 32 folders deep) – combine its sub-folders one at a time for the rest.', { n: fmtNum(MAX_GATHER) }), 'info', undefined, 12000);
    if (unread) p.toast(tn(unread, '{n} folder could not be read and was left out.', '{n} folders could not be read and were left out.'), 'info', undefined, 9000);
  };
  useEffect(() => { if (p.trees?.length) sayCapped(p.trees); }, []);
  useDropFiles((f) => { if (busyRef.current) { later(f.length); return; } setTree((t) => addFiles(t, f)); setSortBy(''); }, undefined, (t) => p.toast(t, 'info', undefined, 7000));
  // more files (and folders) from Explorer's Combine while this is open: at the end of the list
  useEffect(() => {
    const add = (e: Event) => {
      e.preventDefault(); // (heard: App doesn't send them again)
      const d = (e as CustomEvent<string[] | { files: string[]; trees: GatherResult[] }>).detail;
      const f = Array.isArray(d) ? d : d?.files || [];
      const ts = Array.isArray(d) ? [] : d?.trees || [];
      if (busyRef.current) { later(f.length + ts.reduce((n, g) => n + g.count, 0)); return; }
      setTree((t) => {
        // (a flat list still in name order stays in name order; anything else gets them at the end)
        const inOrder = !hasFolders(t) && files.every((x, i, a) => i === 0 || nameCompare(baseName(a[i - 1]), baseName(x)) <= 0);
        let n = addFiles(t, f);
        if (inOrder && !ts.length) n = sortTree(n, 'name');
        for (const g of ts) n = addFolder(n, g.tree);
        return n;
      });
      if (ts.length) sayCapped(ts);
    };
    window.addEventListener('gcc-merge-add', add);
    return () => window.removeEventListener('gcc-merge-add', add);
  }, [files]);
  useEffect(() => {
    for (const f of files) if (counts[f] == null) void muBatch<number>('pageCountOf', fileArg(f)).then((n) => setCounts((c) => ({ ...c, [f]: n }))).catch((e) => setCounts((c) => ({ ...c, [f]: /\d GB or more/.test(String((e as Error)?.message)) ? -3 : -2 })));
  }, [files]);
  const addFolderPicked = async () => {
    const d = await gcc.dirDialog({ title: t('Choose a folder – its PDFs and those in its sub-folders') });
    if (!d) return;
    const g = await gcc.gatherFolder(d);
    if (!g) { p.toast(t('That folder could not be read.'), 'err'); return; }
    if (!g.count) { p.toast(t('No PDFs in that folder (or in its sub-folders).'), 'info'); return; }
    if (busyRef.current) { later(g.count); return; }
    setTree((t) => addFolder(t, g.tree));
    sayCapped([g]);
  };
  const sortNow = async (by: SortBy | '') => {
    setSortBy(by);
    if (!by) return;
    const dates = by === 'date' ? new Map(Object.entries(await gcc.fileTimes(files))) : undefined;
    setTree((t) => sortTree(t, by, dates));
  };
  // the merge runs a file at a time (the engine writes the result to disk as it goes - a big set
  // of volumes no longer runs it out of memory), with its progress here and a Stop
  const [run, setRun] = useState<{ k: number; name: string; pages: number; phase: 'file' | 'write' | 'open' } | null>(null);
  const stop = useRef(false);
  const going = useRef(false);
  /** the merge under way (Stop tells the engine at once - it is inside a file's call) */
  const jobRef = useRef('');
  const go = async () => {
    if (going.current) return;
    going.current = true;
    stop.current = false;
    const job = 'merge-' + Date.now().toString(36);
    jobRef.current = job;
    const temps: string[] = [];
    // (each file with the folders above it: its bookmark goes under theirs - 14.11)
    const list = flatten(tree);
    let done = 0;
    setRun({ k: 0, name: baseName(list[0].path), pages: 0, phase: 'file' });
    try {
      await muBatch('mergeBegin', job);
      for (let k = 0; k < list.length; k++) {
        if (stop.current) break;
        const f = list[k].path;
        setRun({ k, name: baseName(f), pages: done, phase: 'file' });
        // a file open here with unsaved changes goes in as it is now (its markups and marks), not
        // as on disk; a protected one as an unprotected copy (from disk, or still locked, the
        // merge can't read it)
        const open = p.docs.find((x) => x.path === f && (x.dirty || !!x.password));
        const src = open ? await open.fileForSave(open.password ? { decrypt: true } : {}) : f;
        if (open) temps.push(src);
        let r: { pages: number; total: number };
        // (Stop made the engine give up inside this file: "The merge was stopped." - not an error)
        try { r = await muBatch<{ pages: number; total: number }>('mergeAdd', job, baseName(f), fileArg(src), undefined, list[k].group.length ? list[k].group : undefined); } catch (e) { if (stop.current) break; throw e; }
        done = r.total;
      }
      if (stop.current) { void muBatch('mergeEnd', job).catch(() => {}); p.toast(t('Merge stopped – no file was made.'), 'info'); return; }
      setRun({ k: list.length, name: '', pages: done, phase: 'write' });
      const b = await muBatch<FileRef>('mergeFinish', job, marks);
      setRun({ k: list.length, name: '', pages: done, phase: 'open' });
      // opened here too: a result that can't be opened is said, with the dialog (and its list)
      // still there - not dropped after the dialog closed
      // past what the editing engine opens (4 GB; 2 GB on a MuPDF it could not patch - mu.openLimit):
      // kept where the person chooses - it used to be opened, fail ("TRYLATER") and be deleted
      const limit = await mu<number>('openLimit').catch(() => 2 ** 31);
      const limitGb = Math.round(limit / 2 ** 30);
      if ((b.$file.size ?? 0) >= limit) {
        const gb = ((b.$file.size ?? 0) / 2 ** 30).toFixed(1);
        const to = await gcc.saveDialog({ title: t('The merged file is {gb} GB – too big to open here. Save it as…', { gb }), name: 'Merged.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
        if (!to) { void gcc.dropTemp([b.$file.path]); p.toast(t('The merged file ({gb} GB) was not kept. {app} can\'t open files of {limit} GB or more – merge fewer files at a time.', { gb, app: APP_NAME, limit: limitGb }), 'info', undefined, 12000); return; }
        try { await gcc.commit(b.$file.path, to); } catch (e) { void gcc.dropTemp([b.$file.path]); throw e; }
        p.setDialog(null);
        p.toast(t('Merged {files} files – {pages} pages, {gb} GB, saved as {name}. It is too big to open in {app} ({limit} GB or more); other PDF programs can open it.', { files: list.length, pages: done, gb, name: baseName(to), app: APP_NAME, limit: limitGb }), 'ok', undefined, 15000);
        return;
      }
      let d: PdfDoc;
      try { d = await p.newFromFile(b.$file.path, 'Merged.pdf'); } catch (e) { void gcc.dropTemp([b.$file.path]); throw e; }
      p.setDialog(null);
      p.toast(t('Merged {files} files – {pages} pages. Save it with Ctrl+S.', { files: list.length, pages: d.pages.length }), 'ok');
    } catch (e) {
      void muBatch('mergeEnd', job).catch(() => {});
      p.fail(e);
    } finally {
      if (temps.length) void gcc.dropTemp(temps);
      going.current = false;
      jobRef.current = '';
      setRun(null);
    }
  };
  const total = files.reduce((s, f) => s + Math.max(0, counts[f] ?? 0), 0);
  // a file that can't be read, or needs a password to open: said which, before merging fails
  const bad = files.filter((f) => (counts[f] ?? 0) < 0);
  busyRef.current = !!run;
  // (a click beside the dialog or Escape never stops a merge under way - Stop does)
  const close = () => { if (run) return; stop.current = true; p.setDialog(null); };
  const extra = (f: string) => <span className={(counts[f] ?? 0) < 0 ? 'err' : 'faint'}>{counts[f] == null ? '…' : counts[f] === -1 ? t('password') : counts[f] < 0 ? t('unreadable') : t('{n} p', { n: counts[f] })}</span>;
  const badList = bad.slice(0, 8).map((f) => counts[f] === -1 ? t('“{name}” needs a password to open (open it, Protect > Remove password, save, then merge)', { name: baseName(f) }) : counts[f] === -3 ? t('“{name}” is too big for {app} (4 GB or more)', { name: baseName(f), app: APP_NAME }) : t('“{name}” can\'t be read as a PDF', { name: baseName(f) })).join('; ');
  const badMsg = bad.length > 8 ? t('{list} and {more} more. Remove them (×) to merge the rest.', { list: badList, more: bad.length - 8 }) : bad.length === 1 ? t('{list}. Remove it (×) to merge the rest.', { list: badList }) : t('{list}. Remove them (×) to merge the rest.', { list: badList });
  return (
    <Modal title={t('Merge files')} wide onClose={close} sub={folders ? t('In this order, into one new PDF (opens in a new tab). Drag a folder to move it with everything in it. Markups come along.') : t('In this order, into one new PDF (opens in a new tab). Markups come along.')}
      actions={<><label className="check" style={{ marginInlineEnd: 'auto' }}><input type="checkbox" checked={marks} disabled={!!run} onChange={(e) => setMarks(e.target.checked)} /> {folders ? t('Bookmarks for each folder and file') : t('A bookmark for each file')}</label>
        {run
          ? <button className="btn" onClick={() => { stop.current = true; if (jobRef.current) muBatchCancel(jobRef.current); }} disabled={run.phase !== 'file'}>{t('Stop')}</button>
          : <button className="btn" onClick={close}>{t('Cancel')}</button>}
        <button className="btn primary" disabled={!!run || files.length < 2 || bad.length > 0} onClick={() => void go()}>{run ? t('Merging…') : tn(files.length, 'Merge {n} file ({pages} pages)', 'Merge {n} files ({pages} pages)', { pages: total })}</button></>}>
      {bad.length > 0 && <p className="err">{badMsg}</p>}
      {run && (
        <div className="mprog">
          <div className="bar"><i style={{ width: `${Math.round(((run.phase === 'file' ? run.k : files.length) + (run.phase === 'open' ? 1 : run.phase === 'write' ? 0.5 : 0)) / (files.length + 1) * 100)}%` }} /></div>
          <div className="faint">{run.phase === 'file' ? (run.pages ? tn(run.pages, 'File {k} of {total}: {name} – {pages} page so far…', 'File {k} of {total}: {name} – {pages} pages so far…', { k: run.k + 1, total: files.length, name: run.name, pages: fmtNum(run.pages) }) : t('File {k} of {total}: {name}…', { k: run.k + 1, total: files.length, name: run.name })) : run.phase === 'write' ? tn(run.pages, 'Writing the merged file ({pages} page)…', 'Writing the merged file ({pages} pages)…', { pages: fmtNum(run.pages) }) : t('Opening it…')}</div>
        </div>
      )}
      <div className="flist">
        <div className="flist-tools">
          <button className="btn sm" disabled={!!run} onClick={async () => { const f = await pickPdfs(); if (f.length) { setTree((t) => addFiles(t, f)); setSortBy(''); } }}><Ico n="plus" size={14} /> {t('Add files')}</button>
          <button className="btn sm" disabled={!!run} onClick={() => void addFolderPicked().catch(p.fail)} title={t('A folder and its sub-folders: kept as folders here, and as bookmarks in the merged file')}><Ico n="folder" size={14} /> {t('Add folder')}</button>
          <label className="faint sm">{t('Sort by')} <select className="input sm" disabled={!!run || files.length < 2} value={sortBy} onChange={(e) => void sortNow(e.target.value as SortBy | '').catch(p.fail)}>
            <option value="">{t('(your order)')}</option><option value="name">{t('Name')}</option><option value="date">{t('Date modified')}</option>{folders && <option value="found">{t('As in the folders')}</option>}
          </select></label>
          <span className="grow" />
          <span className="faint">{tn(files.length, '{n} file', '{n} files')}</span>
          {files.length > 0 && <button className="btn sm ghost" disabled={!!run} onClick={() => { setTree(fromFiles([])); setSortBy(''); }}>{t('Clear')}</button>}
        </div>
        <MergeRows tree={tree} setTree={(t) => { setTree(t); setSortBy(''); }} folded={folded} setFolded={setFolded} locked={!!run} extra={extra} />
      </div>
    </Modal>
  );
}

/** most PDFs one folder gives (electron/gather.cjs) */
const MAX_GATHER = 5000;
/** the Combine list as rows: folders fold and move whole (drag, or ↑ ↓), files move within and
 *  between folders; past 300 rows only the rows in view are made (a folder of thousands) */
function MergeRows({ tree, setTree, folded, setFolded, locked, extra }: { tree: MFolder; setTree(t: MFolder): void; folded: Set<string>; setFolded(f: Set<string>): void; locked: boolean; extra(f: string): React.ReactNode }) {
  const rows = useMemo(() => visibleRows(tree, folded), [tree, folded]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; into: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const ROW = 30, many = rows.length > 300;
  const viewH = box.current?.clientHeight || 420;
  const first = many ? Math.max(0, Math.floor(top / ROW) - 10) : 0;
  const last = many ? Math.min(rows.length, Math.ceil((top + viewH) / ROW) + 10) : rows.length;
  const move = (r: MRow, d: number) => setTree(moveNode(tree, r.node.id, r.parentId, r.index + d));
  const drop = (target: MRow | null, into: boolean) => {
    if (!dragId || locked) return;
    if (!target) setTree(moveNode(tree, dragId, tree.id, 1e9));
    else if (into && target.node.kind === 'folder') setTree(moveNode(tree, dragId, target.node.id, 1e9));
    else {
      // before the target, in its folder (the index counted without the moved row)
      const parent = findNode(tree, target.parentId);
      const without = parent && parent.kind === 'folder' ? parent.children.filter((c) => c.id !== dragId) : [];
      const at = without.findIndex((c) => c.id === target.node.id);
      setTree(moveNode(tree, dragId, target.parentId, at < 0 ? target.index : at));
    }
    setDragId(null);
    setOver(null);
  };
  return (
    <div className="flist-rows mrows" ref={box} onScroll={(e) => many && setTop((e.target as HTMLDivElement).scrollTop)}
      onDragOver={(e) => { if (dragId) e.preventDefault(); }} onDrop={(e) => { if ((e.target as HTMLElement) === box.current) { e.preventDefault(); drop(null, false); } }}>
      {rows.length === 0 && <div className="faint pad">{t('No files yet – add files or a whole folder. You can also drop PDFs here.')}</div>}
      {many && <div style={{ height: first * ROW }} />}
      {rows.slice(first, last).map((r) => {
        const n = r.node;
        const siblings = (findNode(tree, r.parentId) as MFolder | null)?.children.length ?? 0;
        const cls = 'frow' + (n.kind === 'folder' ? ' mfolder' : '') + (dragId === n.id ? ' dragging' : '') + (over?.id === n.id ? (over.into ? ' drop-into' : ' drop-before') : '');
        return (
          <div key={n.id} className={cls} style={{ paddingInlineStart: 6 + r.depth * 18, height: many ? ROW : undefined }} draggable={!locked}
            onDragStart={(e) => { setDragId(n.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.name); }}
            onDragEnd={() => { setDragId(null); setOver(null); }}
            onDragOver={(e) => { if (!dragId || dragId === n.id) return; e.preventDefault(); const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); const into = n.kind === 'folder' && e.clientY > b.top + b.height * 0.3; if (over?.id !== n.id || over.into !== into) setOver({ id: n.id, into }); }}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(r, !!over?.into); }}>
            {n.kind === 'folder'
              ? <>
                  <button className="btn sm icon ghost mfold" title={folded.has(n.id) ? t('Show what is in it') : t('Fold')} onClick={() => { const s = new Set(folded); if (s.has(n.id)) s.delete(n.id); else s.add(n.id); setFolded(s); }}><Ico n={folded.has(n.id) ? 'chevr' : 'chev'} size={12} /></button>
                  <Ico n="folder" size={14} />
                  <FileName name={n.name} title={n.path} note={tn(r.files ?? 0, '{n} file', '{n} files')} />
                </>
              : <>
                  <span className="fi">{r.num}</span>
                  <FileName name={n.name} title={n.path} path={r.depth === 0 ? dirName(n.path) : undefined} />
                  {extra(n.path)}
                </>}
            <button className="btn sm icon ghost" title={t('Up')} disabled={locked || r.index === 0} onClick={() => move(r, -1)}>↑</button>
            <button className="btn sm icon ghost" title={t('Down')} disabled={locked || r.index >= siblings - 1} onClick={() => move(r, 1)}>↓</button>
            <button className="btn sm icon ghost" title={n.kind === 'folder' ? t('Remove the folder and everything in it') : t('Remove')} disabled={locked} onClick={() => setTree(removeNode(tree, n.id))}>×</button>
          </div>
        );
      })}
      {many && <div style={{ height: (rows.length - last) * ROW }} />}
    </div>
  );
}

// ---------------------------------------------------------------- split

/** Extract pages: the pages typed like in Print ("1-3, 5, 8-10"), into a new PDF saved now or
 *  opened as a tab; and, if wanted, taken out of this file (one Ctrl+Z puts them back) */
function ExtractDlg(p: Props) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const remembered = (() => { try { return JSON.parse(localStorage.getItem('extract') || '{}') as { then?: 'save' | 'tab'; remove?: boolean }; } catch { return {}; } })();
  const [range, setRange] = useState(() => toRanges(p.pageSel.length ? p.pageSel : [p.A.currentPage?.() ?? 0]));
  const [then, setThen] = useState<'save' | 'tab'>(remembered.then || 'save');
  const [remove, setRemove] = useState(!!remembered.remove);
  const [running, setRunning] = useState(false);
  const ps = parseRanges(range, n);
  const all = ps.length >= n;
  const problem = !range.trim() ? t('Type the pages, e.g. 1-3, 5, 8-10.') : !ps.length ? t('None of those pages are in this file (it has {n}).', { n }) : remove && all ? t('Every page would be taken out of this file – untick "Remove", or leave a page.') : '';
  const listBad = !!rangeNote(range, n); // (named under the box, the button waits - D6)
  const go = async () => {
    if (problem || listBad || running) return;
    try { localStorage.setItem('extract', JSON.stringify({ then, remove })); } catch { /* fine */ }
    setRunning(true);
    try {
      const f = await p.busy(t('Extracting…'), () => doc.extract(ps));
      if (!f) return;
      const label = toRanges(ps).replace(/\s+/g, '');
      const name = `${doc.name.replace(/\.pdf$/i, '')} (pages ${label.length > 40 ? label.slice(0, 40) + '…' : label}).pdf`.replace(/[\\/:*?"<>|]/g, '_');
      let made = false;
      let tab: PdfDoc | null = null;
      const before = doc.changeCount;
      if (then === 'save') {
        const target = await gcc.saveDialog({ title: t('Save extracted pages'), name });
        if (!target) { void gcc.dropTemp([f]); return; }
        // (never over a file open here - this one or another tab: the tab would still show the old
        // file while its original was swapped away)
        if (p.docs.some((d) => d.path && d.path.toLowerCase() === target.toLowerCase())) { void gcc.dropTemp([f]); p.toast(t('{name} is open here – choose another name.', { name: baseName(target) }), 'err', undefined, 7000); return; }
        // (a place that refuses the file - open in another program, read-only - is said)
        try { await gcc.commit(f, target, { noBackup: true }); } catch (e) { void gcc.dropTemp([f]); p.fail(e); return; }
        made = true;
        p.toast(t('Saved {name}', { name: baseName(target) }), 'ok', { label: t('Open'), run: () => void p.A.openPaths([target]) });
      } else {
        try { tab = await p.newFromFile(f, name); } catch (e) { void gcc.dropTemp([f]); p.fail(e); return; }
        made = true;
      }
      if (made && remove) {
        // (the pages typed are this file's pages as they were: changed meanwhile, nothing is taken out)
        if (doc.changeCount !== before) p.toast(t('{name} was changed meanwhile – the pages were not taken out of it.', { name: doc.name }), 'info', undefined, 8000);
        else {
          // (taken out once the new file is safely made; Ctrl+Z puts them back)
          const ok = await p.busy(t('Removing the pages from {name}…', { name: doc.name }), async () => { await doc.deletePages(ps); return true; });
          if (ok) p.toast(tn(ps.length, '{n} page taken out of {name} – Ctrl+Z puts it back.', '{n} pages taken out of {name} – Ctrl+Z puts them back.', { name: doc.name }), 'ok');
        }
      }
      p.setDialog(null);
      // (made while this dialog was open, the new tab waited behind it: now in front)
      if (tab) p.A.showDoc(tab.id);
    } finally { setRunning(false); }
  };
  return (
    <Modal title={t('Extract pages')} sub={t('The pages chosen go into a new PDF, in the order typed.')} onClose={() => { if (!running) p.setDialog(null); }}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!!problem || listBad || running} onClick={() => void go().catch(p.fail)}>{tn(ps.length, 'Extract {n} page', 'Extract {n} pages')}</button></>}>
      <div className="row"><label>{t('Pages (of {n})', { n })}</label>
        <input className="input pgrange" autoFocus value={range} onChange={(e) => setRange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !listBad) void go().catch(p.fail); }} placeholder={t('e.g. 1-3, 5, 8-10')} />
        <RangeNote range={range} n={n} />
      </div>
      <p className={'hint' + (problem ? ' err' : '')}>{problem || (ps.length === 1 ? t('Page {n}', { n: ps[0] + 1 }) : tn(ps.length, '{n} page: {ranges}', '{n} pages: {ranges}', { ranges: toRanges(ps) }))}</p>
      <div className="row"><label>{t('Then')}</label>
        <label className="check"><input type="radio" checked={then === 'save'} onChange={() => setThen('save')} /> {t('Save it as a new file now…')}</label>
        <label className="check"><input type="radio" checked={then === 'tab'} onChange={() => setThen('tab')} /> {t('Open it as a new tab (save it later)')}</label>
      </div>
      <label className="check"><input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} /> {t('Remove these pages from this file afterwards (Ctrl+Z puts them back)')}</label>
    </Modal>
  );
}

/** Rotate pages (14.3): which pages - as in Print - and which way; one Ctrl+Z puts them all back. It opens on
 *  what the Home button turned by itself up to 0.14.3 - the selected pages, else this page, 90° right - with
 *  the focus on its button: the button, then Enter (PLAN-I18N C9). So no way chosen before is kept. */
function RotateDlg(p: Props) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const [which, setWhich] = useState<PickWhich>(p.pageSel.length ? 'selected' : 'current');
  const [range, setRange] = useState('');
  const [subset, setSubset] = useState<PickSubset>('all');
  const [delta, setDelta] = useState(90);
  const [running, setRunning] = useState(false);
  const current = p.A.currentPage?.() ?? 0;
  const ps = pickPages({ which, range, subset, n, current, selected: p.pageSel });
  const problem = which === 'range' && !range.trim() ? t('Type the pages, e.g. 1-3, 5, 8-10.') : !ps.length ? t('None of those pages are in this file (it has {n}).', { n }) : '';
  const listBad = which === 'range' && !!rangeNote(range, n); // (named under the box, the button waits - D6)
  const go = async () => {
    if (problem || listBad || running) return;
    setRunning(true);
    try {
      await p.busy(t('Rotating…'), () => doc.rotate(ps, delta));
      p.setDialog(null);
    } finally { setRunning(false); }
  };
  const dirs: [number, string, string][] = [[270, t('90° left'), t('Anticlockwise')], [90, t('90° right'), t('Clockwise')], [180, '180°', t('Upside down')]];
  return (
    <Modal title={t('Rotate pages')} sub={t('Turns the pages themselves: saved with the file, printed turned.')} onClose={() => { if (!running) p.setDialog(null); }}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" autoFocus disabled={!!problem || listBad || running} onClick={() => void go().catch(p.fail)}>{tn(ps.length, 'Rotate {n} page', 'Rotate {n} pages')}</button></>}>
      <div className="rotate-dlg">
        <h4>{t('Pages')}</h4>
        <PagePick which={which} onWhich={setWhich} range={range} onRange={setRange} subset={subset} onSubset={setSubset}
          n={n} current={current} selectedCount={p.pageSel.length} selectedFrom={1} />
        <h4>{t('Turn')}</h4>
        <div className="seg full">{dirs.map(([d, label, title]) => <button key={d} title={title} className={delta === d ? 'on' : ''} onClick={() => setDelta(d)}>{label}</button>)}</div>
        <p className={'hint' + (problem ? ' err' : '')}>{problem || (ps.length === 1 ? t('Page {n}', { n: ps[0] + 1 }) : tn(ps.length, '{n} page: {ranges}', '{n} pages: {ranges}', { ranges: toRanges(ps) }))} · {t('Ctrl+Z puts them back')}</p>
      </div>
    </Modal>
  );
}

function SplitDlg(p: Props) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const [mode, setMode] = useState<'every' | 'ranges' | 'marks'>('every');
  const [every, setEvery] = useState('1');
  const [ranges, setRanges] = useState('1-' + Math.ceil(n / 2) + ', ' + (Math.ceil(n / 2) + 1) + '-' + n);
  const [marks, setMarks] = useState<{ title: string; page: number }[]>([]);
  useEffect(() => { void mu<{ title: string; page: number }[]>('outline', doc.id).then((m) => setMarks(m.filter((x) => x.page >= 0))).catch(() => {}); }, []);
  const parts = useMemo((): { name: string; pages: number[] }[] => {
    const base = doc.name.replace(/\.pdf$/i, '');
    if (mode === 'every') {
      const k = Math.max(1, parseInt(every, 10) || 1);
      const out = [];
      for (let i = 0; i < n; i += k) out.push({ name: `${base} - ${k === 1 ? 'p' + (i + 1) : 'p' + (i + 1) + '-' + Math.min(n, i + k)}`, pages: [...Array(Math.min(k, n - i)).keys()].map((x) => x + i) });
      return out;
    }
    if (mode === 'ranges') return pageList(ranges).split(/[;,]+/).map((r) => r.trim()).filter(Boolean).map((r) => ({ name: `${base} - p${r.replace(/\s/g, '')}`, pages: parseRanges(r, n) })).filter((x) => x.pages.length);
    const sorted = marks.slice().sort((a, b) => a.page - b.page);
    return sorted.map((m, i) => ({ name: `${base} - ${m.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}`, pages: [...Array((sorted[i + 1]?.page ?? n) - m.page).keys()].map((x) => x + m.page) })).filter((x) => x.pages.length);
  }, [mode, every, ranges, marks, n]);
  // each part its own file: bookmarks repeat ("Notes"), "1-3, 1-3" - a later part with the same
  // name wrote over the earlier one while the count said all were saved
  const names = useMemo(() => uniqueNames(parts.map((x) => x.name)), [parts]);
  const go = async () => {
    const dir = await gcc.dirDialog({ title: t('Save the parts in…'), dir: doc.path ? dirName(doc.path) : undefined });
    if (!dir) return;
    const targets = names.map((x) => joinPath(dir, x + '.pdf'));
    if (!(await okToReplace(targets))) return;
    const done = await p.busy(t('Splitting…'), async (set) => {
      let k = 0;
      for (const [i, part] of parts.entries()) {
        set(t('Writing {k} of {total}…', { k: ++k, total: parts.length }));
        const f = await doc.extract(part.pages);
        await gcc.commit(f, targets[i], { noBackup: true });
      }
      return k;
    });
    if (done) { p.setDialog(null); p.toast(tn(done, 'Saved {n} file.', 'Saved {n} files.'), 'ok', { label: t('Show folder'), run: () => void gcc.showInFolder(targets[0]).catch(p.fail) }); }
  };
  return (
    <Modal title={t('Split')} wide onClose={() => p.setDialog(null)} sub={tn(n, '{name} – {n} page', '{name} – {n} pages', { name: doc.name })}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!parts.length || (mode === 'ranges' && !!rangeNote(ranges, n))} onClick={() => void go().catch(p.fail)}>{tn(parts.length, 'Split into {n} file…', 'Split into {n} files…')}</button></>}>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={mode === 'every' ? 'on' : ''} onClick={() => setMode('every')}>{t('Every N pages')}</button>
        <button className={mode === 'ranges' ? 'on' : ''} onClick={() => setMode('ranges')}>{t('Page ranges')}</button>
        <button className={mode === 'marks' ? 'on' : ''} onClick={() => setMode('marks')} disabled={!marks.length}>{t('By bookmarks')}</button>
      </div>
      {mode === 'every' && <div className="row"><label>{t('Pages per file')}</label><input className="input" style={{ width: 100 }} value={every} onChange={(e) => setEvery(e.target.value)} /></div>}
      {mode === 'ranges' && <div className="row"><label>{t('One file per range (e.g. 1-3, 4-10, 11-)')}</label><input className="input pgrange" value={ranges} onChange={(e) => setRanges(e.target.value)} /><RangeNote range={ranges} n={n} /></div>}
      <div className="plist">{parts.slice(0, 200).map((x, i) => <div key={i} className="faint">{tn(x.pages.length, '{name}.pdf – {n} page', '{name}.pdf – {n} pages', { name: names[i] })}</div>)}{parts.length > 200 && <div className="faint">{t('…and {n} more', { n: parts.length - 200 })}</div>}</div>
    </Modal>
  );
}

// ---------------------------------------------------------------- insert / replace

/**
 * Pages from another file into this one: inserted, or in place of pages of this one (revised
 * sheets). The other file is one open here (as it is now - unsaved changes included, no password
 * to type again) or a file on disk. Pages typed like in Print, in the order typed.
 */
function InsertDlg(p: Props & { at: number; mode?: 'insert' | 'replace' }) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const others = p.docs.filter((d) => d.id !== doc.id && d.pages.length > 0);
  const [mode, setMode] = useState<'insert' | 'replace'>(p.mode || 'insert');
  // the other file: an open one (its id) or a file on disk
  const [srcId, setSrcId] = useState<string>(others[0]?.id || '');
  const [file, setFile] = useState('');
  const [fileCount, setFileCount] = useState(0);
  const [fileErr, setFileErr] = useState('');
  const [range, setRange] = useState('');
  const [where, setWhere] = useState<'after' | 'before' | 'start' | 'end'>('after');
  const [atText, setAtText] = useState(String(Math.min(n, Math.max(1, p.at))));
  const [targets, setTargets] = useState(() => toRanges(p.pageSel.length ? p.pageSel : [p.A.currentPage?.() ?? Math.max(0, p.at - 1)]));
  const [running, setRunning] = useState(false);
  const src = srcId ? others.find((d) => d.id === srcId) || null : null;
  const count = src ? src.pages.length : fileCount;
  const srcName = src ? src.name : file ? baseName(file) : '';
  const pickSeq = useRef(0);
  const pick = async () => {
    const f = await gcc.openDialog({ title: mode === 'replace' ? t('Take the new pages from') : t('Insert pages from'), single: true });
    if (!f.length) return;
    // a file that is open here: taken as it is now (unsaved changes, password already given)
    const open = others.find((d) => d.path && d.path.toLowerCase() === f[0].toLowerCase());
    if (open) { setSrcId(open.id); setFile(''); setFileErr(''); p.toast(t('{name} is open here – its pages are taken as they are now.', { name: open.name }), 'info', undefined, 5000); return; }
    if (doc.path && doc.path.toLowerCase() === f[0].toLowerCase()) { setFileErr(mode === 'replace' ? t('That is this file – choose the file with the new pages.') : t('That is this file – use Duplicate, or drag pages in the Pages panel.')); return; }
    setSrcId(''); setFile(f[0]); setFileCount(0); setRange(''); setFileErr('');
    // (a file chosen again before the first one's count came: only the last one's count counts)
    const seq = ++pickSeq.current;
    const k = await muBatch<number>('pageCountOf', fileArg(f[0])).catch(() => -2);
    if (seq !== pickSeq.current) return;
    if (k === -1) setFileErr(t('That file needs a password: open it here first (it then shows in the list above).'));
    else if (k === 0) setFileErr(t('That file has no pages.'));
    else if (k < 1) setFileErr(t('That file can\'t be read as a PDF.'));
    else setFileCount(k);
  };
  // nothing else open: straight to choosing a file, as before
  useEffect(() => { if (!others.length) void pick().catch(p.fail); }, []);
  // an empty field is all pages; otherwise exactly the pages listed, in that order
  const tps = mode === 'replace' ? parseRanges(targets, n) : [];
  // nothing typed: Insert takes every page; Replace takes as many as are replaced - the same page
  // numbers when the other file has them (a revised set: 5-8 for 5-8), else its first pages
  const sameNums = tps.length > 0 && tps.every((t) => t < count);
  const auto = mode === 'replace' ? (tps.length && count ? (sameNums ? tps : count >= tps.length ? [...Array(tps.length).keys()] : [...Array(count).keys()]) : []) : count > 0 ? [...Array(count).keys()] : [];
  const pages = range.trim() ? parseRanges(range, count) : auto;
  // (a part of either list that can't be used: named under its box, the button waits - D6)
  const listBad = (mode === 'replace' && !!rangeNote(targets, n)) || (count > 0 && !!rangeNote(range, count));
  const run = tps.every((t, k) => k === 0 || t === tps[k - 1] + 1);
  const atNum = parseInt(atText, 10);
  const at = where === 'start' ? 0 : where === 'end' ? n : where === 'after' ? atNum : atNum - 1;
  const problem = !srcName ? (fileErr || t('Choose the file the pages come from.'))
    : fileErr || (count < 1 ? t('Reading the file…')
    : !pages.length ? t('None of those pages are in {name} (it has {count}) – e.g. 1-3, 5.', { name: srcName, count })
    : mode === 'insert' ? ((where === 'after' || where === 'before') && !(atNum >= 1 && atNum <= n) ? t('Which page of this file? 1 to {n}.', { n }) : '')
    : !targets.trim() ? t('Which pages of this file are to be replaced? e.g. 5 or 5-8.')
    : !tps.length ? t('None of those pages are in this file (it has {n}).', { n })
    : new Set(tps).size !== tps.length ? t('A page to replace is listed twice.')
    : tps.length !== pages.length && !run ? tn(tps.length, '{n} page to replace and {put} to put in: give as many of each, or replace a run of pages (e.g. 5-8).', '{n} pages to replace and {put} to put in: give as many of each, or replace a run of pages (e.g. 5-8).', { put: pages.length })
    : tps.length - pages.length >= n ? t('A PDF needs at least one page.') : '');
  const pv = { page: pages[0] + 1, name: srcName, at: atNum };
  const rv = { a: tps.length === 1 ? tps[0] + 1 : toRanges(tps), b: pages.length === 1 ? pages[0] + 1 : toRanges(pages), name: srcName, pages: pages.length, at: tps[tps.length - 1] + 1, count: tps.length };
  const plan = problem ? '' : mode === 'insert'
    ? (where === 'start' ? (pages.length === 1 ? t('Page {page} of {name} go in at the start.', pv) : tn(pages.length, '{n} page of {name} go in at the start.', '{n} pages of {name} go in at the start.', pv))
      : where === 'end' ? (pages.length === 1 ? t('Page {page} of {name} go in at the end.', pv) : tn(pages.length, '{n} page of {name} go in at the end.', '{n} pages of {name} go in at the end.', pv))
      : where === 'after' ? (pages.length === 1 ? t('Page {page} of {name} go in after page {at}.', pv) : tn(pages.length, '{n} page of {name} go in after page {at}.', '{n} pages of {name} go in after page {at}.', pv))
      : (pages.length === 1 ? t('Page {page} of {name} go in before page {at}.', pv) : tn(pages.length, '{n} page of {name} go in before page {at}.', '{n} pages of {name} go in before page {at}.', pv)))
    : tps.length === pages.length
      ? (tps.length === 1 ? t('Page {a} is replaced by page {b} of {name}, one for one. Bookmarks, links and page labels pointing at it now show the new page; markups on the old page go with it.', rv) : t('Pages {a} are replaced by pages {b} of {name}, one for one. Bookmarks, links and page labels pointing at them now show the new pages; markups on the old pages go with them.', rv))
      : tps.length < pages.length
        ? (tps.length === 1 ? tn(pages.length - tps.length, 'Page {a} is replaced by {pages} pages: the {n} extra one goes in after page {at}.', 'Page {a} is replaced by {pages} pages: the {n} extra ones go in after page {at}.', rv) : tn(pages.length - tps.length, 'Pages {a} are replaced by {pages} pages: the {n} extra one goes in after page {at}.', 'Pages {a} are replaced by {pages} pages: the {n} extra ones go in after page {at}.', rv))
        : tn(tps.length - pages.length, 'Pages {a} ({count}) are replaced by {pages}: the {n} left over is taken out.', 'Pages {a} ({count}) are replaced by {pages}: the {n} left over are taken out.', { ...rv, a: toRanges(tps) });
  const go = async () => {
    if (problem || listBad || running) return;
    setRunning(true);
    try {
      const list = range.trim() || mode === 'replace' ? pages : undefined;
      const from = src ? { open: src } : { path: file };
      if (mode === 'insert') {
        const r = await p.busy(t('Inserting…'), async () => { if (src) await doc.insertFromOpen(at, src, list); else await doc.insertFrom(at, file, list); return true; });
        if (!r) return;
        p.setDialog(null);
        p.A.goTo?.(at);
        p.toast(at === 0 ? tn(pages.length, 'Inserted page of {name} at the start – Ctrl+Z takes it out again.', 'Inserted {n} pages of {name} at the start – Ctrl+Z takes them out again.', { name: srcName })
          : at >= n ? tn(pages.length, 'Inserted page of {name} at the end – Ctrl+Z takes it out again.', 'Inserted {n} pages of {name} at the end – Ctrl+Z takes them out again.', { name: srcName })
          : tn(pages.length, 'Inserted page of {name} after page {at} – Ctrl+Z takes it out again.', 'Inserted {n} pages of {name} after page {at} – Ctrl+Z takes them out again.', { name: srcName, at }), 'ok', undefined, 6000);
      } else {
        const r = await p.busy(t('Replacing…'), async () => { await doc.replacePages(tps, from, list); return true; });
        if (!r) return;
        p.setDialog(null);
        p.A.goTo?.(tps[0]);
        const tv = { a: tps.length === 1 ? tps[0] + 1 : toRanges(tps), name: srcName };
        p.toast(tps.length === 1 ? tn(pages.length, 'Replaced page {a} with page of {name} – Ctrl+Z puts the old page back.', 'Replaced page {a} with {n} pages of {name} – Ctrl+Z puts the old page back.', tv) : tn(pages.length, 'Replaced pages {a} with page of {name} – Ctrl+Z puts the old pages back.', 'Replaced pages {a} with {n} pages of {name} – Ctrl+Z puts the old pages back.', tv), 'ok', undefined, 7000);
      }
    } finally { setRunning(false); }
  };
  const label = mode === 'insert' ? (pages.length && !problem ? tn(pages.length, 'Insert {n} page', 'Insert {n} pages') : pages.length === 1 ? t('Insert page') : t('Insert pages')) : (tps.length && !problem ? tn(tps.length, 'Replace {n} page', 'Replace {n} pages') : tps.length === 1 ? t('Replace page') : t('Replace pages'));
  return (
    <Modal title={mode === 'insert' ? t('Insert pages') : t('Replace pages')} sub={mode === 'insert' ? t('Pages of another file – open here or on disk – go into this one.') : t('Revised sheets: pages of this file are swapped for pages of another, the rest stays as it is.')} onClose={() => !running && p.setDialog(null)}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!!problem || listBad || running} onClick={() => void go().catch(p.fail)}>{label}</button></>}>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={mode === 'insert' ? 'on' : ''} onClick={() => setMode('insert')}>{t('Insert')}</button>
        <button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>{t('Replace')}</button>
      </div>
      {mode === 'replace' && (
        <div className="row"><label>{t('Replace pages (of {n})', { n })}</label>
          <input className="input pgrange" autoFocus value={targets} onChange={(e) => setTargets(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go().catch(p.fail); }} placeholder={t('e.g. 5 or 5-8')} />
          <RangeNote range={targets} n={n} />
        </div>
      )}
      <div className="row"><label>{mode === 'replace' ? t('With pages from') : t('From')}</label>
        <div className="srclist">
          {others.map((d) => (
            <label key={d.id} className="check"><input type="radio" name="src" checked={srcId === d.id} onChange={() => { setSrcId(d.id); setFileErr(''); setRange(''); }} /> <span className="fn" dir="auto">{d.name}</span> <span className="faint">{d.dirty ? tn(d.pages.length, '– open, {n} page, with its unsaved changes', '– open, {n} pages, with its unsaved changes') : tn(d.pages.length, '– open, {n} page', '– open, {n} pages')}</span></label>
          ))}
          <div className="hrow">
            {others.length > 0 && <input type="radio" name="src" checked={!srcId} onChange={() => { setSrcId(''); if (!file) void pick().catch(p.fail); }} />}
            <span className="grow fn">{file ? (fileCount ? tn(fileCount, '{name} – {n} page', '{name} – {n} pages', { name: baseName(file) }) : baseName(file)) : others.length ? t('A file on disk') : '—'}</span>
            <button className="btn sm" onClick={() => void pick().catch(p.fail)}>{t('Choose…')}</button>
          </div>
        </div>
      </div>
      {count > 0 && <div className="row"><label>{t('Pages to take (of {n})', { n: count })}</label><input className="input pgrange" value={range} placeholder={mode === 'replace' ? (auto.length ? t('{ranges} – or e.g. 1-3, 5', { ranges: toRanges(auto) }) : t('e.g. 1-3, 5')) : t('All {n} – or e.g. 1-3, 5', { n: count })} onChange={(e) => setRange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go().catch(p.fail); }} /><RangeNote range={range} n={count} /></div>}
      {mode === 'insert' && (
        <div className="row"><label>{t('Where')}</label>
          <div className="hrow">
            <select className="input" value={where} onChange={(e) => setWhere(e.target.value as never)}>
              <option value="after">{t('After page')}</option><option value="before">{t('Before page')}</option><option value="start">{t('At the start')}</option><option value="end">{t('At the end')}</option>
            </select>
            {(where === 'after' || where === 'before') && <input className="input" style={{ width: 80 }} value={atText} onChange={(e) => setAtText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go().catch(p.fail); }} />}
          </div>
        </div>
      )}
      <p className={'hint' + (problem && srcName && count > 0 ? ' err' : '')}>{problem || plan}</p>
      {mode === 'insert' && <p className="hint">{t('Tip: you can also drag pages from one file\'s Pages panel onto another file\'s tab.')}</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------- links

/** what was typed as a link target -> the address, or why not (www.x.com -> https://; a@b.com -> mailto:) */
export function linkTarget(raw: string): { uri: string } | { err: string } {
  const tx = raw.trim();
  if (!tx) return { err: t('Type the web address, e.g. https://www.example.com') };
  if (/\s/.test(tx)) return { err: t('A web address has no spaces.') };
  if (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(tx)) return { uri: tx };
  if (/^[^@\s/:?]+@[^@\s/?]+\.[a-z]{2,}(\?\S*)?$/i.test(tx)) return { uri: 'mailto:' + tx };
  if (/^https?:\/\/[^\s/]+\.[^\s]+/i.test(tx)) return { uri: tx };
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(tx)) return { uri: 'https://' + tx };
  return { err: t('Links go to web pages (https://…), e-mail addresses or pages of this file – not to programs or files on the PC.') };
}

function LinkDlg(p: Props & { page: number; rect: Rect; edit?: { k: number; uri: string | null; page: number } }) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const e = p.edit;
  const [to, setTo] = useState<'web' | 'page'>(e && e.page >= 0 ? 'page' : 'web');
  const [url, setUrl] = useState(e?.uri && !e.uri.startsWith('#') ? e.uri.replace(/^mailto:/i, '') : '');
  const [pg, setPg] = useState(e && e.page >= 0 ? String(e.page + 1) : '');
  const [busy, setBusy] = useState(false);
  const target = to === 'web' ? linkTarget(url) : (() => { const k = parseInt(pg, 10); return k >= 1 && k <= n && /^\s*\d+\s*$/.test(pg) ? { page: k - 1 } : { err: t('Which page? 1 to {n}.', { n }) }; })();
  const problem = 'err' in target ? target.err : '';
  const save = async (del = false) => {
    if (busy || (!del && problem)) return;
    setBusy(true);
    try {
      const spec = del ? null : 'page' in target ? { page: target.page } : { uri: (target as { uri: string }).uri };
      const r = await p.busy(del ? t('Deleting the link…') : t('Saving the link…'), async () => { if (e) await doc.setLink(p.page, e.k, spec); else await doc.addLink(p.page, p.rect, spec!); return true; });
      if (!r) return;
      p.setDialog(null);
      p.toast(del ? t('Link deleted – Ctrl+Z puts it back.') : e ? t('Link changed.') : 'page' in target ? t('Link made to page {n}. Click it with the Select tool to follow it.', { n: target.page + 1 }) : t('Link made. Click it with the Select tool to follow it.'), 'ok', undefined, 5000);
    } finally { setBusy(false); }
  };
  return (
    <Modal title={e ? t('Change link') : t('New link')} sub={e ? t('A link on page {n}.', { n: p.page + 1 }) : t('Clicking the box you drew on page {n} will go here.', { n: p.page + 1 })} onClose={() => !busy && p.setDialog(null)}
      actions={<>{e && <button className="btn danger" disabled={busy} onClick={() => void save(true).catch(p.fail)}>{t('Delete link')}</button>}<span className="grow" /><button className="btn" disabled={busy} onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!!problem || busy} onClick={() => void save().catch(p.fail)}>{e ? t('Save') : t('Make link')}</button></>}>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={to === 'web' ? 'on' : ''} onClick={() => setTo('web')}>{t('Web page or e-mail')}</button>
        <button className={to === 'page' ? 'on' : ''} onClick={() => setTo('page')}>{t('Page in this file')}</button>
      </div>
      {to === 'web'
        ? <div className="row"><label>{t('Address')}</label><input className="input" autoFocus value={url} onChange={(ev) => setUrl(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') void save().catch(p.fail); }} placeholder={t('https://www.example.com or name@company.com')} /></div>
        : <div className="row"><label>{t('Page (1 to {n})', { n })}</label><input className="input" autoFocus style={{ width: 120 }} value={pg} onChange={(ev) => setPg(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter') void save().catch(p.fail); }} placeholder={String(Math.min(n, p.page + 2))} /></div>}
      <p className={'hint' + (problem && (url || pg) ? ' err' : '')}>{problem && (url || pg) ? problem : 'page' in target ? (doc.pages[target.page]?.label && doc.pages[target.page].label !== String(target.page + 1) ? t('Goes to page {n} ({label}).', { n: target.page + 1, label: doc.pages[target.page].label }) : t('Goes to page {n}.', { n: target.page + 1 })) : 'uri' in target ? (/^https?:/.test(target.uri) ? t('Goes to {uri} – people clicking it are asked first.', { uri: target.uri }) : t('Goes to {uri}.', { uri: target.uri })) : t('People clicking a web link are always asked before it opens.')}</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- pages <-> pictures

interface FileSpecLite { path: string; size?: number; delta?: string; mtime?: number }

/**
 * Pages saved as PNG or JPG pictures (markups as shown): one page to a file named in a Save
 * dialog, several into a folder ("<file> - p007.png"). Read in the batch engine from the file as
 * it is now; a page too big for the resolution asked (an A0 at 600 dpi) is made at less, and said.
 */
function ToPicturesDlg(p: Props) {
  const doc = p.doc!;
  const n = doc.pages.length;
  const kept = (() => { try { return JSON.parse(localStorage.getItem('to-pictures') || '{}') as { format?: 'png' | 'jpg'; dpi?: number }; } catch { return {}; } })();
  const [range, setRange] = useState(() => toRanges(p.pageSel.length ? p.pageSel : [p.A.currentPage?.() ?? 0]));
  const [format, setFormat] = useState<'png' | 'jpg'>(kept.format || 'png');
  const [dpi, setDpi] = useState(kept.dpi || 150);
  const [prog, setProg] = useState<{ text: string; pct: number } | null>(null);
  const stop = useRef(false);
  const ps = parseRanges(range, n);
  const first = ps.length ? doc.pages[ps[0]] : null;
  const px = (pg: { w: number; h: number }, d: number) => {
    let k = d / 72;
    if ((pg.w * k) * (pg.h * k) > 60e6) k = Math.sqrt(60e6 / (pg.w * pg.h));
    return [Math.round(pg.w * k), Math.round(pg.h * k), Math.round(k * 72)];
  };
  const size = first ? px(first, dpi) : null;
  const problem = !range.trim() ? t('Type the pages, e.g. 1-3, 5, or all.') : !ps.length ? t('None of those pages are in this file (it has {n}).', { n }) : '';
  const listBad = !!rangeNote(range, n); // (named under the box, the button waits - D6)
  const ext = format === 'jpg' ? 'jpg' : 'png';
  const base = doc.name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '_');
  const once = useRef(false);
  const go = async () => {
    // (a second click while the save / folder dialog is up would start a second job)
    if (problem || listBad || prog || once.current) return;
    once.current = true;
    try { await go1(); } finally { once.current = false; }
  };
  const go1 = async () => {
    try { localStorage.setItem('to-pictures', JSON.stringify({ format, dpi })); } catch { /* fine */ }
    // where: one page - a file; several - a folder, the names made from the file's
    const digits = String(n).length;
    const nameOf = (i: number) => `${base} - p${String(i + 1).padStart(Math.max(2, digits), '0')}.${ext}`;
    let targets: string[] = [];
    let folder = '';
    if (ps.length === 1) {
      const tf = await gcc.saveDialog({ title: t('Save the page as a picture'), name: `${base} - page ${ps[0] + 1}.${ext}`, path: doc.path ? joinPath(dirName(doc.path), `${base} - page ${ps[0] + 1}.${ext}`) : undefined, filters: [{ name: format === 'jpg' ? t('JPG picture') : t('PNG picture'), extensions: [ext] }] });
      if (!tf) return;
      targets = [new RegExp('\\.' + ext + '$', 'i').test(tf) ? tf : tf.replace(/\.(png|jpe?g)$/i, '') + '.' + ext];
      folder = dirName(targets[0]);
    } else {
      const d = await gcc.dirDialog({ title: tn(ps.length, 'Choose the folder for the {n} picture', 'Choose the folder for the {n} pictures'), dir: doc.path ? dirName(doc.path) : undefined });
      if (!d) return;
      folder = d;
      targets = ps.map((i) => joinPath(d, nameOf(i)));
      const there: string[] = [];
      for (const t of targets) if (await gcc.exists(t).catch(() => true)) there.push(t);
      if (there.length) {
        const r = await gcc.confirm({ message: tn(there.length, '{n} of these pictures is in that folder already', '{n} of these pictures are in that folder already'), detail: there.slice(0, 6).map((x) => baseName(x)).join('\n') + (there.length > 6 ? '\n' + t('…and {n} more', { n: there.length - 6 }) : '') + '\n\n' + t('Replace them?'), buttons: [t('Replace'), t('Cancel')], type: 'warning' });
        if (r !== 0) return;
      }
    }
    stop.current = false;
    setProg({ text: t('Getting ready…'), pct: 0 });
    let id: string | null = null;
    let snap: string | null = null;
    let done = 0;
    const smaller: string[] = [];
    try {
      const src = await mu<FileSpecLite>('drawSnapshot', doc.id, false);
      snap = src.delta || src.path;
      // (the layers the window shows other than the file says: this copy knows nothing of them - PLAN 7.8)
      id = await muBatch<string>('batchOpen', fileArg(src.path, { size: src.size, delta: src.delta, mtime: src.mtime }), doc.password, await doc.layerOverlay());
      for (const [k, i] of ps.entries()) {
        if (stop.current) break;
        setProg({ text: t('Page {page} ({k} of {total})…', { page: i + 1, k: k + 1, total: ps.length }), pct: k / ps.length });
        const r = await muBatchFile<{ bytes: FileRef; dpi: number }>('pageImage', id, i, { dpi, format, quality: 85 });
        if (r.dpi < dpi) smaller.push(`${i + 1} (${r.dpi} dpi)`);
        try { await gcc.commit(r.bytes.$file.path, targets[k], { noBackup: true }); } catch (e) { void gcc.dropTemp([r.bytes.$file.path]); throw e; }
        done++;
      }
      setProg(null);
      p.setDialog(null);
      const note = smaller.length ? ' ' + tn(smaller.length, '– page {pages} made smaller (too big at {dpi} dpi)', '– pages {pages} made smaller (too big at {dpi} dpi)', { pages: smaller.slice(0, 4).join(', ') + (smaller.length > 4 ? '…' : ''), dpi }) : '';
      if (done === 1) p.toast(t('Saved {name}', { name: baseName(targets[0]) }) + note, 'ok', { label: t('Open'), run: () => void gcc.openExternal(targets[0]).catch(p.fail) }, 9000);
      else p.toast((stop.current ? tn(done, 'Saved {n} picture (stopped – {left} not made) in {folder}', 'Saved {n} pictures (stopped – {left} not made) in {folder}', { left: ps.length - done, folder: baseName(folder) || folder }) : tn(done, 'Saved {n} picture in {folder}', 'Saved {n} pictures in {folder}', { folder: baseName(folder) || folder })) + note, 'ok', { label: t('Show'), run: () => void gcc.showInFolder(targets[0]).catch(p.fail) }, 9000);
    } catch (e) {
      setProg(null);
      p.fail(e);
    } finally {
      if (id) void muBatch('close', id).catch(() => {});
      if (snap) void gcc.dropTemp([snap]).catch(() => {});
    }
  };
  const shrunk = size && size[2] < dpi;
  const sv = size ? { page: ps[0] + 1, ranges: toRanges(ps), w: size[0].toLocaleString(), h: size[1].toLocaleString(), real: size[2], dpi } : null;
  const sizeMsg = !sv ? '' : ps.length === 1
    ? (shrunk ? t('Page {page} becomes {w} × {h} pixels (at {real} dpi: too big at {dpi}).', sv) : t('Page {page} becomes {w} × {h} pixels.', sv))
    : (shrunk ? tn(ps.length, '{n} page ({ranges}) – page {page} becomes {w} × {h} pixels (at {real} dpi: too big at {dpi}).', '{n} pages ({ranges}) – page {page} becomes {w} × {h} pixels (at {real} dpi: too big at {dpi}).', sv) : tn(ps.length, '{n} page ({ranges}) – page {page} becomes {w} × {h} pixels.', '{n} pages ({ranges}) – page {page} becomes {w} × {h} pixels.', sv));
  return (
    <Modal title={t('Save pages as pictures')} sub={t('Each page as a PNG or JPG file, markups as shown.')} onClose={() => { if (!prog) p.setDialog(null); }}
      actions={<><button className="btn" onClick={() => { if (prog) stop.current = true; else p.setDialog(null); }}>{prog ? t('Stop') : t('Cancel')}</button><button className="btn primary" disabled={!!problem || listBad || !!prog} onClick={() => void go().catch(p.fail)}>{tn(ps.length, 'Save {n} picture…', 'Save {n} pictures…')}</button></>}>
      {prog ? (
        <div className="xprog"><div className="prog"><span className="dot busy" /> {prog.text}</div><div className="bar"><i style={{ width: Math.round(prog.pct * 100) + '%' }} /></div></div>
      ) : (
        <>
          <div className="row"><label>{t('Pages (of {n})', { n })}</label>
            <div className="hrow"><input className="input pgrange" autoFocus value={range} onChange={(e) => setRange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go().catch(p.fail); }} placeholder={t('e.g. 1-3, 5')} /><button className="btn sm ghost" onClick={() => setRange('1-' + n)}>{t('All {n}', { n })}</button></div>
            <RangeNote range={range} n={n} />
          </div>
          <div className="row"><label>{t('Format')}</label>
            <div className="seg"><button className={format === 'png' ? 'on' : ''} onClick={() => setFormat('png')} title={t('Sharp lines and text – drawings, tables')}>{t('PNG – sharp')}</button><button className={format === 'jpg' ? 'on' : ''} onClick={() => setFormat('jpg')} title={t('Smaller files – photos, scans')}>{t('JPG – smaller')}</button></div>
          </div>
          <div className="row"><label>{t('Resolution')}</label>
            <select className="input" value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
              {[[96, t('screen')], [150, t('good for most')], [200, ''], [300, t('print')], [600, t('fine print')]].map(([v, lab]) => <option key={v} value={v}>{lab ? t('{v} dpi – {note}', { v, note: lab }) : t('{v} dpi', { v })}</option>)}
            </select>
          </div>
          <p className={'hint' + (problem ? ' err' : '')}>{problem || sizeMsg}</p>
          <p className="hint">{ps.length > 1 ? t('They go into a folder you choose, named “{name}”…', { name: `${base} - p01.${ext}` }) : t('You choose the name and place next.')}</p>
        </>
      )}
    </Modal>
  );
}

/** pictures and scans (JPG, PNG, TIFF - each page of a multi-page one -, BMP, GIF) made into one
 *  new PDF, opened as a tab to check and save */
function FromPicturesDlg(p: Props & { files: string[] }) {
  const [files, setFiles] = useState<string[]>(p.files);
  const kept = (() => { try { return JSON.parse(localStorage.getItem('from-pictures') || '{}') as { size?: 'picture' | 'a4' | 'a3' | 'letter'; margin?: boolean }; } catch { return {}; } })();
  const [size, setSize] = useState<'picture' | 'a4' | 'a3' | 'letter'>(kept.size || 'picture');
  const [margin, setMargin] = useState(kept.margin ?? false);
  const [running, setRunning] = useState(false);
  useDropFiles((f) => { if (running) { p.toast(t('Not added – wait until the PDF is made.'), 'info'); return; } setFiles((x) => [...x, ...f.filter((y) => !x.includes(y))]); }, PICTURE_RE, (t) => p.toast(t, 'info', undefined, 7000));
  useEffect(() => { if (!p.files.length) void pickPictures().then((f) => setFiles((x) => [...x, ...f.filter((y) => !x.includes(y))])).catch(p.fail); }, []);
  const go = async () => {
    if (!files.length || running) return;
    try { localStorage.setItem('from-pictures', JSON.stringify({ size, margin })); } catch { /* fine */ }
    setRunning(true);
    try {
      const r = await p.busy(tn(files.length, 'Making a PDF of {n} picture…', 'Making a PDF of {n} pictures…'), () => muBatchFile<{ bytes: FileRef; pages: number; skipped: string[] }>('picturesToPdf', files.map((f) => ({ bytes: fileArg(f), name: baseName(f) })), { size, margin: margin ? 28.35 : 0 }));
      if (!r) return;
      const name = (files.length === 1 ? baseName(files[0]).replace(/\.[^.]+$/, '') : baseName(dirName(files[0])) || 'Pictures') + '.pdf';
      const tab = await p.newFromFile(r.bytes.$file.path, name, true);
      p.setDialog(null);
      p.A.showDoc(tab.id);
      // (scans have no text yet: reading them is one click away)
      p.toast(r.skipped.length ? tn(r.pages, 'Made {name}: {n} page – not read: {skipped}. Save it when you\'re happy with it.', 'Made {name}: {n} pages – not read: {skipped}. Save it when you\'re happy with it.', { name, skipped: r.skipped.join(', ') }) : tn(r.pages, 'Made {name}: {n} page. Save it when you\'re happy with it.', 'Made {name}: {n} pages. Save it when you\'re happy with it.', { name }), r.skipped.length ? 'info' : 'ok', { label: t('Make searchable (OCR)'), run: () => p.A.ocrOf(tab.id) }, 12000);
    } catch (e) { p.fail(e); } finally { setRunning(false); }
  };
  return (
    <Modal title={t('New PDF from pictures')} wide sub={t('Photos, scans and screenshots become the pages of one PDF, in the order listed. A multi-page TIFF gives all its pages.')} onClose={() => { if (!running) p.setDialog(null); }}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={!files.length || running} onClick={() => void go()}>{files.length ? tn(files.length, 'Make PDF ({n} picture)', 'Make PDF ({n} pictures)') : t('Make PDF')}</button></>}>
      <FileList files={files} setFiles={setFiles} locked={running} pictures />
      <div className="row"><label>{t('Page size')}</label>
        <div className="seg">
          {([['picture', t('As each picture')], ['a4', 'A4'], ['a3', 'A3'], ['letter', 'Letter']] as const).map(([k, lab]) => <button key={k} className={size === k ? 'on' : ''} onClick={() => setSize(k)}>{lab}</button>)}
        </div>
      </div>
      {size !== 'picture' && <label className="check"><input type="checkbox" checked={margin} onChange={(e) => setMargin(e.target.checked)} /> {t('A 10 mm margin round each picture')}</label>}
      <p className="hint">{size === 'picture' ? t('Each page is the size of its picture at the picture’s own resolution (a 300 dpi A4 scan stays A4).') : t('Each picture is fitted on {paper} paper, turned to suit it (landscape pictures on landscape pages).', { paper: size === 'letter' ? 'Letter' : size.toUpperCase() })} {t('JPGs go in as they are – no quality lost.')}</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- compress

const PRESETS = {
  light: { label: t('Light – no visible change'), dpi: 300, quality: 85 },
  balanced: { label: t('Balanced – good for email'), dpi: 150, quality: 70 },
  strong: { label: t('Strong – smallest'), dpi: 96, quality: 55 },
};

function CompressDlg(p: Props & { files?: string[] }) {
  const [files, setFiles] = useState<string[]>(p.files || []);
  const [preset, setPreset] = useState<keyof typeof PRESETS>('balanced');
  const [mode, setMode] = useState<OutMode>('suffix');
  const [suffix, setSuffix] = useState(' (small)');
  const [folder, setFolder] = useState('');
  const [res, setRes] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  useDropFiles((f) => { if (running) { p.toast(t('Not added – wait until it has finished.'), 'info'); return; } setFiles((x) => [...x, ...f.filter((y) => !x.includes(y))]); }, undefined, (t) => p.toast(t, 'info', undefined, 7000));
  // more files from Explorer's Combine while this is open: added at the end (not while running)
  useEffect(() => {
    const add = (e: Event) => { const f = (e as CustomEvent<string[]>).detail || []; setFiles((x) => (lock.current ? x : [...x, ...f.filter((y) => !x.includes(y))])); };
    window.addEventListener('gcc-merge-add', add);
    return () => window.removeEventListener('gcc-merge-add', add);
  }, []);
  const plan = planFor(p, files, mode, suffix, folder);
  const go = async () => {
    if (lock.current) return; // (a second click while asking / working)
    lock.current = true;
    try {
      const pl = await startPlan(p, files, mode, suffix, folder, setRes);
      if (!pl) return;
      setRunning(true);
      let saved = 0, n = 0;
      for (const f of files) {
        const target = pl.out.get(f);
        if (!target) continue;
        setRes((r) => ({ ...r, [f]: t('working…') }));
        try {
          // an open file: as it is now (with unsaved markups), opened with the password it was
          // opened with; others straight from disk
          const open = p.docs.find((d) => d.path === f);
          const input = open ? await open.fileForSave({}) : null;
          let r1: { bytes: FileRef | null; report: { images: number; changed: number; before: number; after: number } };
          try { r1 = await muBatchFile('compress', fileArg(input || f), { dpi: PRESETS[preset].dpi, quality: PRESETS[preset].quality }, open?.password); }
          finally { if (input) void gcc.dropTemp([input]); }
          const { bytes: out, report } = r1;
          // (what happened, not a claim about the file: it may be big and have nothing to shrink)
          if (!out || report.after >= report.before * 0.98) { if (out) void gcc.dropTemp([out.$file.path]); setRes((r) => ({ ...r, [f]: report.images ? t('could not be made smaller ({size}) – left as it is', { size: sizeTxt(report.before) }) : t('no pictures to make lighter ({size}) – left as it is', { size: sizeTxt(report.before) }) })); continue; }
          await gcc.commit(out.$file.path, target, { noBackup: mode !== 'replace' });
          saved += report.before - report.after; n++;
          setRes((r) => ({ ...r, [f]: ltr(`${sizeTxt(report.before)} → ${sizeTxt(report.after)} (−${Math.round((1 - report.after / report.before) * 100)}%)`) }));
        } catch (e) { setRes((r) => ({ ...r, [f]: t('failed: {why}', { why: String((e as Error).message || e) }) })); }
      }
      if (n) p.toast(tn(n, 'Saved {n} smaller file – {size} less in total.', 'Saved {n} smaller files – {size} less in total.', { size: sizeTxt(saved) }), 'ok');
    } finally { setRunning(false); lock.current = false; }
  };
  return (
    <Modal title={t('Reduce file size')} wide onClose={() => !running && p.setDialog(null)} sub={t('Pictures and scans are made lighter; line work and text stay exactly as they are. Unused data is cleaned out.')}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Close')}</button><button className="btn primary" disabled={running || !files.length || !!plan.problem} onClick={() => void go().catch(p.fail)}>{running ? t('Working…') : tn(files.length, 'Reduce {n} file', 'Reduce {n} files')}</button></>}>
      <div className="row"><label>{t('How much')}</label><div className="seg full">{(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => <button key={k} className={preset === k ? 'on' : ''} disabled={running} onClick={() => setPreset(k)}>{PRESETS[k].label}</button>)}</div></div>
      <FileList files={files} setFiles={setFiles} locked={running} extra={(f) => <span className="faint res">{res[f] || ''}</span>} />
      <OutputChoice mode={mode} setMode={setMode} suffix={suffix} setSuffix={setSuffix} folder={folder} setFolder={setFolder} allowReplace locked={running} problem={files.length ? plan.problem : null} />
    </Modal>
  );
}

// ---------------------------------------------------------------- page marks (numbers, headers, bates, watermark, stamp)

/** a Bates start / digits box as a whole number: 0 is a number ("|| 1" turned it into 1) and
 *  "1,000" is a thousand (it was read as 1); anything else that isn't a number: the default */
const batesNum = (s: string, dflt: number) => { const t = s.replace(/[\s,'\u2019]/g, ''); const v = Number(t); return t && Number.isInteger(v) && v >= 0 ? v : dflt; };

interface MarkForm {
  header: [string, string, string]; footer: [string, string, string]; hfSize: number; hfColor: RGB;
  numbers: boolean; numFormat: string; numPos: PageMark['pos'];
  bates: boolean; batesPrefix: string; batesStart: string; batesDigits: string; batesPos: PageMark['pos'];
  wm: boolean; wmText: string; wmSize: number; wmAngle: number; wmOpacity: number; wmColor: RGB; wmUnder: boolean;
  stamp: string; stampPos: PageMark['pos']; stampWidth: number;
  range: string; margin: number;
}
const MARK_DEFAULT: MarkForm = {
  header: ['', '', ''], footer: ['', '', ''], hfSize: 8, hfColor: [0.2, 0.2, 0.2],
  numbers: true, numFormat: 'Page {page} of {pages}', numPos: 'bc',
  bates: false, batesPrefix: '', batesStart: '1', batesDigits: '6', batesPos: 'br',
  wm: false, wmText: 'FOR TENDER PURPOSES ONLY', wmSize: 54, wmAngle: 45, wmOpacity: 0.15, wmColor: [0.8, 0.1, 0.1], wmUnder: false,
  stamp: '', stampPos: 'tr', stampWidth: 140, range: '', margin: 24,
};

function buildMarks(f: MarkForm, stamps: StampDef[]): PageMark[] {
  const m: PageMark[] = [];
  const tx = (text: string, pos: PageMark['pos'], size = f.hfSize, extra: Partial<PageMark> = {}) => text.trim() && m.push({ kind: 'text', text, pos, size, color: f.hfColor, mx: f.margin, my: f.margin * 0.7, ...extra });
  (['tl', 'tc', 'tr'] as const).forEach((pos, i) => tx(f.header[i], pos));
  (['bl', 'bc', 'br'] as const).forEach((pos, i) => tx(f.footer[i], pos));
  if (f.numbers) tx(f.numFormat, f.numPos);
  if (f.bates) tx('{bates}', f.batesPos, f.hfSize, { bold: true, color: [0, 0, 0] });
  if (f.wm && f.wmText.trim()) m.push({ kind: 'text', text: f.wmText, pos: 'mc', size: f.wmSize, angle: f.wmAngle, opacity: f.wmOpacity, color: f.wmColor, bold: true, under: f.wmUnder });
  const st = stamps.find((s) => s.id === f.stamp);
  if (st?.design) m.push({ kind: 'stamp', design: st.design, pos: f.stampPos, width: f.stampWidth, mx: f.margin, my: f.margin });
  if (st?.image) {
    // a damaged saved picture (cut short, not base64) is said instead of the click doing nothing
    let image: Uint8Array | null = null;
    try { image = Uint8Array.from(atob(st.image.split(',')[1] || ''), (c) => c.charCodeAt(0)); } catch { /* below */ }
    if (!image?.length) throw new Error(t('The picture of the stamp "{name}" can\'t be read – add it again (Stamp).', { name: st.name }));
    m.push({ kind: 'image', image, pos: f.stampPos, width: f.stampWidth, mx: f.margin, my: f.margin });
  }
  return m;
}

function PosPick({ v, set }: { v: PageMark['pos']; set(p: PageMark['pos']): void }) {
  const all: PageMark['pos'][] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
  const name: Record<PageMark['pos'], string> = { tl: t('Top left'), tc: t('Top centre'), tr: t('Top right'), ml: t('Middle left'), mc: tc('place on the page', 'Centre'), mr: t('Middle right'), bl: t('Bottom left'), bc: t('Bottom centre'), br: t('Bottom right') };
  // (a picture of the page: its left is the left of the page, whichever way the window reads)
  return <span className="pospick ofpage">{all.map((p) => <button key={p} className={v === p ? 'on' : ''} onClick={() => set(p)} title={name[p]} aria-label={name[p]} />)}</span>;
}

function MarksDlg(p: Props & { batch: boolean }) {
  const [f, setF] = useState<MarkForm>(() => { try { return { ...MARK_DEFAULT, ...JSON.parse(localStorage.getItem('marks') || '{}') }; } catch { return MARK_DEFAULT; } });
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<OutMode>('suffix');
  const [suffix, setSuffix] = useState(' (stamped)');
  const [folder, setFolder] = useState('');
  const [res, setRes] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  useDropFiles((x) => { if (running) { p.toast(t('Not added – wait until it has finished.'), 'info'); return; } setFiles((y) => [...y, ...x.filter((z) => !y.includes(z))]); }, undefined, (t) => p.toast(t, 'info', undefined, 7000));
  const up = (patch: Partial<MarkForm>) => setF((x) => { const n = { ...x, ...patch }; try { localStorage.setItem('marks', JSON.stringify(n)); } catch { /* ok */ } return n; });
  const stamps = [...builtinStamps(stampWords(p.settings.stampWords)), ...(p.settings.stamps || [])];
  const onDoc = !p.batch && !!p.doc;
  const plan = planFor(p, files, mode, suffix, folder);
  // (a part of the page list that can't be used: named under the box, the button waits - D6; in a batch each
  // file has its own count, so only what is not understood)
  const listBad = !!rangeNote(f.range, onDoc ? p.doc!.pages.length : Number.MAX_SAFE_INTEGER);
  const go = async () => {
    if (listBad) return;
    // ({date} and {time} from one moment - a dialog left open over midnight)
    const now = new Date();
    const date = fmtDate(now, undefined, 'file');
    const time = fmtTime(now, { hour: '2-digit', minute: '2-digit' }, 'file');
    let marks: PageMark[];
    try { marks = buildMarks(f, stamps.map((s) => (s.design ? { ...s, design: { ...s.design, lines: s.design.lines.map((l) => ({ ...l, text: l.text.replace(/\{name\}/g, p.author).replace(/\{date\}/g, date).replace(/\{time\}/g, time) })) } } : s))); }
    catch (e) { p.toast(String((e as Error).message || e), 'err', undefined, 7000); return; }
    if (!marks.length) { p.toast(t('Nothing to add – fill in at least one mark.'), 'info'); return; }
    if (onDoc) {
      const doc = p.doc!;
      const rng = f.range.trim() ? parseRanges(f.range, doc.pages.length) : null;
      // (a list with none of this file's pages - "1–5" with a long dash, "99" - marked nothing
      // and said "Done")
      if (rng && !rng.length) { p.toast(t('No pages of this file in “{range}” (it has {n}) – e.g. 2-10.', { range: f.range.trim(), n: doc.pages.length }), 'err'); return; }
      const ctx = { file: doc.name.replace(/\.pdf$/i, ''), date, batesPrefix: f.batesPrefix, batesStart: batesNum(f.batesStart, 1), batesDigits: Math.min(15, batesNum(f.batesDigits, 6)), pages: rng ?? undefined };
      // (failed, or already running from a first click: no "Done", the dialog stays)
      const ok = await p.busy(t('Adding marks…'), async () => { await doc.markPages(marks, ctx); return true; });
      if (!ok) return;
      p.setDialog(null);
      p.toast(t('Done – these marks are now part of the pages (Ctrl+Z to undo).'), 'ok');
      return;
    }
    if (lock.current) return;
    lock.current = true;
    try {
      const pl = await startPlan(p, files, mode, suffix, folder, setRes);
      if (!pl) return;
      setRunning(true);
      let bates = batesNum(f.batesStart, 1), made = 0;
      for (const file of files) {
        const target = pl.out.get(file);
        if (!target) continue;
        setRes((r) => ({ ...r, [file]: t('working…') }));
        try {
          const n = await muBatch<number>('pageCountOf', fileArg(file));
          const rng = f.range.trim() ? parseRanges(f.range, n) : null;
          if (rng && !rng.length) { setRes((x) => ({ ...x, [file]: tn(n, 'left out: none of its {n} page is in “{range}”', 'left out: none of its {n} pages are in “{range}”', { range: f.range.trim() }) })); continue; }
          const r = await muBatchFile<{ bytes: FileRef; pages: number }>('batchMark', fileArg(file), marks, { file: baseName(file).replace(/\.pdf$/i, ''), date, batesPrefix: f.batesPrefix, batesStart: bates, batesDigits: Math.min(15, batesNum(f.batesDigits, 6)), pages: rng ?? undefined });
          bates += r.pages; // Bates numbers run on across the files (the pages marked)
          await gcc.commit(r.bytes.$file.path, target, { noBackup: mode !== 'replace' });
          made++;
          setRes((x) => ({ ...x, [file]: tn(r.pages, 'done – {n} page marked', 'done – {n} pages marked') }));
        } catch (e) { setRes((x) => ({ ...x, [file]: t('failed: {why}', { why: String((e as Error).message || e) }) })); }
      }
      p.toast(made === files.length ? tn(made, 'Stamped {n} file.', 'Stamped {n} files.') : tn(files.length, 'Stamped {made} of {n} file – the list says why not the others.', 'Stamped {made} of {n} files – the list says why not the others.', { made }), made === files.length ? 'ok' : 'info');
    } finally { setRunning(false); lock.current = false; }
  };
  return (
    <Modal title={onDoc ? t('Page numbers, headers & watermark') : t('Stamp & number files')} wide="xl" onClose={() => !running && p.setDialog(null)}
      sub={t('Fields: {page} {pages} {date} {file} {bates}. Marks become part of the page.', { page: '{page}', pages: '{pages}', date: '{date}', file: '{file}', bates: '{bates}' })}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Close')}</button><button className="btn primary" disabled={running || listBad || (!onDoc && (!files.length || !!plan.problem))} onClick={() => void go().catch(p.fail)}>{onDoc ? t('Apply to this file') : running ? t('Working…') : tn(files.length, 'Apply to {n} file', 'Apply to {n} files')}</button></>}>
      <div className="marks">
        <div className="mcol">
          <div className="mbox"><b>{t('Header')}</b><div className="hrow ofpage">{[0, 1, 2].map((i) => <input key={i} dir="auto" className="input sm" placeholder={[t('Left'), t('Centre'), t('Right')][i]} value={f.header[i]} onChange={(e) => { const h = f.header.slice() as MarkForm['header']; h[i] = e.target.value; up({ header: h }); }} />)}</div></div>
          <div className="mbox"><b>{t('Footer')}</b><div className="hrow ofpage">{[0, 1, 2].map((i) => <input key={i} dir="auto" className="input sm" placeholder={[t('Left'), t('Centre'), t('Right')][i]} value={f.footer[i]} onChange={(e) => { const h = f.footer.slice() as MarkForm['footer']; h[i] = e.target.value; up({ footer: h }); }} />)}</div>
            <div className="hrow"><span className="plab">{t('Size')}</span><NumIn className="input xs" min={1} max={144} value={f.hfSize} onChange={(v) => up({ hfSize: v })} /><span className="plab">{t('Margin')}</span><NumIn className="input xs" min={0} max={500} value={f.margin} onChange={(v) => up({ margin: v })} /><span className="faint">pt</span></div>
          </div>
          <div className="mbox"><label className="check"><input type="checkbox" checked={f.numbers} onChange={(e) => up({ numbers: e.target.checked })} /> <b>{t('Page numbers')}</b></label>
            <div className="hrow"><input className="input sm" value={f.numFormat} onChange={(e) => up({ numFormat: e.target.value })} /><PosPick v={f.numPos} set={(x) => up({ numPos: x })} /></div></div>
          <div className="mbox"><label className="check"><input type="checkbox" checked={f.bates} onChange={(e) => up({ bates: e.target.checked })} /> <b>{t('Bates numbers')}</b> <span className="faint">{t('(run on across files)')}</span></label>
            <div className="hrow"><span className="plab">{t('Prefix')}</span><input className="input xs" value={f.batesPrefix} onChange={(e) => up({ batesPrefix: e.target.value })} /><span className="plab">{t('Start')}</span><input className="input xs" value={f.batesStart} onChange={(e) => up({ batesStart: e.target.value })} /><span className="plab">{t('Digits')}</span><input className="input xs" value={f.batesDigits} onChange={(e) => up({ batesDigits: e.target.value })} /><PosPick v={f.batesPos} set={(x) => up({ batesPos: x })} /></div></div>
        </div>
        <div className="mcol">
          <div className="mbox"><label className="check"><input type="checkbox" checked={f.wm} onChange={(e) => up({ wm: e.target.checked })} /> <b>{t('Watermark')}</b></label>
            <input className="input sm" value={f.wmText} onChange={(e) => up({ wmText: e.target.value })} />
            <div className="hrow"><span className="plab">{t('Size')}</span><NumIn className="input xs" min={1} max={1000} value={f.wmSize} onChange={(v) => up({ wmSize: v })} /><span className="plab">{t('Angle')}</span><input className="input xs" type="number" value={f.wmAngle} onChange={(e) => up({ wmAngle: Number(e.target.value) || 0 })} />
              <span className="plab">{t('Opacity')}</span><select className="input xs" value={f.wmOpacity} onChange={(e) => up({ wmOpacity: Number(e.target.value) })}>{[0.08, 0.15, 0.25, 0.4, 0.6, 1].map((o) => <option key={o} value={o}>{Math.round(o * 100)}%</option>)}</select>
              <input type="color" value={hex(f.wmColor)} onChange={(e) => up({ wmColor: fromHex(e.target.value) })} /></div>
            <label className="check sm"><input type="checkbox" checked={f.wmUnder} onChange={(e) => up({ wmUnder: e.target.checked })} /> {t('Behind the page content')}</label>
          </div>
          <div className="mbox"><b>{t('Stamp on every page')}</b>
            <div className="hrow"><select className="input sm" value={f.stamp} onChange={(e) => up({ stamp: e.target.value })}><option value="">{t('— none —')}</option>{stamps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><PosPick v={f.stampPos} set={(x) => up({ stampPos: x })} /></div>
            <div className="hrow"><span className="plab">{t('Width')}</span><NumIn className="input xs" min={10} max={2000} value={f.stampWidth} onChange={(v) => up({ stampWidth: v })} /><span className="faint">pt</span></div>
          </div>
          <div className="mbox"><b>{t('Pages')}</b><input className="input sm pgrange" placeholder={t('All pages (or e.g. 2-10)')} value={f.range} onChange={(e) => up({ range: e.target.value })} /><RangeNote range={f.range} n={onDoc ? p.doc!.pages.length : Number.MAX_SAFE_INTEGER} /></div>
        </div>
      </div>
      {!onDoc && (
        <>
          <FileList files={files} setFiles={setFiles} locked={running} extra={(x) => <span className="faint res">{res[x] || ''}</span>} />
          <OutputChoice mode={mode} setMode={setMode} suffix={suffix} setSuffix={setSuffix} folder={folder} setFolder={setFolder} allowReplace locked={running} problem={files.length ? plan.problem : null} />
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- protect

function ProtectDlg(p: Props) {
  const doc = p.doc!;
  const [user, setUser] = useState('');
  const [owner, setOwner] = useState('');
  const [print, setPrint] = useState(true);
  const [copy, setCopy] = useState(true);
  const [edit, setEdit] = useState(false);
  const [notes, setNotes] = useState(true);
  const comma = /,/.test(user + owner);
  const go = async () => {
    // PDF permission bits: print 3 (+12 high quality), modify 4, copy 5, annotate 6, fill 9, extract 10, assemble 11
    let perm = 0xfffff0c0;
    if (print) perm |= (1 << 2) | (1 << 11);
    if (edit) perm |= (1 << 3) | (1 << 10);
    if (copy) perm |= (1 << 4) | (1 << 9);
    if (notes) perm |= (1 << 5) | (1 << 8);
    const target = await gcc.saveDialog({ title: t('Save the protected copy'), name: doc.name.replace(/\.pdf$/i, '') + ' (protected).pdf' });
    if (!target) return;
    // (over the open PDF itself or another open tab: that tab would still hold the old one - #25)
    const no = copyTargetRefused(target, doc.path, p.docs.map((x) => x.path).filter((x): x is string => !!x));
    if (no) { p.toast(no, 'err'); return; }
    const b = await p.busy(t('Protecting…'), () => doc.fileForSave({ password: { user, owner: owner || user, permissions: perm | 0 } }));
    if (!b) return;
    // (the target open in another program, or a read-only folder: said, and the temp copy goes)
    try { await gcc.commit(b, target, { noBackup: true }); }
    catch (e) { void gcc.dropTemp([b]); p.toast(t('Could not save the protected copy: {why}', { why: String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }), 'err', undefined, 9000); return; }
    p.setDialog(null);
    p.toast(t('Saved {name}', { name: baseName(target) }), 'ok');
  };
  return (
    <Modal title={t('Protect with a password')} onClose={() => p.setDialog(null)} sub={t('AES-256. Saved as a new file; this one stays as it is.')}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={(!user && !owner) || comma} onClick={() => void go().catch(p.fail)}>{t('Save protected copy…')}</button></>}>
      <div className="row"><label>{t('Password to open (leave empty: anyone can open, only the limits below apply)')}</label><input className="input" type="password" value={user} onChange={(e) => setUser(e.target.value)} /></div>
      <div className="row"><label>{t('Password to change the limits')}</label><input className="input" type="password" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder={t('(same as above)')} /></div>
      {comma && <p className="hint err">{t('A password can\'t contain a comma (,).')}</p>}
      <div className="row"><label>{t('Allow')}</label>
        <label className="check"><input type="checkbox" checked={print} onChange={(e) => setPrint(e.target.checked)} /> {t('Printing')}</label>
        <label className="check"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} /> {t('Copying text and pictures')}</label>
        <label className="check"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> {t('Comments and form filling')}</label>
        <label className="check"><input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> {t('Changing pages and content')}</label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- OCR (this file)

/** 95 s -> "2 min", 20 s -> "20 s" */
const fmtLeft = (ms: number) => (ms < 60000 ? Math.max(5, Math.round(ms / 5000) * 5) + ' s' : Math.round(ms / 60000) + ' min');

function OcrDlg(p: Props) {
  const doc = p.doc!;
  const given = (p.dialog as { pages?: number[] }).pages;
  const [which, setWhich] = useState<'all' | 'this' | 'range'>(given?.length ? 'range' : 'all');
  const [range, setRange] = useState(() => (given?.length ? toRanges(given) : ''));
  const listBad = which === 'range' && !!rangeNote(range, doc.pages.length); // (named under the box, the button waits - D6)
  const [lang, setLang] = useState<OcrLang>(ocrLangOf(p.settings.ocrLang));
  const [redo, setRedo] = useState(false);
  const [prog, setProg] = useState<string | null>(null);
  const stop = useRef(false);
  const started = useRef(false);
  const go = async () => {
    const cur = 0;
    const pages = which === 'all' ? [...doc.pages.keys()] : which === 'this' ? [cur] : parseRanges(range, doc.pages.length);
    if (!pages.length) { p.toast(t('No pages of this file in that list (it has {n}) – e.g. 1-5, 9.', { n: doc.pages.length }), 'err'); return; }
    // (busy from the first click on: Start stayed on while the pages were looked at, and a
    // second click read the whole file twice)
    if (started.current) return;
    started.current = true;
    setProg(t('Looking at the pages…'));
    stop.current = false;
    let done = 0, skipped = 0, words = 0;
    try {
      // pages that already have real text are left alone (a previous OCR layer counts too)
      const todo: number[] = [];
      for (const i of pages) {
        if (stop.current) break;
        // (redo: pages with real text are still left alone - an OCR copy over them made every
        // word come up twice in search and copy; only this app's own OCR layer is replaced)
        const st = await mu<'none' | 'ours' | 'text'>('ocrState', doc.id, i);
        if (st === 'text' || (st === 'ours' && !redo)) skipped++; else todo.push(i);
      }
      const t0 = Date.now();
      setProg(tn(todo.length, 'Reading {n} page…', 'Reading {n} pages…'));
      await ocrPages(doc.id, todo.map((i) => ({ i, w: doc.pages[i].w, h: doc.pages[i].h })), lang, async (i, w) => {
        // (the whole run is one undo step: Ctrl+Z once takes it all back, not page by page)
        if (w.length) { await doc.addTextLayer(i, w.map((x) => ({ text: x.text, box: x.box })), words > 0); words += w.length; }
        done++;
        const left = todo.length - done;
        const each = (Date.now() - t0) / done;
        setProg(left ? tn(todo.length, 'Read {done} of {n} page – about {time} left', 'Read {done} of {n} pages – about {time} left', { done, time: fmtLeft(each * left) }) : tn(todo.length, 'Read {done} of {n} page…', 'Read {done} of {n} pages…', { done }));
      }, () => stop.current);
      p.setDialog(null);
      p.toast(skipped ? tn(done, 'Text recognised on {n} page ({words} words), {skipped} already had text. Save to keep it.', 'Text recognised on {n} pages ({words} words), {skipped} already had text. Save to keep it.', { words, skipped }) : tn(done, 'Text recognised on {n} page ({words} words). Save to keep it.', 'Text recognised on {n} pages ({words} words). Save to keep it.', { words }), 'ok', undefined, 8000);
    } catch (e) { p.fail(e); setProg(null); } finally { started.current = false; }
  };
  return (
    <Modal title={t('Make scanned pages searchable')} onClose={() => { stop.current = true; p.setDialog(null); }}
      sub={t('Reads the page images (offline) and adds invisible text, so you can search, select and copy. The pages look exactly the same.')}
      actions={<><button className="btn" onClick={() => { stop.current = true; if (!prog) p.setDialog(null); }}>{prog ? t('Stop') : t('Cancel')}</button><button className="btn primary" disabled={!!prog || listBad} onClick={() => void go()}>{t('Start')}</button></>}>
      {prog ? <div className="prog"><span className="dot busy" /> {prog}</div> : (
        <>
          <div className="row"><label>{t('Pages')}</label>
            <div className="seg"><button className={which === 'all' ? 'on' : ''} onClick={() => setWhich('all')}>{t('All {n}', { n: doc.pages.length })}</button><button className={which === 'range' ? 'on' : ''} onClick={() => setWhich('range')}>{t('Some')}</button></div>
            {which === 'range' && <input className="input pgrange" placeholder={t('e.g. 1-5, 9')} value={range} onChange={(e) => setRange(e.target.value)} />}
            {which === 'range' && <RangeNote range={range} n={doc.pages.length} />}
          </div>
          <div className="row"><label>{t('Language')}</label><OcrLangs value={lang} onChange={(l) => { setLang(l); p.saveSettings({ ocrLang: l }); }} /></div>
          <label className="check"><input type="checkbox" checked={redo} onChange={(e) => setRedo(e.target.checked)} /> {t('Read again pages made searchable before (redo)')}</label>
          <p className="hint">{t('Several pages are read at once. The fewer languages are ticked, the faster.')}</p>
        </>
      )}
    </Modal>
  );
}

function BatchOcrDlg(p: Props) {
  const [files, setFiles] = useState<string[]>([]);
  const [lang, setLang] = useState<OcrLang>(ocrLangOf(p.settings.ocrLang));
  const [mode, setMode] = useState<OutMode>('suffix');
  const [suffix, setSuffix] = useState(' (searchable)');
  const [folder, setFolder] = useState('');
  const [res, setRes] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  const lock = useRef(false);
  useDropFiles((x) => { if (running) { p.toast(t('Not added – wait until it has finished.'), 'info'); return; } setFiles((y) => [...y, ...x.filter((z) => !y.includes(z))]); }, undefined, (t) => p.toast(t, 'info', undefined, 7000));
  const plan = planFor(p, files, mode, suffix, folder);
  const go = async () => {
    if (lock.current) return;
    lock.current = true;
    try {
      stop.current = false;
      const pl = await startPlan(p, files, mode, suffix, folder, setRes);
      if (!pl) return;
      setRunning(true);
      for (const f of files) {
        if (stop.current) break;
        const target = pl.out.get(f);
        if (!target) continue;
        const rid = 'bocr-' + Math.random().toString(36).slice(2);
        let mid = '';
        let made: string | null = null;
        // (a drawing engine that starts afresh meanwhile - a planned restart of a big one, or out of
        // memory - gets the file again: it isn't a tab, the tabs' reopening misses it; the rest of
        // the file failed "Document is not open")
        const off = onEngineRestart((c, kind) => { if (kind === 'render') return c.call('open', [rid, fileArg(f), undefined]).then(() => {}); });
        try {
          // both engines read the file from disk on demand
          mid = await muBatch<string>('batchOpen', fileArg(f));
          // open in every drawing engine: pages are read side by side and any engine may draw one
          const info = (await Promise.all(renderers.map((r) => r.call<{ pages: { w: number; h: number }[] }>('open', [rid, fileArg(f), undefined]))))[0];
          let done = 0, read = 0;
          const todo: number[] = [];
          for (let i = 0; i < info.pages.length; i++) {
            if (stop.current) break;
            if (!(await muBatch<boolean>('hasText', mid, i))) todo.push(i);
          }
          setRes((r) => ({ ...r, [f]: tn(todo.length, 'reading {n} page…', 'reading {n} pages…') }));
          await ocrPages(rid, todo.map((i) => ({ i, w: info.pages[i].w, h: info.pages[i].h })), lang, async (i, w) => {
            read++;
            setRes((r) => ({ ...r, [f]: t('page {k} of {total}…', { k: read, total: todo.length }) }));
            if (w.length) { await muBatch('addTextLayer', mid, i, w.map((x) => ({ text: x.text, box: x.box }))); done++; }
          }, () => stop.current);
          const cut = stop.current && read < todo.length;
          if (done) made = (await muBatchFile<FileRef>('save', mid, {})).$file.path;
          // (what happened: stopped, nothing found on the scans, or really nothing to do)
          else setRes((r) => ({ ...r, [f]: cut ? t('stopped – nothing written') : todo.length ? tn(todo.length, 'no words found on its {n} scanned page – nothing written', 'no words found on its {n} scanned pages – nothing written') : t('already searchable – nothing to do') }));
          // let go of the file before writing over it ("replace")
          await Promise.all(renderers.map((r) => r.call('close', [rid]).catch(() => {})));
          await muBatch('close', mid).catch(() => {});
          mid = '';
          if (made) {
            await gcc.commit(made, target, { noBackup: mode !== 'replace' });
            made = null;
            setRes((r) => ({ ...r, [f]: cut ? tn(done, 'done – {n} page read (stopped: {left} not read)', 'done – {n} pages read (stopped: {left} not read)', { left: todo.length - read }) : tn(done, 'done – {n} page read', 'done – {n} pages read') }));
          }
        } catch (e) { setRes((r) => ({ ...r, [f]: t('failed: {why}', { why: String((e as Error).message || e) }) })); }
        finally {
          off();
          await Promise.all(renderers.map((r) => r.call('close', [rid]).catch(() => {})));
          if (mid) await muBatch('close', mid).catch(() => {});
          if (made) void gcc.dropTemp([made]);
        }
      }
    } finally { setRunning(false); lock.current = false; }
  };
  return (
    <Modal title={t('Make files searchable (OCR)')} wide onClose={() => { stop.current = true; if (!running) p.setDialog(null); }} sub={t('Scanned pages get invisible text; pages that already have text are left alone.')}
      actions={<><button className="btn" onClick={() => { stop.current = true; if (!running) p.setDialog(null); }}>{running ? t('Stop') : t('Close')}</button><button className="btn primary" disabled={running || !files.length || !!plan.problem} onClick={() => void go().catch(p.fail)}>{running ? t('Working…') : t('Start')}</button></>}>
      <div className="row"><label>{t('Language')}</label><OcrLangs value={lang} disabled={running} onChange={setLang} /></div>
      <FileList files={files} setFiles={setFiles} locked={running} extra={(x) => <span className="faint res">{res[x] || ''}</span>} />
      <OutputChoice mode={mode} setMode={setMode} suffix={suffix} setSuffix={setSuffix} folder={folder} setFolder={setFolder} allowReplace locked={running} problem={files.length ? plan.problem : null} />
    </Modal>
  );
}

function BatchFlattenDlg(p: Props) {
  const [files, setFiles] = useState<string[]>([]);
  const [mode, setMode] = useState<OutMode>('suffix');
  const [suffix, setSuffix] = useState(' (flat)');
  const [folder, setFolder] = useState('');
  const [res, setRes] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  useDropFiles((x) => { if (running) { p.toast(t('Not added – wait until it has finished.'), 'info'); return; } setFiles((y) => [...y, ...x.filter((z) => !y.includes(z))]); }, undefined, (t) => p.toast(t, 'info', undefined, 7000));
  const plan = planFor(p, files, mode, suffix, folder);
  const go = async () => {
    if (lock.current) return;
    lock.current = true;
    try {
      const pl = await startPlan(p, files, mode, suffix, folder, setRes);
      if (!pl) return;
      setRunning(true);
      for (const f of files) {
        const target = pl.out.get(f);
        if (!target) continue;
        setRes((r) => ({ ...r, [f]: t('working…') }));
        try { const out = await muBatchFile<FileRef>('batchFlatten', fileArg(f)); await gcc.commit(out.$file.path, target, { noBackup: mode !== 'replace' }); setRes((r) => ({ ...r, [f]: t('done') })); }
        catch (e) { setRes((r) => ({ ...r, [f]: t('failed: {why}', { why: String((e as Error).message || e) }) })); }
      }
    } finally { setRunning(false); lock.current = false; }
  };
  return (
    <Modal title={t('Flatten files')} wide onClose={() => !running && p.setDialog(null)} sub={t('All markups and form fields are burnt into the pages.')}
      actions={<><button className="btn" disabled={running} onClick={() => p.setDialog(null)}>{t('Close')}</button><button className="btn primary" disabled={running || !files.length || !!plan.problem} onClick={() => void go().catch(p.fail)}>{tn(files.length, 'Flatten {n} file', 'Flatten {n} files')}</button></>}>
      <FileList files={files} setFiles={setFiles} locked={running} extra={(x) => <span className="faint res">{res[x] || ''}</span>} />
      <OutputChoice mode={mode} setMode={setMode} suffix={suffix} setSuffix={setSuffix} folder={folder} setFolder={setFolder} allowReplace locked={running} problem={files.length ? plan.problem : null} />
    </Modal>
  );
}

// ---------------------------------------------------------------- redaction search

function RedactSearchDlg(p: Props) {
  const doc = p.doc!;
  const [terms, setTerms] = useState('');
  const [found, setFound] = useState<{ page: number; rects: number[][] }[] | null>(null);
  const [mc, setMc] = useState(false);
  const [ww, setWw] = useState(true);
  const [cut, setCut] = useState(false);
  const find = async () => {
    const list = terms.split('\n').map((t) => t.trim()).filter(Boolean);
    type Hit = { page: number; rects: number[][] };
    const all: Hit[] = [];
    const n = doc.pages.length, PART = 200, MAX = 5000;
    let capped = false;
    // every hit: one search gives back at most 5,000 (everything after the 5,000th was left
    // unmarked under "Found 5,000") - a part with that many is searched again in halves
    const search = async (t: string, from: number, to: number): Promise<Hit[]> => {
      await doc.ensurePages(Array.from({ length: to - from }, (_, i) => from + i));
      const r = await renderers[0].call<Hit[]>('find', [doc.id, t, from, to, mc, ww]);
      if (r.length < MAX) return r;
      if (to - from <= 1) { capped = true; return r; }
      const mid = (from + to) >> 1;
      return [...(await search(t, from, mid)), ...(await search(t, mid, to))];
    };
    const ok = await p.busy(t('Searching…'), async (set) => {
      await doc.drawReady();
      for (const [k, term] of list.entries()) {
        for (let from = 0; from < n; from += PART) {
          if (n > PART) set(list.length > 1 ? t('Searching for {k} of {total}… page {page} of {n}', { k: k + 1, total: list.length, page: from + 1, n }) : t('Searching… page {page} of {n}', { page: from + 1, n }));
          all.push(...(await search(term, from, Math.min(n, from + PART))));
        }
      }
      return true;
    });
    // (a search that failed part-way is said as an error - not shown as the complete result)
    if (!ok) return;
    setFound(all);
    setCut(capped);
  };
  const mark = async () => {
    if (!found) return;
    const ok = await p.busy(t('Marking…'), () => doc.createMany(found.flatMap((h) => h.rects.map((r) => { const hgt = r[3] - r[1]; return { page: h.page, spec: { type: 'Redact' as const, rect: [r[0], r[1] + hgt * 0.15, r[2], r[3] - hgt * 0.15] as [number, number, number, number], redactFill: toolStyle('redact-area', p.settings.styles?.['redact-area']).redact ?? [0, 0, 0] } }; })), nt('Mark for redaction')));
    if (!ok) return;
    p.setDialog(null);
    p.toast(tn(found.length, '{n} place marked. Check them, then press Apply to remove them for good.', '{n} places marked. Check them, then press Apply to remove them for good.'), 'ok', undefined, 8000);
  };
  return (
    <Modal title={t('Find & mark for redaction')} onClose={() => p.setDialog(null)} sub={t('One word or phrase per line (names, phone numbers, amounts…).')}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button>{found ? <button className="btn primary" disabled={!found.length} onClick={() => void mark()}>{tn(found.length, 'Mark {n} place', 'Mark {n} places')}</button> : <button className="btn primary" disabled={!terms.trim()} onClick={() => void find()}>{t('Find')}</button>}</>}>
      <textarea className="input ta" rows={5} value={terms} onChange={(e) => { setTerms(e.target.value); setFound(null); }} autoFocus />
      <div className="hrow"><label className="check sm"><input type="checkbox" checked={mc} onChange={(e) => { setMc(e.target.checked); setFound(null); }} /> {t('Match case')}</label><label className="check sm"><input type="checkbox" checked={ww} onChange={(e) => { setWw(e.target.checked); setFound(null); }} /> {t('Whole words')}</label></div>
      {found && <p className="hint">{found.length ? (() => { const np = new Set(found.map((f) => f.page)).size; return tn(np, 'Found {found} on {n} page.', 'Found {found} on {n} pages.', { found: found.length }); })() : t('Nothing found. Scanned pages need OCR first.')}</p>}
      {found && cut && <p className="hint err">{t('A page has more than 5,000 of them: not all of that page\'s are listed. Mark these, apply, then search again.')}</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------- document properties

function PropsDlg(p: Props) {
  const doc = p.doc!;
  const [meta, setMeta] = useState<Record<string, string> | null>(null);
  // (properties that can't be read: said, instead of no dialog at all)
  useEffect(() => { mu<Record<string, string>>('getMeta', doc.id).then(setMeta).catch((e) => { p.fail(e); p.setDialog(null); }); }, []);
  if (!meta) return null;
  const pg = doc.pages[0] as typeof doc.pages[number] | undefined; // (a file with no pages)
  const size = (w: number, h: number) => `${Math.round((w / 72) * 25.4)} × ${Math.round((h / 72) * 25.4)} mm${paperName(w, h)}`;
  const save = async () => {
    try { await doc.setMeta({ Title: meta.Title, Author: meta.Author, Subject: meta.Subject, Keywords: meta.Keywords }); } catch (e) { p.fail(e); return; }
    p.setDialog(null);
  };
  return (
    <Modal title={t('Document properties')} wide onClose={() => p.setDialog(null)} actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" onClick={() => void save()}>{t('Save')}</button></>}>
      <div className="pgrid">
        <span>{t('File')}</span><span className="fn" dir="auto">{doc.path || doc.name}</span>
        <span>{t('Size')}</span><span>{ltr(sizeTxt(doc.size))}</span>
        <span>{t('Pages')}</span><span>{pg ? t('{n} – first page {size}', { n: doc.pages.length, size: size(pg.w, pg.h) }) : doc.pages.length}</span>
        <span>{t('Format')}</span><span>{doc.password ? (doc.hasForms ? t('{v}, password protected, has form fields', { v: meta.Version }) : t('{v}, password protected', { v: meta.Version })) : doc.hasForms ? t('{v}, has form fields', { v: meta.Version }) : meta.Version}</span>
        <span>{t('Made by')}</span><span>{meta.Creator || '—'}{meta.Producer ? ' / ' + meta.Producer : ''}</span>
        <span>{t('Created')}</span><span>{meta.CreationDate ? pdfDate(meta.CreationDate) : '—'}</span>
        <span>{t('Modified')}</span><span>{meta.ModDate ? pdfDate(meta.ModDate) : '—'}</span>
        {(['Title', 'Author', 'Subject', 'Keywords'] as const).map((k) => [<span key={k + 'l'}>{{ Title: t('Title'), Author: t('Author'), Subject: t('Subject'), Keywords: t('Keywords') }[k]}</span>, <input key={k} className="input sm" value={meta[k]} onChange={(e) => setMeta({ ...meta, [k]: e.target.value })} />])}
      </div>
    </Modal>
  );
}
function paperName(w: number, h: number) {
  const mm = [Math.round((Math.min(w, h) / 72) * 25.4), Math.round((Math.max(w, h) / 72) * 25.4)];
  const list: [string, number, number][] = [['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['Letter', 216, 279], ['Legal', 216, 356]];
  const f = list.find(([, a, b]) => Math.abs(a - mm[0]) <= 3 && Math.abs(b - mm[1]) <= 3);
  return f ? ' ' + (w > h ? t('({paper} landscape)', { paper: f[0] }) : t('({paper} portrait)', { paper: f[0] })) : '';
}

// ---------------------------------------------------------------- settings

/** Settings > Help > What's new: this version's notes, earlier versions folded away */
function WhatsNewDlg(p: Props & { back: boolean }) {
  const cur = p.info?.version || '';
  // (opened from Settings: closing goes back there)
  const close = () => p.setDialog(p.back ? { k: 'settings' } : null);
  const vs = noteVersions();
  const mine = notesOf(cur);
  // (a version whose notes are all the public build's own has none here: left out, not drawn as null)
  const older = vs.filter((v) => v !== cur && v.localeCompare(cur, undefined, { numeric: true }) < 0 && notesOf(v));
  return (
    <Modal title={t('What\'s new')} sub={t('Version {v}', { v: cur })} onClose={close} actions={<button className="btn primary" onClick={close}>{t('Close')}</button>}>
      {mine ? <WhatsNew groups={mine} /> : <p className="hint">{t('No notes for this version.')}</p>}
      {older.length > 0 && (
        <details className="wn-older">
          <summary>{t('Earlier versions')}</summary>
          {older.map((v) => <div key={v}><div className="wn-ver">{v}</div><WhatsNew groups={notesOf(v)!} compact /></div>)}
        </details>
      )}
    </Modal>
  );
}

/** Settings changed but not saved yet, kept while Licences or What's new is open (they take the
 *  dialog's place and come back to it - the typed name used to be lost); Save keeps them,
 *  Cancel drops them */
let settingsDraft: { author: string; wheelZoom: boolean; redactMarkups: boolean } | null = null;

function SettingsDlg(p: Props) {
  const [draft] = useState(() => { const d = settingsDraft; settingsDraft = null; return d; });
  const [author, setAuthor] = useState(draft?.author ?? (p.settings.author || p.info?.user || ''));
  // (the wheel too waits for Save: Cancel used to keep it)
  const [wheelZoom, setWheelZoom] = useState(draft?.wheelZoom ?? !!p.settings.wheelZoom);
  const [redactMarkups, setRedactMarkups] = useState(draft?.redactMarkups ?? !!p.settings.redactMarkups);
  const away = (d: Dialog) => { settingsDraft = { author, wheelZoom, redactMarkups }; p.setDialog(d); };
  return (
    <Modal title={t('Settings')} onClose={() => p.setDialog(null)} actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" onClick={() => { p.saveSettings({ author, wheelZoom, redactMarkups }); p.setDialog(null); }}>{t('Save')}</button></>}>
      <LangRow hasDoc={p.docs.length > 0} onAsk={() => p.A.requestLanguage()} />
      <div className="row"><label>{t('Your name (on comments and stamps)')}</label><input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} /></div>
      <div className="row"><label>{t('Mouse wheel')}</label>
        <div className="seg"><button className={!wheelZoom ? 'on' : ''} onClick={() => setWheelZoom(false)}>{t('Scrolls (Ctrl+wheel zooms)')}</button><button className={wheelZoom ? 'on' : ''} onClick={() => setWheelZoom(true)}>{t('Zooms (Alt+wheel scrolls)')}</button></div>
      </div>
      <div className="row"><label>{t('Redaction')}</label>
        <label className="check"><input type="checkbox" checked={redactMarkups} onChange={(e) => setRedactMarkups(e.target.checked)} /> {t('Also remove stamps, signatures and form fields under the black-out box')}</label>
      </div>
      <div className="row"><label>{t('Open PDFs with {app}', { app: APP_NAME })}</label>
        {p.info?.platform === 'linux' ? <>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={async () => { const r = await gcc.registerOpenWith(); p.toast(r.ok ? t('Done: PDFs now open in {app} (double-click).', { app: APP_NAME }) : r.msg ? t('Could not set it: {why}', { why: r.msg }) : t('Could not set it: refused'), r.ok ? 'ok' : 'err', undefined, 12000); }}>{t('Make it the default for PDFs')}</button>
          <p className="hint">{t('PDFs then open in {app} when double-clicked. To change it back: right-click a PDF → Open With → Other Application (or the system\'s Preferred Applications).', { app: APP_NAME })}</p>
        </> : <>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={async () => { const r = await gcc.registerOpenWith(); p.toast(r.ok ? t('Registered. Now right-click any PDF > Open with > Choose another app > {app} > tick “Always”.', { app: APP_NAME }) : r.msg ? t('Could not register: {why}', { why: r.msg }) : t('Could not register: Windows refused'), r.ok ? 'ok' : 'err', undefined, 12000); }}>{t('Add to Windows “Open with”')}</button>
          <p className="hint">{t('Windows lets only you pick the default app. After this, right-click a PDF → Open with → Choose another app → {app} → tick “Always use this app”.', { app: APP_NAME })}</p>
        </>}
      </div>
      <div className="row"><label>{t('Safety')}</label><p className="hint">{t('Every save writes a new file first and swaps it in, and keeps the previous version in the backups folder (last 40). Unsaved work is copied every 45 s and offered back after a crash.')}</p>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void gcc.openExternal(joinPath(p.info?.localDir || p.info?.dataDir || '', 'backups')).catch(p.fail)}>{t('Open backups folder')}</button>
      </div>
      <UpdatesSection toast={p.toast} />
      <ReportsRow onReport={() => void p.A.report()} onWhatsNew={() => away({ k: 'whatsnew', back: true })} />
      <PrivacyRow fail={p.fail} />
      <div className="row"><label>{t('About')}</label>
        <p className="hint">{t('{app} {v}. Built on open-source parts: Electron, PDFium, MuPDF, Tesseract, Mozilla\'s translation engine and others.', { app: APP_NAME, v: p.info?.version })}</p>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => away({ k: 'licences' })}>{t('Licences')}</button>
      </div>
    </Modal>
  );
}

/** what a problem report keeps of the text (reports.cjs) */
const REPORT_MAX = 20000;
/** Help > Report a problem: the person's words (+ the window as it was) to the reports folder */
function ReportDlg(p: Props & { shot: string | null }) {
  const [text, setText] = useState('');
  const [withShot, setWithShot] = useState(!!p.shot);
  const [sending, setSending] = useState(false);
  // (the public build sends reports anonymously: what the dialog says follows)
  const [anon, setAnon] = useState(false);
  useEffect(() => { void gcc.reportStatus().then((s) => setAnon(!!s.anon)).catch(() => {}); }, []);
  const send = async () => {
    setSending(true);
    try {
      const extra = { openFiles: p.docs.length };
      const st = await gcc.reportProblem(text.trim(), withShot, extra);
      p.setDialog(null);
      if (st.state === 'sent' && st.anon) p.toast(t('Sent anonymously - thank you.'), 'ok', undefined, 6000);
      else if (st.anon) p.toast(t('Saved on this PC - it is sent anonymously once the internet can be reached.'), 'info', undefined, 9000);
      else if (st.state === 'sent') p.toast(t('Thanks - your report is in the reports folder.'), 'ok', undefined, 6000);
      else if (st.state === 'nofolder') p.toast(t('Saved on this PC. Set an updates folder (Settings) to send reports.'), 'info', { label: t('Show'), run: () => void gcc.reportOpenQueue().catch(p.fail) }, 9000);
      else if (st.state === 'web' && st.issue) { void gcc.openLink(st.issue).catch(p.fail); p.toast(t('Saved on this PC. Your browser opens a new issue on GitHub with your text - press Submit there (needs a free GitHub account). Attach the screenshot from the saved report if it helps.'), 'info', { label: t('Show'), run: () => void gcc.reportOpenQueue().catch(p.fail) }, 12000); }
      else if (st.state === 'web') p.toast(t('Saved on this PC.'), 'info', { label: t('Show'), run: () => void gcc.reportOpenQueue().catch(p.fail) }, 9000);
      else p.toast(t('Saved on this PC. It goes to the reports folder next time the server can be reached.'), 'info', undefined, 9000);
    } catch (e) { p.fail(e); setSending(false); }
  };
  return (
    <Modal title={t('Report a problem')} sub={t('What went wrong, and what did you expect? The more exact, the faster it gets fixed.')}
      onClose={() => p.setDialog(null)}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={sending || (!text.trim() && !withShot)} onClick={() => void send()}>{sending ? t('Sending…') : t('Send report')}</button></>}>
      {/* (the reports keep 20,000 characters: said here, not cut off silently) */}
      <textarea className="input report-text" autoFocus maxLength={REPORT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('e.g. I dragged a highlight\'s end on page 3 and it jumped to the line below.')} />
      {text.length > REPORT_MAX * 0.9 && <p className="hint">{t('{n} of {max} characters', { n: fmtNum(text.length), max: fmtNum(REPORT_MAX) })}</p>}
      {p.shot && (
        <label className="report-shot">
          <input type="checkbox" checked={withShot} onChange={(e) => setWithShot(e.target.checked)} />
          <span>{t('Attach this picture of the window')}</span>
          <img src={p.shot} alt="" className={withShot ? '' : 'off'} />
        </label>
      )}
      {anon
        ? <p className="hint">{p.shot ? t('Sent anonymously to the developer\'s own receiver: your words, the picture if you keep it (it shows what is on screen), the app and Windows versions and the app\'s recent log - with your user name, PC name, file names and folders taken out. Never the PDF file itself. Settings › Help says more.') : t('Sent anonymously to the developer\'s own receiver: your words, the app and Windows versions and the app\'s recent log - with your user name, PC name, file names and folders taken out. Never the PDF file itself. Settings › Help says more.')}</p>
        : <p className="hint">{t('The report also includes the app version, Windows version, your Windows user name and the app\'s recent log (it can contain file names) - never the PDF itself.')}</p>}
    </Modal>
  );
}

/** "Need another language? Ask for it." (PLAN-I18N 2.6): Report a problem as a language request - one box,
 *  an optional note, no picture, no log. The first line is fixed in English (the receiver's list, the
 *  GitHub issue title and the company's reports folder read it): "Language request: <name>". */
/** what the public build sends of a language request: the fields anon.cjs keeps (tests/anon.test.ts) */
const PUBLIC_REQUEST_HINT = () => t('Sent without your name: your words, the app and Windows versions, the memory of the PC and the hour - no picture, no log.');
function LangRequestDlg(p: Props) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // (what goes with it, per build: the public build sends what anon.cjs keeps; the company build's
  // file in the reports folder also has the Windows user name and the PC name - PLAN-I18N A27)
  const [anon, setAnon] = useState(false);
  useEffect(() => { void gcc.reportStatus().then((s) => setAnon(!!s.anon)).catch(() => {}); }, []);
  const send = async () => {
    setSending(true);
    try {
      const which = name.trim();
      const text = `Language request: ${which}` + (note.trim() ? '\n' + note.trim() : '') + `\n(interface: ${lang()})`;
      const st = await gcc.reportProblem(text, false, { openFiles: p.docs.length, request: 'language', language: which.slice(0, 80) });
      p.setDialog(null);
      if (st.state === 'web' && st.issue) void gcc.openLink(st.issue).catch(p.fail);
      p.toast(st.state === 'sent' ? t('Thank you - your request was sent.') : st.state === 'web' && st.issue ? t('Thank you - a page opens in your browser to send your request (GitHub).') : t('Thank you - your request is saved on this PC and goes out with the next report.'), st.state === 'sent' ? 'ok' : 'info', undefined, 7000);
    } catch (e) { p.fail(e); setSending(false); }
  };
  return (
    <Modal title={t('Request a language')} onClose={() => p.setDialog(null)}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button><button className="btn primary" disabled={sending || !name.trim()} onClick={() => void send()}>{sending ? t('Sending…') : t('Send request')}</button></>}>
      <div className="row"><label>{t('Which language?')}</label><input className="input lang-req" autoFocus dir="auto" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="row"><label>{t('Anything to add (optional)')}</label><textarea className="input" dir="auto" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <p className="hint">{anon ? PUBLIC_REQUEST_HINT() : t('It goes to the reports folder with your Windows user name, the PC name and the app and Windows versions - no picture, no log.')}</p>
    </Modal>
  );
}

/** the licence of the app and of the open-source parts it's built on (THIRD-PARTY-NOTICES.txt) */
function LicencesDlg({ onClose }: { onClose(): void }) {
  const [text, setText] = useState(t('Loading…'));
  useEffect(() => { fetch('./THIRD-PARTY-NOTICES.txt').then((r) => (r.ok ? r.text() : Promise.reject(r.status))).then(setText).catch(() => setText(t('The licence file is missing from this copy.'))); }, []);
  return (
    <Modal title={t('Licences')} wide="xl" onClose={onClose} actions={<button className="btn primary" onClick={onClose}>{t('Close')}</button>}>
      <pre className="licences">{text}</pre>
    </Modal>
  );
}

// ---------------------------------------------------------------- crop

function CropDlg(p: Props & { page: number; rect: [number, number, number, number] }) {
  const doc = p.doc!;
  const go = async (which: 'this' | 'all' | 'sel') => {
    const pages = which === 'all' ? [...doc.pages.keys()] : which === 'sel' ? p.pageSel : [p.page];
    const ok = await p.busy(t('Cropping…'), async () => { await doc.crop(pages, p.rect); return true; });
    if (ok) p.setDialog(null);
  };
  const w = ((p.rect[2] - p.rect[0]) / 72) * 25.4, h = ((p.rect[3] - p.rect[1]) / 72) * 25.4;
  return (
    <Modal title={t('Crop')} sub={t('Keep {w} × {h} mm. Nothing is deleted – the rest is just hidden (Ctrl+Z to undo).', { w: Math.round(w), h: Math.round(h) })} onClose={() => p.setDialog(null)}
      actions={<><button className="btn" onClick={() => p.setDialog(null)}>{t('Cancel')}</button>{p.pageSel.length > 1 && <button className="btn" onClick={() => void go('sel')}>{t('Selected pages')}</button>}<button className="btn" onClick={() => void go('all')}>{t('All pages')}</button><button className="btn primary" onClick={() => void go('this')}>{t('This page')}</button></>} />
  );
}

// ---------------------------------------------------------------- table result

function TableDlg(p: Props & { rows: string[][]; page: number; rect: Rect; docId: string }) {
  const [saving, setSaving] = useState('');
  const once = useRef(false);
  // (the file the box was drawn on - not whichever is in front)
  const doc = p.docs.find((d) => d.id === p.docId) || null;
  const save = async () => {
    if (!doc || once.current) return;
    once.current = true;
    try { await save1(doc); } finally { once.current = false; }
  };
  const save1 = async (doc: PdfDoc) => {
    const base = doc.name.replace(/\.pdf$/i, '');
    const name = `${base} - page ${p.page + 1} table.xlsx`;
    let tf = await gcc.saveDialog({ title: t('Save the table as Excel'), name, path: doc.path ? joinPath(dirName(doc.path), name) : undefined, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (!tf) return;
    if (!/\.xlsx$/i.test(tf)) tf = /\.(pdf|docx?|xlsx?|csv)$/i.test(tf) ? tf.replace(/\.[^.\\/]+$/, '.xlsx') : tf + '.xlsx';
    if (doc.path && tf.toLowerCase() === doc.path.toLowerCase()) { p.toast(t('That is the PDF itself – choose another name.'), 'err'); return; }
    setSaving(t('Reading the area…'));
    try {
      const r = await exportArea(doc, p.page, p.rect, tf, ocrLangOf(p.settings.ocrLang), setSaving);
      p.setDialog(null);
      p.toast(r.scan ? t('Saved {name} – read with OCR: check the figures', { name: baseName(tf) }) : t('Saved {name}', { name: baseName(tf) }), 'ok', { label: t('Open'), run: () => void gcc.openExternal(tf!).catch(p.fail) }, 10000);
    } catch (e) {
      // (the engine could not: the table as shown here, as plain cells)
      try {
        await gcc.write(tf, writeXlsx([{ name: 'Table', rows: p.rows.map((r) => r.map(excelCell)) }]), { noBackup: true });
        p.setDialog(null);
        p.toast(t('Saved {name} as shown (the full reading failed: {why})', { name: baseName(tf), why: String((e as Error)?.message || e) }), 'info', { label: t('Open'), run: () => void gcc.openExternal(tf!).catch(p.fail) }, 10000);
      } catch (e2) { setSaving(''); p.fail(e2); }
    }
  };
  return (
    <Modal title={t('Table from page {n}', { n: p.page + 1 })} wide="xl" sub={t('Copied: {rows} rows × {cols} columns – paste into Excel. Save as Excel reads just this area like Export to Excel does: ruled columns, numbers as numbers, merged headings. Drag another box for the next table.', { rows: p.rows.length, cols: p.rows[0]?.length || 0 })} onClose={() => !saving && p.setDialog(null)}
      actions={<>{saving && <span className="hint grow">{saving}</span>}<button className="btn" disabled={!!saving} onClick={() => p.setDialog(null)}>{t('Close')}</button><button className="btn primary" disabled={!!saving || !doc} onClick={() => void save().catch(p.fail)}><Ico n="excel" size={15} /> {saving ? t('Saving…') : t('Save as Excel…')}</button></>}>
      <div className="tprev"><table><tbody>{p.rows.slice(0, 200).map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>
    </Modal>
  );
}

export { fmtLen, PT_M };

// ---------------------------------------------------------------- link the sheets

/** Link the sheets (PLAN 7.6): the text of every page is read (the drawing engines, page after page,
 *  nothing kept but the few words that can be sheet numbers), then the links and the Sheets group
 *  are written in one step. Stopped, or a page that can't be read: nothing is written. */
function SheetsDlg(p: Props) {
  const doc = p.doc!;
  const [links, setLinks] = useState(true);
  const [marks, setMarks] = useState(true);
  const [run, setRun] = useState<{ done: number; total: number; writing?: boolean } | null>(null);
  const stop = useRef(false);
  const going = useRef(false);
  // (the dialog gone - another tab, the file closed - ends the reading)
  useEffect(() => () => { stop.current = true; }, []);
  const go = async () => {
    if (going.current) return;
    going.current = true;
    stop.current = false;
    const total = doc.pages.length;
    let last = 0;
    setRun({ done: 0, total });
    try {
      const scan = await scanPages(doc, (done, t) => { const now = performance.now(); if (done === t || now - last > 80) { last = now; setRun({ done, total: t }); } }, () => stop.current);
      if (scan.failed) { p.setDialog(null); p.toast(t('Page {n} could not be read, so nothing was changed.', { n: scan.failed.page + 1 }), 'err', undefined, 9000); return; }
      if (scan.stopped || stop.current) { p.setDialog(null); p.toast(t('Stopped. Nothing was changed.'), 'info'); return; }
      const plan = planSheets(scan.pages);
      // (for the tests: what was read and found)
      (window as unknown as { __gccSheets?: unknown }).__gccSheets = { read: scan.pages.filter(Boolean).length, withText: scan.pages.filter((x) => x && x.text).length, sizes: [...new Set(scan.pages.filter(Boolean).map((x) => `${Math.round(x.w)}x${Math.round(x.h)}`))], marks: plan.marks.map((m) => m.page) };
      const noTx = noTextLine(plan.noText);
      // (one page: nothing to link to, whatever OCR would read on it)
      if (!plan.sheets) { p.setDialog(null); p.toast([nothingFoundText({ pages: total, withText: scan.pages.filter((x) => x && x.text).length }), total > 1 ? noTx : ''].filter(Boolean).join(' '), 'info', undefined, 10000); return; }
      const want = links ? plan.links : [];
      if (!want.length && !marks) { p.setDialog(null); p.toast([t('No references between sheets found. Nothing was changed.'), dupLine(plan.dups), noTx].filter(Boolean).join(' '), 'info', undefined, 8000); return; }
      setRun({ done: total, total, writing: true });
      const r = await doc.linkSheets(links ? want : null, marks ? plan.marks : null);
      p.setDialog(null);
      if (!r.pages) { p.toast([t('Nothing to link.'), noTx].filter(Boolean).join(' '), 'info', undefined, 8000); return; }
      const onPages = new Set(want.map((l) => l.page));
      const sheetsWithLinks = r.touched.filter((x) => onPages.has(x)).length;
      p.toast(doneText({ links: r.links, sheetsWithLinks, bookmarks: r.bookmarks, wantLinks: links, wantMarks: marks }, plan.noText, plan.dups), 'ok', {
        label: t('Undo'),
        run: () => { if (doc.canUndo && doc.undoName === 'Link the sheets') void doc.undo().catch(p.fail); else p.toast(t('Other changes were made since. Ctrl+Z steps back through them.'), 'info'); },
      }, 15000);
    } catch (e) {
      p.setDialog(null);
      p.fail(e);
    } finally {
      going.current = false;
      setRun(null);
    }
  };
  // (Escape or a click beside it while reading stops the reading; the dialog goes when it has)
  const close = () => { if (run) { stop.current = true; return; } p.setDialog(null); };
  return (
    <Modal title={t('Link the sheets')} onClose={close} sub={t('For a drawing set. Finds each sheet\'s number, then links every place that names another sheet. Ctrl+Z takes it all out again.')}
      actions={<>
        {run ? <button className="btn" disabled={!!run.writing} onClick={() => { stop.current = true; }}>{t('Cancel')}</button> : <button className="btn" onClick={close}>{t('Cancel')}</button>}
        <button className="btn primary" autoFocus disabled={!!run || (!links && !marks)} onClick={() => void go()}>{run ? t('Working…') : t('Start')}</button>
      </>}>
      <div className="row">
        <label className="check"><input type="checkbox" checked={links} disabled={!!run} onChange={(e) => setLinks(e.target.checked)} /> {t('Links between sheets')}</label>
        <label className="check"><input type="checkbox" checked={marks} disabled={!!run} onChange={(e) => setMarks(e.target.checked)} /> {t('Sheets bookmark group')}</label>
      </div>
      {run && (
        <div className="mprog">
          <div className="bar"><i style={{ width: `${Math.round((run.done / Math.max(1, run.total)) * 100)}%` }} /></div>
          <div className="faint" role="status" data-sheets-progress>{run.writing ? t('Writing the links…') : t('Reading page {k} of {total}…', { k: fmtNum(Math.min(run.total, run.done + 1)), total: fmtNum(run.total) })}</div>
        </div>
      )}
    </Modal>
  );
}
