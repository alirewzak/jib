import { describe, expect, test } from 'vitest';
import type { Account, Category, Txn } from '../src/core/model.ts';
import {
  alertFor, balances, budgetOf, byDay, coveredMonths, frequent, guessFor, incomeBy, limitAt, monthSum, pocketOf, sameTimeLastMonth, spentBy, suggestLimits,
  newestDays, sinceOpened, sortNewest, tradeOf, unnamed,
} from '../src/core/ledger.ts';
import { RESALE_ID } from '../src/core/model.ts';

const T = 10_000; // a thousand toman, in rial
let n = 0;
const base = () => ({ id: `r${++n}`, updatedAt: n, by: 'a' });
const account = (id: string, opening: number, openedAt = '1405-10-07 14:30', extra: Partial<Account> = {}): Account => ({
  ...base(), type: 'account', name: id, opening, openedAt, active: true, order: 0, ...extra, id,
});
const category = (id: string, limits: Category['limits'] = {}, extra: Partial<Category> = {}): Category => ({
  ...base(), type: 'category', name: id, icon: 'shapes', essential: false, order: 0, limits, ...extra, id,
});
const txn = (extra: Partial<Txn>): Txn => ({
  ...base(), type: 'txn', kind: 'out', accountId: 'bank', amount: 100 * T, day: '1405-10-08', time: '10:00', createdAt: n, ...extra,
});

describe('balances', () => {
  const bank = account('bank', 1_000 * T);
  const cash = account('cash', 200 * T);

  test('starts from what was in the account on the first day', () => {
    expect(balances([bank], []).get('bank')).toBe(1_000 * T);
  });
  test('spending lowers it and income raises it', () => {
    const list = [txn({ amount: 100 * T }), txn({ kind: 'in', amount: 50 * T })];
    expect(balances([bank], list).get('bank')).toBe(950 * T);
  });
  test('a move changes both accounts and only the fee leaves the pocket', () => {
    const b = balances([bank, cash], [txn({ kind: 'move', toId: 'cash', amount: 300 * T, fee: 1 * T })]);
    expect(b.get('bank')).toBe(699 * T);
    expect(b.get('cash')).toBe(500 * T);
  });
  test('something bought before the first balance was typed does not lower it again', () => {
    const list = [
      txn({ day: '1405-10-02', time: '12:00' }),
      txn({ day: '1405-10-07', time: '14:29' }),
      txn({ day: '1405-10-07', time: '16:00', early: true }),
    ];
    expect(balances([bank], list).get('bank')).toBe(1_000 * T);
    expect(balances([bank], [txn({ day: '1405-10-07', time: '14:30' })]).get('bank')).toBe(900 * T);
  });
  test('a move counts on each side only if it is after that side was opened', () => {
    const newer = account('cash', 200 * T, '1405-10-20 09:00');
    const b = balances([bank, newer], [txn({ kind: 'move', toId: 'cash', amount: 300 * T, day: '1405-10-10' })]);
    expect(b.get('bank')).toBe(700 * T);
    expect(b.get('cash')).toBe(200 * T);
  });
  test('money that arrived in another minute than it left counts from the minute it arrived', () => {
    const [from, to] = [account('bank', 800 * T, '1405-10-08 19:01'), account('cash', 900 * T, '1405-10-08 19:03')];
    const move = (extra: Partial<Txn>) => balances([from, to], [txn({ kind: 'move', toId: 'cash', amount: 64 * T, time: '19:01', ...extra })]);
    expect([...move({ toAt: '1405-10-08 19:03' }).values()]).toEqual([736 * T, 964 * T]);
    expect([...move({ toAt: '1405-10-08 19:02' }).values()]).toEqual([736 * T, 900 * T]);
    expect([...move({ time: '19:00', toAt: '1405-10-08 19:03' }).values()]).toEqual([800 * T, 964 * T]);
    expect([...move({ toAt: '1405-10-08 19:03', early: true }).values()]).toEqual([800 * T, 900 * T]);
  });
  test('items of an account that no longer exists are ignored', () => {
    expect(balances([bank], [txn({ accountId: 'gone' })]).get('bank')).toBe(1_000 * T);
  });
});

