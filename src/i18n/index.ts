// Interface languages (docs/PLAN-I18N.md 2.1). Plain TypeScript, no DOM or Node: the window, the
// engine processes and (bundled to electron/engines/i18n.cjs) the main process share it.
//
// The English text is the key: t('Open…'). English needs no catalog, so a text with no
// translation shows the English. tc(context, text) where one English word needs two translations
// (catalog key `context␟text`). tn(n, one, other) for counts: the translation is an object with
// the language's plural forms (CLDR names), picked by Intl.PluralRules. The language is fixed for
// a run of the app (setLang once, at the start).

/** a catalog: English text (or `context␟text`, or a plural's English "other" form) -> translation */
export type Catalog = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;
export type Vars = Record<string, unknown>;
export type Lang = 'en' | 'ar' | 'ml' | 'ru' | 'xx' | 'xr' | 'xe';

/** the languages offered, each named in its own language and letters (pseudo-languages are not offered) */
export const LANGS: readonly { code: Lang; name: string; english: string; beta?: boolean }[] = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'ar', name: 'العربية', english: 'Arabic', beta: true },
  { code: 'ml', name: 'മലയാളം', english: 'Malayalam', beta: true },
  { code: 'ru', name: 'Русский', english: 'Russian', beta: true },
];
/** every code the app accepts: the four offered, and the two pseudo-languages for building
 *  (xx: bracketed, accented, about 40 % longer; xr: the same, right to left; xe: the English words in a
 *  right-to-left window, so the English e2e suites can run mirrored - PLAN-I18N A11) */
export const CODES: readonly Lang[] = ['en', 'ar', 'ml', 'ru', 'xx', 'xr', 'xe'];
/** the codes with no catalog: English, and the pseudo-languages made from it */
export const NO_CATALOG: readonly string[] = ['en', 'xx', 'xr', 'xe'];
const RTL = new Set<Lang>(['ar', 'xr', 'xe']);
const SEP = '␟';

let cur: Lang = 'en';
let cat: Catalog = {};
let rules = new Intl.PluralRules('en');
let missing: ((key: string) => void) | null = null;
const logged = new Set<string>();

/** a code from the command line or the settings: one the app knows, else English */
export function normLang(code: unknown): Lang {
  const c = String(code || '').toLowerCase().trim();
  return (CODES as readonly string[]).includes(c) ? (c as Lang) : 'en';
}
/** a page range or a list of them written in a text ("2-10", "1-3, 5, 11-", a range of two values): */
const RANGE = /(?<![\w.:/-])\d+(?:[-–—]\d*)*(?:, ?\d+(?:[-–—]\d*)*)*|\{\w+\}[-–—]\{\w+\}/g;
/** after Arabic letters it would be shown backwards ("10-2"): kept left to right by U+2066 ... U+2069, put
 *  in here, once, for every text of a right-to-left catalog - never typed into a catalog (PLAN-I18N C7) */
const keepRanges = (s: string) => (/[\d}][-–—][\d{]/.test(s) ? s.replace(RANGE, (m) => (/[\d}][-–—][\d{]/.test(m) ? '\u2066' + m + '\u2069' : m)) : s);
/** a number with its unit ("23 KB", "{n} mm", "90°") and a scale ("1:50", "1:{n}") in a text: one piece, read left to right -
 *  else "KB 23" (PLAN-I18N D5). Latin units only: an Arabic unit word reads in the sentence's own order. */
const VALUE = /(?<![\p{L}\d}{/])\d+(?:\/\d+)+°?|(?<![\p{L}\d}{])(?:\d[\d.,]*|\{\w+\}) ?(?:KB|MB|GB|mm²?|cm²?|m[²³]?|ft|px|pt|dpi|°|%)(?![\p{L}\d])|(?<![\w.:}])\d+:(?:\d+|N\b|\{\w+\})/gu;
const keepValues = (s: string) => (/[\d}](?: ?(?:KB|MB|GB|mm|cm|m|ft|px|pt|dpi|°|%)|:[\dN{]|\/\d)/.test(s) ? s.replace(VALUE, (m) => '\u2066' + m + '\u2069') : s);
const keepAll = (s: string) => keepValues(keepRanges(s));
/** a text that is not in the catalog but is the app's own (the release notes): its ranges, sizes and scales kept left to right as the catalog's are */
export const keepText = (s: string): string => (RTL.has(cur) ? keepAll(s) : s);
const forDir = (c: Catalog): Catalog => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' ? keepAll(v) : v && Object.fromEntries(Object.entries(v).map(([f, x]) => [f, keepAll(x)]))]));
/** sets the language of this process (once, at the start) and its catalog */
export function setLang(code: Lang | string, catalog?: Catalog | null) {
  cur = normLang(code);
  cat = NO_CATALOG.includes(cur) ? {} : RTL.has(cur) ? forDir(catalog || {}) : (catalog || {});
  rules = new Intl.PluralRules(NO_CATALOG.includes(cur) ? 'en' : cur);
  logged.clear();
}
export const lang = (): Lang => cur;
export const dir = (): 'ltr' | 'rtl' => (RTL.has(cur) ? 'rtl' : 'ltr');
export const isPseudo = () => cur === 'xx' || cur === 'xr';
/** called once per key with no translation (the window logs it) */
export function onMissing(f: ((key: string) => void) | null) {
  missing = f;
  return () => { if (missing === f) missing = null; };
}
function miss(key: string) {
  if (logged.has(key)) return;
  logged.add(key);
  try { missing?.(key); } catch { /* a logger's failure is not the caller's */ }
}

