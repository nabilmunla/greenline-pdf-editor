// Updates: the card that offers a new version (bottom right) and the Updates part of Settings.
import { useEffect, useState, type ReactNode } from 'react';
import { gcc, type UpdateState, type UpdatedInfo, type ReportStatus, type NoteGroups } from './api';
import { Ico } from './icons';
import { newerVersion } from './pagesel';
import releaseNotes from '../../release-notes.json';
// the notes in the other interface languages, from 0.15.0 (PLAN-I18N A21): a version they lack shows in English
import notesAr from '../../release-notes.ar.json';
import notesMl from '../../release-notes.ml.json';
import notesRu from '../../release-notes.ru.json';
const LOCAL: Record<string, Record<string, unknown>> = { ar: notesAr, ml: notesMl, ru: notesRu };
import { APP_NAME } from './brand';
import { t, tn, fmtDate, fmtTime, lang, keepText } from '../i18n';
import { T } from '../i18n/T';

/** this app's own notes for a version (shipped with it): groups, or one plain list (up to 0.5.0) */
export function notesOf(version: string): NoteGroups | null {
  const n = ((LOCAL[lang()] || {}) as Record<string, string[] | NoteGroups>)[version] || (releaseNotes as Record<string, string[] | NoteGroups>)[version];
  if (!n) return null;
  if (Array.isArray(n)) return { '': n };
  // (groups named "Public: ..." are the public build's own - its copy of this file has them merged in)
  const own = Object.fromEntries(Object.entries(n).filter(([k]) => !k.startsWith('Public: ')));
  return Object.keys(own).length ? own : null;
}
/** every version with notes, newest first */
export const noteVersions = (): string[] => Object.keys(releaseNotes).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
/**
 * The notes of every version after `from` up to `to`, merged by group (newest first; "Coming
 * next" from the newest only; a line repeated across versions once). Updating from 0.9.4 straight
 * to 0.9.6 showed only 0.9.6's notes: 0.9.5's fixes were never mentioned.
 */
export function notesSince(from: string, to: string): NoteGroups | null {
  const vs = noteVersions().filter((v) => newerVersion(v, from) && !newerVersion(v, to));
  if (vs.length <= 1) return notesOf(to);
  const out: NoteGroups = {};
  vs.forEach((v, i) => {
    for (const [k, items] of Object.entries(notesOf(v) || {})) {
      if (i > 0 && /^coming next/i.test(k)) continue;
      const g = (out[k] = out[k] || []);
      for (const x of items) if (!g.includes(x)) g.push(x);
    }
  });
  return Object.keys(out).length ? out : notesOf(to);
}