describe('something whose hour nobody said', () => {
  const [evening, night, later] = [account('a', 0, '1405-10-07 21:00'), account('b', 0, '1405-10-07 22:30'), account('c', 0, '1405-10-20 09:00')];
  test('is not put before the balance that was typed in on that day', () => {
    // Written down the next morning: the clock says 09:15, and it was yesterday evening.
    expect(sinceOpened('1405-10-07', '09:15', [evening])).toBe('21:00');
    expect(sinceOpened('1405-10-07', '21:40', [evening])).toBe('21:40');
    expect(sinceOpened('1405-10-07', '09:15', [evening, night])).toBe('22:30');
    expect(balances([evening], [txn({ accountId: 'a', day: '1405-10-07', time: sinceOpened('1405-10-07', '09:15', [evening]) })]).get('a')).toBe(-100 * T);
  });
  test('keeps its hour on every other day, and without an account', () => {
    for (const day of ['1405-10-06', '1405-10-08', '1405-10-20']) expect(sinceOpened(day, '09:15', [evening, night])).toBe('09:15');
    expect(sinceOpened('1405-10-07', '09:15', [later, undefined])).toBe('09:15');
    expect(sinceOpened('1405-10-07', '09:15', [])).toBe('09:15');
  });
});

describe('one month', () => {
  const list = [
    txn({ amount: 300 * T, categoryId: 'food' }),
    txn({ amount: 50 * T }),
    txn({ kind: 'in', source: 'salary', amount: 5_000 * T }),
    txn({ kind: 'in', source: 'refund', categoryId: 'food', amount: 100 * T }),
    txn({ kind: 'move', toId: 'cash', amount: 400 * T, fee: 2 * T, categoryId: 'misc' }),
    txn({ amount: 999 * T, day: '1405-09-30', categoryId: 'food' }),
  ];
  test('came in and went out: moves are neither, a refund lowers spending', () => {
    expect(monthSum(list, '1405-10')).toEqual({ in: 5_000 * T, out: 252 * T });
  });
  test('spending per category adds up to the month', () => {
    const s = spentBy(list, '1405-10');
    expect(Object.fromEntries(s)).toEqual({ food: 200 * T, '': 50 * T, misc: 2 * T });
    expect([...s.values()].reduce((a, b) => a + b, 0)).toBe(monthSum(list, '1405-10').out);
  });
});

describe('pocket', () => {
  test('before + came in - spent = now', () => {
    const bank = account('bank', 3_000 * T, '1405-10-07 14:30');
    const off = account('old', 900 * T, '1405-10-07 14:30', { active: false });
    const list = [
      txn({ day: '1405-10-03', amount: 500 * T }),
      txn({ kind: 'in', source: 'salary', amount: 2_000 * T }),
      txn({ amount: 700 * T }),
    ];
    const p = pocketOf([bank, off], list, '1405-10');
    expect(p).toEqual({ now: 4_300 * T, in: 2_000 * T, out: 1_200 * T, lent: 0, before: 3_500 * T });
    expect(p.before + p.in - p.out).toBe(p.now);
  });
  test('an account that is switched off is left out, with everything in it', () => {
    const bank = account('bank', 1_000 * T);
    const off = account('old', 0, '1405-10-07 14:30', { active: false });
    const p = pocketOf([bank, off], [txn({ accountId: 'old', amount: 70 * T })], '1405-10');
    expect(p.now).toBe(1_000 * T);
  });
});

describe('limits', () => {
  test('a limit holds until a later month changes it', () => {
    const c = category('food', { '1405-10': 300 * T, '1405-12': 500 * T, '1406-02': null });
    expect(limitAt(c, '1405-09')).toBeNull();
    expect(limitAt(c, '1405-10')).toBe(300 * T);
    expect(limitAt(c, '1405-11')).toBe(300 * T);
    expect(limitAt(c, '1405-12')).toBe(500 * T);
    expect(limitAt(c, '1406-02')).toBeNull();
    expect(limitAt(c, '1407-01')).toBeNull();
  });
});

