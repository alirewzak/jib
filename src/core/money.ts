import { en, fa } from './digits.ts';

/** Every amount in the app is a whole number of rial. Toman exists only on screen. */
export type Rial = number;

const MINUS = '−';
const MAX_TOMAN = 9_999_999_999_999;

const sign = (r: Rial): string => (r < 0 ? MINUS : '');
const decimals = (n: number, places: number): string => fa(String(+n.toFixed(places))).replace('.', '٫');

/** Exact amount in toman: ۶٬۷۰۰٬۰۰۰ */
export function toman(rial: Rial): string {
  const abs = Math.abs(rial);
  const whole = String(Math.floor(abs / 10)).replace(/\B(?=(\d{3})+$)/g, '٬');
  const rest = abs % 10;
  return sign(rial) + fa(whole) + (rest ? `٫${fa(rest)}` : '');
}

const scaleOf = (toman: number): [size: number, unit: string] =>
  toman < 1_000 ? [1, ''] : toman < 999_500 ? [1_000, 'هزار'] : toman < 999_500_000 ? [1_000_000, 'میلیون'] : [1_000_000_000, 'میلیارد'];

/** A rounded amount for a label, its number and its unit apart. With `like` in the unit of that amount, so that a number that runs keeps its unit. */
export function inShort(rial: Rial, like = rial): { number: string; unit: string } {
  const [size, unit] = scaleOf(Math.abs(like) / 10);
  const n = Math.abs(rial) / 10 / size;
  return { number: sign(rial) + decimals(n, size < 1_000_000 || n >= 100 ? 0 : n < 10 ? 2 : 1), unit };
}

/** Rounded amount in toman for labels: ۲۵۰ هزار، ۲٫۴ میلیون */
export function short(rial: Rial): string {
  const { number, unit } = inShort(rial);
  return unit ? `${number} ${unit}` : number;
}

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const GROUPS = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد'];

function threeDigits(n: number): string {
  const rest = n % 100;
  const tail = rest < 20 ? [ONES[rest]] : [TENS[Math.floor(rest / 10)], ONES[rest % 10]];
  return [HUNDREDS[Math.floor(n / 100)], ...tail].filter(Boolean).join(' و ');
}

/** The amount in words, so an extra or missing zero is easy to notice. */
export function words(rial: Rial): string {
  let n = Math.floor(Math.abs(rial) / 10);
  if (!n) return 'صفر تومان';
  const parts: string[] = [];
  for (let group = 0; n > 0; group++, n = Math.floor(n / 1_000)) {
    const three = n % 1_000;
    if (!three) continue;
    const text = group === 1 && three === 1 ? '' : threeDigits(three);
    parts.unshift([text, GROUPS[group]].filter(Boolean).join(' '));
  }
  return `${parts.join(' و ')} تومان`;
}

const GROUP = '٬';
const digitsOf = (text: string): string => en(text).replace(/\D/g, '');
/** Without a part of a toman at the end. The same mark in front of three digits only stands between groups. */
const wholeOf = (text: string): string => text.slice(0, en(text).match(/[.٫/]\d{0,2}\D*$/)?.index);
/** Only something that was copied from elsewhere says so. */
const isInRial = (text: string): boolean => /ر[یي]ال|﷼|\b(?:rial|irr)/i.test(text);

/** Text in toman to rial, unless it says that it is in rial. Null when there is no usable number in it. */
export function parseToman(text: string): Rial | null {
  const digits = digitsOf(wholeOf(text));
  if (!digits) return null;
  const rial = Number(digits) * (isInRial(text) ? 1 : 10);
  return rial <= MAX_TOMAN * 10 ? rial : null;
}

/** An edit in a field that holds an amount in toman: the amount, its text in groups of three, and the place of the caret in that text. */
export function retype(before: string, after: string, caret: number, how = ''): { rial: Rial | null; text: string; caret: number } {
  const whole = wholeOf(after);
  let left = digitsOf(whole.slice(0, caret));
  let right = digitsOf(whole.slice(caret));
  // Only a separator was rubbed out: the digit beside it goes instead.
  if (how.startsWith('delete') && after !== before && after.replaceAll(GROUP, '') === before.replaceAll(GROUP, '')) {
    if (how.endsWith('Forward')) right = right.slice(1);
    else left = left.slice(0, -1);
  }
  const rial = isInRial(after) ? parseToman(after) : parseToman(left + right);
  if (rial === null && left + right) return { rial: parseToman(before), text: before, caret: before.length };
  const text = rial === null ? '' : toman(rial);
  // Counted from the end, because zeros at the start fall away.
  let at = text.length;
  if (isInRial(after)) right = '';
  for (let n = right.length; n > 0; n--) at -= text[at - 1] === GROUP ? 2 : 1;
  if (text[at - 1] === GROUP) at--;
  return { rial, text, caret: Math.max(0, at) };
}
