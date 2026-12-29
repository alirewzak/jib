import { describe, expect, test } from 'vitest';
import { en, fa, plain } from '../src/core/digits.ts';
import { inShort, parseToman, retype, short, toman, words } from '../src/core/money.ts';

describe('digits', () => {
  test('writes Persian digits', () => expect(fa('1405-10-07')).toBe('۱۴۰۵-۱۰-۰۷'));
  test('reads Persian and Arabic digits', () => expect(en('۱۲۳٤٥٦')).toBe('123456'));
  test('makes Arabic letters, half spaces and case equal for search', () =>
    expect(plain('  بانك\u200cملي  ABC ')).toBe('بانک ملی abc'));
});

describe('toman', () => {
  test('groups thousands and drops the rial zero', () => expect(toman(67_000_000)).toBe('۶٬۷۰۰٬۰۰۰'));
  test('small amounts have no separator', () => expect(toman(5_000)).toBe('۵۰۰'));
  test('zero', () => expect(toman(0)).toBe('۰'));
  test('keeps a leftover rial instead of rounding it away', () => expect(toman(12_345)).toBe('۱٬۲۳۴٫۵'));
  test('negative amounts carry a minus sign', () => expect(toman(-5_000_000)).toBe('−۵۰۰٬۰۰۰'));
});

describe('short', () => {
  test.each([
    [0, '۰'],
    [8_000, '۸۰۰'],
    [2_500_000, '۲۵۰ هزار'],
    [2_504_000, '۲۵۰ هزار'],
    [12_500_000, '۱٫۲۵ میلیون'],
    [24_000_000, '۲٫۴ میلیون'],
    [250_000_000, '۲۵ میلیون'],
    [393_400_000, '۳۹٫۳ میلیون'],
    [9_996_000, '۱ میلیون'],
    [25_000_000_000, '۲٫۵ میلیارد'],
    [-2_500_000, '−۲۵۰ هزار'],
  ])('%i rial', (rial, text) => expect(short(rial)).toBe(text));
});

describe('words', () => {
  test.each([
    [4_500_000, 'چهارصد و پنجاه هزار تومان'],
    [10_000, 'هزار تومان'],
    [10_000_000, 'یک میلیون تومان'],
    [123_456_780, 'دوازده میلیون و سیصد و چهل و پنج هزار و ششصد و هفتاد و هشت تومان'],
    [150, 'پانزده تومان'],
    [0, 'صفر تومان'],
  ])('%i rial', (rial, text) => expect(words(rial)).toBe(text));
});

describe('parseToman', () => {
  test('reads Persian digits and separators as toman, returns rial', () => {
    expect(parseToman('۴۵۰٬۰۰۰')).toBe(4_500_000);
    expect(parseToman('450,000 تومان')).toBe(4_500_000);
  });
  test('rejects text without a number', () => {
    expect(parseToman('')).toBeNull();
    expect(parseToman('سلام')).toBeNull();
  });
  test('rejects amounts too large to be real', () => expect(parseToman('9'.repeat(14))).toBeNull());
  test('leaves out what follows the decimal mark, so a leftover rial never makes it ten times as much', () =>
    expect(parseToman('۱٬۲۳۴٫۵')).toBe(12_340));
  test.each([
    // Some keyboards put the decimal mark between the groups, and some lists write parts of a hundred.
    ['۲۵۰٫۰۰۰', 2_500_000], ['۱٫۲۵۰٫۰۰۰', 12_500_000], ['250.000', 2_500_000], ['250,000.00', 2_500_000], ['۲۵۰٬۰۰۰٫۰۰', 2_500_000], ['1,250.5', 12_500], ['۲۵۰/۰۰۰', 2_500_000],
    // What says that it is in rial, is.
    ['2,500,000 ریال', 2_500_000], ['۲٬۵۰۰٬۰۰۰ریال', 2_500_000], ['2,500,000 ريال', 2_500_000], ['مبلغ: 2,500,000 ﷼', 2_500_000], ['2,500,000.00 IRR', 2_500_000],
  ])('pasted %s', (text, rial) => expect(parseToman(text)).toBe(rial));
});