describe('budget', () => {
  const cats = [
    category('food', { '1405-10': 3_000 * T }, { order: 1 }),
    category('cafe', { '1405-10': 1_000 * T }, { order: 2 }),
    category('gift', {}, { order: 3 }),
    category('old', {}, { order: 4, hidden: true }),
  ];
  const day = { day: '1405-10-10', time: '10:00' };

  test('left is limits minus what was spent under them, with unnamed spending counted', () => {
    const b = budgetOf(cats, [
      txn({ ...day, categoryId: 'food', amount: 1_000 * T }),
      txn({ ...day, categoryId: 'cafe', amount: 1_200 * T }),
      txn({ ...day, categoryId: 'gift', amount: 400 * T }),
      txn({ ...day, amount: 100 * T }),
    ], '1405-10', '1405-10-10');
    expect(b.limit).toBe(4_000 * T);
    expect(b.spent).toBe(2_300 * T);
    expect(b.left).toBe(1_700 * T);
    expect(b.rows.map((r) => [r.category.id, r.spent, r.limit, r.left])).toEqual([
      ['food', 1_000 * T, 3_000 * T, 2_000 * T],
      ['cafe', 1_200 * T, 1_000 * T, -200 * T],
      ['gift', 400 * T, null, null],
    ]);
  });
  test('per day spreads what is left over the days that remain, today included', () => {
    const b = budgetOf(cats, [txn({ ...day, categoryId: 'food', amount: 1_900 * T })], '1405-10', '1405-10-10');
    expect(b.perDay).toBe(100 * T); // 2100 over the 21 days 10..30
  });
  test('per day is always a whole number of toman', () => {
    const b = budgetOf([category('x', { '1405-10': 1_000 * T })], [], '1405-10', '1405-10-08');
    expect(b.perDay).toBe(434_780); // 10,000,000 rial over 23 days, rounded down to a toman
  });
  test('no limit anywhere means there is no budget to show', () => {
    const b = budgetOf([category('gift')], [txn({ ...day, categoryId: 'gift' })], '1405-10', '1405-10-10');
    expect(b.limit).toBeNull();
    expect(b.left).toBeNull();
    expect(b.pace).toBe('none');
  });
  test('a hidden category still shows in a month it was used in', () => {
    const b = budgetOf(cats, [txn({ ...day, categoryId: 'old', amount: 5 * T })], '1405-10', '1405-10-10');
    expect(b.rows.map((r) => r.category.id)).toContain('old');
  });
  test.each([
    ['ok', 1_300, '1405-10-10'],
    ['fast', 1_800, '1405-10-10'],
    ['over', 4_100, '1405-10-10'],
    ['ok', 3_900, '1405-10-30'],
  ])('pace is %s after %i thousand on %s', (pace, spent, today) => {
    const b = budgetOf(cats, [txn({ ...day, categoryId: 'food', amount: (spent as number) * T })], '1405-10', today as string);
    expect(b.pace).toBe(pace);
  });
  test('a finished month has no days left and is judged only by its limit', () => {
    const b = budgetOf(cats, [txn({ ...day, categoryId: 'food', amount: 3_900 * T })], '1405-10', '1405-11-05');
    expect(b.pace).toBe('ok');
    expect(b.perDay).toBeNull();
  });
});

describe('how far spending is ahead of the days', () => {
  const cats = [category('food', { '1405-10': 3_000 * T })];
  const lead = (thousand: number, today: string) =>
    budgetOf(cats, [txn({ day: '1405-10-01', categoryId: 'food', amount: thousand * T })], '1405-10', today).lead;

  test('zero when the share of the limit equals the share of the month', () => {
    expect(lead(1_500, '1405-10-15')).toBeCloseTo(0);
  });
  test('above zero is ahead of the days, below zero is slower', () => {
    expect(lead(2_100, '1405-10-15')).toBeCloseTo(0.2);
    expect(lead(900, '1405-10-15')).toBeCloseTo(-0.2);
  });
  test('nothing to compare without a limit, or outside the running month', () => {
    expect(budgetOf([category('food')], [], '1405-10', '1405-10-15').lead).toBeNull();
    expect(budgetOf(cats, [], '1405-10', '1405-11-02').lead).toBeNull();
  });
});

