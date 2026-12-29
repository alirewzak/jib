import { describe, expect, test } from 'vitest';
import { type Account, type Feed, MISC_ID, type Txn } from '../src/core/model.ts';
import { balances } from '../src/core/ledger.ts';
import { addDays } from '../src/core/shamsi.ts';
import { cameFrom, entriesOf, type Found, keyOf, learn, read, type Reading, sortOut, split, toldOf, whenWas, wordBefore } from '../src/core/sms.ts';
import { NO_HOUR, settled } from '../src/core/typed.ts';

// Every bank, name and number here is made up.
const TODAY = '1405-10-08';
let n = 0;
const base = () => ({ id: `r${++n}`, updatedAt: n, by: 'a' });
const txn = (extra: Partial<Txn>): Txn => ({
  ...base(), type: 'txn', kind: 'out', accountId: 'one', amount: 1_000_000, day: '1405-10-05', time: '10:00', createdAt: n, ...extra,
});
const feed = (extra: Partial<Feed>): Feed => ({ ...base(), type: 'feed', accountId: 'one', frame: '', ...extra });
/** A feed made the way the app makes one: from a message the user has just seen. */
const feedFrom = (text: string, extra: Partial<Feed> = {}): Feed => {
  const { brand, mark, frame } = read(text, TODAY);
  return feed({ frame, ...(brand ? { brand } : {}), ...(mark ? { mark } : {}), ...extra });
};
const sort = (text: string, feeds: Feed[], txns: Txn[] = [], skipped: string[] = []) => sortOut(text, { feeds, txns, skipped: new Set(skipped), today: TODAY });

const SIGNED = 'بانك نمونه\nخريداينترنتي:3,180,000-\nحساب:12345\nمانده:27,450,000\n1002-16:25';
const SPOKEN = 'کیف نمونه\nبرداشت پول\nسارا عزیز، 640,000ریال از حساب شما پرید.\nموجودی: 5,230,000 ریال\n۸:۳۲\n۱۴۰۵.۱۰.۰۱';
const CODE = 'کیف نمونه\nبفرمایید رمز پویا\nخرید\nفروشگاه نمونه\nمبلغ: 640,000 ریال\nرمز: 735160';

/** One bank in all its ways: the last digits of the account in most messages, the full number when it is about a fee. */
const bank = (what: string): string => `بانك نمونه ايران\n${what}\nحساب:54321\nمانده:58,216,000\n0817-19:46`;
const BANK = ['حواله پل:37,600,000+', 'خريداينترنتي:8,145,270-', 'برداشت:6,380,000-', 'انتقال:3,725,600-'].map(bank);
const FEE = 'بانك نمونه ايران\nمشتري گرامي كارمزد تمديد "سرويس پيامك"به مبلغ:72000از حساب:0123456754321 شما كسر گرديد.';
/** Another one, without any number for the account. */
const wallet = (title: string, what: string, left = '15,382,000', time = '۲۰:۱۸'): string => `نمونه\u200cبانک\n${title}\nنام عزیز، ${what}\nموجودی: ${left} ریال\n${time}\n۱۴۰۵.۰۸.۰۲`;
const WALLET = [wallet('واریز پول', '4,600,000ریال به حساب شما نشست.'), wallet('برداشت پول', '1,900,000ریال از حساب شما پرید.')];
const WALLET_CODE = 'نمونه\u200cبانک\nبفرمایید رمز پویا\nخرید\nنام یک فروشگاه\nمبلغ: 846,500 ریال\nرمز: 123456\n07:52';

const at = { day: TODAY, time: '10:00' };
const [one, two] = [feed({ accountId: 'one' }), feed({ accountId: 'two' })];
/** A message that was read, without its text. */
const got = (key: string, f: Feed, way: 'in' | 'out', amount: number, day: string | null = '1405-10-05', time: string | null = '12:00', more: Partial<Reading> = {}): Found =>
  ({ key, text: key, feed: f, reading: { ...read('', TODAY), way, amount, day, time, ...more } });

/** How messages are written, and what is in them. */
const FORMATS: [name: string, text: string, expected: Partial<Reading>][] = [
  ['glued words, a sign after the number, day and time in one number', SIGNED,
    { way: 'out', amount: 3_180_000, balance: 27_450_000, mark: '12345', day: '1405-10-02', time: '16:25', brand: 'بانک نمونه' }],
  ['the same bank, money coming in', SIGNED.replace('خريداينترنتي:3,180,000-', 'واريز:25,000,000+'),
    { way: 'in', amount: 25_000_000, balance: 27_450_000, mark: '12345' }],
  ['a sentence with a name, Persian digits in the date', SPOKEN,
    { way: 'out', amount: 640_000, balance: 5_230_000, mark: null, day: '1405-10-01', time: '08:32', brand: 'کیف نمونه' }],
  ['the same sender, money coming in', 'کیف نمونه\nواریز پول\nسارا عزیز، 5,000,000 ریال به حساب شما نشست.\nموجودی: 7,000,000 ریال\n۲۳:۱۵\n۱۴۰۵.۱۰.۰۶',
    { way: 'in', amount: 5_000_000, balance: 7_000_000, day: '1405-10-06', time: '23:15' }],
  ['nothing between word and number, two digits for the year', 'حساب9876543210\nبرداشت1,000,000\nمانده12,345,678\n05/10/08-14:22',
    { way: 'out', amount: 1_000_000, balance: 12_345_678, mark: '9876543210', day: '1405-10-08', time: '14:22', brand: null }],
  ['the amount alone with a sign before it, dots in the account', '**بانک آزمایشی**\n289.8000.1234567.1\n-1,500,000\n10/05_18:33\nمانده: 35,000,000',
    { way: 'out', amount: 1_500_000, balance: 35_000_000, mark: '289.8000.1234567.1', day: '1405-10-05', time: '18:33', brand: 'بانک آزمایشی' }],
  ['the account after «از», seconds in the time', 'بانک الف\nبرداشت از: 1234567\nمبلغ: 1,000,000 ریال\nمانده: 8,000,000 ریال\n1405/10/05 - 12:11:33',
    { way: 'out', amount: 1_000_000, balance: 8_000_000, mark: '1234567', day: '1405-10-05', time: '12:11', brand: 'بانک الف' }],
  ['everything in one line, a covered card number', 'خرید با کارت 6037**1234 مبلغ 250,000 ریال در 1405-10-05 ساعت 8:32 مانده 4,750,000 ریال',
    { way: 'out', amount: 250_000, balance: 4_750_000, mark: '6037**1234', day: '1405-10-05', time: '08:32', brand: null }],
  ['digits without groups', 'برداشت 1000000\nاز 0123456789\nمانده 26300000\n051005-12:11',
    { way: 'out', amount: 1_000_000, balance: 26_300_000, mark: '0123456789', day: '1405-10-05', time: '12:11' }],
  ['the account after the amount, with dashes', 'بانک ب\nواریز: 2,000,000\nبه حساب: 849-1-12345-1\nموجودی: 3,000,000\n1405/10/05-13:30',
    { way: 'in', amount: 2_000_000, balance: 3_000_000, mark: '849-1-12345-1', day: '1405-10-05', time: '13:30' }],
  ['each word on a line above its number', 'بانک ج\nخرید\nمبلغ\n750,000 ریال\nمانده\n1,250,000 ریال',
    { way: 'out', amount: 750_000, balance: 1_250_000, mark: null, day: null, time: null }],
  ['a sentence that ends with what happened', 'مشتری گرامی\nاز حساب 5544-20 شما ۱٬۲۰۰٬۰۰۰ ریال برداشت شد. مانده حساب: ۳٬۰۰۰٬۰۰۰ ریال',
    { way: 'out', amount: 1_200_000, balance: 3_000_000, mark: '5544-20', brand: null }],
  ['Arabic digits and separators of another keyboard', 'بانک د\nواریز ٢،٥٠٠،٠٠٠\nمانده ٩،٠٠٠،٠٠٠',
    { way: 'in', amount: 2_500_000, balance: 9_000_000 }],
  ['the date in one number and the time on the next line', '*بانک ه*\nخرید:250,000\nکارت:*1234\nباقیمانده:4,000,000\n14051005\n12:11',
    { way: 'out', amount: 250_000, balance: 4_000_000, mark: '*1234', day: '1405-10-05', time: '12:11', brand: 'بانک ه' }],
  ['a transfer between two cards', 'برداشت بابت انتقال از کارت 6037**1234 به کارت 6219**5678 مبلغ 900,000 ریال',
    { way: 'out', amount: 900_000, mark: '6037**1234' }],
  ['the same transfer, seen from the other side', 'واریز بابت انتقال از کارت 6037**1234 به کارت 6219**5678 مبلغ 900,000 ریال',
    { way: 'in', amount: 900_000, mark: '6219**5678' }],
  ['the day with the name of its month', 'حساب شما به مبلغ 900,000 ریال بدهکار شد. شنبه ۵ دی ۱۴۰۵ ساعت ۱۲:۱۱',
    { way: 'out', amount: 900_000, mark: null, day: '1405-10-05', time: '12:11' }],
  ['a transfer that only its sign tells to be coming in', BANK[0]!,
    { way: 'in', amount: 37_600_000, balance: 58_216_000, mark: '54321', day: '1405-08-17', time: '19:46', brand: 'بانک نمونه ایران' }],
  ['the same bank, one glued word', BANK[1]!, { way: 'out', amount: 8_145_270, balance: 58_216_000, mark: '54321' }],
  ['the same bank, money taken out', BANK[2]!, { way: 'out', amount: 6_380_000, balance: 58_216_000, mark: '54321' }],
  ['the same bank, a transfer that only its sign tells to be going out', BANK[3]!, { way: 'out', amount: 3_725_600, balance: 58_216_000, mark: '54321' }],
  ['the same bank about its fee, everything glued together', FEE,
    { way: 'out', amount: 72_000, balance: null, mark: '0123456754321', day: null, time: null, brand: 'بانک نمونه ایران' }],
  ['a day with dots under the time', WALLET[0]!,
    { way: 'in', amount: 4_600_000, balance: 15_382_000, mark: null, day: '1405-08-02', time: '20:18', brand: 'نمونه بانک' }],
  ['the same sender, one digit for the hour', wallet('برداشت پول', '1,900,000ریال از حساب شما پرید.', '15,382,000', '۷:۲۶'),
    { way: 'out', amount: 1_900_000, balance: 15_382_000, mark: null, day: '1405-08-02', time: '07:26' }],
  ['«حساب شماره» is not «حساب شما»', 'انتقال وجه\nمبلغ 900,000 ریال به حساب شماره 0102030405006\nمانده 100,000',
    { way: null, amount: 900_000, balance: 100_000, mark: '0102030405006', brand: null }],
  ['an account right behind the word for what happened', 'برداشت:0123456789\nمبلغ:350,000\nمانده:900,000',
    { way: 'out', amount: 350_000, balance: 900_000, mark: '0123456789' }],
];

