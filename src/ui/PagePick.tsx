// The "which pages" control shared by Print, Search and Rotate: All / This page / Selected / Pages…
// with an optional odd / even choice. The rule itself is pickPages (dlgutil.ts).
import type { ReactNode } from 'react';
import { rangeNote, type PickWhich, type PickSubset } from './dlgutil';
import { t } from '../i18n';

export interface PagePickProps {
  which: PickWhich;
  onWhich(w: PickWhich): void;
  range: string;
  onRange(s: string): void;
  subset: PickSubset;
  onSubset(s: PickSubset): void;
  n: number;
  /** zero-based page on screen */
  current: number;
  /** pages picked in the Pages panel (shown only from selectedFrom of them: 2, Rotate 1) */
  selectedCount: number;
  selectedFrom?: number;
  /** more choices after "This page" (Print: what's in view, the marked area), as [key, label, hint] */
  extra?: [PickWhich, string, string?][];
  /** shown under the choices (Print: "This page isn't on screen") */
  note?: ReactNode;
  /** put in the odd / even row after the select (Print: Reverse order) */
  rowEnd?: ReactNode;
  /** leave out the odd / even row */
  noSubset?: boolean;
  /** label of the typed-pages choice */
  rangeLabel?: string;
}

/** the line under a page box: what of the typed list could not be used (PLAN-I18N D6); the window's button
 *  waits while there is one (rangeNote) */
export function RangeNote({ range, n }: { range: string; n: number }) {
  const note = rangeNote(range, n);
  return note ? <div className="warn small" data-range-note>{note}</div> : null;
}

export function PagePick(p: PagePickProps) {
  const items: [PickWhich, string, string?][] = [
    ['all', t('All {n}', { n: p.n })],
    ['current', t('This page'), t('Page {n}', { n: p.current + 1 })],
    ...(p.extra || []),
    ...(p.selectedCount >= (p.selectedFrom ?? 2) ? [['selected', t('Selected {n}', { n: p.selectedCount }), t('The pages selected in the Pages panel')] as [PickWhich, string, string]] : []),
    ['range', p.rangeLabel || t('Pages…')],
  ];
  return (
    <>
      <div className="seg full">{items.map(([k, label, title]) => <button key={k} title={title} className={p.which === k ? 'on' : ''} onClick={() => p.onWhich(k)}>{label}</button>)}</div>
      {p.which === 'range' && <input className="input pgrange" autoFocus placeholder={t('e.g. 1-5, 8, 11-')} value={p.range} onChange={(e) => p.onRange(e.target.value)} />}
      {p.which === 'range' && <RangeNote range={p.range} n={p.n} />}
      {p.note}
      {!p.noSubset && (p.which === 'all' || p.which === 'range' || p.which === 'selected') && (
        <div className="pd-row">
          <select className="input" value={p.subset} onChange={(e) => p.onSubset(e.target.value as PickSubset)}>
            <option value="all">{t('All of them')}</option><option value="odd">{t('Odd pages only')}</option><option value="even">{t('Even pages only')}</option>
          </select>
          {p.rowEnd}
        </div>
      )}
    </>
  );
}
