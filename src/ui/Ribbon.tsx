// The ribbon: tabs of grouped tools.
import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Ico } from './icons';
import { TOOLS, PALETTE, NO_STYLE, BIG_SHEET_TEXT, css, hex, fromHex, type ToolId, type Style } from './tools';
import { baseName, dirName } from './api';
import type { PdfDoc } from './doc';
import type { Settings } from './App';
import type { SelItem } from './Viewer';
import { FMT_DEFAULTS } from './geom';
import type { RGB, AnnotData, AnnotSpec } from '../engine/mu';
import { markupName } from './Side';
import { EndsPicker } from './lineends';
import { t, tn, nt, td } from '../i18n';
import { OcrLangs } from './OcrLangs';

export type RibbonTab = 'file' | 'home' | 'comment' | 'measure' | 'edit' | 'organize' | 'protect' | 'ocr' | 'ai' | 'batch';

interface Props {
  tab: RibbonTab;
  setTab(t: RibbonTab): void;
  doc: PdfDoc | null;
  tool: ToolId;
  style: Style;
  A: Record<string, any>;
  setToolStyle(p: Partial<Style>): void;
  settings: Settings;
  saveSettings(p: Partial<Settings>): void;
  zoom: number;
  countGroup: string;
  setCountGroup(s: string): void;
  recent: string[];
  sel: SelItem[];
  /** the selected markups (their data): the Style group edits them while they are selected */
  selItems?: AnnotData[];
  editSel?(patch: Partial<AnnotSpec> | ((a: AnnotData) => Partial<AnnotSpec>)): void;
  /** filled with a function listing every button of every tab (the tool search reads it) */
  commands?: { current: (() => RibbonCmd[]) | null };
}

/** one button of the ribbon, wherever it is (for the tool search) */
export interface RibbonCmd {
  tab: RibbonTab;
  group: string;
  label: string;
  /** its tooltip */
  title: string;
  icon: string;
  /** a drawing / markup tool (else a command button or a check box) */
  tool?: ToolId;
  check?: boolean;
  on?: boolean;
  disabled: boolean;
}

/** the tab names in English (the tool search reads them too) */
export const TAB_EN: Record<RibbonTab, string> = { file: nt('File'), home: nt('Home'), comment: nt('Comment'), measure: nt('Measure'), edit: nt('Edit'), organize: nt('Organize'), protect: nt('Protect'), ocr: nt('OCR'), ai: nt('AI'), batch: nt('Batch') };
/** the tab names as shown, in the language of this run (the tab ids stay English) */
export const TAB_NAMES = Object.fromEntries(Object.entries(TAB_EN).map(([k, v]) => [k, td(v)])) as Record<RibbonTab, string>;

/** the buttons in a tab's content (walks the elements, nothing is drawn) */
function collect(node: ReactNode, tab: RibbonTab, group: string, out: RibbonCmd[]) {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) collect(n, tab, group, out); return; }
  if (!isValidElement(node)) return;
  const el = node as ReactElement<Record<string, any>>;
  const pr = el.props;
  if (el.type === Group) { collect(pr.children, tab, pr.label, out); return; }
  if (el.type === ChestButton) { out.push({ tab, group, label: nt('Tool Chest'), title: t('Tool Chest: your saved tools (style, colour, stamp)'), icon: 'chest', disabled: !!pr.disabled }); return; }
  if (el.type === FlattenButton) { out.push({ tab, group, label: nt('Flatten'), title: t('Burn markups into the page – selected ones, by kind, or everything'), icon: 'flatten', disabled: !!pr.disabled }); return; }
  if (el.type === 'button' && (pr['data-cmd'] || pr['data-tool'])) {
    const kids = Array.isArray(pr.children) ? pr.children : [pr.children];
    const ico = kids.find((k: unknown) => isValidElement(k) && (k as ReactElement<Record<string, any>>).type === Ico) as ReactElement<Record<string, any>> | undefined;
    out.push({ tab, group, label: pr['data-cmd'] || '', title: pr.title || '', icon: ico?.props.n || '', tool: pr['data-tool'], on: / on$/.test(pr.className || ''), disabled: !!pr.disabled });
    return;
  }
  if (el.type === 'label' && /rchk/.test(pr.className || '')) {
    const kids = Array.isArray(pr.children) ? pr.children : [pr.children];
    const input = kids.find((k: unknown) => isValidElement(k) && (k as ReactElement).type === 'input') as ReactElement<Record<string, any>> | undefined;
    // (the check box's text is a span holding its English in data-en: the label stays the English, the title is the shown text)
    const tx = kids.find((k: unknown) => isValidElement(k) && (k as ReactElement<Record<string, any>>).props['data-en']) as ReactElement<Record<string, any>> | undefined;
    const text = tx ? String(tx.props['data-en']) : kids.filter((k: unknown) => typeof k === 'string').join('').trim();
    if (input && text) out.push({ tab, group, label: text, title: pr.title || td(text), icon: 'check', check: true, on: !!input.props.checked, disabled: !!input.props.disabled });
    return;
  }
  if (pr && pr.children) collect(pr.children, tab, group, out);
}

/** a check box's text: its English is kept in data-en (the tool search names the command by it) */
const chkText = (en: string) => <span data-en={en}>{td(en)}</span>;

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="rgroup"><div className="rbtns">{children}</div><div className="rlabel">{td(label)}</div></div>
);