describe('reading one message', () => {
  test.each(FORMATS)('%s', (_, text, expected) => expect(read(text, TODAY)).toMatchObject(expected));

  test('toman counts ten times, and the balance looks at its own unit', () => {
    expect(read('کیف نمونه\nخرید ۲۵۰٬۰۰۰ تومان\nموجودی: ۱٬۲۰۰٬۰۰۰ تومان', TODAY)).toMatchObject({ way: 'out', amount: 2_500_000, balance: 12_000_000 });
    expect(read('پرداخت 100,000 تومان\nمانده: 5,000,000 ریال', TODAY)).toMatchObject({ amount: 1_000_000, balance: 5_000_000 });
    expect(read('پرداخت 100,000 تومان\nمانده: 5,000,000', TODAY)).toMatchObject({ amount: 1_000_000, balance: 5_000_000 });
    expect(read('خرید 350 هزار تومان', TODAY).amount).toBe(3_500_000);
  });

  test('groups that are cut with a dot, a slash or the mark for decimals', () => {
    for (const cut of ['.', '/', '٫']) {
      expect(read(`خرید 350${cut}000 ریال\nمانده: 1${cut}900${cut}000`, TODAY)).toMatchObject({ amount: 350_000, balance: 1_900_000 });
    }
    expect(read('خرید ۲٫۵ میلیون تومان', TODAY).amount).toBe(25_000_000);
    expect(read('سپرده 123.456.789\nخرید 350,000.00 ریال', TODAY)).toMatchObject({ amount: 350_000, mark: '123.456.789' });
  });

  test.each([
    ['a refund', 'برگشت خرید: 350,000\nمانده: 900,000', 'in'],
    ['a refund called a returned purchase', 'خرید برگشتی: 350,000', 'in'],
    ['a transfer to the user', 'انتقال به حساب شما: 350,000', 'in'],
    ['a transfer from the account', 'انتقال از حساب 1234\nمبلغ: 350,000', 'out'],
    ['interest', 'سود سپرده\nمبلغ: 350,000', 'in'],
    ['a bill', 'پرداخت قبض 350,000 ریال', 'out'],
    ['a transfer that does not say where', 'انتقال: 350,000\nمانده: 900,000', null],
    ['both sides of a transfer, the own one first', 'برداشت از حساب 1234\nواریز به حساب 9876\nمبلغ: 350,000', 'out'],
    ['a sign against the word', 'اصلاحیه: 350,000-', 'out'],
    ['a sign that stands apart at the end of the line', 'انتقال: 350,000 +\nمانده: 900,000', 'in'],
    ['a sign after the unit', 'انتقال: 350,000 ریال-\nمانده: 900,000', 'out'],
    ['a dash that only joins', 'واریز-350,000 ریال', 'in'],
    ['a dash in front that only joins', 'واریز -350,000 ریال', 'in'],
    ['a dash behind that only joins', 'واریز 350,000- شعبه‌ی نمونه', 'in'],
    ['a sign with more words behind it', 'خرید:350,000- حساب:12345 مانده:900,000', 'out'],
    ['a word inside another one', 'خرید 350,000 ریال از تعاونی بازنشستگان', 'out'],
    ['a payment that failed', 'برداشت 350,000 ریال ناموفق بود. مانده: 900,000', null],
    ['a payment that is still to be made', 'سررسید قسط شما به مبلغ 350,000 ریال 1405/10/20 است', null],
    ['a payment that is done, with a note about the next one', 'قسط 350,000 ریال پرداخت شد. قسط بعد ماه آینده کسر خواهد شد. مانده: 900,000', 'out'],
    ['a bill that has only arrived', 'قبض شما به مبلغ 350,000 ریال صادر شد. برای پرداخت تا پایان ماه مهلت دارید', null],
    ['a cheque that was only registered', 'چک به مبلغ 350,000 ریال در سامانه ثبت شد', null],
  ])('the direction: %s', (_, text, way) => expect(read(text, TODAY)).toMatchObject({ amount: 350_000, way }));

  test('marks that only turn the writing do not separate a sign from its number', () => {
    expect(read('انتقال: \u200e350,000\u200e-\u200f\nمانده:\u202b900,000\u202c', TODAY)).toMatchObject({ way: 'out', amount: 350_000, balance: 900_000 });
  });

  test('other numbers are not taken for the amount', () => {
    expect(read('برداشت: 1,000,000\nکارمزد: 5,000\nمانده: 9,000,000', TODAY)).toMatchObject({ amount: 1_000_000, balance: 9_000_000 });
    expect(read('کد پیگیری 7,654,321\nخرید 350,000\nپایانه 445566', TODAY)).toMatchObject({ amount: 350_000, mark: null });
    expect(read('قسط 3 از 12 به مبلغ 5,000,000 ریال کسر شد', TODAY)).toMatchObject({ amount: 5_000_000, way: 'out' });
    expect(read('چک شماره 123456 به مبلغ 5,000,000 از حساب 7788 برداشت شد', TODAY)).toMatchObject({ amount: 5_000_000, mark: '7788', way: 'out' });
    expect(read('موجودی قابل برداشت: 900,000\nخرید: 350,000', TODAY)).toMatchObject({ amount: 350_000, balance: 900_000 });
    expect(read('از موجودی حساب شما 350,000 ریال کسر شد', TODAY)).toMatchObject({ amount: 350_000, balance: null, way: 'out' });
    expect(read('خرید 350,000\nمانده حساب 1234: 900,000', TODAY)).toMatchObject({ amount: 350_000, balance: 900_000, mark: '1234' });
    expect(read('خرید 350,000\nش.پ: 123456789012\nمانده 900,000', TODAY)).toMatchObject({ amount: 350_000, balance: 900_000, mark: null });
    expect(read('شارژ 09120000000 به مبلغ 200,000 ریال\nقسط 3 از 12', TODAY)).toMatchObject({ amount: 200_000, mark: null });
  });

  test('of two accounts the one that is not the other side of the transfer', () => {
    expect(read('انتقال به حساب 99887766: 350,000-\nحساب: 12345\nمانده: 900,000', TODAY)).toMatchObject({ way: 'out', mark: '12345' });
    expect(read('انتقال از حساب 99887766: 350,000+\nحساب: 12345\nمانده: 900,000', TODAY)).toMatchObject({ way: 'in', mark: '12345' });
    // The other side alone says nothing about the own account.
    expect(read('برداشت: 350,000 به کارت 6219**5678\nمانده: 900,000', TODAY)).toMatchObject({ way: 'out', mark: null });
    expect(read('واریز: 350,000 از حساب 99887766\nمانده: 900,000', TODAY)).toMatchObject({ way: 'in', mark: null });
    expect(read('برداشت: 350,000 از کارت شما به شماره 6037**1234\nمانده: 900,000', TODAY)).toMatchObject({ way: 'out', mark: '6037**1234' });
  });
  test('a fee is the amount only when there is nothing else', () => {
    expect(read('کارمزد:5,000-\nانتقال:5,000,000-\nمانده:9,000,000', TODAY).amount).toBe(5_000_000);
    expect(read('کارمزد پیامک: 45,000\nمانده:9,000,000', TODAY)).toMatchObject({ way: 'out', amount: 45_000 });
  });
  test.each([
    ['a word before the amount', 'کارمزد پیامک: 45,000\nمانده:9,000,000', true],
    ['the same in a sentence', FEE, true],
    ['on the line above', 'کارمزد خدمات پیامک\n-55,000\nمانده: 900,000', true],
    ['a title over the amount', 'کارمزد پیامک\nمبلغ: 55,000 ریال\nمانده: 900,000', true],
    ['what it was for, behind the amount', 'برداشت 55,000 ریال بابت کارمزد پیامک. مانده: 900,000', true],
    ['a transfer with its fee', 'کارمزد:5,000-\nانتقال:5,000,000-\nمانده:9,000,000', false],
    ['a transfer without a fee', 'انتقال بدون کارمزد: 5,000,000-\nمانده:9,000,000', false],
    ['an amount that has the fee in it', 'مبلغ با احتساب کارمزد: 5,005,000 ریال از حساب شما کسر شد', false],
    ['a fee that is given back', 'برگشت کارمزد: 45,000\nمانده:9,000,000', false],
    ['a purchase', SIGNED, false],
  ])('a message about a fee itself: %s', (_, text, fee) => expect(read(text, TODAY).fee).toBe(fee));

  test('a balance can be nothing or less than nothing', () => {
    expect(read('خرید 350,000\nمانده: 0', TODAY).balance).toBe(0);
    expect(read('خرید 350,000\nمانده: 120,000-', TODAY)).toMatchObject({ amount: 350_000, balance: -120_000 });
  });

  test('a message without money says so', () => {
    expect(read('بسته‌ی شما با ۵۰ درصد تخفیف تا ۳ روزِ دیگر آماده است', TODAY)).toMatchObject({ amount: null, balance: null, way: null });
  });

  test('every number is shown where it stands in the text as it was written, but not the day and the time', () => {
    const text = 'بانک\u200cنمونه\nخرید:\u200f ۳٬۱۸۰٬۰۰۰-\nکارت 6037**1234\nمانده:27,450,000\n1002-16:25';
    const r = read(text, TODAY);
    expect(r.spots.map((s) => s.text)).toEqual(['۳٬۱۸۰٬۰۰۰', '6037**1234', '27,450,000']);
    for (const s of r.spots) expect(text.slice(s.from, s.to)).toBe(s.text);
    expect(r.at).toEqual({ amount: 0, mark: 1, balance: 2 });
  });
  test('every number tells what it would be worth, if it can be money at all', () => {
    const worth = (text: string, toman = false) => {
      const { spots } = read(text, TODAY, toman ? learn(text, { amount: 0, balance: null, mark: null, way: 'out', toman }) : undefined);
      return spots.map((s) => s.rial);
    };
    expect(worth('خرید ۳٬۱۸۰٬۰۰۰-\nکارت 6037**1234\nمانده:27,450,000')).toEqual([3_180_000, null, 27_450_000]);
    expect(worth('خرید 45,000 تومان\nمانده: 300,000 ریال\nاعتبار 2.5 میلیون تومان')).toEqual([450_000, 300_000, 25_000_000]);
    expect(worth('خرید: 45,000\nمانده: 300,000\nسقف: 90,000 ریال', true)).toEqual([450_000, 3_000_000, 90_000]);
    // Cut with dots: a sum or an account, as the user says.
    expect(worth('سپرده 123.456.789\nخرید 350.000 ریال')).toEqual([123_456_789, 350_000]);
    // The number of an account, of a card, of a cheque with a zero in front, something longer than any sum, and a share.
    expect(worth('حساب 849-1-12345-1\n289.8000.1234567.1\nIR120170000000123456789001\nچک 0012345\nپیگیری 12345678901234\n20 درصد')).toEqual([null, null, null, null, null, null]);
    expect(worth('مانده: 0')).toEqual([0]);
  });
  test('the word before a number, letter for letter as the phone sees it', () => {
    const before = (text: string) => read(text, TODAY).spots.map((s) => wordBefore(text, s));
    expect(before(BANK[0]!)).toEqual(['پل:', 'حساب:', 'مانده:']);
    expect(before(FEE)).toEqual(['مبلغ:', 'حساب:']);
    expect(before(WALLET[0]!)).toEqual(['عزیز', 'موجودی:']);
    // The Arabic letters stay as they are.
    expect(before('موجودي :5,000\nخريدPOS-350,000')).toEqual(['موجودي :', 'خريدPOS']);
    expect(before('مانده\n1,250,000 ریال')).toEqual(['مانده']);
    expect(before('برداشت1,000,000 2,000,000')).toEqual(['برداشت', null]);
    expect(before('350,000')).toEqual([null]);
    // A mark that nobody sees, inside the word or before its colon, would never be found by a filter.
    expect(before('باقی\u200cمانده: 5,000')).toEqual(['مانده:']);
    expect(before('مانده\u200f: \u200e5,000')).toEqual(['مانده']);
    for (const text of [...FORMATS.map(([, text]) => text), ...WALLET]) {
      for (const word of before(text)) expect(word === null || (text.includes(word) && !/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(word))).toBe(true);
    }
  });
});

describe('the day and the time', () => {
  test('an hour right behind its colon', () => {
    for (const text of ['ساعت:12:30', '1405/10/08 ساعت:12:30', '10/08 ساعت:12:30', 'زمان:12:30:11', '12:30']) expect([text, read(`خرید: 350,000\n${text}`, TODAY).time]).toEqual([text, '12:30']);
    expect(read('خرید: 350,000\nساعت:9:05', TODAY).time).toBe('09:05');
  });
  test('the day may come first', () => {
    const day = (text: string) => read(`خرید: 350,000\n${text}`, TODAY).day;
    expect(['28/12/2026 16:25', '07/10/1405 16:25', '7-10-1405', '1405/10/07', '2026/12/28', '05/10/07'].map(day)).toEqual(Array.from({ length: 6 }, () => '1405-10-07'));
  });
  const when = (text: string, today = TODAY) => { const { day, time } = read(`خرید 350,000\n${text}`, today); return [day, time]; };

  test('are read in every way they are written', () => {
    expect(when('1405/10/05')).toEqual(['1405-10-05', null]);
    expect(when('1405.9.5 16:25')).toEqual(['1405-09-05', '16:25']);
    expect(when('05/10/05 8:32')).toEqual(['1405-10-05', '08:32']);
    expect(when('10/05 16:25')).toEqual(['1405-10-05', '16:25']);
    expect(when('16:25 - 10/05')).toEqual(['1405-10-05', '16:25']);
    expect(when('10/05 ساعت 16:25:33')).toEqual(['1405-10-05', '16:25']);
    expect(when('14051005-16:25')).toEqual(['1405-10-05', '16:25']);
    expect(when('ساعت 7:30')).toEqual([null, '07:30']);
    expect(when('1005 16:25')).toEqual(['1405-10-05', '16:25']);
    expect(when('تاریخ: 14051005')).toEqual(['1405-10-05', null]);
    expect(when('5 دی 16:25')).toEqual(['1405-10-05', '16:25']);
    expect(when('28 آذر ماه 05')).toEqual(['1405-09-28', null]);
    expect(when('2026-12-26 16:25')).toEqual(['1405-10-05', '16:25']);
  });
  test('a day without a year is the last one that has been', () => {
    expect(when('1228-10:00', '1405-01-03')).toEqual(['1404-12-28', '10:00']);
    expect(when('0104-00:10', '1405-01-03')).toEqual(['1405-01-04', '00:10']);
    expect(when('0105-10:00', '1405-01-03')).toEqual(['1404-01-05', '10:00']);
  });
  test('two digits for the year are never one of long ago', () => {
    expect(when('99/12/25 12:11')).toEqual(['1399-12-25', '12:11']);
    expect(when('04/12/25 12:11')).toEqual(['1404-12-25', '12:11']);
    // Somebody writes the day first, or counts the years in another way. That day would lie before everything.
    expect(when('08/10/05 12:11')).toEqual([null, '12:11']);
    expect(when('26/12/23 12:11')).toEqual([null, '12:11']);
  });
  test('a day that is still to come is not when it happened', () => {
    expect(when('سررسید 1406/02/01')).toEqual([null, null]);
    expect(when('سررسید 1406/02/01\n1405/10/05')).toEqual(['1405-10-05', null]);
  });
  test('what cannot be a day stays a number', () => {
    const r = read('خرید 350,000\nحساب:1345-10:20', TODAY);
    expect([r.day, r.time, r.mark]).toEqual([null, '10:20', '1345']);
  });
});

describe('a sum in words', () => {
  test.each([
    ['خرید ۲ میلیون و ۵۰۰ هزار تومان از فروشگاه نمونه', 25_000_000], ['برداشت 1 میلیون و 250 هزار تومان', 12_500_000], ['واریز 1 میلیارد و 200 میلیون ریال', 1_200_000_000],
    ['واریز 1 میلیارد و 200 میلیون و 300 هزار ریال', 1_200_300_000], ['خرید 350 هزار تومان', 3_500_000], ['خرید ۲٫۵ میلیون تومان', 25_000_000],
  ])('%s', (text, amount) => expect(read(text, TODAY).amount).toBe(amount));
  test('with what is left behind it', () => {
    const text = 'کیف فرضی\nخرید ۲ میلیون و ۵۰۰ هزار تومان از فروشگاه نمونه\nموجودی: ۶ میلیون و ۵۰۰ هزار تومان';
    expect(read(text, TODAY)).toMatchObject({ way: 'out', amount: 25_000_000, balance: 65_000_000 });
    expect(read(text, TODAY).spots).toHaveLength(2);
  });
});

describe('letters that only stretch or cover something', () => {
  test('a stretched word is still that word', () => {
    expect(read('بـانک نمونه\nبرداشـت: 350,000\nمانـده: 900,000', TODAY)).toMatchObject({ way: 'out', amount: 350_000, balance: 900_000, brand: 'بانک نمونه' });
    expect(split('رمـز خرید شما: 845120\nمبلغ: 350,000 ریال')).toMatchObject({ messages: [], secrets: 1 });
  });
  test('the covered digits of a card may be written as letters', () => {
    const [a, b] = ['2211', '9034'].map((end) => `بانک نمونه\nخرید: 350,000 ریال\nکارت: 6104XXXXXXXX${end}`) as [string, string];
    expect(read(a, TODAY)).toMatchObject({ amount: 350_000, mark: '6104********2211' });
    expect(sort(b, [feedFrom(a)])).toMatchObject({ fresh: [], unknown: [{ reading: { mark: '6104********9034' } }] });
    expect(sort(a.replace('XXXXXXXX', '••••••••'), [feedFrom(a)]).fresh).toHaveLength(1);
  });
  test('the name under which a message is known does not change with it', () => {
    expect(keyOf('رمـز 6104XXXX2211')).toBe(keyOf('رمـز  6104XXXX2211'));
    expect(keyOf('رمـز')).not.toBe(keyOf('رمز'));
    expect(keyOf('6104XXXX2211')).not.toBe(keyOf('6104****2211'));
  });
});

