import type { Account, Category, Rec, Source, Txn } from '../core/model.ts';
import { CASH_ID, DEFAULT_CATEGORIES, MISC_ID, RESALE_ID } from '../core/model.ts';
import type { Rial } from '../core/money.ts';
import { addDays, addMonths, type Day, daysBetween, type Month, monthOf, weekday } from '../core/shamsi.ts';

const MAIN = 'sample-main';
const CARD = 'sample-card';
const thousand = 10_000;

const LIMITS: Record<string, number> = {
  'cat-food': 5_000, 'cat-ride': 1_800, 'cat-cafe': 2_200, 'cat-friends': 2_000, 'cat-family': 1_000, 'cat-health': 800, 'cat-gym': 1_200,
  'cat-clothes': 1_500, 'cat-net': 700, 'cat-gift': 500, [MISC_ID]: 600,
};
const FOOD = [420, 380, 610, 290, 540, 470, 350, 690, 310, 450];

/** About three months of made-up life, always ending yesterday. No number here belongs to anyone. */
export function sampleRecords(today: Day): Rec[] {
  const month = monthOf(today);
  const start: Day = `${addMonths(month, -2)}-01`;
  const base = { updatedAt: 1, by: 'sample' };
  const account = (id: string, name: string, opening: number, order: number): Account =>
    ({ ...base, id, type: 'account', name, opening: opening * thousand, openedAt: `${start} 00:00`, active: true, order });
  const records: Rec[] = [
    account(MAIN, 'بانکِ اصلی', 31_000, 0), account(CARD, 'کارتِ خرید', 4_200, 1), account(CASH_ID, 'پولِ نقد', 300, 2),
    ...DEFAULT_CATEGORIES.map((c, order): Category => ({
      ...base, ...c, type: 'category', order, limits: (c.id === RESALE_ID ? {} : { [addMonths(month, -1)]: LIMITS[c.id]! * thousand }) satisfies Record<Month, Rial>,
    })),
  ];

  let n = 0;
  const add = (kind: Txn['kind'], day: Day, time: string, amount: number, accountId: string, rest: Partial<Txn>): void => {
    n++;
    records.push({ ...base, id: `sample-${n}`, type: 'txn', kind, day, time, amount: amount * thousand, accountId, createdAt: n, ...rest });
  };

  for (let i = 0; i < daysBetween(start, today); i++) {
    const day = addDays(start, i);
    const m = monthOf(day);
    const d = Number(day.slice(8));
    const w = weekday(day);
    const spend = (time: string, categoryId: string, amount: number, accountId = CARD, note?: string): void =>
      add('out', day, time, amount, accountId, note ? { categoryId, note } : { categoryId });
    const income = (time: string, source: Source, amount: number, rest: Partial<Txn>): void =>
      add('in', day, time, amount, MAIN, { source, ...rest });

    if (d === 1 && m !== addMonths(month, -1)) income('09:20', 'salary', m === month ? 50_000 : 25_000, { note: m === month ? 'حقوقِ دو ماه' : 'حقوق' });
    if (w <= 4) spend('08:10', 'cat-ride', 60, CASH_ID, 'تاکسی');
    if (d % 3 === 1) spend('18:40', 'cat-food', FOOD[i % FOOD.length]!);
    if (w === 4) spend('13:15', 'cat-cafe', 180, CARD, 'ناهار');
    if (w === 5) spend('21:05', 'cat-cafe', 390);
    if (w === 6 && d % 2 === 0) spend('19:30', 'cat-friends', 520, MAIN);
    if (d === 2) spend('17:00', 'cat-gym', 1_200, MAIN, 'شهریه‌ی ماه');
    if (d === 3) spend('11:30', 'cat-net', 330, CARD, 'اینترنتِ خانه');
    if (d === 4) add('move', day, '12:00', 1_500, MAIN, { toId: CASH_ID, categoryId: MISC_ID });
    if (d === 4) add('move', day, '12:05', 5_500, MAIN, { toId: CARD, categoryId: MISC_ID, fee: thousand });
    if (d === 5) spend('20:10', 'cat-family', 600, MAIN);
    if (d === 6) spend('10:00', 'cat-net', 99, CARD, 'اشتراکِ موسیقی');
    if (d === 9) spend('19:45', 'cat-health', 310, CARD, 'داروخانه');
    if (d % 11 === 4) spend('16:20', MISC_ID, 85);
    if (d === 14 && m === addMonths(month, -1)) spend('18:00', 'cat-clothes', 1_150, MAIN, 'کفش');
    if (d === 16 && m === addMonths(month, -1)) income('12:30', 'refund', 250, { categoryId: 'cat-clothes' });
    if (d === 8 && m === addMonths(month, -1)) spend('17:45', RESALE_ID, 3_000, MAIN, 'هدفونِ دستِ دوم');
    if (d === 18 && m === addMonths(month, -1)) income('20:15', 'gift', 1_000, { note: 'تولدم' });
    if (d === 3 && m === month) income('14:05', 'family', 2_000, {});
    if (d === 5 && m === month) income('18:20', 'sale', 3_600, { note: 'هدفون' });
    if (d === 20 && m === addMonths(month, -2)) spend('17:30', 'cat-gift', 480, MAIN);
  }
  add('out', addDays(today, -2), '19:12', 450, CARD, {});
  // This one knows its shop from the message with the password.
  add('out', addDays(today, -1), '20:48', 135, CARD, { note: 'کافه‌ی نمونه', sms: ['sample'] });
  return records;
}