export function Ribbon(p: Props) {
  const { doc, A, tool } = p;
  const dis = !doc;
  // too narrow for everything (smaller screens, Windows scaling 125-175 %): the ribbon steps down -
  // tighter spacing, then big buttons as small rows of three, then icons only -
  // instead of hiding the right-hand groups off the edge
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // (the Style group's width depends on what is selected too: a line adds its ends)
  const styleKey = p.sel.length ? [...new Set((p.selItems || []).map((a) => a.type))].join() : '';
  // (a reset measures again from level 0 on the next draw: measured now, the old level's layout
  // would push the new one straight to the top level - the File pane came out icons only)
  const resetting = useRef(false);
  useLayoutEffect(() => { if (fit !== 0) { resetting.current = true; setFit(0); } }, [width, p.tab, tool, !!doc, p.settings.propsPanel, styleKey]);
  useLayoutEffect(() => {
    if (resetting.current) { resetting.current = false; return; }
    const el = ref.current;
    if (!el || fit >= 4 || el.scrollWidth <= el.clientWidth + 1) return;
    // (the tool's style is only left out when the right-hand panel shows it)
    setFit(fit === 2 && p.settings.propsPanel === false ? 4 : fit + 1);
  });
  const T = (id: ToolId, ic: string, label?: string, big = true) => (
    <button key={id} data-tool={id} data-cmd={label ?? TOOLS[id].label} className={(big ? 'rb big' : 'rb') + (tool === id ? ' on' : '')} disabled={dis} title={TOOLS[id].key ? t('{name} ({key}) – {hint}', { name: td(TOOLS[id].label), key: TOOLS[id].key!.toUpperCase(), hint: TOOLS[id].hint }) : t('{name} – {hint}', { name: td(TOOLS[id].label), hint: TOOLS[id].hint })} onClick={() => A.setTool(tool === id && id !== 'select' ? 'select' : id)}>
      <Ico n={ic} size={big ? 22 : 17} /><span>{td(label ?? TOOLS[id].label)}</span>
    </button>
  );
  // the tooltip always names the button (on small screens the ribbon shows icons only)
  const tip = (label: string, title?: string) => {
    // (what is said stays decided on the English: the label and title come in English, they are shown translated)
    const name = label.replace(/…$/, '');
    const shown = td(label).replace(/…$/, '');
    if (!title) return shown;
    if (/^(Ctrl|Shift|Alt|F\d)/.test(title)) return t('{name} ({shortcut})', { name: shown, shortcut: title });
    return title.toLowerCase().startsWith(name.toLowerCase()) ? td(title) : t('{name} – {title}', { name: shown, title: td(title) });
  };
  const B = (ic: string, label: string, run: () => unknown, opts: { big?: boolean; title?: string; disabled?: boolean; on?: boolean } = {}) => (
    <button key={label} data-cmd={label} className={(opts.big !== false ? 'rb big' : 'rb') + (opts.on ? ' on' : '')} disabled={opts.disabled ?? dis} title={tip(label, opts.title)} onClick={() => void run()}>
      <Ico n={ic} size={opts.big !== false ? 22 : 17} /><span>{td(label)}</span>
    </button>
  );
  const small = (ic: string, label: string, run: () => unknown, opts: { title?: string; disabled?: boolean; on?: boolean } = {}) => B(ic, label, run, { ...opts, big: false });

  const bodyOf = (tab: RibbonTab): ReactNode => {
  let body: ReactNode = null;
  switch (tab) {
    case 'file':
      body = (
        <div className="filepane">
          <div className="fcol">
            {B('open', nt('Open…'), A.open, { disabled: false, title: nt('Open PDF (Ctrl+O)') })}
            {B('image', nt('New from pictures…'), () => A.fromPictures(), { disabled: false, title: nt('Photos, scans (JPG, PNG, TIFF…) made into one PDF') })}
            {B('save', nt('Save'), A.save, { title: nt('Save (Ctrl+S)') })}
            {B('save', nt('Save as…'), A.saveAs, { title: nt('Save as (Ctrl+Shift+S)') })}
            {B('word', nt('Export to Word…'), A.exportWord, { title: nt('An editable Word document: paragraphs, tables, pictures (scanned pages are read with OCR)') })}
            {B('excel', nt('Export to Excel…'), A.exportExcel, { title: nt('The tables as real cells, numbers as numbers – bills of quantities joined across pages (scans read with OCR)') })}
            {B('table', nt('Table area to Excel…'), A.tableArea, { title: nt('A table on a drawing: drag a box around it and only that area goes to Excel') })}
            {B('snapshot', nt('Save as pictures…'), A.toPictures, { title: nt('Pages as PNG or JPG files') })}
            {B('print', nt('Print…'), A.print, { title: nt('Print (Ctrl+P)') })}
            {B('props', nt('Properties'), A.props)}
            {B('close', nt('Close'), A.close, { title: nt('Close this tab (Ctrl+W)') })}
            {B('gear', nt('Settings'), A.settings, { disabled: false })}
            {B('report', nt('Report a problem'), A.report, { disabled: false, title: nt('Tell us what went wrong: saved to the reports folder for fixing') })}
            {B('info', nt("What's new"), A.whatsNew, { disabled: false, title: nt('What changed in this version, in short') })}
          </div>
          <div className="frecent">
            <div className="rlabel left">{t('Recent files')}</div>
            {p.recent.length === 0 && <div className="faint">{t('Nothing yet.')}</div>}
            {p.recent.slice(0, 8).map((f) => (
              <button key={f} className="rec-file sm" onClick={() => { A.openPaths([f]); p.setTab('home'); }} title={f}>
                <Ico n="file" size={16} /><span className="nm">{baseName(f)}</span><span className="pt">{dirName(f)}</span>
              </button>
            ))}
          </div>
        </div>
      );
      break;
    case 'home':
      body = (
        <>
          <Group label={nt('File')}>{B('open', nt('Open'), A.open, { disabled: false })}{B('save', nt('Save'), A.save)}{B('print', nt('Print'), A.print)}</Group>
          <Group label={nt('Tools')}>{T('select', 'select', nt('Select'))}{T('hand', 'hand', nt('Hand'))}{T('snapshot', 'snapshot', nt('Snapshot'))}{T('zoom', 'zoomarea', nt('Zoom area'))}</Group>
          <Group label={nt('View')}>
            <div className="rstack">
              {small('zoomin', nt('Zoom in'), A.zoomIn, { title: 'Ctrl +' })}
              {small('zoomout', nt('Zoom out'), A.zoomOut, { title: 'Ctrl −' })}
            </div>
            <div className="rstack">
              {small('props', nt('Settings panel'), A.togglePanel, { title: nt('Show or hide the panel on the right with the settings of the selected markup or tool (F4)'), on: p.settings.propsPanel !== false })}
              {small('layers', nt('Layers'), A.layers, { title: nt("The file's layers (CAD layers): switch them on and off on screen, in print and in exports") })}
            </div>
            <div className="rstack">
              {small('fitw', nt('Fit width'), () => A.fit('width'), { title: 'Ctrl+2' })}
              {small('fitp', nt('Fit page'), () => A.fit('page'), { title: 'Ctrl+0' })}
            </div>
            <div className="rstack">
              {small('zoomarea', nt('Actual size'), () => A.setZoom(96 / 72), { title: 'Ctrl+1' })}
              <label className="rchk"><input type="checkbox" checked={!!p.settings.wheelZoom} onChange={(e) => p.saveSettings({ wheelZoom: e.target.checked })} /> {chkText(nt('Wheel zooms'))}</label>
            </div>
          </Group>
          <Group label={nt('Markup')}>{T('highlight', 'highlight')}{T('textbox', 'textbox')}{T('note', 'note', nt('Comment'))}{B('stamp', nt('Stamp'), A.stamps)}</Group>
          <Group label={nt('Pages')}>{B('rotr', nt('Rotate…'), () => A.rotateDlg(), { title: nt('Choose the pages to turn (all, this page, odd, even or typed) and which way') })}{B('insert', nt('Insert'), A.insertFile)}{B('delete', nt('Delete'), A.deletePages)}</Group>
          <Group label={nt('Find')}>{B('search', nt('Search'), A.find, { title: 'Ctrl+F' })}</Group>
          <Group label={nt('AI')}>{B('ai', nt('Ask AI'), () => A.ai('ask'), { title: nt('Ask Claude, ChatGPT or DeepSeek about this file – answers point to the pages') })}</Group>
        </>
      );
      break;
    case 'comment':
      body = (
        <>
          <Group label={nt('Text markup')}>
            {T('highlight', 'highlight')}
            <div className="rstack">{T('underline', 'underline', undefined, false)}{T('strike', 'strike', undefined, false)}{T('squiggly', 'squiggly', undefined, false)}</div>
            {T('area-highlight', 'areahl', nt('Area highlight'))}
          </Group>
          <Group label={nt('Text & comments')}>{T('note', 'note', nt('Comment'))}{T('textbox', 'textbox')}{T('callout', 'callout')}{T('typewriter', 'typewriter')}</Group>
          <Group label={nt('Drawing')}>
            <div className="rgrid">
              {T('rect', 'rect', undefined, false)}{T('ellipse', 'ellipse', undefined, false)}{T('line', 'line', undefined, false)}
              {T('arrow', 'arrow', undefined, false)}{T('polyline', 'polyline', undefined, false)}{T('polygon', 'polygon', undefined, false)}
            </div>
            {T('cloud', 'cloud')}{T('pencil', 'pencil')}
          </Group>
          {/* (a stamp from a page: Stamp > From a page, and Find a tool - a fourth button here pushed
              the Style group off the ribbon at 1600 px) */}
          <Group label={nt('Stamp & sign')}>{B('stamp', nt('Stamp'), A.stamps)}{B('signature', nt('Signature'), A.signature)}{B('image', nt('Image'), A.image)}</Group>
          <StyleFor p={p} />
          <Group label={nt('Manage')}>
            <ChestButton settings={p.settings} A={A} disabled={dis} />
            <FlattenButton A={A} disabled={dis} hasSel={p.sel.length > 0} />
            <div className="rstack">
              <label className="rchk" title={t('Stay in the tool after placing a markup')}><input type="checkbox" checked={!!p.settings.keepTool} onChange={(e) => p.saveSettings({ keepTool: e.target.checked })} /> {chkText(nt('Keep tool'))}</label>
              {small('copy', nt('Copy to pages'), A.copyToPages, { disabled: dis || !p.sel.length || (doc?.pages.length ?? 0) < 2, title: nt('Copy the selected stamp or markups onto other pages - all of them or some (same spot from the nearest corner)') })}
            </div>
          </Group>
        </>
      );
      break;
    case 'measure':
      body = (
        <>
          <Group label={nt('Scale')}>{T('m-calibrate', 'calibrate', nt('Calibrate'))}{B('length', nt('Scale'), A.scale, { title: nt('Set the drawing scale (1:50, 1:100…) for this page or all pages') })}{T('m-viewport', 'viewport', nt('Viewport'))}</Group>
          <Group label={nt('Measure')}>{T('m-length', 'length', nt('Length'))}{T('m-polylength', 'polylength', nt('Polylength'))}{T('m-area', 'area', nt('Area'))}{T('m-angle', 'angle', nt('Angle'))}</Group>
          <Group label={nt('Count')}>
            {T('m-count', 'count', nt('Count'))}{B('search', nt('By tag…'), A.countByTag, { title: nt('Count by tag: the tags written on the drawing (door marks D01, D02…) found in its text and counted in one go') })}
            <div className="rstack">
              <span className="rlab">{t('Counting')}</span>
              <input className="input sm" value={p.countGroup} onChange={(e) => p.setCountGroup(e.target.value)} title={t('Name of what you are counting (e.g. Doors D1). Each name is counted separately.')} />
            </div>
          </Group>
          <Group label={nt('Labels')}>
            <LabelSize A={A} doc={p.doc} n={(p.selItems || []).filter((a) => p.sel.some((x) => x.page === a.page && x.id === a.id) && a.kind?.startsWith('measure-') && a.kind !== 'measure-count' && !a.locked).length} />
            <div className="rstack">
              <span className="rlab">{t('Decimals (m)')}</span>
              <select className="input xs" value={String(p.style.fmt?.dm ?? FMT_DEFAULTS.dm)} onChange={(e) => p.setToolStyle({ fmt: { ...(p.style.fmt || {}), dm: Number(e.target.value) } })} title={t('Decimals in metres for new measurements (millimetres, m², unit: side panel). Measurements already made: select them, then change it in the side panel.')}>
                {[0, 1, 2, 3, 4].map((k) => <option key={k} value={String(k)}>{k}</option>)}
              </select>
            </div>
          </Group>
          <Group label={nt('Snap')}>{B('magnet', (p.settings.snap ?? true) ? nt('Snap on') : nt('Snap off'), A.toggleSnap, { on: p.settings.snap ?? true, disabled: false, title: nt('Snap to line ends, middles, lines, markup corners and square to the line you come from (⊥) (F9). Hold Ctrl while clicking to skip it once.') })}{B('ortho', p.settings.ortho ? nt('Ortho on') : nt('Ortho off'), A.toggleOrtho, { on: !!p.settings.ortho, disabled: false, title: nt('Ortho (F8): lines and corners go straight - 0, 45 or 90° - without holding Shift') })}{B('crosshair', nt('Crosshair'), A.toggleCross, { on: !!p.settings.cross, disabled: false, title: nt('Crosshair (F6): lines across the view through the pointer - to line points up') })}{B('loupe', nt('Magnifier'), A.toggleLoupe, { on: !!p.settings.loupe, disabled: false, title: nt('Magnifier (F7): a loupe beside the pointer shows the exact point a click puts down, magnified') })}{p.settings.loupe ? <label className="rsmall" title={t('How much the magnifier enlarges')}>×<select value={p.settings.loupeZoom ?? 3} onChange={(e) => A.loupeZoom(Number(e.target.value))}>{[2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select></label> : null}</Group>
          <StyleFor p={p} />
          <Group label={nt('Results')}>{B('count', nt('Totals'), A.totals, { title: nt('Counts and measurement totals of this file, in a panel on the left (by name, kind and page)') })}{B('excel', nt('To Excel'), A.exportMeasurements, { title: nt('Save every measurement and count of this file to Excel') })}</Group>
        </>
      );
      break;
    case 'edit':
      body = (
        <>
          <Group label={nt('Text')}>{T('edit-text', 'edittext', nt('Edit text'))}{T('typewriter', 'typewriter', nt('Add text'))}{B('image', nt('Add image'), A.image)}</Group>
          <Group label={nt('Links')}>{T('link', 'link', nt('Link'))}{B('linksheets', nt('Link the sheets'), A.linkSheets, { title: nt('For a drawing set: links every "see A-301" to that sheet and adds a Sheets group of bookmarks. One Ctrl+Z takes it all out again') })}
            <label className="rchk" title={t('A faint blue mark on every link, so you can see what is linked. On screen only: never printed or saved.')}><input type="checkbox" checked={p.settings.linkMarks ?? true} onChange={(e) => p.saveSettings({ linkMarks: e.target.checked })} /> {chkText(nt('Show link marks'))}</label></Group>
          <Group label={nt('Redact')}>{T('redact-area', 'redact', nt('Mark area'))}{T('redact-text', 'redacttext', nt('Mark text'))}{B('search', nt('Find & mark'), A.redactSearch, { title: nt('Find words (names, amounts…) and mark them all for redaction') })}{B('apply', nt('Apply'), A.applyRedactions, { title: nt('Remove everything under the redaction marks for good') })}</Group>
          <Group label={nt('Page marks')}>{B('number', nt('Numbers & headers'), () => A.marks(false), { title: nt('Page numbers, headers/footers, Bates numbers, watermark or stamp on every page') })}</Group>
          <Group label={nt('Flatten')}><FlattenButton A={A} disabled={dis} hasSel={p.sel.length > 0} /></Group>
        </>
      );
      break;
    case 'organize':
      body = (
        <>
          <Group label={nt('Insert')}>{B('insert', nt('From file'), A.insertFile, { title: nt('Pages of another open file, or of a file on disk') })}{B('replace', nt('Replace'), A.replacePages, { title: nt('Swap pages of this file for pages of another (revised sheets): bookmarks and links keep pointing at them') })}{B('blank', nt('Blank page'), A.insertBlank)}{B('duplicate', nt('Duplicate'), A.duplicate)}</Group>
          <Group label={nt('Pages')}>{B('rotl', nt('Rotate left'), () => A.rotate(270))}{B('rotr', nt('Rotate right'), () => A.rotate(90))}{B('rotr', nt('Rotate…'), () => A.rotateDlg(), { title: nt('Choose the pages to turn (all, this page, odd, even or typed) and which way') })}{B('delete', nt('Delete'), A.deletePages)}{B('crop', nt('Crop'), A.crop)}</Group>
          <Group label={nt('Out')}>{B('extract', nt('Extract'), A.extract, { title: nt('Save the selected pages (or this page) as a new PDF') })}{B('split', nt('Split'), A.split)}{B('snapshot', nt('Pictures'), A.toPictures, { title: nt('Save pages as PNG or JPG pictures') })}</Group>
          <Group label={nt('Combine')}>{B('merge', nt('Merge files'), A.merge, { disabled: false })}</Group>
          <div className="rnote">{t('Select pages in the Pages panel (Ctrl/Shift+click) to work on several at once; drag them to reorder.')}</div>
        </>
      );
      break;
    case 'protect':
      body = (
        <>
          <Group label={nt('Password')}>{B('lock', nt('Protect'), A.protect, { title: nt('Open password and permissions') })}{B('unlock', nt('Remove'), A.removePassword)}</Group>
          <Group label={nt('Redact')}>{T('redact-area', 'redact', nt('Mark area'))}{T('redact-text', 'redacttext', nt('Mark text'))}{B('apply', nt('Apply'), A.applyRedactions)}</Group>
          <Group label={nt('Clean')}>{B('sanitize', nt('Remove hidden info'), A.sanitize, { title: nt('Save a copy without author/title data, scripts and unused content') })}{B('props', nt('Properties'), A.props)}</Group>
        </>
      );
      break;
    case 'ocr':
      body = (
        <>
          <Group label={nt('Recognise')}>{B('ocr', nt('Make searchable'), A.ocr, { title: nt('Read scanned pages and add invisible, searchable text') })}{T('ocr-area', 'readarea', nt('Read area'))}</Group>
          <Group label={nt('Tables')}>{T('table', 'table', nt('Table to Excel'))}</Group>
          <Group label={nt('Language')}>
            <div className="rstack">
              <OcrLangs className="rib" value={p.settings.ocrLang} onChange={(l) => p.saveSettings({ ocrLang: l })} />
              <span className="faint">{t('Offline – nothing leaves the PC')}</span>
            </div>
          </Group>
        </>
      );
      break;
    case 'ai':
      body = (
        <>
          <Group label={nt('Ask')}>{B('ai', nt('Ask about this file'), () => A.ai('ask'), { title: nt('Questions about the open PDF; answers cite the pages (Claude, ChatGPT or DeepSeek)') })}</Group>
          <Group label={nt('Translate')}>{B('translate', nt('Translate'), () => A.ai('translate'), { title: nt('Translate this page, selected pages or the whole file (English, Arabic and more)') })}</Group>
          <Group label={nt('Set up')}>{B('key', nt('AI keys'), () => A.ai('setup'), { disabled: false, title: nt('API keys for Claude / ChatGPT / DeepSeek (stored encrypted on this PC)') })}</Group>
        </>
      );
      break;
    case 'batch':
      body = (
        <>
          <Group label={nt('Files')}>{B('compress', nt('Reduce size'), A.compress, { disabled: false })}{B('merge', nt('Merge'), A.merge, { disabled: false })}{B('split', nt('Split'), A.split)}</Group>
          <Group label={nt('Marks')}>{B('stamp', nt('Stamp & number'), () => A.marks(true), { disabled: false, title: nt('Page numbers, Bates, headers, watermark or a stamp on many files at once') })}</Group>
          <Group label={nt('Text')}>{B('ocr', nt('Make searchable'), A.batchOcr, { disabled: false })}</Group>
          <Group label={nt('Markups')}>{B('flatten', nt('Flatten files'), A.batchFlatten, { disabled: false })}</Group>
        </>
      );
      break;
  }
  return body;
  };
  const body = bodyOf(p.tab);
  if (p.commands) p.commands.current = () => {
    const out: RibbonCmd[] = [];
    for (const t of Object.keys(TAB_NAMES) as RibbonTab[]) collect(bodyOf(t), t, t === 'file' ? nt('File') : '', out);
    return out;
  };
  // (level 3 leaves the Style group out - not while the right-hand panel is closed: then it is
  // the only place to change the selected markups)
  return <div ref={ref} className={'ribbon' + (p.tab === 'file' ? ' file' : '') + [1, 2, 3, 4].filter((n) => n <= fit && !(n === 3 && p.settings.propsPanel === false)).map((n) => ' fit' + n).join('')}>{body}</div>;
}

function Swatch({ c, on, onPick, none }: { c: RGB | null; on: boolean; onPick(): void; none?: boolean }) {
  return <button className={'sw' + (on ? ' on' : '') + (none ? ' none' : '')} style={{ background: none ? undefined : css(c) }} onClick={onPick} title={none ? t('None') : hex(c)} />;
}

/**
 * A pop-up under its button, laid over everything (fixed to the window). Inside the ribbon - 98 px
 * high, its overflow hidden - a pop-up placed in the flow was cut off at the ribbon's edge:
 * Flatten "Everything", most of the Tool Chest and the custom colour could not be reached.
 * It closes when the mouse leaves it, and when anything under it scrolls or the window changes
 * size (it would no longer be by its button).
 */
function Pop({ anchor, className, close, children }: { anchor: React.RefObject<HTMLElement | null>; className: string; close(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect(), el = ref.current;
    if (!a || !el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    // below the button; above it when there is no room below
    let top = a.bottom + 3;
    if (top + h > window.innerHeight - 6 && a.top - 3 - h >= 6) top = a.top - 3 - h;
    setPos({ left: Math.max(6, Math.min(a.left, window.innerWidth - w - 6)), top: Math.max(6, Math.min(top, window.innerHeight - h - 6)) });
  }, []);
  const now = useRef(close);
  now.current = close;
  useEffect(() => {
    const off = (e: Event) => { if (!(e.target instanceof Node && ref.current?.contains(e.target))) now.current(); };
    // (a click anywhere else closes it too - not on its own button, which opens and closes it)
    const away = (e: PointerEvent) => { if (e.target instanceof Node && !ref.current?.contains(e.target) && !anchor.current?.contains(e.target)) now.current(); };
    const shut = () => now.current();
    window.addEventListener('scroll', off, true);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', shut);
    return () => { window.removeEventListener('scroll', off, true); window.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', shut); };
  }, []);
  return (
    <div ref={ref} className={className + ' float'} style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      // (not while Windows' colour picker from "More…" is open: the mouse going into it left the
      // pop-up, which closed and took the picker's colour with it)
      onMouseLeave={() => { const a = document.activeElement; if (a instanceof HTMLInputElement && a.type === 'color' && ref.current?.contains(a)) return; close(); }}>
      {children}
    </div>
  );
}

export function ColorPick({ value, onChange, allowNone, title }: { value: RGB | null; onChange(c: RGB | null): void; allowNone?: boolean; title: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <span className="cpick">
      <button ref={btn} className="cbtn" title={title} onClick={() => setOpen(!open)}>
        <span className={'cchip' + (value ? '' : ' none')} style={{ background: value ? css(value) : undefined }} />
        <Ico n="chev" size={12} />
      </button>
      {open && (
        <Pop anchor={btn} className="cpop" close={() => setOpen(false)}>
          <div className="cgrid">
            {allowNone && <Swatch c={null} none on={!value} onPick={() => { onChange(null); setOpen(false); }} />}
            {PALETTE.map((c, i) => <Swatch key={i} c={c} on={!!value && hex(value) === hex(c)} onPick={() => { onChange(c); setOpen(false); }} />)}
          </div>
          <label className="cmore">{t('More…')} <input type="color" value={hex(value) || '#000000'} onChange={(e) => onChange(fromHex(e.target.value))} /></label>
        </Pop>
      )}
    </span>
  );
}

/** what the Style group offers */
type StyleKind = { textish: boolean; fillable: boolean; lineish: boolean; cloud: boolean; markup: boolean; picture?: boolean };
const kindOfTool = (tool: ToolId): StyleKind => ({
  textish: tool === 'textbox' || tool === 'callout' || tool === 'typewriter',
  // (not a text box or callout: their box has one colour, no fill - a Fill here did nothing)
  fillable: ['rect', 'ellipse', 'polygon', 'cloud', 'm-area', 'm-rectarea', 'm-count'].includes(tool),
  lineish: ['line', 'arrow', 'polyline', 'm-length'].includes(tool),
  cloud: ['rect', 'ellipse', 'polygon', 'cloud', 'm-area', 'm-rectarea', 'm-count'].includes(tool),
  markup: false,
});
const kindOfMarkup = (t: string): StyleKind => ({
  textish: t === 'FreeText',
  fillable: ['Square', 'Circle', 'Polygon'].includes(t), // (a text box has its box colour, no fill)
  lineish: t === 'Line' || t === 'PolyLine',
  cloud: ['Square', 'Circle', 'Polygon'].includes(t),
  markup: ['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Text'].includes(t),
  // (a stamp, signature or picture keeps its own colours: only how see-through it is)
  picture: t === 'Stamp',
});

/**
 * The Style group: the tool's style for what you draw next - or, while markups are selected, the
 * selected ones themselves (as the side panel; a closed side panel left no way to change them)
 */
function StyleFor({ p }: { p: Props }) {
  // (the selection as it is now: its data can be a moment behind)
  const items = (p.selItems || []).filter((a) => p.sel.some((x) => x.page === a.page && x.id === a.id) && a.type !== 'Redact' && a.type !== 'Widget');
  if (items.length && p.editSel) {
    const a = items[0];
    const style: Style = {
      ...p.style, color: (a.color ?? null) as RGB | null, fill: (a.ic ?? null) as RGB | null, width: a.bw ?? 0, opacity: a.opacity ?? 1, dash: !!a.dash,
      cloudy: a.cloudy || 0, fontSize: a.font?.size ?? 11, fontColor: (a.font?.color ?? [0, 0, 0]) as RGB, le: (a.le as [string, string] | undefined) ?? ['None', 'None'],
    };
    const edit = p.editSel;
    const set = (s: Partial<Style>) => {
      const out: Partial<AnnotSpec> = {};
      if ('color' in s) out.color = s.color;
      if ('fill' in s) out.ic = s.fill;
      if ('width' in s) out.bw = s.width;
      if ('opacity' in s) out.opacity = s.opacity;
      if ('dash' in s) out.dash = s.dash;
      if ('cloudy' in s) out.cloudy = s.cloudy;
      if ('le' in s) out.le = s.le;
      if ('fontSize' in s || 'fontColor' in s) {
        // each text keeps its own font, size or colour - only what was changed is the same for all
        edit((x) => ({ ...out, font: { size: s.fontSize ?? x.font?.size ?? 11, color: s.fontColor ?? x.font?.color ?? [0, 0, 0], family: x.font?.family, bold: !!x.font?.bold, italic: !!x.font?.italic } }));
        return;
      }
      edit(out);
    };
    const label = items.length === 1 ? markupName(a) : tn(items.length, '{n} markup', '{n} markups');
    return <StyleGroup style={style} kind={kindOfMarkup(a.type)} label={t('Selected – {name}', { name: label })} set={set} disabled={items.every((x) => x.locked)} title={t('Changes the selected markups')} />;
  }
  if (NO_STYLE.includes(p.tool)) return <StyleGroup style={p.style} kind={kindOfTool(p.tool)} label={t('Style')} set={() => {}} disabled title={t('Select a markup to change its style here (or pick a drawing tool)')} />;
  return <StyleGroup style={p.style} kind={kindOfTool(p.tool)} label={t('Style – {name}', { name: td(TOOLS[p.tool].label) })} set={p.setToolStyle} title={t('For what you draw next')} />;
}

function StyleGroup({ style, kind, label, set, disabled, title }: { style: Style; kind: StyleKind; label: string; set(p: Partial<Style>): void; disabled?: boolean; title?: string }) {
  const { textish, fillable, lineish } = kind;
  // (the lists always hold the value it has now - a measured length's 0.36 pt, an area's 55 %)
  const widths = [...new Set([0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, style.width])].sort((x, y) => x - y);
  const opacities = [...new Set([1, 0.8, 0.6, 0.5, 0.4, 0.25, style.opacity])].sort((x, y) => y - x);
  const sizes = [...new Set([6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72, style.fontSize])].sort((x, y) => x - y);
  return (
    <fieldset className="rgroup stylegrp" disabled={disabled} title={title}>
      <div className="rbtns style">
        <div className="rstack">
          {!kind.picture && <span className="srow"><span className="rlab">{textish ? t('Box') : t('Colour')}</span><ColorPick value={style.color} onChange={(c) => set({ color: c })} allowNone={textish} title={t('Line / markup colour')} /></span>}
          {fillable && <span className="srow"><span className="rlab">{t('Fill')}</span><ColorPick value={style.fill} onChange={(c) => set({ fill: c })} allowNone title={t('Fill colour')} /></span>}
          {textish && <span className="srow"><span className="rlab">{t('Text')}</span><ColorPick value={style.fontColor} onChange={(c) => set({ fontColor: c || [0, 0, 0] })} title={t('Text colour')} /></span>}
        </div>
        <div className="rstack">
          {!kind.markup && !kind.picture && <span className="srow"><span className="rlab">{t('Width')}</span>
            <select className="input xs" value={style.width} onChange={(e) => set({ width: Number(e.target.value) })}>{widths.map((w) => <option key={w} value={w}>{+w.toFixed(2)} pt</option>)}</select>
          </span>}
          <span className="srow"><span className="rlab">{t('Opacity')}</span>
            <select className="input xs" value={style.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })}>{opacities.map((w) => <option key={w} value={w}>{Math.round(w * 100)}%</option>)}</select>
          </span>
          {textish && <span className="srow"><span className="rlab">{t('Size')}</span>
            <select className="input xs" value={style.fontSize} title={BIG_SHEET_TEXT} onChange={(e) => set({ fontSize: Number(e.target.value) })}>{sizes.map((w) => <option key={w} value={w}>{+w.toFixed(2)} pt</option>)}</select>
          </span>}
        </div>

        <div className="rstack">
          {!kind.markup && !kind.picture && <label className="rchk"><input type="checkbox" checked={style.dash} onChange={(e) => set({ dash: e.target.checked })} /> {t('Dashed')}</label>}
          {kind.cloud && !textish && <label className="rchk"><input type="checkbox" checked={style.cloudy > 0} onChange={(e) => set({ cloudy: e.target.checked ? 1 : 0 })} /> {t('Cloud edge')}</label>}
          {lineish && <span className="srow"><span className="rlab">{t('Ends')}</span>
            <EndsPicker value={style.le} onChange={(le) => set({ le })} />
          </span>}
        </div>
      </div>
      <div className="rlabel">{label}</div>
    </fieldset>
  );
}

function ChestButton({ settings, A, disabled }: { settings: Settings; A: Record<string, any>; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const items = settings.chest || [];
  return (
    <span className="cpick">
      <button ref={btn} className="rb big" data-cmd="Tool Chest" disabled={disabled} onClick={() => setOpen(!open)} title={t('Tool Chest: your saved tools (style, colour, stamp)')}><Ico n="chest" size={22} /><span>{t('Tool Chest')}</span></button>
      {open && (
        <Pop anchor={btn} className="cpop menu" close={() => setOpen(false)}>
          {items.length === 0 && <div className="faint pad">{t('Empty. Style a tool, then “Add current tool”.')}</div>}
          {items.map((c) => (
            <div key={c.id} className="chest-row">
              <button className="grow" onClick={() => { A.chestUse(c); setOpen(false); }}>
                <span className="cchip" style={{ background: css(c.style.color || null) }} /> {c.name}
              </button>
              <button className="x" title={t('Remove')} onClick={() => A.chestRemove(c.id)}>×</button>
            </div>
          ))}
          <div className="sep" />
          <button onClick={() => { A.chestAdd(); setOpen(false); }}>{t('+ Add current tool')}</button>
        </Pop>
      )}
    </span>
  );
}

function FlattenButton({ A, disabled, hasSel }: { A: Record<string, any>; disabled: boolean; hasSel: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const it = (label: string, k: string, dis = false) => <button disabled={dis} onClick={() => { setOpen(false); void A.flatten(k); }}>{label}</button>;
  return (
    <span className="cpick">
      <button ref={btn} className="rb big" data-cmd="Flatten" disabled={disabled} onClick={() => setOpen(!open)} title={t('Burn markups into the page')}><Ico n="flatten" size={22} /><span>{t('Flatten')}</span></button>
      {open && (
        <Pop anchor={btn} className="cpop menu" close={() => setOpen(false)}>
          {it(t('Selected markups'), 'selected', !hasSel)}
          {it(t('All comments & drawings'), 'comments')}
          {it(t('All stamps & signatures'), 'stamps')}
          {it(t('All measurements'), 'measure')}
          {it(t('Form fields'), 'forms')}
          <div className="sep" />
          {it(t('Everything'), 'all')}
        </Pop>
      )}
    </span>
  );
}

/**
 * Number size: a slider. Nothing selected - every measurement number (and its arrows) in the file,
 * and new ones (the file's size, 100% = sized for the zoom you measure at). Measurements selected -
 * just those, from their own size (100% = as they are; back to 100% after each change). Applied
 * when the slider is let go (one undo each time).
 */
function LabelSize({ A, doc, n }: { A: Record<string, any>; doc: PdfDoc | null; n: number }) {
  const fileK = Number(doc?.data.labelK) || 1;
  const base = n ? 1 : fileK;
  const [v, setV] = useState(base);
  const vr = useRef(v);
  vr.current = v;
  const busy = useRef(false), again = useRef(false);
  useEffect(() => { setV(base); }, [base, n, doc]);
  const commit = () => {
    if (!doc) return;
    // (let go again while the last change is still being applied: applied after it - it was dropped)
    if (busy.current) { again.current = true; return; }
    const k = vr.current;
    if (Math.abs(k - (n ? 1 : Number(doc.data.labelK) || 1)) < 1e-6) return;
    busy.current = true;
    void Promise.resolve(n ? A.labelScaleSel(k) : A.labelScale(k)).finally(() => {
      busy.current = false;
      if (n) { if (again.current && Math.abs(vr.current - k) > 1e-6) { again.current = false; const f = vr.current / k; setV(f); vr.current = f; commit(); return; } setV(1); }
      else if (again.current) { again.current = false; commit(); }
      again.current = false;
    }).catch(A.fail);
  };
  return (
    <div className="rstack lsz">
      <span className="rlab">{n ? t('Number size · {n} selected', { n }) : t('Number size · all')}</span>
      <span className="lsz-row">
        <input type="range" min={0.25} max={4} step={0.05} value={v} disabled={!doc} aria-label={t('Number size')}
          onChange={(e) => setV(Number(e.target.value))} onPointerUp={commit} onKeyUp={(e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') commit(); }}
          title={n ? t("Make the selected measurements' numbers and arrows bigger or smaller (from their own size)") : t('Size of every measurement number and its arrows in this file - also the ones already there - and of new ones. 100%: sized for the zoom you measure at. Select measurements to change only those.')} />
        <span className="lsz-v">{Math.round(v * 100)}%</span>
      </span>
    </div>
  );
}

