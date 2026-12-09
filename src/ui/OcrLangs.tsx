// The languages scans are read in: tick boxes, at least one ticked (0.15 B9).
import { OCR_LANGS, ocrLangOf, type OcrLang } from './ocr';
import { t } from '../i18n';

export function OcrLangs({ value, onChange, disabled, className }: { value?: OcrLang; onChange(l: OcrLang): void; disabled?: boolean; className?: string }) {
  const on = ocrLangOf(value).split('+');
  const name: Record<string, string> = { eng: t('English'), ara: t('Arabic'), mal: t('Malayalam'), rus: t('Russian') };
  return (
    <div className={'ocr-langs ' + (className || '')} data-ocr-langs role="group" aria-label={t('Language')}>
      {OCR_LANGS.map((l) => (
        <label key={l} className="check sm"><input type="checkbox" value={l} disabled={disabled} checked={on.includes(l)}
          onChange={(e) => { const next = OCR_LANGS.filter((x) => (x === l ? e.target.checked : on.includes(x))); if (next.length) onChange(next.join('+')); }} /> {name[l]}</label>
      ))}
    </div>
  );
}