describe('where money came from', () => {
  test('each source on its own; a refund is not income', () => {
    const list = [
      txn({ kind: 'in', source: 'salary', amount: 25_000 * T }),
      txn({ kind: 'in', source: 'family', amount: 2_000 * T }),
      txn({ kind: 'in', source: 'family', amount: 500 * T }),
      txn({ kind: 'in', source: 'refund', categoryId: 'food', amount: 70 * T }),
      txn({ kind: 'in', amount: 90 * T }),
      txn({ kind: 'in', source: 'gift', amount: 1_000 * T, day: '1405-09-20' }),
      txn({ amount: 40 * T }),
    ];
    const by = incomeBy(list, '1405-10');
    expect(Object.fromEntries(by)).toEqual({ salary: 25_000 * T, family: 2_500 * T, '': 90 * T });
    expect([...by.values()].reduce((a, b) => a + b, 0)).toBe(monthSum(list, '1405-10').in);
  });
});

describe('buying to sell', () => {
  const list = [
    txn({ day: '1405-09-05', categoryId: RESALE_ID, amount: 20_000 * T }),
    txn({ day: '1405-09-06', categoryId: 'food', amount: 100 * T }),
    txn({ day: '1405-09-01', categoryId: 'food', amount: 100 * T }),
    txn({ day: '1405-10-02', categoryId: RESALE_ID, amount: 3_000 * T }),
    txn({ day: '1405-10-03', kind: 'in', source: 'sale', amount: 23_500 * T }),
    txn({ day: '1405-10-04', kind: 'in', source: 'refund', categoryId: RESALE_ID, amount: 1_000 * T }),
    txn({ day: '1405-10-05', categoryId: 'food', amount: 150 * T }),
  ];
  test('adds up what was bought and what was sold, over all months', () => {
    expect(tradeOf(list)).toEqual({ bought: 22_000 * T, sold: 23_500 * T });
    expect(tradeOf([])).toEqual({ bought: 0, sold: 0 });
  });
  test('money really left, so the month and the pocket still add up', () => {
    expect(monthSum(list, '1405-10')).toEqual({ in: 23_500 * T, out: 2_150 * T });
  });
  test('it is not everyday spending: no part in the comparison with last month or in suggested limits', () => {
    expect(sameTimeLastMonth(list, '1405-10-07')).toEqual({ now: 150 * T, then: 200 * T });
    expect(suggestLimits(spentBy(list, '1405-10')).has(RESALE_ID)).toBe(false);
  });
  test('it never has a limit', () => {
    expect(limitAt(category(RESALE_ID, { '1405-10': 500 * T }), '1405-10')).toBeNull();
  });
  test('it never eats the room of the month, even if a limit was put on it', () => {
    const cats = [category('food', { '1405-10': 1_000 * T }), category(RESALE_ID, { '1405-10': 500 * T })];
    const b = budgetOf(cats, list, '1405-10', '1405-10-07');
    expect([b.limit, b.spent, b.left]).toEqual([1_000 * T, 150 * T, 850 * T]);
    expect(b.rows.find((r) => r.category.id === RESALE_ID)).toMatchObject({ spent: 2_000 * T, limit: null, left: null });
  });
});

describe('covered months', () => {
  test('fills this month first, then the next ones, and stops at the first gap', () => {
    const c = coveredMonths(47_400 * T, 9_100 * T, '1405-10', () => 17_400 * T);
    expect(c.months).toEqual([
      { month: '1405-10', need: 9_100 * T, have: 9_100 * T },
      { month: '1405-11', need: 17_400 * T, have: 17_400 * T },
      { month: '1405-12', need: 17_400 * T, have: 17_400 * T },
      { month: '1406-01', need: 17_400 * T, have: 3_500 * T },
    ]);
    expect(c.until).toBe('1405-12');
  });
  test('not enough even for this month', () => {
    const c = coveredMonths(5_000 * T, 9_100 * T, '1405-10', () => 17_400 * T);
    expect(c.until).toBeNull();
    expect(c.months).toHaveLength(1);
  });
  test('a negative pocket is treated as empty', () => {
    expect(coveredMonths(-5, 100, '1405-10', () => 100).months[0]!.have).toBe(0);
  });
  test('looks at most a year ahead', () => {
    const c = coveredMonths(1e12, 1, '1405-10', () => 1);
    expect(c.months).toHaveLength(12);
    expect(c.until).toBe('1406-09');
  });
});

describe('suggested limits', () => {
  test('rounds real spending up to an easy number', () => {
    const s = suggestLimits(new Map([['food', 2_830 * T], ['cafe', 412 * T], ['gym', 1_200 * T], ['', 90 * T], ['gift', 0]]));
    expect(Object.fromEntries(s)).toEqual({ food: 2_900 * T, cafe: 450 * T, gym: 1_200 * T });
  });
});