describe('several messages', () => {
  test('are cut at ###, on a line of its own or glued to the text', () => {
    expect(split(`###\r\n${SIGNED}\r\n### ${SPOKEN}\n###\n\n###   \n`)).toEqual({ messages: [SIGNED, SPOKEN], secrets: 0 });
    expect(split(SIGNED)).toEqual({ messages: [SIGNED], secrets: 0 });
    expect(split('  \n ')).toEqual({ messages: [], secrets: 0 });
  });
  test('one-time passwords are dropped and only counted', () => {
    const codes = [CODE, WALLET_CODE, 'کد تأیید شما: 73516', 'کد ورود: 7351', 'Your OTP is 735160', 'کد فعال\u200cسازی ۷۳۵۱۶', 'رمز یکبار مصرف\n735160\nمبلغ 350,000', 'رمز پویا: 735160\nموجودی: 5,230,000'];
    const got = split([SIGNED, ...codes].map((t) => `###${t}`).join('\n'));
    expect(got).toEqual({ messages: [SIGNED], secrets: codes.length });
    expect(split('رمز پویا\nخرید\nمبلغ: 350,000\n735160\nزمان باقی\u200cمانده: 2 دقیقه')).toEqual({ messages: [], secrets: 1 });
  });
  test('a purchase that only mentions a password is kept', () => {
    const text = 'خرید با رمز پویا\n350,000-\nمانده: 900,000';
    expect(split(text)).toEqual({ messages: [text], secrets: 0 });
    for (const kept of ['خرید رمزارز نمونه 350,000 ریال', 'خرید سیب قرمز 350,000 ریال']) expect(split(kept).messages).toEqual([kept]);
    const card = 'خرید با رمز پویا کارت 1234 مبلغ 350,000 ریال مانده 900,000 ریال';
    expect(split(card)).toEqual({ messages: [card], secrets: 0 });
  });
  test('a password is known by every name it goes by', () => {
    const names = ['کلمه عبور', 'کلمه\u200cی عبور شما', 'گذرواژه', 'گذر واژه یکبار مصرف', 'پسورد', 'کد عبور', 'کد اعتبارسنجی', 'کد اعتبار سنجی شما', 'OTP', 'PIN', 'Your code', 'Login code', 'passcode'];
    for (const name of names) expect([name, split(`${name}: 735160\nمبلغ خرید: 500,000 ریال\nپذیرنده: کافه آفتاب`).messages]).toEqual([name, []]);
    // A code that must not be told to anybody is one too, whatever it is called.
    for (const warning of ['محرمانه', 'این کد را به کسی ندهید', 'لطفاً در اختیار دیگران قرار ندهید', 'به هیچ\u200cکس نگوئید']) {
      expect([warning, split(`کد تراکنش شما 735160 است.\nمبلغ 500,000 ریال\n${warning}`).messages]).toEqual([warning, []]);
    }
  });
  test('also when the message tells what is left, wherever the password stands', () => {
    for (const text of [
      'رمز پویا\n735160\nموجودی: 5,230,000 ریال', 'رمز پویای شما برای خرید از فروشگاه آفتاب: 735160\nمانده: 5,000,000', 'رمز پویا\nمبلغ: 500,000\n735160\nمانده حساب: 5,000,000',
      '735160\nرمز پویای شما\nمانده حساب: 5,000,000', 'رمز ورود همراه بانک: 735160\nمانده: 5,000,000', 'رمز پویا\nکد: 735160\nمانده: 5,000,000',
    ]) expect([text, split(text)]).toEqual([text, { messages: [], secrets: 1 }]);
  });
  test('but not a day, an hour or the number of something else beside the word for it', () => {
    for (const text of [
      'خرید با رمز پویا 1405/10/05 12:11 مبلغ 350,000 ریال مانده 900,000 ریال', 'خرید با رمز پویا-1405/10/05-12:11\nمبلغ 350,000 ریال\nمانده 900,000 ریال',
      'خرید با رمز دوم از 1234567 مبلغ 350,000 ریال مانده 900,000 ریال', 'خرید با رمز دوم پایانه 445566 مبلغ 350,000 ریال مانده 900,000 ریال',
      'خرید با رمز پویا: 350,000-\nحساب: 40015577\n051007-12:00\nمانده: 900,000', 'خرید با رمز پویا مبلغ 350000 مانده 900000',
      // A sign says that the money is gone, also when nobody tells what is left.
      'خرید با رمز پویا\n350,000-\nحساب: 40015577', 'انتقال: 5,000,000-\nکد: 123456\nکارت *1234',
      'برداشت: 350,000-\n40015577\nمانده: 900,000\nاطلاعات کارت خود را در اختیار دیگران قرار ندهید',
      'خرید با رمزینه 350,000 ریال',
    ]) expect([text, split(text)]).toEqual([text, { messages: [text], secrets: 0 }]);
  });
  test('nothing of a password comes out of reading it either', () => {
    for (const text of [CODE, WALLET_CODE]) {
      expect(read(text, TODAY)).toEqual({
        way: null, amount: null, balance: null, mark: null, fee: false, day: null, time: null, spots: [], at: { amount: null, balance: null, mark: null }, brand: null, frame: '',
      });
    }
  });
});

describe('two messages in one text, without a mark between them', () => {
  const one = 'بانک نمونه\nبرداشت: 2,000,000\nمانده: 98,000,000\n1405/10/05-12:30';
  const two = 'بانک نمونه\nبرداشت: 3,000,000\nمانده: 95,000,000\n1405/10/05-13:30';
  test('are two, with the same names as when they come alone', () => {
    expect(split(`${one}\n${two}`).messages).toEqual([one, two]);
    expect(split(`${one}\n\n${two}\n`).messages).toEqual([one, two]);
    expect(sort(`${one}\n${two}`, [feedFrom(one)]).fresh.map((f) => [f.key, f.reading.amount])).toEqual([[keyOf(one), 2_000_000], [keyOf(two), 3_000_000]]);
  });
  test('the name of the bank at the top and at the bottom makes no two of one', () => {
    for (const text of [`${one}\nبانک نمونه`, 'برداشت: 2,000,000\nبرداشت: 2,000,000', `مانده: 5,000,000\nمانده: 5,000,000`]) expect(split(text).messages).toEqual([text]);
  });
});

describe('the key of a message', () => {
  test('is the same however the letters, digits and spaces are written', () => {
    expect(keyOf('بانك نمونه\nخريد: ۳٬۱۸۰')).toBe(keyOf(' بانک  نمونه\r\nخرید:\u200f 3٬180 '));
  });
  test('differs when anything else does', () => {
    expect(new Set([SIGNED, SIGNED.replace('16:25', '16:26'), SIGNED.replace('-', '+'), SPOKEN].map(keyOf)).size).toBe(4);
  });
  test('never changes, because it is stored', () => {
    expect(keyOf('خرید 350,000')).toBe('0hb4fo40t6xoc1');
    expect(keyOf('أإؤئة آ ي ك ى\u200c٤۴4 Aa')).toBe('01657ao1po317g');
  });
});

describe('learning from the user', () => {
  /** Every way to point at the numbers of a message: one for the amount, one or none for what is left, one or none for the account. */
  const allFacts = (text: string): { amount: number; balance: number | null; mark: number | null }[] => {
    const { spots } = read(text, TODAY);
    const money = spots.flatMap((s, i) => (s.rial === null ? [] : [i]));
    return money.filter((i) => spots[i]!.rial! > 0).flatMap((amount) =>
      [null, ...money].filter((b) => b !== amount).flatMap((balance) =>
        [null, ...spots.keys()].filter((m) => m === null || (m !== amount && m !== balance)).map((mark) => ({ amount, balance, mark }))));
  };
  /** The verb stands behind other numbers: what the user sees first, and the next one of that sender. */
  const FAR: [where: string, first: string, next: string, shown: { amount: number; balance: number | null; mark: number | null }, expected: Partial<Reading>][] = [
    ['behind what is left, the day and the time', 'مشتری گرامی، 1,250,000 از 8,400,000 ریال در 10/03 ساعت 11:52 جابه\u200cجا شد', 'مشتری گرامی، 690,000 از 7,710,000 ریال در 10/06 ساعت 7:20 جابه\u200cجا شد',
      { amount: 0, balance: 1, mark: null }, { amount: 690_000, balance: 7_710_000, day: '1405-10-06', time: '07:20' }],
    ['behind the account and the day', 'مبلغ 1,250,000 ریال از حساب 1234 در تاریخ 1405/10/03 منتقل شد', 'مبلغ 690,000 ریال از حساب 1234 در تاریخ 1405/10/06 منتقل شد',
      { amount: 0, balance: null, mark: 1 }, { amount: 690_000, balance: null, mark: '1234', day: '1405-10-06' }],
    ['before the day', 'مبلغ 1,250,000 ریال از حساب 1234 منتقل شد در 1405/10/03', 'مبلغ 690,000 ریال از حساب 1234 منتقل شد در 1405/10/06',
      { amount: 0, balance: null, mark: 1 }, { amount: 690_000, mark: '1234' }],
    ['on another line, with the bank under it', 'مشتری گرامی\n1,250,000 ریال در 10/03 ساعت 11:52\nاز 8,400,000 ریال شما کم شد\nبانک نمونه', 'مشتری گرامی\n690,000 ریال در 10/06 ساعت 7:20\nاز 7,710,000 ریال شما کم شد\nبانک نمونه',
      { amount: 0, balance: 1, mark: null }, { amount: 690_000, balance: 7_710_000 }],
    ['in the sentence after it', 'مبلغ 1,250,000 ریال، حساب 1234. در 1405/10/03 منتقل شد. مانده: 8,400,000', 'مبلغ 690,000 ریال، حساب 1234. در 1405/10/06 منتقل شد. مانده: 7,710,000',
      { amount: 0, balance: 2, mark: 1 }, { amount: 690_000, balance: 7_710_000, mark: '1234' }],
  ];
  const LINES = 'خرید: 1,000,000\nخرید: 2,000,000\nخرید: 3,000,000\nخرید: 4,000,000\nخرید: 5,000,000\nخرید: 6,000,000';
  const EVERY = [...FORMATS.map(([, text]) => text), ...BANK, FEE, ...WALLET, SPOKEN, ...FAR.map(([, first]) => first), LINES, '7,000,000\n350,000\n350,000\n12,000,000', 'مبلغ 350.000 و 350.000'];

  test.each(EVERY.map((text) => [text]))('what was shown is what is read again: %j', (text) => {
    const { spots } = read(text, TODAY);
    expect(allFacts(text)).not.toHaveLength(0);
    for (const facts of allFacts(text)) {
      for (const way of ['in', 'out'] as const) {
        const shape = learn(text, { ...facts, way });
        const r = read(text, TODAY, shape);
        expect(r.at).toEqual(facts);
        expect(r.amount).toBe(spots[facts.amount]!.rial);
        expect(Math.abs(r.balance ?? 0)).toBe(facts.balance === null ? 0 : spots[facts.balance]!.rial);
        expect(r.mark === null).toBe(facts.mark === null);
        // The direction too, but not against a sign, and not without a single word that could tell it.
        const signed = /^[+\-−]|[+\-−]$/.test(text.slice(Math.max(0, spots[facts.amount]!.from - 1), spots[facts.amount]!.to + 1));
        if (!signed) expect(r.way).toBe(r.way === null && !shape.ways.length ? null : way);
      }
    }
  });
  test('the direction cannot be learned against a sign, from a payment that failed, or without a word', () => {
    const shown = { amount: 0, balance: null, mark: null };
    const again = (text: string, way: 'in' | 'out') => read(text, TODAY, learn(text, { ...shown, way })).way;
    expect(again('خرید: 350,000-', 'in')).toBe('out');
    expect(again('برداشت 350,000 ریال ناموفق بود', 'out')).toBe(null);
    expect(again('پیام نمونه\n350,000', 'out')).toBe(null);
    // Against the words it can.
    expect(again('خرید: 350,000', 'in')).toBe('in');
    expect(again('350,000 ریال به حساب شما نشست', 'out')).toBe('out');
  });
  test('a number that was not shown as the account is not taken for it again', () => {
    const text = 'خرید: 350,000\nکارت همراه 445566\nمانده: 900,000';
    const plain = 'خرید: 350,000\nکارت 445566\nمانده: 900,000';
    expect(read(plain, TODAY).mark).toBe('445566');
    const shape = learn(plain, { amount: 0, balance: 2, mark: null, way: 'out' });
    expect(read(plain.replace('445566', '778899'), TODAY, shape)).toMatchObject({ mark: null, amount: 350_000, balance: 900_000 });
    expect(read(text, TODAY).mark).toBe(null);
  });
  test('toman is learned when only what is left does not say it', () => {
    const text = 'خرید 45,000 تومان\nمانده: 300,000';
    const shape = learn(text, { amount: 0, balance: 1, mark: null, way: 'out', toman: true });
    expect(read(text, TODAY, shape)).toMatchObject({ amount: 450_000, balance: 3_000_000 });
  });
  test('after a wrong guess the next message of that sender is read right', () => {
    const first = 'اعتبار خرید 9,000,000 ریال\nسهم این بار 480,000 ریال';
    const guess = read(first, TODAY);
    expect(guess.amount).toBe(9_000_000);
    const shape = learn(first, { amount: 1, balance: 0, mark: null, way: 'out' });
    expect(read('اعتبار خرید 8,390,000 ریال\nسهم این بار 610,000 ریال', TODAY, shape)).toMatchObject({ way: 'out', amount: 610_000, balance: 8_390_000 });
  });
  test('a message built in another way is still read by its own words', () => {
    const shape = learn('اعتبار خرید 9,000,000 ریال\nسهم این بار 480,000 ریال', { amount: 1, balance: 0, mark: null, way: 'out' });
    expect(read('تخفیف 20,000 ریال\nخرید 350,000 ریال', TODAY, shape)).toMatchObject({ way: 'out', amount: 350_000, balance: null });
  });
  test('numbers without any word are found by what stands around them', () => {
    const shape = learn('پیام نمونه\n7,000,000\n350,000\n12,000,000', { amount: 1, balance: 2, mark: null, way: 'out' });
    expect(read('پیام نمونه\n8,000,000\n420,000\n11,580,000', TODAY, shape)).toMatchObject({ amount: 420_000, balance: 11_580_000 });
  });
  test('a learned purchase does not spoil a deposit of the same sender', () => {
    const shape = learn(SIGNED, { amount: 0, balance: 2, mark: 1, way: 'out' });
    expect(read(SIGNED.replace('خريداينترنتي:3,180,000-', 'واريز:25,000,000+'), TODAY, shape))
      .toMatchObject({ way: 'in', amount: 25_000_000, balance: 27_450_000, mark: '12345' });
    expect(shape.ways).toEqual([]);
  });
  test('a word that says nothing by itself gets its direction', () => {
    const shape = learn('انتقال: 5,000,000\nمانده: 12,000,000', { amount: 0, balance: 1, mark: null, way: 'in' });
    expect(read('انتقال: 7,000,000\nمانده: 19,000,000', TODAY, shape)).toMatchObject({ way: 'in', amount: 7_000_000 });
    expect(read('انتقال: 7,000,000-\nمانده: 19,000,000', TODAY, shape).way).toBe('out');
  });
  test('what was learned goes before the known words, but only for the same words', () => {
    const shape = learn('کیف نمونه\nشارژ کیف\nمبلغ: 5,000,000', { amount: 0, balance: null, mark: null, way: 'in' });
    expect(read('کیف نمونه\nشارژ کیف\nمبلغ: 800,000', TODAY, shape)).toMatchObject({ way: 'in', amount: 800_000 });
    expect(read('کیف نمونه\nخرید شارژ\nمبلغ: 200,000', TODAY, shape)).toMatchObject({ way: 'out', amount: 200_000 });
  });
  test('words that look like a reminder are learned too', () => {
    const text = 'سررسید قسط\nمبلغ: 350,000';
    expect(read(text, TODAY).way).toBe(null);
    const shape = learn(text, { amount: 0, balance: null, mark: null, way: 'out' });
    expect(read('سررسید قسط\nمبلغ: 420,000', TODAY, shape)).toMatchObject({ way: 'out', amount: 420_000 });
  });
  test('the name of a person is never learned as a direction', () => {
    const shape = learn('سارا نمونه 350,000 ریال به کیفت ریخت', { amount: 0, balance: null, mark: null, way: 'in' });
    expect(read('رضا نمونه 200,000 ریال به کیفت ریخت', TODAY, shape).way).toBe('in');
    expect(read('سارا نمونه 200,000 ریال از کیفت کم شد', TODAY, shape).way).toBe(null);
    expect(learn('سارا عزیز، 350,000 ریال به کیفت ریخت', { amount: 0, balance: null, mark: null, way: 'in' }).ways[0]!.words).not.toContain('سارا');
    const sent = learn('انتقال پول\nسارا عزیز، 350,000 ریال به رضا نمونه انتقال دادی.', { amount: 0, balance: null, mark: null, way: 'out' });
    expect(read('انتقال پول\nسارا عزیز، 90,000 ریال به مینا فرضی انتقال دادی.', TODAY, sent).way).toBe('out');
    const to = learn('انتقال به رضا نمونه: 350,000', { amount: 0, balance: null, mark: null, way: 'out' });
    expect(read('انتقال به مینا فرضی: 90,000', TODAY, to).way).toBe('out');
    expect(read('انتقال به حساب شما: 90,000', TODAY, to).way).toBe('in');
  });
  test.each(FAR)('a verb %s', (_, first, next, shown, expected) => {
    expect(read(first, TODAY).way).toBe(null);
    const known = feedFrom(first, { shape: learn(first, { ...shown, way: 'out' }) });
    expect(sort(next, [known])).toMatchObject({ fresh: [{ reading: { way: 'out', ...expected } }], unknown: [] });
  });
  test.each([
    ['what is left', 'پیام نمونه\n350,000\nموجودی\n900,000'],
    ['another number', 'پیام نمونه\n350,000\nکد پیگیری\n4455'],
    ['a title', 'اطلاعیه تراکنش\n350,000 ریال\nمانده: 900,000'],
    ['thanks', 'پیام نمونه\n350,000 ریال\nمانده: 900,000\nبا تشکر'],
    ['the bank at the end', 'مشتری گرامی\n350,000 ریال\nمانده: 900,000\nبانک نمونه'],
    ['that it went well', 'مبلغ 350,000 ریال در 10/03 ساعت 11:52 با موفقیت انجام شد. مانده: 900,000'],
    ['who it was', '350,000 ریال سارا نمونه به حساب 1234'],
  ])('words that do not tell a direction are not learned: %s', (_, text) => {
    expect(learn(text, { amount: 0, balance: null, mark: null, way: 'out' }).ways).toEqual([]);
  });
  test('what was learned from one message of a sender fits its other ones', () => {
    for (const family of [[...BANK, FEE], WALLET]) {
      for (const first of family) {
        const { at: { amount, balance, mark }, way } = read(first, TODAY);
        const shape = learn(first, { amount: amount!, balance, mark, way: way! });
        for (const next of family) expect(read(next, TODAY, shape)).toEqual(read(next, TODAY));
      }
    }
  });
  test('a number that is not what is left is not taken for it again', () => {
    const text = 'خرید: 350,000\nموجودی امتیاز: 4,000,000';
    expect(read(text, TODAY).balance).toBe(4_000_000);
    const shape = learn(text, { amount: 0, balance: null, mark: null, way: 'out' });
    expect(read('خرید: 90,000\nموجودی امتیاز: 4,100,000', TODAY, shape)).toMatchObject({ amount: 90_000, balance: null });
    // There was none in the message that was shown, so the others are still read by their words.
    expect(read(BANK[1]!, TODAY, learn(FEE, { amount: 0, balance: null, mark: 1, way: 'out' })).balance).toBe(58_216_000);
  });
  test('a sender that writes toman without saying so', () => {
    const shape = learn('خرید: 45,000\nمانده: 300,000', { amount: 0, balance: 1, mark: null, way: 'out', toman: true });
    expect(read('خرید: 55,000\nمانده: 245,000', TODAY, shape)).toMatchObject({ amount: 550_000, balance: 2_450_000 });
    expect(read('خرید: 55,000 ریال\nمانده: 245,000', TODAY, shape)).toMatchObject({ amount: 55_000 });
    expect(learn('خرید: 45,000 تومان', { amount: 0, balance: null, mark: null, way: 'out', toman: true })).not.toHaveProperty('toman');
  });
  test('a number that tells the account', () => {
    const shape = learn('مشترک 5521\nخرید 350,000', { amount: 1, balance: null, mark: 0, way: 'out' });
    expect(read('مشترک 5521\nخرید 90,000', TODAY).mark).toBe(null);
    expect(read('مشترک 5521\nخرید 90,000', TODAY, shape)).toMatchObject({ mark: '5521', amount: 90_000 });
  });
});