// ---- numbers and dates (PLAN-I18N 2.2) ----
// Shown counts and dates follow the language, with digits 0-9 everywhere (owner's answer 1).
// 'file': a measurement, or a text written into the PDF or an export - as it always was (en-GB),
// whatever the language, so a length on a drawing reads the same for everyone.
const LOCALE: Record<Lang, string> = { en: 'en-GB', xx: 'en-GB', xr: 'en-GB', xe: 'en-GB', ru: 'ru-RU', ar: 'ar-u-nu-latn', ml: 'ml-IN-u-nu-latn' };
type Where = 'ui' | 'file';
const loc = (where: Where) => (where === 'file' ? 'en-GB' : LOCALE[cur]);
// What is shown is one left-to-right piece in a right-to-left window (ltr below: a date, a count, a time - PLAN-I18N D5, H7);
// what goes into a file ('file') is the plain text. The marks leave with plain().
const shown = (s: string, where: Where) => (where === 'ui' ? ltr(s) : s);
export const fmtNum = (n: number, opts?: Intl.NumberFormatOptions, where: Where = 'ui') => shown(n.toLocaleString(loc(where), opts), where);
export const fmtDate = (d: Date, opts?: Intl.DateTimeFormatOptions, where: Where = 'ui') => shown(d.toLocaleDateString(loc(where), opts), where);
export const fmtTime = (d: Date, opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }, where: Where = 'ui') => shown(d.toLocaleTimeString(loc(where), opts), where);
export const fmtDateTime = (d: Date, opts?: Intl.DateTimeFormatOptions, where: Where = 'ui') => shown(d.toLocaleString(loc(where), opts), where);
/** a value shown beside other text - a number with its unit, a scale, a size, a before-and-after - as one left-to-right piece:
 *  in a right-to-left window it keeps the order it is written in ("23 KB", "1/4" = 1'-0""), not the window's. The Arabic locale's
 *  own direction marks go (they would turn a date round again). Nothing changes left to right. */
export const ltr = (s: unknown): string => (RTL.has(cur) ? '\u2066' + String(s ?? '').replace(/[\u200e\u200f\u061c]/g, '') + '\u2069' : String(s ?? ''));
/** a name (a person's, a file's) beside other values: read in its own direction, whatever the window's */
export const iso = (s: unknown): string => (RTL.has(cur) ? '\u2068' + String(s ?? '') + '\u2069' : String(s ?? ''));
/** where a text box's text really sits: "left" (0) means where the text starts, so Arabic left-aligned sits on the right (2) */
export const sitsAt = (align: number, text: string): number => {
  if (align !== 0) return align;
  const first = /\p{L}/u.exec(text);
  return first && /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(first[0]) ? 2 : 0;
};

// ---- keyboard ----
/** a key's letter for shortcuts, lower case: with a non-Latin layout (Russian, Arabic, Malayalam)
 *  e.key is that script's letter, so the key's position (e.code KeyV) gives the Latin one - V still
 *  picks Select, Ctrl+S still saves. Latin layouts (AZERTY, accented letters) stay as they are. */
export function latinKey(e: { key: string; code?: string }): string {
  const k = e.key;
  if (k.length === 1 && !/[\u0000-ɏ]/.test(k)) {
    const m = /^Key([A-Z])$/.exec(e.code || '') || /^Digit(\d)$/.exec(e.code || '');
    if (m) return m[1].toLowerCase();
  }
  return k.toLowerCase();
}

// ---- pseudo-languages: made from the English at run time ----
const ACC: Record<string, string> = {
  a: 'á', b: 'ƀ', c: 'ç', d: 'đ', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ',
  n: 'ñ', o: 'ó', p: 'þ', q: 'ʠ', r: 'ŕ', s: 'š', t: 'ţ', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Å', B: 'Ɓ', C: 'Ç', D: 'Đ', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ',
  N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};