describe('alerts', () => {
  test('speaks once when a limit gets close and once when it is passed', () => {
    const limit = 1_000 * T;
    expect(alertFor(limit, 700 * T, 790 * T)).toBeNull();
    expect(alertFor(limit, 700 * T, 800 * T)).toBe('near');
    expect(alertFor(limit, 820 * T, 900 * T)).toBeNull();
    expect(alertFor(limit, 900 * T, 1_000 * T)).toBeNull();
    expect(alertFor(limit, 900 * T, 1_001 * T)).toBe('over');
    expect(alertFor(limit, 100 * T, 1_500 * T)).toBe('over');
    expect(alertFor(null, 0, 1_500 * T)).toBeNull();
  });
});

describe('lists', () => {
  test('unnamed items, oldest first', () => {
    const list = [
      txn({ id: 'b', day: '1405-10-09' }),
      txn({ id: 'named', categoryId: 'food' }),
      txn({ id: 'a', day: '1405-10-08', time: '09:00' }),
      txn({ id: 'income', kind: 'in', day: '1405-10-10' }),
      txn({ id: 'salary', kind: 'in', source: 'salary' }),
      txn({ id: 'move', kind: 'move', toId: 'cash' }),
    ];
    expect(unnamed(list).map((t) => t.id)).toEqual(['a', 'b', 'income']);
  });
  test('newest first, and the last one typed wins a tie', () => {
    const list = [
      txn({ id: 'x', day: '1405-10-08', time: '10:00', createdAt: 1 }),
      txn({ id: 'y', day: '1405-10-08', time: '10:00', createdAt: 2 }),
      txn({ id: 'z', day: '1405-10-09', time: '08:00', createdAt: 0 }),
    ];
    expect(sortNewest(list).map((t) => t.id)).toEqual(['z', 'y', 'x']);
  });
});

describe('frequent spending', () => {
  const taxi = (day: string, extra: Partial<Txn> = {}) => txn({ day, categoryId: 'ride', amount: 60 * T, ...extra });
  test('repeated amounts of one category, most repeated first', () => {
    const list = [
      taxi('1405-10-01'), taxi('1405-10-03'), taxi('1405-10-05', { accountId: 'cash' }),
      txn({ day: '1405-10-02', categoryId: 'cafe', amount: 150 * T, note: 'ناهار' }),
      txn({ day: '1405-10-04', categoryId: 'cafe', amount: 150 * T, note: 'ناهار' }),
      txn({ day: '1405-10-04', categoryId: 'food', amount: 900 * T }),
    ];
    expect(frequent(list, '1405-10-07')).toEqual([
      { categoryId: 'ride', amount: 60 * T, accountId: 'cash', note: undefined },
      { categoryId: 'cafe', amount: 150 * T, accountId: 'bank', note: 'ناهار' },
    ]);
  });
  test('old habits and unnamed items are left out', () => {
    expect(frequent([taxi('1405-07-01'), taxi('1405-07-02'), txn({}), txn({})], '1405-10-07')).toEqual([]);
  });
  test('at most four', () => {
    const list = [1, 2, 3, 4, 5, 6].flatMap((k) => [taxi('1405-10-01', { amount: k * T }), taxi('1405-10-02', { amount: k * T })]);
    expect(frequent(list, '1405-10-07')).toHaveLength(4);
  });
});