describe('what was learned from one message, and a number that means something else in the next one', () => {
  const taught = (text: string, amount: number, way: 'in' | 'out' = 'out'): Feed => feedFrom(text, { shape: learn(text, { amount, balance: null, mark: null, way }) });
  test.each([
    ['a fee behind the amount', 'بانک نمونه\nمبلغ خرید: 3,150,000\nکارمزد خرید: 6,000\n12:30'], ['a code', 'بانک نمونه\nکد خرید: 915027\nمبلغ: 3,150,000 ریال\n12:30'],
    ['a limit', 'بانک نمونه\nخرید: 3,150,000\nسقف خرید: 100,000,000\n12:30'],
  ])('%s', (_, next) => {
    const feed = taught('بانک نمونه\nخرید: 480,000', 0);
    expect(sort(next, [feed])).toMatchObject({ fresh: [{ reading: { way: 'out', amount: 3_150_000 } }] });
  });
  test('unless that is what the user has shown', () => {
    const feed = taught('بانک نمونه\nکارمزد خرید: 6,000\nخرید: 480,000', 0);
    expect(sort('بانک نمونه\nکارمزد خرید: 7,000\nخرید: 590,000', [feed])).toMatchObject({ fresh: [{ reading: { amount: 7_000 } }] });
  });
  test('a word that goes on with the ending of another person says something else', () => {
    const feed = taught('کیف فرضی\nنیما فرضی 60,000 تومان برایت فرستاد', 0, 'in');
    expect(sort('کیف فرضی\nسحر فرضی 90,000 تومان برایت فرستاد', [feed])).toMatchObject({ fresh: [{ reading: { way: 'in' } }] });
    for (const next of ['60,000 تومان به سحر فرضی فرستادی', '60,000 تومان برای سحر فرضی فرستاده شد', '60,000 تومان به سحر فرضی فرستادید']) {
      expect(sort(`کیف فرضی\n${next}`, [feed])).toMatchObject({ fresh: [], unknown: [{ reading: { amount: 600_000, way: null } }] });
    }
  });
});

describe('a message of a known sender that may not tell that money moved', () => {
  const [feed] = [feedFrom('بانک نمونه\nخرید: 480,000 ریال\nمانده: 9,000,000\n1405/10/05-12:30')];
  test.each([
    ['an offer', 'بانک نمونه\nتسهیلات 200,000,000 ریالی را همین امروز دریافت کنید'], ['something that comes later', 'بانک نمونه\nقسط ماه آینده: 8,000,000 ریال'],
    ['a prize', 'بانک نمونه\nدر قرعه کشی 50,000,000 ریال دریافت کنید'],
  ])('%s is asked about', (_, text) => expect(sort(text, [feed])).toMatchObject({ fresh: [], unknown: [{ key: keyOf(text) }] }));
  test.each([
    ['what is left', 'بانک نمونه\nخرید 700,000 ریال\nمانده 8,300,000 ریال'], ['an hour', 'بانک نمونه\nخرید 700,000 ریال در ساعت 12:30'], ['a sign', 'بانک نمونه\nخرید 700,000-'],
  ])('one that tells %s is written down', (_, text) => expect(sort(text, [feed]).fresh).toHaveLength(1));
  test('so is one like the one that was shown', () => {
    const quiet = feedFrom('بانک نمونه\nخرید: 480,000 ریال');
    expect(sort('بانک نمونه\nخرید: 700,000 ریال', [quiet]).fresh).toHaveLength(1);
  });
});

describe('a purchase that was taken back', () => {
  const at = (what: string, left: string, time: string): string => `بانک نمونه\n${what}\nحساب: 40015577\nمانده: ${left}\n1405/10/05-${time}`;
  const file = (...list: string[]): string => list.join('\n###');
  const feed = feedFrom(at('خرید: 480,000', '9,000,000', '08:00'));
  const ways = (text: string, txns: Txn[] = []) => sort(text, [feed], txns).fresh.map((f) => f.reading.way);
  test.each(['ابطال خرید: 512,000', 'لغو خرید: 512,000', 'استرداد خرید: 512,000', 'پرداخت سود: 512,000', 'پرداخت حقوق: 512,000'])('what is left tells that the money came back: %s', (what) => {
    expect(ways(file(at('خرید: 100,000', '9,000,000', '09:00'), at(what, '9,512,000', '10:00')))).toEqual(['out', 'in']);
    expect(ways(at(what, '9,512,000', '10:00'), [txn({ sms: ['x'], left: 9_000_000, day: '1405-10-05', time: '09:00' })])).toEqual(['in']);
    expect(ways(at(what, '9,512,000', '10:00'), [txn({ kind: 'move', accountId: 'two', toId: 'one', sms: ['x'], toLeft: 9_000_000, toAt: '1405-10-05 09:00' })])).toEqual(['in']);
  });
  test('a word or a sign that means only one thing is believed', () => {
    expect(ways(file(at('خرید: 100,000', '9,000,000', '09:00'), at('برداشت: 512,000', '9,512,000', '10:00')))).toEqual(['out', 'out']);
    expect(ways(file(at('خرید: 100,000', '9,000,000', '09:00'), at('خرید: 512,000-', '9,512,000', '10:00')))).toEqual(['out', 'out']);
  });
  test('so is every message when nobody knows what there was before, or in which order they came', () => {
    expect(ways(at('خرید: 512,000', '9,512,000', '10:00'))).toEqual(['out']);
    expect(ways(file(at('خرید: 100,000', '9,000,000', '09:00'), at('خرید: 512,000', '8,488,000', '10:00')))).toEqual(['out', 'out']);
    const same = file(at('خرید: 100,000', '9,000,000', '09:00'), at('واریز: 1,024,000', '10,024,000', '10:00'), at('خرید: 512,000', '9,512,000', '10:00'));
    expect(ways(same)).toEqual(['out', 'in', 'out']);
  });
  test('many of them are read in no time', () => {
    const text = file(...Array.from({ length: 4_000 }, (_, i) => at(`خرید: ${i + 10},000`, `${900 - (i % 100)},000,000`, `${10 + (i % 10)}:${10 + (i % 50)}`)));
    const start = performance.now();
    sort(text, [feed]);
    expect(performance.now() - start).toBeLessThan(4_000);
  });
});