/** "[Ópéñ… ẋẋ]": letters accented, value names {x} and tags <1></1> kept, about 40 % longer (in
 *  short words, so the text can still wrap), in brackets - a text on screen without them was missed */
export function pseudo(s: string): string {
  let out = '';
  let letters = 0;
  for (const part of s.split(/(\{\w+\}|<\/?\d+>)/)) {
    if (/^(\{\w+\}|<\/?\d+>)$/.test(part)) { out += part; continue; }
    for (const ch of part) { out += ACC[ch] || ch; if (ACC[ch]) letters++; }
  }
  let pad = Math.max(2, Math.ceil(Math.max(letters, s.length) * 0.4));
  let tail = '';
  while (pad > 0) { const w = Math.min(pad, 6); tail += ' ' + 'ẋ'.repeat(w); pad -= w + 1; }
  return '[' + out + tail + ']';
}

// ---- lookups ----
/** the template for a text: translated, pseudo, or the English - before its values are filled in */
export function raw(ctx: string, text: string): string {
  if (cur === 'en' || cur === 'xe') return text;
  if (cur === 'xx') return pseudo(text);
  if (cur === 'xr') return keepAll(pseudo(text)); // (as an Arabic text is: its values kept left to right)
  const key = ctx ? ctx + SEP + text : text;
  const v = cat[key];
  if (typeof v === 'string' && v) return v;
  if (v && typeof v === 'object' && (v.other || v.one)) return String(v.other || v.one);
  miss(key);
  return text;
}
/** fills {name} values in; a value missing is left out. Right to left, each value is wrapped in
 *  direction isolates (U+2068 ... U+2069) so a Latin file name or a number keeps its order. */
export function fill(s: string, vars?: Vars): string {
  if (!s.includes('{')) return s;
  const rtl = RTL.has(cur);
  const val = (k: string) => { const v = vars?.[k]; return v === undefined || v === null ? undefined : String(v); };
  return s.replace(SLOT, (_m, k: string, unit?: string, ext?: string) => {
    const v = val(k);
    // a value and its unit ("{len} {unit}") is one piece, and so is a name with its ending ("{name}.pdf")
    if (unit && k !== 'unit') return rtl ? '\u2066' + (v ?? '') + ' ' + (val('unit') ?? '') + '\u2069' : (v ?? '') + ' ' + (val('unit') ?? '');
    if (v === undefined) return ext || '';
    return rtl ? '⁨' + v + (ext || '') + '⁩' : v + (ext || '');
  });
}
const SLOT = /\{(\w+)\}(?:( )\{unit\}|(\.(?:pdf|png|jpe?g|tiff?|docx?|xlsx?|csv|txt|json|zip)(?![\w])))?/g;
/** the direction isolates taken out again: for whatever leaves the window - a file name, a text written
 *  into a PDF, an export, the clipboard, a report (they are for showing, PLAN-I18N A25) */
export const plain = (s: string): string => String(s).replace(/[\u2066-\u2069]/g, '');
/** a text of the interface, in the language of this run */
export function t(text: string, vars?: Vars): string {
  return fill(raw('', text), vars);
}
/** the same English text with two meanings: the context picks the translation (`context␟text`) */
export function tc(ctx: string, text: string, vars?: Vars): string {
  return fill(raw(ctx, text), vars);
}
/** marks a text that stays English where it is kept (an id, a ribbon data-cmd, a tool's label in
 *  TOOLS): the extractor takes it as a key; where it is shown, td() translates it */
export function nt(text: string): string {
  return text;
}
/** shows a text that is a key marked elsewhere (by nt, or a t() of the same text) - the text
 *  comes from a variable here, so the extractor does not take it from this call */
export function td(text: string, vars?: Vars): string {
  return fill(raw('', text), vars);
}
/** a count: tn(n, '{n} page', '{n} pages'). {n} is filled in; the language's plural form is
 *  picked (Arabic zero/one/two/few/many/other, Russian one/few/many/other, Malayalam one/other);
 *  a form missing -> "other" -> the English */
export function tn(n: number, one: string, other: string, vars?: Vars): string {
  const all = { ...vars, n };
  const eng = new Intl.PluralRules('en').select(n) === 'one' ? one : other;
  if (cur === 'en' || cur === 'xe') return fill(eng, all);
  if (cur === 'xx') return fill(pseudo(eng), all);
  if (cur === 'xr') return fill(keepAll(pseudo(eng)), all);
  const v = cat[other];
  if (v && typeof v === 'object') {
    const f = v[rules.select(n)] || v.other;
    if (f) return fill(f, all);
  } else if (typeof v === 'string' && v) return fill(v, all);
  miss(other);
  return fill(eng, all);
}