/** Writes the caret as | so that a case reads like the screen. */
const edit = (before: string, after: string, how?: string): string => {
  const at = after.indexOf('|');
  const next = retype(before, after.replace('|', ''), at, how);
  expect(next.rial).toBe(parseToman(next.text));
  return `${next.text.slice(0, next.caret)}|${next.text.slice(next.caret)}`;
};

describe('retype', () => {
  test('writes groups while typing', () => {
    expect(edit('', '5|')).toBe('۵|');
    expect(edit('۱۲۳', '۱۲۳۴|')).toBe('۱٬۲۳۴|');
    expect(edit('۱٬۲۳۴', '۱٬۲۳|')).toBe('۱۲۳|');
    expect(edit('۵', '|')).toBe('|');
  });
  test('keeps the caret at the digit that was typed or removed in the middle', () => {
    expect(edit('۱٬۲۳۴', '۱٬۲9|۳۴')).toBe('۱۲٬۹|۳۴');
    expect(edit('۱۲۹٬۸۳۴', '۱۲۹٬|۳۴')).toBe('۱۲٬۹|۳۴');
    expect(edit('۱۰٬۲۳۴', '|۰٬۲۳۴')).toBe('|۲۳۴');
  });
  test('rubbing out a separator takes the digit beside it', () => {
    expect(edit('۱٬۲۳۴', '۱|۲۳۴', 'deleteContentBackward')).toBe('|۲۳۴');
    expect(edit('۱۲٬۳۴۵', '۱۲|۳۴۵', 'deleteContentForward')).toBe('۱٬۲|۴۵');
  });
  test('the same number pasted without separators stays the same', () => expect(edit('۱۲۳٬۴۵۶', '123456|', 'insertFromPaste')).toBe('۱۲۳٬۴۵۶|'));
  test('a leftover rial goes away with the first edit', () => {
    expect(edit('۱۲۳٬۴۵۶٫۷', '۱۲۳٬۴۵۶٫۷8|')).toBe('۱۲۳٬۴۵۶|');
    expect(edit('۱۲۳٬۴۵۶٫۷', '۱۲۳٬۴۵۶٫|', 'deleteContentBackward')).toBe('۱۲۳٬۴۵۶|');
  });
  test('what is pasted is taken for what it says', () => {
    expect(edit('', '۲۵۰٫۰۰۰|', 'insertFromPaste')).toBe('۲۵۰٬۰۰۰|');
    expect(edit('', '250,000.00|', 'insertFromPaste')).toBe('۲۵۰٬۰۰۰|');
    expect(edit('', '2,500,000 ریال|', 'insertFromPaste')).toBe('۲۵۰٬۰۰۰|');
  });
  test('an edit that makes it too long to be real is not taken', () => {
    const longest = toman(99_999_999_999_990);
    expect(edit(longest, `${longest}۹|`)).toBe(`${longest}|`);
  });
});

describe('a rounded amount in two parts', () => {
  test('the number and its unit are what the label says', () => {
    for (const rial of [0, 7_990, 9_994, 2_500_000, 9_994_999, 53_500_000, 833_000_000, 12_345_678_900, -400_000]) {
      const { number, unit } = inShort(rial);
      expect([number, unit].filter(Boolean).join(' ')).toBe(short(rial));
    }
    expect(inShort(53_500_000)).toEqual({ number: '۵٫۳۵', unit: 'میلیون' });
    expect(inShort(7_990)).toEqual({ number: '۷۹۹', unit: '' });
  });

  test('a number that runs keeps the unit of where it is going', () => {
    expect(inShort(0, 53_500_000)).toEqual({ number: '۰', unit: 'میلیون' });
    expect(inShort(4_200_000, 53_500_000)).toEqual({ number: '۰٫۴۲', unit: 'میلیون' });
    expect(inShort(1_200_000, 7_500_000)).toEqual({ number: '۱۲۰', unit: 'هزار' });
  });
});