describe('sorting what was pasted', () => {
  const other = SIGNED.replace('حساب:12345', 'حساب:67890').replace('3,180,000-', '700,000-');

  test('a file with everything in it', () => {
    const file = [SIGNED, CODE, other, SPOKEN, 'فردا جلسه ساعت 10:30 است', 'بانک ناشناس\nبرداشت: 120,000\nمانده: 480,000'].map((t) => `###${t}`).join('\n');
    const feeds = [feedFrom(SIGNED, { accountId: 'one' }), feedFrom(other, { accountId: 'two' }), feedFrom(SPOKEN, { accountId: 'three' })];
    const got = sort(file, feeds);
    expect(got.fresh.map((f) => [f.feed.accountId, f.reading.way, f.reading.amount])).toEqual([['one', 'out', 3_180_000], ['two', 'out', 700_000], ['three', 'out', 640_000]]);
    expect(got.fresh[0]).toMatchObject({ key: keyOf(SIGNED), text: SIGNED });
    expect(got.unknown.map((u) => u.reading.amount)).toEqual([120_000]);
    expect(got).toMatchObject({ old: 0, secrets: 1, other: 1 });
    expect(JSON.stringify(got)).not.toContain('735160');
  });

  test('two accounts of one bank are told apart by the number in the message', () => {
    const feeds = [feedFrom(SIGNED, { accountId: 'one' })];
    expect(sort(other, feeds)).toMatchObject({ fresh: [], unknown: [{ reading: { mark: '67890' } }] });
    expect(sort(other, [...feeds, feedFrom(other, { accountId: 'two' })]).fresh[0]!.feed.accountId).toBe('two');
  });
  test('covered numbers are the same however many stars they have', () => {
    const [a, b] = ['خرید با کارت 6037**1234 مبلغ 250,000 ریال', 'خرید با کارت 6037****1234 مبلغ 90,000 ریال'];
    expect(sort(b, [feedFrom(a)]).fresh).toHaveLength(1);
  });
  test('the full number of an account and its last digits are the same account', () => {
    expect(sort(FEE, [feedFrom(BANK[0]!)]).fresh).toMatchObject([{ feed: { accountId: 'one' }, reading: { amount: 72_000 } }]);
    expect(sort(BANK[0]!, [feedFrom(FEE)]).fresh).toHaveLength(1);
    // Three digits can be the end of too many.
    expect(sort(FEE, [feedFrom(BANK[0]!, { mark: '321' })]).unknown).toHaveLength(1);
    expect(sort(FEE, [feedFrom(BANK[0]!, { mark: '54322' })]).unknown).toHaveLength(1);
  });
  test('the very same number goes before one that only ends alike', () => {
    const feeds = [feedFrom(BANK[0]!), feedFrom(FEE, { accountId: 'two' })];
    expect(sort(FEE, feeds).fresh).toMatchObject([{ feed: { accountId: 'two' } }]);
    expect(sort(BANK[0]!, feeds).fresh).toMatchObject([{ feed: { accountId: 'one' } }]);
  });
  test('when the last digits fit two accounts it is asked about', () => {
    const feeds = [feedFrom(FEE), feedFrom(FEE, { mark: '9999954321', accountId: 'two' })];
    expect(sort(BANK[0]!, feeds)).toMatchObject({ fresh: [], unknown: [{ reading: { mark: '54321' } }] });
    expect(sort(BANK[0]!, [feeds[0]!, feedFrom(FEE, { mark: '9999954321' })]).fresh).toHaveLength(1);
  });
  test('the same last digits at another bank are another account', () => {
    expect(sort(FEE.replace('نمونه', 'دیگر'), [feedFrom(BANK[0]!)]).unknown).toHaveLength(1);
  });
  test('a covered number fits the full one when both ends do', () => {
    const paid = (card: string): string => `خرید با کارت ${card} مبلغ 250,000 ریال`;
    expect(sort(paid('6037690000001234'), [feedFrom(paid('6037**1234'))]).fresh).toHaveLength(1);
    expect(sort(paid('*1234'), [feedFrom(paid('6037690000001234'))]).fresh).toHaveLength(1);
    expect(sort(paid('6219690000001234'), [feedFrom(paid('6037**1234'))]).fresh).toHaveLength(0);
    expect(sort(paid('6219**1234'), [feedFrom(paid('6037**1234'))]).fresh).toHaveLength(0);
  });
  test('without a number for the account the name at the top decides, when only one account fits', () => {
    const next = SPOKEN.replace('640,000', '90,000');
    expect(sort(next, [feedFrom(SPOKEN), feedFrom(SIGNED, { accountId: 'two' })]).fresh).toMatchObject([{ feed: { accountId: 'one' } }]);
    expect(sort(next, [feedFrom(SPOKEN), feedFrom(SPOKEN, { accountId: 'two' })])).toMatchObject({ fresh: [], unknown: [{}] });
    expect(sort(next, [feedFrom(SPOKEN), feedFrom(SPOKEN)]).fresh).toHaveLength(1);
  });
  test('without a name too, the way it is written decides', () => {
    const [a, b] = ['خرید: 350,000\nفروشگاه گل\nموجودی: 2,000,000\n10/05 12:30', 'واریز: 90,000\nموجودی: 2,090,000\n10/06 8:32'];
    expect(read(a, TODAY).frame).toBe(read(b, TODAY).frame);
    expect(sort(b, [feedFrom(a)]).fresh).toHaveLength(1);
    expect(sort('برداشت 90,000 ریال\nمانده 2,090,000 ریال', [feedFrom(a)]).fresh).toHaveLength(0);
    // Another name at the top is another sender.
    expect(sort(`بانک دیگر\n${b}`, [feedFrom(`بانک نمونه\n${a}`)]).fresh).toHaveLength(0);
  });
  test('what happened does not change the frame, even when only the sign tells it', () => {
    expect(new Set(BANK.map((text) => read(text, TODAY).frame)).size).toBe(1);
    expect(new Set(WALLET.map((text) => read(text, TODAY).frame)).size).toBe(1);
    expect(read('انتقال: 350,000\nمانده: 900,000', TODAY).frame).toBe(read('واریز: 90,000\nمانده: 990,000', TODAY).frame);
  });
  test('names and numbers do not change the frame', () => {
    expect(read(SPOKEN, TODAY).frame).toBe(read(SPOKEN.replace('سارا', 'محمد رضا').replace('640,000', '1,200,000'), TODAY).frame);
    expect(read(SPOKEN, TODAY).frame).not.toBe(read(SIGNED, TODAY).frame);
  });
  test('a known sender whose message is not clear is asked about', () => {
    const text = 'بانک نمونه\nانتقال: 350,000\nحساب:12345\nمانده:900,000';
    expect(sort(text, [feedFrom(SIGNED)])).toMatchObject({ fresh: [], unknown: [{ key: keyOf(text), reading: { amount: 350_000, way: null } }] });
    const shape = learn(text, { amount: 0, balance: 2, mark: 1, way: 'in' });
    expect(sort(text, [feedFrom(SIGNED, { shape })]).fresh).toMatchObject([{ reading: { way: 'in' } }]);
  });
  test('an account number that was shown by the user finds the account again', () => {
    const text = 'مشترک 5521\nخرید 350,000';
    const shape = learn(text, { amount: 1, balance: null, mark: 0, way: 'out' });
    const feeds = [feedFrom(text, { mark: '5521', shape }), feedFrom(text, { mark: '7733', shape, accountId: 'two' })];
    expect(sort('مشترک 7733\nخرید 90,000', feeds).fresh).toMatchObject([{ feed: { accountId: 'two' }, reading: { mark: '7733', amount: 90_000 } }]);
  });

  test('what was brought in before does not come again', () => {
    const feeds = [feedFrom(SIGNED)];
    const { add } = entriesOf(sort(SIGNED, feeds).fresh, [], { day: TODAY, time: '10:00' });
    const saved = txn(add[0]!);
    expect(sort(SIGNED, feeds, [saved])).toMatchObject({ fresh: [], unknown: [], old: 1 });
    // Written by hand first, or put into another item: the key alone is enough.
    expect(sort(SIGNED, feeds, [txn({ sms: [keyOf(SIGNED)] })])).toMatchObject({ fresh: [], old: 1 });
    expect(sort(SIGNED, feeds, [txn({ id: `sms-${keyOf(SIGNED)}` })])).toMatchObject({ fresh: [], old: 1 });
  });
  test('an item that was deleted stays away', () => {
    expect(sort(SIGNED, [feedFrom(SIGNED)], [txn({ sms: [keyOf(SIGNED)], deleted: true })])).toMatchObject({ fresh: [], old: 1 });
    // One that has given its message to another item does not know it any more.
    expect(sort(SIGNED, [feedFrom(SIGNED)], [txn({ id: `sms-${keyOf(SIGNED)}`, deleted: true })])).toMatchObject({ fresh: [{}], old: 0 });
  });
  test('a message that was skipped is not asked about again', () => {
    expect(sort(SIGNED, [], [], [keyOf(SIGNED)])).toMatchObject({ unknown: [], old: 0, skipped: [keyOf(SIGNED)] });
  });
  test('the same words more than once are more than one message', () => {
    const text = 'خرید: 350,000\nبلیت';
    const key = keyOf(text);
    const three = [text, text, text].join('\n###\n');
    expect(sort(three, [feedFrom(text)]).fresh.map((f) => f.key)).toEqual([key, `${key}-2`, `${key}-3`]);
    expect(sort(three, [feedFrom(text)], [txn({ sms: [key] }), txn({ sms: [`${key}-2`] })])).toMatchObject({ old: 2, fresh: [{ key: `${key}-3` }] });
  });
  test('but only one, delivered twice, when they tell the same balance', () => {
    const three = [SIGNED, SIGNED, SIGNED].join('\n###\n');
    expect(sort(three, [feedFrom(SIGNED)])).toMatchObject({ fresh: [{ key: keyOf(SIGNED) }], unknown: [], old: 2 });
    expect(sort(three, [])).toMatchObject({ fresh: [], unknown: [{ key: keyOf(SIGNED) }], old: 2 });
    expect(sort(three, [feedFrom(SIGNED)], [txn({ sms: [keyOf(SIGNED)] })])).toMatchObject({ fresh: [], unknown: [], old: 3 });
  });
});

describe('a message that the phone writes twice', () => {
  // One part of the phone takes every message with a balance as it is, another one every message with a password, without its long numbers.
  const whole = 'بانک نمونه\nخرید با رمز پویا: 350,000-\nحساب: ۴۰۰۱۵۵۷۷\nمانده: 900,000\n051007-12:00';
  const cut = 'بانک نمونه\nخرید با رمز پویا: 350,000-\nحساب: \nمانده: 900,000\n-12:00';
  const feeds = [feedFrom(whole), feedFrom(cut)];
  const keys = (text: string[], txns: Txn[] = [], skipped: string[] = [], known = feeds) => {
    const found = sort(text.join('\n###'), known, txns, skipped);
    return [found.fresh.map((f) => f.key), found.unknown.map((f) => f.key), found.old + found.skipped.length];
  };

  test('is one message, whichever of the two comes first, and the whole one is read', () => {
    expect(keys([whole, cut])).toEqual([[keyOf(whole)], [], 1]);
    expect(keys([cut, whole])).toEqual([[keyOf(whole)], [], 1]);
    expect(keys([cut, whole], [], [], [])).toEqual([[], [keyOf(whole)], 1]);
  });
  test('also when one of the two came with an earlier file', () => {
    for (const first of [whole, cut]) {
      for (const text of [[whole, cut], [cut, whole]]) {
        expect(keys(text, [txn({ sms: [keyOf(first)] })])).toEqual([[], [], 2]);
        expect(keys(text, [], [keyOf(first)])).toEqual([[], [], 2]);
      }
    }
    expect(keys([whole], [txn({ sms: [keyOf(cut)] })])).toEqual([[], [], 1]);
  });
  test('one that was skipped is named as it is known, so that it can be asked about after all', () => {
    expect(sort(whole, feeds, [], [keyOf(cut)]).skipped).toEqual([keyOf(cut)]);
    expect(sort(whole, feeds, [], [keyOf(whole)]).skipped).toEqual([keyOf(whole)]);
  });
  test('two messages that differ only in a long number are still two', () => {
    const second = whole.replace('۴۰۰۱۵۵۷۷', '۴۰۰۱۵۵۸۸');
    const both = [whole, second].map(keyOf);
    const known = [feedFrom(whole), feedFrom(second, { accountId: 'two' })];
    expect(keys([whole, second], [], [], known)).toEqual([both, [], 0]);
    expect(keys([whole, cut, cut, second], [], [], known)).toEqual([both, [], 2]);
  });
});

