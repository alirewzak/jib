const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

/** Latin digits to Persian digits. */
export const fa = (text: string | number): string => String(text).replace(/\d/g, (d) => FA[+d]!);

/** Persian and Arabic digits to Latin digits. */
export const en = (text: string): string =>
  text.replace(/[۰-۹٠-٩]/g, (d) => String(FA.includes(d) ? FA.indexOf(d) : AR.indexOf(d)));

/** One spelling for text that is compared or searched. */
export const plain = (text: string): string =>
  en(text)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200b-\u200f\u202a-\u202e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
