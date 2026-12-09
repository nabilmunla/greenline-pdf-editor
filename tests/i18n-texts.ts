// Made-up texts in the three scripts for the document tests of PLAN-I18N Part B (section 3), and the
// fonts the tests use, so they give the same result on Windows and under xvfb. No real drawing,
// client or project name.
import fs from 'node:fs';
import path from 'node:path';

export const TEXTS = {
  ar: {
    plain: 'عقد توريد المواد',
    plain2: 'جدول الكميات المحدث',
    /** Arabic with a number and Latin letters inside the line */
    mixed: 'عقد رقم 2024/15 PDF للمشروع',
    /** with marks (tashkeel) */
    vocalised: 'بِسْمِ اللَّهِ الرَّحْمٰنِ',
    lamAlef: 'لا إلا الأعمال',
    /** Arabic-Indic digits */
    digits: 'الصفحة ١٢٣ من ٤٥٦',
  },
  ml: {
    plain: 'പദ്ധതി രേഖ',
    /** conjuncts */
    conjuncts: 'ക്ഷ ന്ത ണ്ട സ്ത്ര',
    /** chillu letters */
    chillu: 'അവൻ കാൽ അവൾ',
    /** vowel signs before and around the consonant */
    vowels: 'കെ കേ കൈ കൊ കോ',
    mixed: 'ഷീറ്റ് A-101 പേജ് 3',
    /** the same letter written two ways (atomic chillu and the old sequence) */
    twoWays: 'അവന്‍ അവൻ',
  },
  ru: {
    plain: 'Ведомость объёмов работ',
    lower: 'ёлка йод съезд',
    upper: 'ЁЛКА ЙОД СЪЕЗД',
    mixed: 'Лист A-101, стр. 3 из 12',
  },
} as const;

/** the font folders the document tests use: the app's bundled fonts (Arabic and Malayalam),
 *  then a plain sans face with Cyrillic on this machine */
export function fontDirs(): string[] {
  const dirs = [path.resolve('assets/fonts')];
  for (const d of ['/usr/share/fonts/truetype/dejavu', path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')]) if (fs.existsSync(d)) dirs.push(d);
  return dirs;
}
/** sets PDFED_FONT_DIRS before the engine is imported */
export function useTestFonts() {
  process.env.PDFED_FONT_DIRS = [...fontDirs(), process.env.PDFED_FONT_DIRS].filter(Boolean).join(path.delimiter);
}