describe('what is written down', () => {
  test('a new message becomes an item without a name, in the order of time', () => {
    const { add, change } = entriesOf([got('b', one, 'out', 300_000, '1405-10-05', '13:00'), got('a', one, 'in', 200_000, '1405-10-04', '23:00')], [], at);
    expect(add).toEqual([
      { id: 'sms-a', kind: 'in', accountId: 'one', amount: 200_000, day: '1405-10-04', time: '23:00', sms: ['a'] },
      { id: 'sms-b', kind: 'out', accountId: 'one', amount: 300_000, day: '1405-10-05', time: '13:00', sms: ['b'] },
    ]);
    expect(change).toEqual([]);
  });
  test('without a day or a time it happened now', () => {
    const place = (day: string | null, time: string | null) => { const [t] = entriesOf([got('a', one, 'out', 5, day, time)], [], at).add; return [t!.day, t!.time]; };
    expect(place(null, null)).toEqual([TODAY, '10:00']);
    expect(place(null, '09:30')).toEqual([TODAY, '09:30']);
    expect(place(null, '23:30')).toEqual(['1405-10-07', '23:30']);
    expect(place('1405-10-05', null)).toEqual(['1405-10-05', NO_HOUR]);
  });
  test('a message that says its day but no hour came before the next one of that day', () => {
    const list = [got('a', one, 'in', 5, '1405-10-05', null), got('b', one, 'out', 6, '1405-10-05', '13:00'), got('c', one, 'out', 7, '1405-10-05', null)];
    expect(entriesOf(list, [], at).add.map((t) => [t.id, t.time])).toEqual([['sms-a', '13:00'], ['sms-b', '13:00'], ['sms-c', NO_HOUR]]);
  });
  describe('on the day an account was added, what was left tells whether a message without an hour was before that', () => {
    const account = (extra: Partial<Account> = {}): Account => ({ ...base(), id: 'one', type: 'account', name: 'یک', opening: 100_000_000, openedAt: '1405-10-05 21:00', active: true, order: 0, ...extra });
    const told = (key: string, amount: number, balance: number) => got(key, one, 'out', amount, '1405-10-05', null, { balance });
    const left = (a: Account, list: Found[], txns: Txn[] = []): number | undefined => {
      const { add, change } = entriesOf(list, txns, at, [], [a]);
      const changed = new Map(change.map(([t, patch]) => [t.id, patch]));
      const all = [...txns.map((t) => ({ ...t, ...changed.get(t.id) })), ...add.map((t, i): Txn => ({ ...t, type: 'txn', updatedAt: 9e9, by: 'a', createdAt: 9e9 + i }))];
      return balances([a], [...all.filter((t) => !settled([a], all).some((s) => s.id === t.id)), ...settled([a], all)].filter((t) => !t.deleted)).get('one');
    };
    test('it goes on from the first balance', () => expect(left(account(), [told('a', 2_000_000, 98_000_000)])).toBe(98_000_000));
    test('the first balance knew of it already', () => expect(left(account(), [told('a', 2_000_000, 100_000_000)])).toBe(100_000_000));
    test('some before and some after', () => {
      const list = [told('a', 5_000_000, 103_000_000), told('b', 3_000_000, 100_000_000), told('c', 2_000_000, 98_000_000), told('d', 1_000_000, 97_000_000)];
      expect(left(account(), list)).toBe(97_000_000);
      expect(left(account(), list.slice(1, 3))).toBe(98_000_000);
    });
    test('the same for a balance that was typed in later', () => {
      const typed = txn({ id: 'typed', kind: 'out', amount: 10_000_000, left: 90_000_000, day: '1405-10-05', time: '15:00' });
      const a = account({ openedAt: '1405-10-01 08:00' });
      expect(left(a, [told('a', 4_000_000, 90_000_000)], [typed])).toBe(90_000_000);
      expect(left(a, [told('a', 4_000_000, 86_000_000)], [typed])).toBe(86_000_000);
    });
  });
  test('a message that does not say when came before the next one that does', () => {
    const list = [got('a', one, 'in', 5, '1405-10-03', '09:00'), got('b', one, 'out', 6, null, null), got('c', one, 'out', 7, '1405-10-05', '13:00'), got('d', one, 'out', 8, null, null)];
    expect(entriesOf(list, [], at).add.map((t) => [t.id, t.day, t.time])).toEqual([
      ['sms-a', '1405-10-03', '09:00'], ['sms-b', '1405-10-05', '13:00'], ['sms-c', '1405-10-05', '13:00'], ['sms-d', TODAY, '10:00'],
    ]);
  });
  test('the first of several that say only an hour was on the day that those behind it tell', () => {
    const list = [got('a', one, 'out', 5, null, '18:30'), got('b', one, 'out', 6, null, '12:15'), got('c', one, 'out', 7, null, '14:00')];
    const late = { day: TODAY, time: '20:00' };
    expect(whenWas('a', list, late)).toEqual({ day: '1405-10-07', time: '18:30' });
    expect(whenWas('b', list, late)).toEqual({ day: TODAY, time: '12:15' });
    expect(whenWas('x', list, late)).toBeUndefined();
  });
  test('nothing is stored that has no value', () => {
    const { add } = entriesOf([got('a', one, 'out', 5_000_000), got('b', two, 'in', 5_000_000), got('c', one, 'out', 6)], [], at);
    for (const t of add) expect(Object.values(t)).not.toContain(undefined);
  });

  test('a message about a fee already has its name', () => {
    const [found] = sort(FEE, [feedFrom(BANK[0]!)]).fresh;
    expect(entriesOf([found!], [], at).add).toEqual([
      { id: `sms-${keyOf(FEE)}`, kind: 'out', accountId: 'one', amount: 72_000, day: TODAY, time: '10:00', categoryId: MISC_ID, note: 'کارمزدِ بانک', sms: [keyOf(FEE)] },
    ]);
  });
  test('also when it was written by hand without one, but never against the user', () => {
    const fee = got('a', one, 'out', 72_000, '1405-10-05', '12:00', { fee: true });
    const own = (more: Partial<Txn>) => entriesOf([fee], [txn({ amount: 72_000, ...more })], at).change[0]![1];
    expect(own({})).toMatchObject({ sms: ['a'], categoryId: MISC_ID, note: 'کارمزدِ بانک' });
    expect({ note: 'پیامک', ...own({ note: 'پیامک' }) }).toMatchObject({ categoryId: MISC_ID, note: 'پیامک' });
    expect(own({ categoryId: 'cat-net' })).not.toHaveProperty('categoryId');
    expect(own({ categoryId: 'cat-net' })).not.toHaveProperty('note');
  });
  test('a fee is never half of a move', () => {
    const { add } = entriesOf([got('a', one, 'out', 72_000, '1405-10-05', '12:00', { fee: true }), got('b', two, 'in', 72_000)], [], at);
    expect(add.map((t) => t.kind)).toEqual(['out', 'in']);
  });

  test('an item that was written by hand takes the message instead of standing twice', () => {
    const own = txn({ amount: 300_000, day: '1405-10-05', time: '20:00', categoryId: 'cat-food' });
    expect(entriesOf([got('a', one, 'out', 300_000)], [own], at)).toEqual({ add: [], change: [[own, { sms: ['a'], day: '1405-10-05', time: '12:00' }]] });
    // A message that does not say when leaves the time as it was.
    expect(entriesOf([got('a', one, 'out', 300_000, null, null)], [own], { day: '1405-10-05', time: '22:00' })).toEqual({ add: [], change: [[own, { sms: ['a'] }]] });
  });
  test('also shortly after midnight, but not a day later', () => {
    const own = txn({ amount: 300_000, day: '1405-10-06', time: '00:20' });
    expect(entriesOf([got('a', one, 'out', 300_000, '1405-10-05', '23:50')], [own], at).change).toHaveLength(1);
    expect(entriesOf([got('a', one, 'out', 300_000, '1405-10-05', '12:00')], [own], at).change).toHaveLength(0);
  });
  test('only when account, direction and amount are the same, and it has no message yet', () => {
    const no = [
      txn({ amount: 300_000, accountId: 'two' }), txn({ amount: 300_000, kind: 'in' }), txn({ amount: 310_000 }),
      txn({ amount: 300_000, deleted: true }), txn({ amount: 300_000, sms: ['x'], categoryId: 'cat-food' }),
    ];
    const { add, change } = entriesOf([got('a', one, 'out', 300_000)], no, at);
    expect([add.length, change.length]).toEqual([1, 0]);
  });
  test('one item takes one message, the nearest first', () => {
    const [far, near] = [txn({ amount: 300_000, time: '08:00' }), txn({ amount: 300_000, time: '12:05' })];
    const { add, change } = entriesOf([got('a', one, 'out', 300_000), got('b', one, 'out', 300_000, '1405-10-05', '12:30'), got('c', one, 'out', 300_000, '1405-10-05', '12:40')], [far, near], at);
    expect(change).toMatchObject([[{ id: near.id }, { sms: ['a'] }], [{ id: far.id }, { sms: ['b'] }]]);
    expect(add.map((t) => t.id)).toEqual(['sms-c']);
  });
  test('a move written by hand takes the messages of both sides', () => {
    const own = txn({ kind: 'move', toId: 'two', amount: 5_000_000, fee: 10_000 });
    const both = [got('a', one, 'out', 5_010_000), got('b', two, 'in', 5_000_000)];
    expect(entriesOf(both, [own], at)).toEqual({ add: [], change: [[own, { sms: ['a', 'b'], day: '1405-10-05', time: '12:00' }]] });
    expect(entriesOf([got('b', two, 'in', 5_000_000, '1405-10-05', '11:59'), both[0]!], [own], at)).toEqual({ add: [], change: [[own, { sms: ['a', 'b'], day: '1405-10-05', time: '12:00', toAt: '1405-10-05 11:59' }]] });
    // The other side may come with a later file.
    expect(entriesOf([both[1]!], [{ ...own, sms: ['a'] }], at)).toMatchObject({ add: [], change: [[{}, { sms: ['a', 'b'] }]] });
    expect(entriesOf([both[1]!], [{ ...own, sms: ['a', 'x'] }], at).add).toHaveLength(1);
    // Or the first side with a later one.
    expect(entriesOf([both[0]!], [{ ...own, sms: ['b'], toLeft: 9_000_000 }], at)).toMatchObject({ add: [], change: [[{}, { sms: ['a', 'b'] }]] });
    // The same sum sent once more is a new item.
    expect(entriesOf([got('c', one, 'out', 5_000_000)], [{ ...own, sms: ['a'] }], at).add).toHaveLength(1);
  });

  test('and learns from them what the bank kept on the way', () => {
    const own = txn({ kind: 'move', toId: 'two', amount: 5_000_000 });
    const both = [got('a', one, 'out', 5_009_000), got('b', two, 'in', 5_000_000)];
    const learned = { sms: ['a', 'b'], day: '1405-10-05', time: '12:00', fee: 9_000, categoryId: MISC_ID };
    expect(entriesOf(both, [own], at)).toEqual({ add: [], change: [[own, learned]] });
    expect(entriesOf([...both].reverse(), [own], at)).toEqual({ add: [], change: [[own, learned]] });
    expect(entriesOf([both[0]!], [{ ...own, sms: ['b'], toLeft: 9_000_000 }], at)).toMatchObject({ add: [], change: [[{}, { ...learned, sms: ['a', 'b'] }]] });
    // Another sum that is only a little larger does not take the place of the right one.
    const near = [got('x', one, 'out', 5_040_000, '1405-10-05', '10:00'), got('a', one, 'out', 5_000_000)];
    expect(entriesOf(near, [own], at)).toMatchObject({ add: [{ id: 'sms-x', kind: 'out' }], change: [[{}, { sms: ['a'] }]] });
    // Only a move has a fee, only one that nobody has written down, and no more than a fee can be.
    expect(entriesOf([both[0]!], [txn({ amount: 5_000_000, categoryId: 'cat-food' })], at).add).toHaveLength(1);
    expect(entriesOf([both[0]!], [{ ...own, fee: 5_000 }], at).add).toHaveLength(1);
    expect(entriesOf([got('a', one, 'out', 5_110_000)], [own], at).add).toHaveLength(1);
  });

  test('money that leaves one own account and arrives in another is one move', () => {
    const { add, change } = entriesOf([got('in', two, 'in', 5_000_000, '1405-10-05', '12:03'), got('out', one, 'out', 5_000_000)], [], at);
    expect(add).toEqual([{ id: 'sms-out', kind: 'move', accountId: 'one', toId: 'two', amount: 5_000_000, day: '1405-10-05', time: '12:00', toAt: '1405-10-05 12:03', sms: ['out', 'in'] }]);
    expect(change).toEqual([]);
  });
  test('a move remembers when the money arrived, as long as that was another minute', () => {
    const [out, into] = [got('a', one, 'out', 5_000_000), got('b', two, 'in', 5_000_000, '1405-10-05', '12:04')];
    const patch = (fresh: Found[], own: Partial<Txn>) => entriesOf(fresh, [txn({ kind: 'move', toId: 'two', amount: 5_000_000, ...own })], at).change[0]![1];
    expect(entriesOf([out, got('b', two, 'in', 5_000_000)], [], at).add[0]).not.toHaveProperty('toAt');
    // Written down by hand: both sides at once, or one of them with a later file.
    expect(patch([out, into], {})).toMatchObject({ time: '12:00', toAt: '1405-10-05 12:04' });
    expect(patch([into], { sms: ['a'], time: '12:00' })).toEqual({ sms: ['a', 'b'], toAt: '1405-10-05 12:04' });
    // As long as nobody told when it left, it has the time of its arrival, and keeps that for the other account.
    const first = { sms: ['b'], day: '1405-10-05', time: '12:04', toAt: '1405-10-05 12:04' };
    expect(patch([into], {})).toEqual(first);
    expect({ ...first, ...patch([out], { ...first, toLeft: 9_000_000 }) }).toEqual({ sms: ['a', 'b'], day: '1405-10-05', time: '12:00', toAt: '1405-10-05 12:04' });
    // Some banks take hours.
    expect(patch([got('b', two, 'in', 5_000_000, '1405-10-05', '16:30')], { sms: ['a'], time: '12:00' })).toEqual({ sms: ['a', 'b'], toAt: '1405-10-05 16:30' });
    // A message that does not say when tells nothing new.
    expect(patch([got('b', two, 'in', 5_000_000, null, null)], { sms: ['a'], day: TODAY, time: '08:00' })).toEqual({ sms: ['a', 'b'] });
  });
  test('what the bank kept on the way is its fee', () => {
    const [t] = entriesOf([got('out', one, 'out', 5_010_000), got('in', two, 'in', 5_000_000)], [], at).add;
    expect(t).toMatchObject({ kind: 'move', amount: 5_000_000, fee: 10_000, categoryId: MISC_ID });
  });
  test('other pairs stay two items', () => {
    const pair = (out: number, into: number, time: string, to = two) => entriesOf([got('out', one, 'out', out), got('in', to, 'in', into, '1405-10-05', time)], [], at).add.map((t) => t.kind);
    expect(pair(5_000_000, 5_000_000, '12:30')).toEqual(['move']);
    expect(pair(5_000_000, 5_000_000, '12:31')).toEqual(['out', 'in']);
    // Money does not arrive before it has left, but the clocks of two banks may differ a little.
    expect(pair(5_000_000, 5_000_000, '11:55')).toEqual(['move']);
    expect(pair(5_000_000, 5_000_000, '11:54')).toEqual(['in', 'out']);
    expect(pair(5_000_000, 5_000_000, '12:03', one)).toEqual(['out', 'in']);
    expect(pair(5_000_000, 5_010_000, '12:03')).toEqual(['out', 'in']);
    expect(pair(100_000_000, 99_640_000, '12:03')).toEqual(['out', 'in']);
    expect(pair(1_000_000, 980_000, '12:03')).toEqual(['out', 'in']);
  });
  test('the other half may have come with an earlier file', () => {
    const out = txn({ id: 'sms-a', sms: ['a'], amount: 5_010_000, time: '12:00' });
    expect(entriesOf([got('b', two, 'in', 5_000_000, '1405-10-05', '12:04')], [out], at)).toEqual({
      add: [], change: [[out, { kind: 'move', accountId: 'one', toId: 'two', amount: 5_000_000, day: '1405-10-05', time: '12:00', toAt: '1405-10-05 12:04', fee: 10_000, categoryId: MISC_ID, source: undefined, sms: ['a', 'b'] }]],
    });
    const into = txn({ id: 'sms-b', sms: ['b'], kind: 'in', accountId: 'two', amount: 5_000_000, time: '12:04' });
    expect(entriesOf([got('a', one, 'out', 5_000_000)], [into], at)).toEqual({
      add: [], change: [[into, { kind: 'move', accountId: 'one', toId: 'two', amount: 5_000_000, day: '1405-10-05', time: '12:00', toAt: '1405-10-05 12:04', fee: undefined, categoryId: undefined, source: undefined, sms: ['a', 'b'] }]],
    });
  });
  test('but not when it already has a name, or was written by hand', () => {
    const named = txn({ id: 'sms-b', sms: ['b'], kind: 'in', source: 'gift', accountId: 'two', amount: 5_000_000, time: '12:04' });
    const manual = txn({ kind: 'in', accountId: 'two', amount: 5_000_000, time: '12:04' });
    expect(entriesOf([got('a', one, 'out', 5_000_000)], [named, manual], at)).toMatchObject({ add: [{ kind: 'out' }], change: [] });
  });
  test('of several fitting halves the one without a fee, then the nearest one', () => {
    const { add } = entriesOf([got('out', one, 'out', 5_000_000), got('x', two, 'in', 4_990_000, '1405-10-05', '12:01'), got('y', two, 'in', 5_000_000, '1405-10-05', '12:20'), got('z', two, 'in', 5_000_000, '1405-10-05', '12:09')], [], at);
    expect(add.find((t) => t.kind === 'move')!.sms).toEqual(['out', 'z']);
    expect(add).toHaveLength(3);
  });
  test('what could not be read is left out', () => {
    expect(entriesOf([{ ...got('a', one, 'out', 5), reading: { ...read('', TODAY) } }], [], at)).toEqual({ add: [], change: [] });
  });
});