describe('what an item without a name probably is', () => {
  const odd = 237 * T;
  const round = 200 * T;
  const nameless = (extra: Partial<Txn> = {}) => txn({ amount: odd, day: '1405-10-20', ...extra });
  const gym = (day: string, extra: Partial<Txn> = {}) => txn({ amount: odd, day, categoryId: 'gym', ...extra });

  test('an odd amount that was there before means the same again', () => {
    expect(guessFor(nameless(), [gym('1405-09-20')])).toEqual({ categoryId: 'gym' });
  });
  test('a round amount says so only when it was there twice', () => {
    const t = nameless({ amount: round });
    expect(guessFor(t, [gym('1405-09-20', { amount: round })])).toBeNull();
    expect(guessFor(t, [gym('1405-09-20', { amount: round }), gym('1405-08-20', { amount: round })])).toEqual({ categoryId: 'gym' });
  });
  test('nothing is said when the same amount was for different things', () => {
    expect(guessFor(nameless(), [gym('1405-09-20'), gym('1405-08-20', { categoryId: 'food' })])).toBeNull();
  });
  test('what was long ago does not count any more once there are three newer ones', () => {
    const newer = ['1405-10-01', '1405-09-01', '1405-08-01'].map((day) => gym(day));
    expect(guessFor(nameless(), [gym('1405-05-01', { categoryId: 'food' }), ...newer])).toEqual({ categoryId: 'gym' });
  });
  test('a note goes along when it was always the same', () => {
    const list = [gym('1405-09-20', { note: 'شهریه' }), gym('1405-08-20', { note: 'شهریه' })];
    expect(guessFor(nameless(), list)).toEqual({ categoryId: 'gym', note: 'شهریه' });
    expect(guessFor(nameless(), [...list, gym('1405-07-20')])).toEqual({ categoryId: 'gym' });
  });
  test('money that came in is known by where it came from, but a refund belongs to one purchase only', () => {
    const came = (source: Txn['source'], day = '1405-09-01') => txn({ kind: 'in', amount: odd, day, ...(source ? { source } : {}) });
    expect(guessFor(came(undefined), [came('salary')])).toEqual({ source: 'salary' });
    expect(guessFor(came(undefined), [came('refund')])).toBeNull();
    expect(guessFor(came(undefined), [gym('1405-09-20')])).toBeNull();
  });
  test('a shop is a better hint than an amount, and shared costs, moves and the item itself are none', () => {
    expect(guessFor(nameless({ note: 'کافه' }), [gym('1405-09-20')])).toBeNull();
    const shared = { group: 'g', paid: { me: odd }, parts: { me: odd } };
    expect(guessFor(nameless(), [gym('1405-09-20', { shared }), txn({ kind: 'move', toId: 'cash', amount: odd, categoryId: 'misc' })])).toBeNull();
    const itself = nameless();
    expect(guessFor(itself, [itself])).toBeNull();
  });
});

describe('compared with last month', () => {
  test('same number of days on both sides', () => {
    const list = [
      txn({ day: '1405-09-01', amount: 10 * T }),
      txn({ day: '1405-09-07', amount: 90 * T }),
      txn({ day: '1405-09-08', amount: 500 * T }),
      txn({ day: '1405-10-07', amount: 70 * T }),
    ];
    expect(sameTimeLastMonth(list, '1405-10-07')).toEqual({ now: 70 * T, then: 100 * T });
  });
  test('says nothing when last month was not recorded from its start', () => {
    expect(sameTimeLastMonth([txn({ day: '1405-09-12' }), txn({ day: '1405-10-07' })], '1405-10-20')).toBeNull();
    expect(sameTimeLastMonth([], '1405-10-20')).toBeNull();
  });
});

describe('calendar', () => {
  test('spending and income per day of one month', () => {
    const list = [
      txn({ day: '1405-10-02', amount: 10 * T }),
      txn({ day: '1405-10-02', amount: 5 * T }),
      txn({ day: '1405-10-02', kind: 'in', source: 'salary', amount: 80 * T }),
      txn({ day: '1405-09-02', amount: 10 * T }),
    ];
    expect(Object.fromEntries(byDay(list, '1405-10'))).toEqual({ '1405-10-02': { out: 15 * T, in: 80 * T } });
  });
});

describe('the newest of many', () => {
  const list = sortNewest([
    ...[8, 9, 10].map((h) => txn({ day: '1405-10-08', time: `${String(h).padStart(2, '0')}:00` })),
    ...[8, 9, 10].map((h) => txn({ day: '1405-10-07', time: `${String(h).padStart(2, '0')}:00` })),
    txn({ day: '1405-10-01' }),
  ]);
  test('never stops in the middle of a day, because the day says its sum', () => {
    expect(newestDays(list, 3)).toHaveLength(3);
    expect(newestDays(list, 4)).toHaveLength(6);
    expect(newestDays(list, 1)).toEqual(list.slice(0, 3));
  });
  test('all of them when there are not more than that', () => {
    expect(newestDays(list, 7)).toEqual(list);
    expect(newestDays(list, 100)).toEqual(list);
    expect(newestDays([], 5)).toEqual([]);
  });
});
