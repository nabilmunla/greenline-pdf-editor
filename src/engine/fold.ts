// Text as Find compares it, for the scripts PDFium's own search does not know well (0.15 B8): Russian
// without case, Arabic without marks, tatweel and the forms of alef, Malayalam whichever way a letter is
// written. Each letter keeps the place it came from, so a hit is drawn over the right letters.

/** a needle with letters of these scripts is searched here; all others by PDFium, as before */
export const FOLDED = /[\u0400-\u052f\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc\u0d00-\u0d7f]/;

/** the digits of Arabic and Persian: \u0660-\u0669 and \u06f0-\u06f9 (the last four bits are the digit) */
const INDIC = /[\u0660-\u0669\u06f0-\u06f9]/g;
/** a needle with 0-9 on a page with such digits is searched here too */
export const indicDigits = (text: string) => text.search(INDIC) >= 0;

const LETTER = /[\p{L}\p{N}]/u;
const ALEF: Record<string, string> = { 'آ': 'ا', 'أ': 'ا', 'إ': 'ا', 'ٱ': 'ا' };
/** Malayalam's letters without a vowel: the old spelling (letter, virama, joiner) and the letter of its own */
const CHILLU: Record<string, string> = { 'ണ': 'ൺ', 'ന': 'ൻ', 'ര': 'ർ', 'ല': 'ൽ', 'ള': 'ൾ', 'ക': 'ൿ' };

/** the old spelling of those letters in today's */
const chillu = (s: string) => s.replace(/([ണനരലളക])\u0d4d\u200d/g, (_, x: string) => CHILLU[x]);
/** a word read from a scan, spelled as people type it today: Tesseract's Malayalam data gives the old
 *  spelling of the letters without a vowel, and an unseen non-joiner after a word's last virama */
export const scanWord = (w: string) => (/[\u0d00-\u0d7f]/.test(w) ? chillu(w).replace(/\u200c(?=$|[^\u0d00-\u0d7f])/g, '') : w);

/** the text folded, and for each of its letters where it starts and ends in the given text */
export function fold(text: string, matchCase: boolean): { t: string; from: number[]; to: number[] } {
  let t = '';
  const from: number[] = [], to: number[] = [];
  const put = (s: string, a: number, b: number) => { for (let k = 0; k < s.length; k++) { from.push(a); to.push(b); } t += s; };
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (/\s/.test(c)) {
      // (a line break reads as a space: a phrase is found across it)
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      put(' ', i, j);
      i = j;
      continue;
    }
    // a letter with the marks and joiners after it
    let j = i + 1;
    while (j < text.length && /[\p{M}\u0640\u200c\u200d\u200e\u200f]/u.test(text[j])) j++;
    let s = text.slice(i, j).normalize('NFKC');
    s = chillu(s).replace(/\u0d4c/g, '\u0d57');
    s = s.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed\u0640\u200b-\u200f\u00ad\u2066-\u2069]/g, '').replace(/[آأإٱ]/g, (x) => ALEF[x]);
    // (written either way in the same words: not told apart, unless Match case asks for the very letters - C4)
    if (!matchCase) s = s.toLowerCase().replace(/ё/g, 'е').replace(/ى/g, 'ي').replace(INDIC, (d) => String(d.charCodeAt(0) & 15));
    put(s, i, j);
    i = j;
  }
  return { t, from, to };
}

/** where a needle is in a text: [start, end) of each place, not overlapping */
export function findFolded(text: string, needle: string, matchCase: boolean, wholeWord: boolean): [number, number][] {
  const n = fold(needle.trim(), matchCase).t;
  const out: [number, number][] = [];
  if (!n) return out;
  const h = fold(text, matchCase);
  for (let at = h.t.indexOf(n); at >= 0; at = h.t.indexOf(n, at)) {
    const e = at + n.length;
    if (wholeWord && ((LETTER.test(n[0]) && at > 0 && LETTER.test(h.t[at - 1])) || (LETTER.test(n[n.length - 1]) && e < h.t.length && /[\p{L}\p{N}\p{M}]/u.test(h.t[e])))) { at++; continue; }
    out.push([h.from[at], h.to[e - 1]]);
    at = e;
  }
  return out;
}