const M = 1_000_000;
const DAY = '1405-10-05';
/** A message that also tells what is left. */
const tells = (key: string, way: 'in' | 'out', amount: number, time: string, balance: number | null, f = one, more: Partial<Reading> = {}): Found =>
  got(key, f, way, amount, DAY, time, { balance, ...more });
/** An item that came with a message before. */
const came = (key: string, extra: Partial<Txn>): Txn => txn({ id: `sms-${key}`, sms: [key], categoryId: 'cat-food', ...extra });
const FEE_NOTE = 'کارمزدِ بانک';
const feesOf = ({ add }: { add: { id: string; amount: number }[] }) => add.filter((t) => t.id.endsWith('-fee')).map((t) => [t.id, t.amount]);

describe('what the bank says is left', () => {
  test('stays with the item', () => {
    expect(entriesOf([tells('a', 'out', 3 * M, '12:00', 7 * M)], [], at).add).toMatchObject([{ id: 'sms-a', left: 7 * M }]);
    expect(entriesOf([tells('a', 'out', 3 * M, '12:00', null)], [], at).add[0]).not.toHaveProperty('left');
    const own = txn({ amount: 3 * M, time: '20:00' });
    expect(entriesOf([tells('a', 'out', 3 * M, '12:00', 7 * M)], [own], at).change).toEqual([[own, { sms: ['a'], left: 7 * M, day: DAY, time: '12:00' }]]);
  });
  test('a move has it for both accounts', () => {
    const [out, into] = [tells('a', 'out', 5 * M, '12:00', 7 * M), tells('b', 'in', 5 * M, '12:02', 20 * M, two)];
    const both = { left: 7 * M, toLeft: 20 * M };
    expect(entriesOf([out, into], [], at).add).toMatchObject([both]);
    expect(entriesOf([out, into], [txn({ kind: 'move', toId: 'two', amount: 5 * M })], at).change).toMatchObject([[{}, both]]);
    expect(entriesOf([into], [came('a', { categoryId: undefined, amount: 5 * M, time: '12:00', left: 7 * M })], at).change).toMatchObject([[{}, both]]);
    expect(entriesOf([out], [came('b', { categoryId: undefined, kind: 'in', accountId: 'two', amount: 5 * M, time: '12:02', left: 20 * M })], at).change).toMatchObject([[{}, both]]);
    // What was left on one side never ends up on the other.
    const [[, patch]] = entriesOf([tells('a', 'out', 5 * M, '12:00', null)], [came('b', { categoryId: undefined, kind: 'in', accountId: 'two', amount: 5 * M, time: '12:02', left: 20 * M })], at).change as [[Txn, Partial<Txn>]];
    expect(patch).toMatchObject({ toLeft: 20 * M });
    expect(patch).toHaveProperty('left', undefined);
  });
});

describe('a fee that the bank kept without a word', () => {
  /** The first account had this much, a while before. */
  const had = (left: number, extra: Partial<Txn> = {}): Txn => came('x', { kind: 'in', source: 'other', categoryId: undefined, amount: 5, time: '09:00', left, ...extra });

  test('is found in what it says is left', () => {
    const texts = [wallet('واریز پول', '23,000,000ریال به حساب شما نشست.', '48,520,000'), wallet('برداشت پول', '7,000,000ریال از حساب شما پرید.', '41,448,000', '۲۱:۰۹')];
    const [a, b] = texts.map(keyOf);
    const { fresh } = sort(texts.join('\n###\n'), [feedFrom(WALLET[0]!)]);
    expect(entriesOf(fresh, [], at)).toEqual({
      add: [
        { id: `sms-${a}`, kind: 'in', accountId: 'one', amount: 23 * M, day: '1405-08-02', time: '20:18', left: 48_520_000, sms: [a] },
        { id: `sms-${b}`, kind: 'out', accountId: 'one', amount: 7 * M, day: '1405-08-02', time: '21:09', left: 41_448_000, sms: [b] },
        { id: `sms-${b}-fee`, kind: 'out', accountId: 'one', amount: 72_000, day: '1405-08-02', time: '21:09', categoryId: MISC_ID, note: FEE_NOTE },
      ],
      change: [],
    });
  });
  test('needs a balance from before', () => {
    expect(feesOf(entriesOf([tells('a', 'out', 7 * M, '12:00', 41_448_000)], [txn({ time: '09:00' })], at))).toEqual([]);
    expect(feesOf(entriesOf([tells('a', 'out', 7 * M, '12:00', 41_448_000)], [had(48_520_000)], at))).toEqual([['sms-a-fee', 72_000]]);
    expect(feesOf(entriesOf([tells('a', 'out', 7 * M, '12:00', 41_448_000)], [had(48_520_000, { accountId: 'two' })], at))).toEqual([]);
  });
  test('is no more than a fee can be', () => {
    const kept = (amount: number, more: number) => feesOf(entriesOf([tells('a', 'out', amount, '12:00', 1_000 * M - amount - more)], [had(1_000 * M)], at))[0]?.[1];
    expect([kept(10 * M, 100_000), kept(10 * M, 100_010)]).toEqual([100_000, undefined]);
    expect([kept(100 * M, 200_000), kept(100 * M, 200_010)]).toEqual([200_000, undefined]);
    expect([kept(72_010, 72_000), kept(72_000, 72_000)]).toEqual([72_000, undefined]);
    expect([kept(10 * M, 0), kept(10 * M, -72_000)]).toEqual([undefined, undefined]);
  });
  test('is only looked for where money goes out', () => {
    expect(feesOf(entriesOf([tells('a', 'in', 7 * M, '12:00', 13_928_000)], [had(7 * M)], at))).toEqual([]);
  });
  test('everything since the last balance counts: by hand, without a balance, moves and their fees', () => {
    const between = [
      had(10 * M),
      txn({ amount: 300_000, time: '09:30' }),
      came('b', { amount: 200_000, time: '10:00' }),
      txn({ kind: 'move', toId: 'two', amount: 1_100_000, fee: 10_000, time: '10:30' }),
      txn({ kind: 'move', accountId: 'two', toId: 'one', amount: 2 * M, fee: 7_000, time: '10:40' }),
      txn({ amount: 5 * M, time: '11:00', accountId: 'two' }), txn({ amount: 5 * M, time: '11:00', deleted: true }),
    ];
    const kept = (left: number) => feesOf(entriesOf([tells('c', 'out', M, '12:00', left)], between, at));
    expect(kept(9_390_000)).toEqual([]);
    expect(kept(9_318_000)).toEqual([['sms-c-fee', 72_000]]);
  });
  test('one after the other, each from the balance before it', () => {
    const { add } = entriesOf([tells('a', 'out', 7 * M, '12:00', 92_928_000), tells('b', 'out', 12 * M, '13:00', 80_848_000), tells('c', 'out', M, '14:00', 79_848_000)], [had(100 * M)], at);
    expect(feesOf({ add })).toEqual([['sms-a-fee', 72_000], ['sms-b-fee', 80_000]]);
  });
  test('is not found twice by a later file', () => {
    const first = entriesOf([tells('a', 'out', 7 * M, '12:00', 92_928_000)], [had(100 * M)], at).add.map((t) => txn(t));
    for (const list of [first, [...first].reverse()]) {
      expect(feesOf(entriesOf([tells('b', 'out', M, '13:00', 91_928_000)], [had(100 * M), ...list], at))).toEqual([]);
      expect(feesOf(entriesOf([tells('b', 'out', M, '13:00', 91_856_000)], [had(100 * M), ...list], at))).toEqual([['sms-b-fee', 72_000]]);
    }
  });

  test('of a move is the fee of that move', () => {
    const [out, into] = [tells('a', 'out', 7 * M, '12:00', 41_448_000), tells('b', 'in', 7 * M, '12:01', 50 * M, two)];
    expect(entriesOf([out, into], [had(48_520_000)], at)).toEqual({
      add: [{ id: 'sms-a', kind: 'move', accountId: 'one', toId: 'two', amount: 7 * M, fee: 72_000, categoryId: MISC_ID, day: DAY, time: '12:00', toAt: `${DAY} 12:01`, left: 41_448_000, toLeft: 50 * M, sms: ['a', 'b'] }],
      change: [],
    });
    const own = txn({ kind: 'move', toId: 'two', amount: 7 * M, time: '12:30' });
    expect(entriesOf([out], [had(48_520_000), own], at)).toMatchObject({ add: [], change: [[{ id: own.id }, { sms: ['a'], fee: 72_000, categoryId: MISC_ID }]] });
  });
  test('next to a fee that the move already has, it is an item of its own', () => {
    const { add } = entriesOf([tells('a', 'out', 7_010_000, '12:00', 41_438_000), tells('b', 'in', 7 * M, '12:01', 50 * M, two)], [had(48_520_000)], at);
    expect(add).toMatchObject([{ id: 'sms-a', kind: 'move', fee: 10_000 }, { id: 'sms-a-fee', kind: 'out', accountId: 'one', amount: 72_000 }]);
  });
  test('also for an item that was written by hand, also when that was before the first balance', () => {
    const own = txn({ amount: 7 * M, time: '20:00', categoryId: 'cat-food', early: true });
    expect(entriesOf([tells('a', 'out', 7 * M, '12:00', 41_448_000)], [had(48_520_000), own], at).add).toEqual([
      { id: 'sms-a-fee', kind: 'out', accountId: 'one', amount: 72_000, day: DAY, time: '12:00', categoryId: MISC_ID, note: FEE_NOTE, early: true },
    ]);
  });
  test('that was added once never comes again, also when it was deleted', () => {
    const out = came('a', { categoryId: undefined, amount: 7 * M, time: '12:00', left: 41_448_000 });
    for (const deleted of [undefined, true] as const) {
      const fee = txn({ id: 'sms-a-fee', amount: 72_000, time: '12:00', categoryId: MISC_ID, note: FEE_NOTE, ...(deleted ? { deleted } : {}) });
      const { add, change } = entriesOf([tells('b', 'in', 7 * M, '12:01', 50 * M, two)], [had(48_520_000), out, fee], at);
      expect(add).toEqual([]);
      expect(change).toMatchObject([[{ id: 'sms-a' }, { kind: 'move', toId: 'two' }]]);
      expect(change[0]![1].fee).toBe(undefined);
    }
  });

  test('within one minute the messages count in the order in which they came', () => {
    const list = [tells('a', 'in', 5 * M, '12:00', 15 * M), tells('b', 'out', 3 * M, '12:00', 12 * M), tells('c', 'out', M, '12:00', 10_928_000)];
    expect(feesOf(entriesOf(list, [had(10 * M)], at))).toEqual([['sms-c-fee', 72_000]]);
    // What is stored lies in any order, and here only the time it was made tells which one was first.
    const stored = [had(10 * M), came('b', { amount: 3 * M, time: '12:00', left: 6_950_000, createdAt: 2 }), came('a', { amount: 50_000, time: '12:00', createdAt: 1 })];
    expect(feesOf(entriesOf([tells('c', 'out', M, '13:00', 5_878_000)], stored, at))).toEqual([['sms-c-fee', 72_000]]);
  });
  test('unless their balances tell that it was the other way round', () => {
    const list = [tells('b', 'out', 5_000, '12:00', 8_995_000), tells('a', 'out', M, '12:00', 9 * M), tells('c', 'out', M, '13:00', 7_995_000)];
    expect(feesOf(entriesOf(list, [had(10 * M)], at))).toEqual([]);
    expect(feesOf(entriesOf(list, [], at))).toEqual([]);
    // Also when the bank kept something from both.
    const both = [tells('b', 'out', 2 * M, '12:00', 6_856_000), tells('a', 'out', M, '12:00', 8_928_000)];
    expect(feesOf(entriesOf(both, [had(10 * M)], at))).toEqual([['sms-b-fee', 72_000], ['sms-a-fee', 72_000]].reverse());
    expect(feesOf(entriesOf(both, [], at))).toEqual([['sms-b-fee', 72_000]]);
  });
  test('a move that arrived a little later than it left does not mix up the other account', () => {
    const list = [
      tells('a', 'out', 90_000, '12:00', 5 * M, two), tells('b', 'in', 90_000, '12:04', 9 * M + 40_000),
      tells('c', 'out', 50_000, '12:02', 8_950_000), tells('d', 'out', M, '13:00', 8_040_000),
    ];
    expect(feesOf(entriesOf(list, [had(9 * M)], at))).toEqual([]);
  });

  test('that somebody wrote by hand is not added again', () => {
    const own = txn({ amount: 72_000, time: '20:00', categoryId: MISC_ID });
    expect(feesOf(entriesOf([tells('a', 'out', 7 * M, '12:00', 41_448_000)], [had(48_520_000), own], at))).toEqual([]);
    // But one is not two.
    const list = [tells('a', 'out', 7 * M, '12:00', 41_448_000), tells('b', 'out', 7 * M, '14:00', 34_376_000)];
    expect(feesOf(entriesOf(list, [had(48_520_000), own], at))).toEqual([['sms-b-fee', 72_000]]);
    // Also when it stands between the two, and nobody can say to which of them it belongs.
    expect(feesOf(entriesOf([list[0]!, tells('b', 'out', 7 * M, '22:00', 34_376_000)], [had(48_520_000), own], at)).map(([, amount]) => amount)).toEqual([72_000]);
  });
  test('that has a message of its own is not added again', () => {
    const [out, fee] = [tells('a', 'out', 7 * M, '12:00', 41_448_000), tells('b', 'out', 72_000, '12:00', null, one, { fee: true })];
    expect(entriesOf([out, fee], [had(48_520_000)], at).add.map((t) => t.id)).toEqual(['sms-a', 'sms-b']);
    expect(entriesOf([out, tells('b', 'out', 72_000, '12:01', 41_448_000, one, { fee: true })], [had(48_520_000)], at).add.map((t) => t.id)).toEqual(['sms-a', 'sms-b']);
    const next = tells('c', 'out', M, '15:00', 40_428_000);
    for (const left of [null, 41_448_000]) {
      expect(feesOf(entriesOf([out, tells('b', 'out', 72_000, '12:01', left, one, { fee: true }), next], [had(48_520_000)], at))).toEqual([['sms-c-fee', 20_000]]);
    }
    // It does not have to come on the same day, nor before everything else of that minute.
    const late = got('b', one, 'out', 72_000, '1405-10-07', '05:00', { fee: true });
    expect(feesOf(entriesOf([out, late, got('c', one, 'in', M, '1405-10-07', '18:00', { balance: 42_448_000 })], [had(48_520_000)], at))).toEqual([]);
    const minute = [tells('d', 'out', 13 * M, '12:00', 28_448_000), fee, out];
    expect(feesOf(entriesOf(minute, [had(48_520_000)], at))).toEqual([]);
    // Two of them, right before a message whose item was written by hand long ago.
    const own = txn({ amount: M, time: '15:00', categoryId: 'cat-food' });
    const quiet = (key: string) => got(key, one, 'out', 45_000, null, null, { fee: true });
    const { add, change } = entriesOf([quiet('b'), quiet('c'), tells('a', 'out', M, '15:00', 47_430_000)], [had(48_520_000), own], at);
    expect(feesOf({ add })).toEqual([]);
    const account: Account = { ...base(), type: 'account', name: 'بانک', opening: 48_520_000, openedAt: `${DAY} 08:00`, active: true, order: 0, id: 'one' };
    expect(toldOf(account, [had(48_520_000, { amount: 0 }), { ...own, ...change[0]![1] }, ...add.map((t) => txn(t))])).toMatchObject({ bank: 47_430_000, book: 47_430_000 });
  });
  test('another expense of the same size does not hide it, when the next balance shows that it stands where it belongs', () => {
    const [out, next] = [tells('a', 'out', 7 * M, '12:00', 41_448_000), tells('c', 'out', M, '22:00', 40_376_000)];
    for (const other of [txn({ amount: 72_000, time: '20:00', categoryId: 'cat-food' }), came('b', { amount: 72_000, time: '20:00' })]) {
      expect(feesOf(entriesOf([out, next], [had(48_520_000), other], at))).toEqual([['sms-a-fee', 72_000]]);
    }
    // Even when that next balance has a fee of its own in it.
    const told = tells('b', 'out', 72_000, '20:00', null, one, { fee: true });
    expect(feesOf(entriesOf([out, told, { ...next, reading: { ...next.reading, balance: 40_326_000 } }], [had(48_520_000)], at))).toEqual([['sms-a-fee', 72_000], ['sms-c-fee', 50_000]]);
  });
  test('a small sum that the user added to make the numbers equal is not taken for one', () => {
    const own = txn({ kind: 'in', source: 'other', amount: 50_000, time: '10:00' });
    expect(feesOf(entriesOf([tells('a', 'out', M, '12:00', 9 * M)], [had(10 * M), own], at))).toEqual([]);
  });
  test('an item that the user deleted still moved the money at the bank', () => {
    const gone = came('b', { amount: 50_000, time: '10:00', left: 9_950_000, deleted: true });
    expect(feesOf(entriesOf([tells('a', 'out', M, '12:00', 8_950_000)], [had(10 * M), gone], at))).toEqual([]);
    expect(feesOf(entriesOf([tells('a', 'out', M, '12:00', 8_950_000)], [had(10 * M), { ...gone, left: undefined }], at))).toEqual([]);
  });
  test('what was already in the first balance is not counted by the hour it was written', () => {
    const own = txn({ amount: 50_000, time: '10:00', early: true });
    expect(feesOf(entriesOf([tells('a', 'out', M, '12:00', 8_928_000)], [had(10 * M), own], at))).toEqual([['sms-a-fee', 72_000]]);
  });
  test('an item from the evening takes the time of its message, so that the balance stands in the right place', () => {
    const own = txn({ amount: 3 * M, time: '21:00', categoryId: 'cat-food' });
    const first = entriesOf([tells('a', 'out', 3 * M, '12:00', 7 * M), tells('b', 'out', 50_000, '15:00', 6_950_000)], [had(10 * M), own], at);
    expect(feesOf(first)).toEqual([]);
    const now = [had(10 * M), { ...own, ...first.change[0]![1] }, ...first.add.map((t) => txn(t))];
    expect(feesOf(entriesOf([tells('c', 'out', M, '22:00', 5_950_000)], now, at))).toEqual([]);
  });

  test('is taken back when a message comes late that explains it', () => {
    const fee = txn({ id: 'sms-c-fee', amount: 72_000, time: '12:00', categoryId: MISC_ID, note: FEE_NOTE });
    const list = [had(10 * M), came('c', { amount: M, time: '12:00', left: 8_928_000 }), fee];
    expect(entriesOf([tells('b', 'out', 72_000, '11:00', 9_928_000)], list, at)).toMatchObject({ add: [{ id: 'sms-b' }], change: [[fee, { deleted: true }]] });
    // Another expense of the same size, later that day, has nothing to do with it.
    expect(entriesOf([tells('d', 'out', 72_000, '15:00', 8_856_000)], list, at)).toMatchObject({ add: [{ id: 'sms-d' }], change: [] });
  });
});