/** "What's new": a few short lines per group (TLDR) */
export function WhatsNew({ groups, compact }: { groups: NoteGroups; compact?: boolean }) {
  return (
    <div className={'whatsnew' + (compact ? ' compact' : '')}>
      {Object.entries(groups).filter(([, v]) => v.length).map(([k, v]) => (
        <div key={k} className="wn-group">
          {k && <div className="wn-head">{k}</div>}
          <ul>{v.map((x, i) => <li key={i}>{keepText(x)}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}
/** a "What's new" link that opens the notes in place (optional reading) */
function NotesToggle({ groups }: { groups: NoteGroups | null }) {
  const [open, setOpen] = useState(false);
  if (!groups || !Object.values(groups).some((v) => v.length)) return null;
  return (
    <>
      <button className="link up-wn" aria-expanded={open} onClick={() => setOpen(!open)}>{t("What's new")} {open ? '▴' : '▾'}</button>
      {open && <WhatsNew groups={groups} compact />}
    </>
  );
}

const mb = (n?: number) => Math.max(1, Math.round((n || 0) / 1e6)) + ' MB';
function ago(at: number) {
  if (!at) return t('not checked yet');
  const d = new Date(at), now = new Date();
  // (day/month and 24-hour like every other date in the app - not the PC's own format)
  const hm = fmtTime(d);
  if (d.toDateString() === now.toDateString()) return t('checked today {time}', { time: hm });
  return t('checked {date} {time}', { date: fmtDate(d), time: hm });
}

/** the update state, kept current */
export function useUpdates() {
  const [u, setU] = useState<UpdateState | null>(null);
  useEffect(() => {
    let live = true;
    void gcc.updateGet().then((s) => { if (live) setU(s); }).catch(() => {});
    const off = gcc.onUpdate((s) => setU(s));
    return () => { live = false; off(); };
  }, []);
  return u;
}


/** bottom-right card: "0.4.1 is available" → downloading → "ready, restart" (or "updated to …") */
/** "Restart now" and the like: the update program is checked first (a few seconds) - one click */
function RestartBtn({ now, label, primary, title }: { now: boolean; label: string; primary?: boolean; title?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button className={'btn sm' + (primary ? ' primary' : '')} title={title} disabled={busy} onClick={async () => { setBusy(true); try { await gcc.updateRestart(now); } finally { setBusy(false); } }}>
      {busy && primary ? t('Checking…') : label}
    </button>
  );
}

export function UpdateCard({ u, updated, onDone }: { u: UpdateState | null; updated: UpdatedInfo | null; onDone(): void }) {
  if (updated) {
    return (
      <div className="upcard" role="status">
        <div className="up-head"><Ico n="check" size={16} /><b>{updated.back ? t('Back to version {to}', { to: updated.to }) : t('Updated to {to}', { to: updated.to })}</b></div>
        {!updated.back && <NotesToggle groups={(updated.from ? notesSince(updated.from, updated.to) : notesOf(updated.to)) || updated.groups || (updated.notes.length ? { '': updated.notes } : null)} />}
        <div className="up-btns"><button className="btn sm primary" onClick={onDone}>{t('OK')}</button></div>
      </div>
    );
  }
  if (!u || !u.show || !['available', 'downloading', 'ready', 'error', 'blocked', 'setup'].includes(u.state) || !u.available) return null;
  const admin = u.scope === 'machine' ? <p className="up-sub">{t('Windows will ask for admin rights to finish.')}</p> : null;
  return (
    <div className="upcard" role="status">
      {u.state === 'available' && (
        <>
          <div className="up-head"><Ico n="download" size={16} /><b>{t('{app} {version} is available', { app: APP_NAME, version: u.available })}</b></div>
          <p className="up-sub">{t('You have {version}.', { version: u.version })}</p>
          <NotesToggle groups={u.groups || (u.notes?.length ? { '': u.notes } : null)} />
          <div className="up-btns">
            <button className="btn sm" onClick={() => void gcc.updateLater()}>{t('Later')}</button>
            <button className="btn sm primary" onClick={() => void gcc.updateDownload().catch(() => {})}>{t('Update ({size})', { size: mb(u.size) })}</button>
          </div>
        </>
      )}
      {u.state === 'downloading' && (
        <>
          <div className="up-head"><Ico n="download" size={16} /><b>{t('Getting {version}…', { version: u.available })}</b></div>
          {/* (a progress bar a screen reader knows; the number is not read out each time it moves -
              the card is a live region, and it changed several times a second) */}
          <div className="up-bar" role="progressbar" aria-label={t('Getting {version}', { version: u.available })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((u.pct || 0) * 100)}><i style={{ width: Math.round((u.pct || 0) * 100) + '%' }} /></div>
          <div className="up-btns"><span className="up-sub grow" aria-hidden="true">{t('{pct}% of {size}', { pct: Math.round((u.pct || 0) * 100), size: mb(u.size) })}</span><button className="btn sm" onClick={() => void gcc.updateCancel().catch(() => {})}>{t('Cancel')}</button></div>
        </>
      )}
      {u.state === 'ready' && (
        <>
          <div className="up-head"><Ico n="check" size={16} /><b>{t('{version} is ready', { version: u.available })}</b></div>
          <p className="up-sub">{u.linux === 'deb'
            ? t("{app} closes and the system's package installer opens (it asks for your password). Open {app} again after that - your files reopen. You're asked to save changes first.", { app: APP_NAME })
            : t("{app} restarts to finish and reopens your files. You're asked to save changes first.", { app: APP_NAME })}</p>
          {admin}
          <div className="up-btns">
            <RestartBtn now={false} label={t('When I close it')} />
            <RestartBtn now primary label={u.linux === 'deb' ? t('Close and install') : t('Restart now')} />
          </div>
        </>
      )}
      {u.state === 'blocked' && (
        <>
          {u.linux ? <>
            <div className="up-head err"><Ico n="warn" size={16} /><b>{u.err === 'unfinished' ? t("The update to {version} didn't finish", { version: u.available }) : t("{app} can't replace its own file", { app: APP_NAME })}</b></div>
            <p className="up-sub">{u.err === 'unfinished'
              ? (u.linux === 'deb'
                ? <T k="{app} started again on {version}. Nothing was lost. Try again - or download <1>{name}</1>{where} and open it." v={{ app: APP_NAME, version: u.version, name: setupName(u), where: fromWhere(u) }} tags={bold} />
                : <T k="{app} started again on {version}. Nothing was lost. Try again - or download <1>{name}</1>{where} and put it in place of the old one." v={{ app: APP_NAME, version: u.version, name: setupName(u), where: fromWhere(u) }} tags={bold} />)
              : <T k="The folder it is in can't be written to, so nothing was closed or changed. Download <1>{name}</1>{where} and put it in place of the old one." v={{ name: setupName(u), where: fromWhere(u) }} tags={bold} />}</p>
          </> : u.err === 'unfinished' ? <>
            <div className="up-head err"><Ico n="warn" size={16} /><b>{t("The update to {version} didn't finish", { version: u.available })}</b></div>
            <p className="up-sub"><T k="{app} started again on {version}. Nothing was lost. Try again - or, if it keeps failing (the antivirus or Windows stopping it), close {app} and run <1>{name}</1>{where}: your files and settings stay." v={{ app: APP_NAME, version: u.version, name: setupName(u), where: fromWhere(u) }} tags={bold} /></p>
          </> : <>
            <div className="up-head err"><Ico n="warn" size={16} /><b>{t("{app} can't update itself on this PC", { app: APP_NAME })}</b></div>
            <p className="up-sub"><T k="Your antivirus or Windows stopped its update program, so nothing was closed or changed. Install {version} with the setup instead: close {app}, then run <1>{name}</1>{where} - your files and settings stay." v={{ version: u.available, app: APP_NAME, name: setupName(u), where: fromWhere(u) }} tags={bold} /></p>
          </>}
          <div className="up-btns">
            <button className="btn sm" onClick={() => void gcc.updateLater()}>{t('Later')}</button>
            <RestartBtn now label={t('Try again')} title={u.linux ? undefined : t('After IT has allowed it')} />
            <SetupBtn u={u} />
          </div>
        </>
      )}
      {u.state === 'setup' && (
        <>
          <div className="up-head"><Ico n="download" size={16} /><b>{t('{app} {version} is available', { app: APP_NAME, version: u.available })}</b></div>
          <p className="up-sub"><T k="This version installs with its setup, not by itself (it brings a new version of its built-in browser). Close {app}, then run <1>{name}</1>{where} - your files and settings stay." v={{ app: APP_NAME, name: setupName(u), where: fromWhere(u) }} tags={bold} /></p>
          {admin}
          <NotesToggle groups={u.groups || (u.notes?.length ? { '': u.notes } : null)} />
          <div className="up-btns">
            <button className="btn sm" onClick={() => void gcc.updateLater()}>{t('Later')}</button>
            <SetupBtn u={u} />
          </div>
        </>
      )}
      {u.state === 'error' && (
        <>
          <div className="up-head err"><Ico n="warn" size={16} /><b>{t("Couldn't get {version}", { version: u.available })}</b></div>
          <p className="up-sub">{t('{err} Your current version is unchanged.', { err: u.err })}</p>
          <div className="up-btns">
            <button className="btn sm" onClick={() => void gcc.updateLater()}>{t('Later')}</button>
            <button className="btn sm primary" onClick={() => void gcc.updateDownload().catch(() => {})}>{t('Try again')}</button>
          </div>
        </>
      )}
    </div>
  );
}

/** the setup to run by hand when the update program is blocked */
/** where the setup of a version is: the updates folder, or (updates from the web) its download page */
const fromWhere = (u: UpdateState) => (!u.setupPath ? '' : u.web ? ' ' + t('from its download page') : ' ' + t('from the updates folder'));
const bold = { 1: (s: ReactNode) => <b>{s}</b> };
function SetupBtn({ u }: { u: UpdateState }) {
  if (!u.setupPath) return null;
  return u.web
    ? <button className="btn sm primary" onClick={() => void gcc.openLink(u.setupPath!).catch(() => {})}>{t('Open the download page')}</button>
    : <button className="btn sm primary" onClick={() => void gcc.showInFolder(u.setupPath!).catch(() => {})}>{t('Show the setup')}</button>;
}
const setupName = (u: UpdateState) => (u.linux && u.pkgFile ? u.pkgFile : u.setupPath && /\.exe$/i.test(u.setupPath) ? u.setupPath.split(/[\\/]/).pop() : `${APP_NAME} Setup ${u.available}.exe`);

function statusLine(u: UpdateState): string {
  switch (u.state) {
    case 'checking': return t('Checking…');
    case 'none': return t('You have the newest version ({when}).', { when: ago(u.checked) });
    case 'available': return t('Version {version} is available.', { version: u.available });
    case 'downloading': return t('Getting {version}… {pct}%', { version: u.available, pct: Math.round((u.pct || 0) * 100) });
    case 'ready': return u.pendingAtExit ? (u.linux === 'deb' ? t('The installer for {version} opens when you close {app}.', { version: u.available, app: APP_NAME }) : t('Version {version} is installed when you close {app}.', { version: u.available, app: APP_NAME })) : t('Version {version} is ready.', { version: u.available });
    case 'error': return t('Problem: {err}', { err: u.err || t('unknown') });
    case 'blocked': return u.linux ? (u.err === 'unfinished' ? t('Version {version} is downloaded, but the update didn\'t finish - install "{name}"{where}.', { version: u.available, name: setupName(u), where: fromWhere(u) }) : t('Version {version} is downloaded, but the app\'s folder can\'t be written to - install "{name}"{where}.', { version: u.available, name: setupName(u), where: fromWhere(u) }))
      : u.err === 'unfinished'
      ? t('The update to {version} didn\'t finish - try again, or install it with "{name}"{where}.', { version: u.available, name: setupName(u), where: fromWhere(u) || ' ' + t('from the updates folder') })
      : t('Version {version} is downloaded, but this PC doesn\'t let {app} run its update program (antivirus) - install it with "{name}"{where}.', { version: u.available, app: APP_NAME, name: setupName(u), where: fromWhere(u) || ' ' + t('from the updates folder') });
    case 'setup': return t('Version {version} is available - it installs with "{name}"{where} (run it by hand; it can\'t update itself).', { version: u.available, name: setupName(u), where: fromWhere(u) || ' ' + t('from the updates folder') });
    case 'off': return t('No updates folder: this copy doesn\'t look for new versions.');
    case 'unreachable': return u.web ? t('The update server can\'t be reached right now (no internet?).') : t('The updates folder can\'t be reached from this PC right now (normal away from the company network).');
    case 'empty': return u.web ? t('Nothing has been published there yet.') : t('Nothing has been published in that folder yet.');
    default: return u.checked ? t('Last {when}.', { when: ago(u.checked) }) : t('Not checked yet.');
  }
}

/** Settings → Updates */
export function UpdatesSection({ toast }: { toast(t: string, k?: 'ok' | 'err' | 'info'): void }) {
  const u = useUpdates();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { if (u && src === null) setSrc(u.source); }, [u, src]);
  if (!u) return null;
  const commit = async (v: string) => {
    if (v.trim() === u.source) return;
    const s = await gcc.updateSource(v.trim());
    setSrc(s.source);
  };
  const browse = async () => {
    const d = await gcc.dirDialog({ title: t('Folder where new versions are published'), dir: src || undefined });
    if (d) { setSrc(d); await commit(d); }
  };
  // "Restore default": shown while the field (as typed) differs from the build's default. The setting is
  // dropped first (a company setup's own folder is then simply what applies); anything else is written.
  const restore = async () => {
    let s = await gcc.updateSource(null);
    if (s.source !== (u.defaultFor || '')) s = await gcc.updateSource(u.defaultFor || '');
    setSrc(s.source);
    await gcc.updateCheck();
  };
  const hasDefault = u.defaultSet ?? !!u.defaultFor;
  const showRestore = hasDefault && (src ?? '').trim() !== (u.defaultFor || '');
  const noDefault = !hasDefault && !(src ?? '').trim();
  return (
    <div className="row"><label>{t('Updates')}</label>
      {u.installed ? (
        <>
          <p className="hint">{u.scope === 'machine' ? t('Version {version}, installed for everyone on this PC in {dir}', { version: u.version, dir: u.dir }) : t('Version {version}, installed for you in {dir}', { version: u.version, dir: u.dir })}</p>
          <div className="hrow">
            <input className="input" value={src ?? ''} placeholder={t('No automatic updates')} spellCheck={false}
              onChange={(e) => setSrc(e.target.value)} onBlur={(e) => void commit(e.target.value).catch((er) => toast(String((er as Error)?.message || er), 'err'))}
              onKeyDown={(e) => { if (e.key === 'Enter') void commit((e.target as HTMLInputElement).value).catch((er) => toast(String((er as Error)?.message || er), 'err')); }} />
            <button className="btn sm" onClick={() => void browse().catch((er) => toast(String((er as Error)?.message || er), 'err'))}>{t('Browse…')}</button>
            {showRestore && <button className="btn sm" title={u.defaultFor ? t('Put back {folder}', { folder: u.defaultFor }) : t('Back to no automatic updates, as chosen at setup')} onClick={() => void restore().catch((er) => toast(String((er as Error)?.message || er), 'err'))}>{t('Restore default')}</button>}
          </div>
          {noDefault && <p className="hint">{t('Ask whoever installed the app for the updates folder, or choose it with Browse.')}</p>}
          <p className="hint">{u.web ? t('The web address new versions are published at.') : t('The shared folder where new versions are published.')} {t('{app} asks before downloading anything.', { app: APP_NAME })}
          </p>
          <div className="hrow">
            <button className="btn sm" disabled={!u.source || u.state === 'checking' || u.state === 'downloading'} onClick={async () => { await commit(src ?? ''); await gcc.updateCheck(); }}>{t('Check now')}</button>
            {u.state === 'available' && <button className="btn sm primary" onClick={() => void gcc.updateDownload().catch(() => {})}>{t('Update ({size})', { size: mb(u.size) })}</button>}
            {(u.state === 'ready' || u.state === 'blocked') && !u.pendingAtExit && <RestartBtn now primary label={u.state === 'blocked' ? t('Try again') : u.linux === 'deb' ? t('Close and install') : t('Restart now')} />}
            {u.state === 'setup' && <SetupBtn u={u} />}
            <span className="hint up-status">{statusLine(u)}</span>
          </div>
          {u.previous && u.previous !== u.version && (() => {
            // after going back, the version kept is the newer one just left: the button says where it
            // really goes (it said "Go back to" the newer version)
            const fwd = newerVersion(u.previous!, u.version);
            return (
              <div className="hrow">
                <button className="btn sm" onClick={async () => {
                  const r = await gcc.confirm(fwd
                    ? { message: t('Return to version {version}?', { version: u.previous }), detail: t("{app} restarts with version {version} - the newer one you went back from. You're asked to save changes first.", { app: APP_NAME, version: u.previous }), buttons: [t('Return to it'), t('Cancel')] }
                    : { message: t('Go back to version {version}?', { version: u.previous }), detail: t("{app} restarts with the version you had before this update. You're asked to save changes first.", { app: APP_NAME }), buttons: [t('Go back'), t('Cancel')] });
                  const back = r === 0 ? await gcc.updateRollback() : true;
                  if (back !== true) toast(back === 'blocked' ? t("This PC doesn't let {app} run its update program (antivirus), so it can't switch versions by itself. Run the setup of the version you want instead.", { app: APP_NAME }) : fwd ? t('There is no other version to return to.') : t('There is no other version to go back to.'), 'err');
                }}>{fwd ? t('Return to {version}', { version: u.previous }) : t('Go back to {version}', { version: u.previous })}</button>
                <span className="hint">{fwd ? t('The newer version you went back from.') : t("If something in this version doesn't work for you.")}</span>
              </div>
            );
          })()}
        </>
      ) : (
        <p className="hint">{t("Version {version}. This copy wasn't installed with {app} Setup, so it doesn't update itself. New versions come with the setup.", { version: u.version, app: APP_NAME })}</p>
      )}
    </div>
  );
}

/** Settings → Help: report a problem; reports still waiting on this PC */
export function ReportsRow({ onReport, onWhatsNew }: { onReport(): void; onWhatsNew(): void }) {
  const [st, setSt] = useState<ReportStatus | null>(null);
  useEffect(() => {
    let live = true;
    const get = () => void gcc.reportStatus().then((x) => { if (live) setSt(x); }).catch(() => {});
    get();
    const off = gcc.onReports(get);
    return () => { live = false; off(); };
  }, []);
  return (
    <div className="row"><label>{t('Help')}</label>
      <div className="hrow">
        <button className="btn sm" onClick={onWhatsNew}>{t("What's new")}</button>
        <button className="btn sm" onClick={onReport}><Ico n="report" size={15} /> {t('Report a problem…')}</button>
        <span className="hint up-status">
          {!st ? '' : st.waiting > 0
            ? (st.state === 'failed'
              ? (st.anon
                ? tn(st.waiting, '{n} report waiting on this PC - sent once the internet can be reached.', '{n} reports waiting on this PC - sent once the internet can be reached.')
                : tn(st.waiting, "{n} report waiting on this PC - the reports folder can't be reached right now.", "{n} reports waiting on this PC - the reports folder can't be reached right now."))
              : st.state === 'nofolder'
                ? tn(st.waiting, '{n} report waiting on this PC - no updates folder set.', '{n} reports waiting on this PC - no updates folder set.')
                : tn(st.waiting, '{n} report waiting on this PC.', '{n} reports waiting on this PC.'))
            : st.anon ? t('Report a problem sends your words to the developer, anonymously.') : st.folder ? t('Reports go to {folder}.', { folder: st.folder }) : st.state === 'web' ? t('Reports stay on this PC; Report a problem opens an issue on GitHub.') : t('No updates folder: reports stay on this PC.')}
        </span>
        {st && st.waiting > 0 && <button className="btn sm" onClick={() => void gcc.reportOpenQueue().catch(() => {})}>{t('Show them')}</button>}
      </div>
      {st?.anon ? <AnonReports st={st} set={setSt} /> : <p className="hint">{st?.state === 'web' ? t('Crash reports are kept on this PC only (nothing is sent by itself).') : t('Crashes are reported by themselves (once per kind a day), the same way.')}</p>}
    </div>
  );
}

/** public build: anonymous reports - the crash-report switch (off until turned on) and what is sent */
function AnonReports({ st, set }: { st: ReportStatus; set(s: ReportStatus): void }) {
  const [example, setExample] = useState<string | null>(null);
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={!!st.crashes} onChange={async (e) => set(await gcc.reportCrashSharing(e.target.checked))} />
        <span>{t('Send anonymous crash reports (off until you turn it on; only crashes from then on are sent)')}</span>
      </label>
      <details className="hint anon-what">
        <summary>{t("What's sent, and where")}</summary>
        <p><T k="<1>Sent:</1> the app and Windows versions, memory, what went wrong (the error and the app's recent log) - and for Report a problem, the words you type and the picture of the window if you keep it." tags={bold} /></p>
        <p><T k="<1>Taken out first:</1> your Windows user name, the PC's name, every file name, folder and path. The time is rounded to the hour." tags={bold} /></p>
        <p><T k="<1>Never sent:</1> your PDF files. (The picture of the window, if you keep it in Report a problem, shows whatever is on screen - untick it when that's private.)" tags={bold} /></p>
        <p><T k="<1>Where:</1> the developer's own small receiver, hosted on Cloudflare - no analytics or crash-reporting company. Like any web host, Cloudflare sees your internet address; the receiver doesn't keep it. Read only by the developer, deleted after 6 months. Crash reports aren't kept on this PC either unless the box above is ticked." tags={bold} /></p>
        <button className="btn sm" onClick={async () => setExample(example === null ? await gcc.reportPreview() : null)}>{example === null ? t('Show an example') : t('Hide the example')}</button>
        {example !== null && <pre className="anon-example">{example}</pre>}
      </details>
    </>
  );
}
