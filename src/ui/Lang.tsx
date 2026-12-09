// The interface language: the first-start chooser and the Settings row (PLAN-I18N 2.6).
// Never a blocking window: a card on the start screen, or a slim bar over the work area when a file
// is open. Choosing or dismissing writes settings.uiLang, so it shows once. A new language applies
// after a restart: at once when no file is open, else when the person says so ("Later" keeps the
// current one until the next start).
import { useState } from 'react';
import { gcc } from './api';
import { Ico } from './icons';
import { APP_NAME } from './brand';
import { LANGS, lang, t, nt, td } from '../i18n';

/** one line of explanation in the language of Windows (the interface is still English at that point) */
const EXPLAIN: Record<string, string> = {
  en: nt('{app} can show its menus and messages in another language. You can change it later in Settings.'),
  ar: 'يمكن أن يعرض {app} قوائمه ورسائله بلغة أخرى. يمكنك تغيير ذلك لاحقاً من الإعدادات.',
  ml: '{app}-ന്റെ മെനുകളും സന്ദേശങ്ങളും മറ്റൊരു ഭാഷയിൽ കാണിക്കാം. ഇത് പിന്നീട് ക്രമീകരണങ്ങളിൽ മാറ്റാം.',
  ru: '{app} может показывать меню и сообщения на другом языке. Позже это можно изменить в параметрах.',
};
/** the offered language matching Windows' own ('ar-AE' -> 'ar'), else English */
export const sysPick = (sys?: string) => LANGS.find((l) => (sys || '').toLowerCase().split(/[-_]/)[0] === l.code)?.code || 'en';

/** a language's button text: its own name, and "beta" where no native reader has checked it yet */
const name = (l: (typeof LANGS)[number]) => (l.beta ? `${l.name} (${t('beta')})` : l.name);

/** writes the choice; a different language: restart now when no file is open in any window, else offer it */
async function choose(code: string, hasDoc: boolean, setPending: (c: string | null) => void) {
  await gcc.setSettings({ uiLang: code });
  if (code === lang()) { setPending(null); return; }
  // (a start screen here, but files open in another window: their save questions are not sprung on them)
  const elsewhere = hasDoc ? [] : await gcc.tabsElsewhere().catch(() => [] as string[]);
  if (!hasDoc && !elsewhere.length) await gcc.restartForLanguage();
  else setPending(code);
}
/** a choice that could not be saved (the settings file in use): said in plain words */
const saveError = (e: unknown) => t('The language could not be saved: {why}', { why: String((e as Error)?.message || e) });

/** "Need another language? Ask for it." - opens Report a problem as a language request (A18) */
function AskLine({ onAsk }: { onAsk(): void }) {
  return <button className="linkbtn lang-ask" onClick={onAsk}>{t('Need another language? Ask for it.')}</button>;
}

export function LangChooser({ variant, sysLang, hasDoc, onDone, onAsk }: { variant: 'card' | 'bar'; sysLang?: string; hasDoc: boolean; onDone(): void; onAsk(): void }) {
  const [pending, setPending] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const sys = sysPick(sysLang);
  const pick = (code: string) => { setErr(''); void choose(code, hasDoc, setPending).then(() => { if (code === lang()) onDone(); }).catch((e) => { gcc.log('language: ' + e); setErr(saveError(e)); }); };
  if (pending) {
    const l = LANGS.find((x) => x.code === pending)!;
    return (
      <div className={'langbar' + (variant === 'card' ? ' card' : '')} data-lang-chooser="restart">
        <Ico n="info" size={16} />
        <span className="grow">{t('{name} is used after a restart. Your open files come back.', { name: l.name })}</span>
        <button className="btn sm primary" onClick={() => void gcc.restartForLanguage()}>{t('Restart to apply')}</button>
        <button className="btn sm" onClick={() => { setPending(null); onDone(); }}>{t('Later')}</button>
      </div>
    );
  }
  return (
    <div className={variant === 'card' ? 'langcard' : 'langbar'} data-lang-chooser={variant}>
      {variant === 'card' && <h3>{t('Language')}</h3>}
      <span className="grow lang-explain" dir="auto">{sys === 'en' ? td(EXPLAIN.en, { app: APP_NAME }) : EXPLAIN[sys].replace('{app}', APP_NAME)}</span>
      <span className="lang-btns">
        {LANGS.map((l) => (
          <button key={l.code} data-lang={l.code} lang={l.code} dir="auto" className={'btn sm' + (l.code === sys ? ' primary' : '')} onClick={() => pick(l.code)}>{name(l)}</button>
        ))}
      </span>
      <button className="btn sm ghost" data-lang-keep onClick={() => pick('en')}>{t('Keep English')}</button>
      <AskLine onAsk={onAsk} />
      {err && <span className="lang-err hint">{err}</span>}
    </div>
  );
}

/** Settings › Language: the same four, the same apply rule, the same request line */
export function LangRow({ hasDoc, onAsk }: { hasDoc: boolean; onAsk(): void }) {
  const [pending, setPending] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string>(lang());
  const [err, setErr] = useState('');
  return (
    <div className="row lang-row"><label>{t('Language')}</label>
      <div className="seg">
        {LANGS.map((l) => (
          <button key={l.code} data-lang={l.code} lang={l.code} dir="auto" className={chosen === l.code ? 'on' : ''} onClick={() => { setChosen(l.code); setErr(''); void choose(l.code, hasDoc, setPending).catch((e) => { gcc.log('language: ' + e); setChosen(lang()); setPending(null); setErr(saveError(e)); }); }}>{name(l)}</button>
        ))}
      </div>
      {pending && (
        <p className="hint">{t('{name} is used after a restart. Your open files come back.', { name: LANGS.find((x) => x.code === pending)!.name })}{' '}
          <button className="linkbtn" onClick={() => void gcc.restartForLanguage()}>{t('Restart to apply')}</button></p>
      )}
      {err && <p className="hint lang-err">{err}</p>}
      <p className="hint"><AskLine onAsk={onAsk} /></p>
    </div>
  );
}