describe('what came from the messages of an account', () => {
  test('are the items of both its sides, and the fees that were found for them', () => {
    const own = came('a', { amount: M });
    const fee = txn({ id: 'sms-a-fee', amount: 72_000, categoryId: MISC_ID, note: FEE_NOTE });
    const [out, into] = [came('b', { kind: 'move', toId: 'two' }), came('c', { kind: 'move', accountId: 'two', toId: 'one' })];
    const others = [txn({}), came('d', { accountId: 'two' }), txn({ id: 'sms-c-fee', accountId: 'two' }), txn({ id: 'sms-x-fee' })];
    expect(cameFrom('one', [...others, own, fee, out, into])).toEqual([own, fee, out, into]);
    expect(cameFrom('two', [...others, own, fee, out, into]).map((t) => t.id)).toEqual(['sms-d', 'sms-c-fee', 'sms-b', 'sms-c']);
  });
});

describe('the bank and the app side by side', () => {
  const account: Account = { ...base(), type: 'account', name: 'بانک', opening: 10 * M, openedAt: `${DAY} 08:00`, active: true, order: 0, id: 'one' };

  test('what the bank said last, and what the app had at that moment', () => {
    const list = [
      txn({ amount: M, time: '09:00' }),
      came('a', { amount: 2 * M, time: '10:00', left: 6_928_000 }), txn({ id: 'sms-a-fee', amount: 72_000, time: '10:00', categoryId: MISC_ID, note: FEE_NOTE }),
      txn({ amount: 500_000, time: '11:00' }),
      // None of these counts: earlier than the first balance, already in it, deleted, of another account.
      txn({ amount: 7, day: '1405-10-04' }), txn({ amount: 7, time: '09:30', early: true }), txn({ amount: 7, time: '09:30', deleted: true }), txn({ amount: 7, time: '09:30', accountId: 'two' }),
    ];
    for (const txns of [list, [...list].reverse()]) expect(toldOf(account, txns)).toEqual({ bank: 6_928_000, book: 6_928_000, day: DAY, time: '10:00', since: { day: DAY, time: '10:00' } });
    expect(toldOf(account, [...list, came('b', { amount: 100_000, time: '12:00', left: 6_300_000 })])).toEqual({ bank: 6_300_000, book: 6_328_000, day: DAY, time: '12:00', since: { day: DAY, time: '12:00' } });
  });
  test('also from the side where a move arrived', () => {
    const move = came('a', { kind: 'move', accountId: 'two', toId: 'one', amount: 3 * M, fee: 10_000, time: '12:00', left: 5, toLeft: 13 * M });
    expect(toldOf(account, [move])).toMatchObject({ bank: 13 * M, book: 13 * M, day: DAY, time: '12:00' });
  });
  test('there it counts from when it arrived', () => {
    const move = came('a', { kind: 'move', accountId: 'two', toId: 'one', amount: 3 * M, time: '07:58', toAt: `${DAY} 08:00`, toLeft: 13 * M });
    expect(toldOf(account, [move])).toEqual({ bank: 13 * M, book: 13 * M, day: DAY, time: '08:00', since: { day: DAY, time: '08:00' } });
    // Something that was bought between the two minutes came before it.
    const between = came('b', { amount: M, time: '08:01', left: 9 * M });
    expect(toldOf(account, [came('a', { ...move, toAt: `${DAY} 08:02`, toLeft: 12 * M }), between])).toMatchObject({ bank: 12 * M, book: 12 * M, time: '08:02' });
  });
  test('the last one is the one that follows from the others, when two came in one minute', () => {
    const [a, b] = [came('a', { amount: M, time: '12:00', left: 9 * M }), came('b', { amount: 5_000, time: '12:00', left: 8_995_000 })];
    for (const txns of [[a, b], [b, a]]) expect(toldOf(account, txns)).toMatchObject({ bank: 8_995_000, book: 8_995_000 });
    // Without a balance of its own, only the time it was made tells which one was first.
    const [c, d] = [came('c', { amount: 5_000, time: '12:00', createdAt: 1 }), came('d', { amount: M, time: '12:00', left: 8_900_000, createdAt: 2 })];
    for (const txns of [[c, d], [d, c]]) expect(toldOf(account, txns)).toMatchObject({ bank: 8_900_000, book: 8_995_000 });
  });
  test('nothing, as long as the bank has said nothing since the account was added', () => {
    expect(toldOf(account, [])).toBe(null);
    expect(toldOf(account, [txn({ time: '12:00' })])).toBe(null);
    expect(toldOf(account, [came('a', { day: '1405-10-04', left: 5 * M })])).toBe(null);
    expect(toldOf(account, [came('a', { time: '12:00', left: 5 * M, deleted: true })])).toBe(null);
  });
  test('it also tells which message shows the difference first', () => {
    // The first balance was typed by heart, and later something was bought that no message told.
    const list = [came('a', { amount: M, time: '10:00', left: 8_700_000 }), came('b', { amount: 2 * M, time: '12:00', left: 6_700_000 })];
    expect(toldOf(account, list)).toEqual({ bank: 6_700_000, book: 7 * M, day: DAY, time: '12:00', since: { day: DAY, time: '10:00' } });
    const more = [...list, came('c', { amount: M, time: '14:00', left: 5_200_000 }), came('d', { amount: M, time: '16:00', left: 4_200_000 })];
    expect(toldOf(account, more)).toEqual({ bank: 4_200_000, book: 5 * M, day: DAY, time: '16:00', since: { day: DAY, time: '14:00' } });
  });
  test('what the user wrote to make the numbers equal does so wherever it stands', () => {
    // The messages agree with each other, so only the first balance can be wrong.
    const list = [came('a', { amount: M, time: '10:00', left: 8_700_000 }), came('b', { amount: 2 * M, time: '12:00', left: 6_700_000 })];
    for (const time of ['08:00', '09:59', '11:59', '12:00', '18:00']) {
      expect(toldOf(account, [...list, txn({ amount: 300_000, time })])).toMatchObject({ bank: 6_700_000, book: 6_700_000 });
      // Something else that the bank does not know yet is no reason to ask again.
      expect(toldOf(account, [...list, txn({ amount: 300_000, time }), txn({ amount: 5_000, time: '12:30' })])).toMatchObject({ bank: 6_700_000, book: 6_700_000 });
    }
    expect(toldOf(account, [...list, txn({ amount: 200_000, time: '18:00' })])).toMatchObject({ bank: 6_700_000, book: 7 * M });
  });
  test('several things written down after the last message explain what is missing together', () => {
    // No message came of two purchases, or one that did was divided into three.
    const last = came('a', { amount: M, time: '10:00', left: 8_200_000 });
    const later = [txn({ amount: 500_000, time: '18:00' }), txn({ amount: 70_000, time: '18:01' }), txn({ amount: 300_000, time: '18:02' })];
    expect(toldOf(account, [last, later[0]!])).toMatchObject({ bank: 8_200_000, book: 9 * M });
    expect(toldOf(account, [last, ...later])).toMatchObject({ bank: 8_200_000, book: 8_200_000 });
    expect(toldOf(account, [last, ...later, txn({ kind: 'in', source: 'gift', amount: 900_000, time: '19:00' })])).toMatchObject({ bank: 8_200_000, book: 8_200_000 });
    expect(toldOf(account, [came('a', { amount: M, time: '10:00', left: 8_300_000 }), ...later])).toMatchObject({ bank: 8_300_000, book: 9 * M });
  });
  test('a number that the user typed counts as well', () => {
    const own = txn({ kind: 'in', source: 'other', amount: 40_000, time: '13:00', left: 9_040_000 });
    expect(toldOf(account, [came('a', { amount: M, time: '12:00', left: 9_040_000 }), own])).toMatchObject({ bank: 9_040_000, book: 9_040_000, day: DAY, time: '13:00' });
  });
});

describe('many messages at once', () => {
  const taken = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  const three = [one, two, feed({ accountId: 'three' })];

  test('those of years, of several accounts', () => {
    const list = Array.from({ length: 4_000 }, (_, i) => got(`m${i}`, three[i % 3]!, i % 2 ? 'in' : 'out', 1_000 * (i + 5), addDays('1403-01-01', i >> 2), `1${i % 4}:30`));
    expect(taken(() => entriesOf(list, [], at))).toBeLessThan(1_500);
  });
  test('those of a bank that never says when, and whose balances do not follow from each other', () => {
    const list = Array.from({ length: 1_000 }, (_, i) => got(`m${i}`, one, i % 3 ? 'out' : 'in', 1_000 * (i + 5), null, null, { balance: ((i * 7_919) % 1_000) * M }));
    let made: Txn[] = [];
    expect(taken(() => { made = entriesOf(list, [], at).add.map((t) => txn(t)); })).toBeLessThan(1_500);
    expect(taken(() => toldOf({ ...base(), type: 'account', name: 'بانک', opening: M, openedAt: '1400-01-01 00:00', active: true, order: 0, id: 'one' }, made))).toBeLessThan(1_500);
  });
});
