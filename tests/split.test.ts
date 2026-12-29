import { describe, expect, test } from 'vitest';
import { balances, budgetOf, byDay, frequent, incomeBy, monthSum, pocketOf, spendingOf, spentBy, unnamed } from '../src/core/ledger.ts';
import { type Account, type Category, type Group, ME, type Shared, type Txn } from '../src/core/model.ts';
import type { Rial } from '../src/core/money.ts';
import { DUST, isEven, letterOf, namesIn, type Payment, payments, personFor, splitCost, standings, usualGroup, usualPayer } from '../src/core/split.ts';

// Every name and number here is made up. Amounts are in rial: a thousand toman is 10,000.
const K = 10_000;
let n = 0;
const base = () => ({ id: `r${++n}`, updatedAt: n, by: 'a' });
const group: Group = { ...base(), id: 'north', type: 'group', name: 'سفرِ نمونه', icon: 'plane', people: [ME, 'sara', 'reza', 'mina', 'omid'].map((id) => ({ id, name: id })), createdAt: 1 };
const item = (shared: Omit<Shared, 'group'> | undefined, extra: Partial<Txn> = {}): Txn => ({
  ...base(), type: 'txn', kind: 'out', accountId: 'bank', amount: shared?.paid[ME] ?? 0, day: '1405-10-05', time: '12:00', createdAt: n, categoryId: 'friends',
  ...(shared ? { shared: { group: 'north', ...shared } } : {}), ...extra,
});
const sum = (list: Iterable<Rial>): Rial => [...list].reduce((a, b) => a + b, 0);

describe('for whom a cost was', () => {
  test('the same for everyone, in whole tomans, and nothing gets lost', () => {
    expect(splitCost(900 * K, ['a', 'b', 'c'])).toEqual({ a: 300 * K, b: 300 * K, c: 300 * K });
    const parts = splitCost(1_000 * K, ['a', 'b', 'c'])!;
    expect(sum(Object.values(parts))).toBe(1_000 * K);
    expect(parts).toEqual({ a: 3_333_340, b: 3_333_330, c: 3_333_330 });
    expect(sum(Object.values(splitCost(1_234_567, ['a', 'b', 'c', 'd'])!))).toBe(1_234_567);
  });
  test('some have their own amount, the others share the rest', () => {
    expect(splitCost(1_000 * K, ['a', 'b', 'c'], { a: 400 * K })).toEqual({ a: 400 * K, b: 300 * K, c: 300 * K });
    expect(splitCost(1_000 * K, ['a', 'b'], { a: 400 * K, b: 600 * K })).toEqual({ a: 400 * K, b: 600 * K });
    expect(splitCost(1_000 * K, ['a', 'b'], { a: 1_000 * K })).toEqual({ a: 1_000 * K, b: 0 });
  });
  test('it does not add up: then there is no answer', () => {
    expect(splitCost(1_000 * K, ['a', 'b'], { a: 1_200 * K })).toBeNull();
    expect(splitCost(1_000 * K, ['a', 'b'], { a: 400 * K, b: 500 * K })).toBeNull();
    expect(splitCost(1_000 * K, [])).toBeNull();
  });
  test('an own amount of somebody who is not part of it does not count', () => {
    expect(splitCost(1_000 * K, ['a', 'b'], { c: 400 * K })).toEqual({ a: 500 * K, b: 500 * K });
  });
});

describe('where everyone stands', () => {
  const everyone = [ME, 'sara', 'reza', 'mina', 'omid'];
  const items = [
    item({ paid: { [ME]: 1_000 * K }, parts: splitCost(1_000 * K, everyone)! }),
    item({ paid: { sara: 500 * K }, parts: splitCost(500 * K, everyone)! }),
    // One who pays for all, but not the same for each.
    item({ paid: { reza: 600 * K }, parts: { [ME]: 100 * K, mina: 200 * K, omid: 300 * K } }),
  ];
  const at = (id: string, list = items) => standings(group, list).find((s) => s.person.id === id)!;

  test('what was paid, what was used, and what is left between the two', () => {
    expect(at(ME)).toMatchObject({ paid: 1_000 * K, part: 400 * K, balance: 600 * K });
    expect(at('sara')).toMatchObject({ paid: 500 * K, part: 300 * K, balance: 200 * K });
    expect(at('omid')).toMatchObject({ paid: 0, part: 600 * K, balance: -600 * K });
    expect(sum(standings(group, items).map((s) => s.balance))).toBe(0);
  });
  test('money given back counts, but it is no cost', () => {
    const back = item({ paid: { omid: 600 * K }, parts: { [ME]: 600 * K }, back: true }, { kind: 'in', amount: 600 * K });
    expect(at('omid', [...items, back])).toMatchObject({ paid: 0, part: 600 * K, balance: 0 });
    expect(at(ME, [...items, back])).toMatchObject({ paid: 1_000 * K, part: 400 * K, balance: 0 });
  });
  test('only what belongs to this one and was not deleted', () => {
    const other = item({ paid: { sara: 900 * K }, parts: { [ME]: 900 * K } });
    expect(at('sara', [...items, { ...other, shared: { ...other.shared!, group: 'south' } }, { ...other, deleted: true }, item(undefined, { amount: 5 * K })]).balance).toBe(200 * K);
  });
});

describe('settling with as few payments as possible', () => {
  const settle = (by: Record<string, Rial>): Payment[] => payments(new Map(Object.entries(by)));
  /** What is left of the balances after the payments were made. */
  const after = (by: Record<string, Rial>, list: Payment[]): Rial[] => {
    const left = { ...by };
    for (const { from, to, amount } of list) {
      left[from]! += amount;
      left[to]! -= amount;
    }
    return Object.values(left);
  };

  test('three who owe each other in a row: the one in the middle has nothing to do', () => {
    // Reza owes Sara, and Sara owes the user the same.
    const items = [item({ paid: { sara: 100 * K }, parts: { reza: 100 * K } }), item({ paid: { [ME]: 100 * K }, parts: { sara: 100 * K } })];
    expect(payments(new Map(standings(group, items).map((s) => [s.person.id, s.balance])))).toEqual([{ from: 'reza', to: ME, amount: 100 * K }]);
  });
  test('nothing to do when all are even', () => {
    expect(settle({ a: 0, b: 0 })).toEqual([]);
    expect(settle({})).toEqual([]);
  });
  test('circles that are even among themselves stay among themselves', () => {
    // Always taking the two largest would need four payments here.
    const by = { a: 500 * K, b: 400 * K, c: -300 * K, d: -200 * K, e: -400 * K };
    const list = settle(by);
    expect(list).toHaveLength(3);
    expect(list).toContainEqual({ from: 'e', to: 'b', amount: 400 * K });
    expect(after(by, list)).toEqual([0, 0, 0, 0, 0]);
  });
  test('less than a thousand tomans is not worth a payment', () => {
    expect([isEven(DUST - 10), isEven(10 - DUST), isEven(DUST)]).toEqual([true, true, false]);
    expect(settle({ a: DUST - 10, b: 10 - DUST })).toEqual([]);
    const parts = splitCost(1_000 * K, ['a', 'b', 'c'])!;
    const by = { a: 1_000 * K - parts.a!, b: -parts.b!, c: -parts.c! };
    expect(settle(by)).toEqual([{ from: 'b', to: 'a', amount: parts.b }, { from: 'c', to: 'a', amount: parts.c }]);
  });
  test('any journey: everyone is even afterwards, and it never takes more payments than people', () => {
    let seed = 7;
    const random = (most: number): number => (seed = (seed * 48_271) % 2_147_483_647) % most;
    for (let round = 0; round < 400; round++) {
      const people = Array.from({ length: 2 + random(7) }, (_, i) => `p${i}`);
      const by: Record<string, Rial> = Object.fromEntries(people.map((p) => [p, 0]));
      for (let cost = 0; cost < 1 + random(12); cost++) {
        const total = (1 + random(900)) * K;
        const among = people.filter(() => random(3) > 0);
        const parts = splitCost(total, among.length ? among : people)!;
        by[people[random(people.length)]!]! += total;
        for (const [id, part] of Object.entries(parts)) by[id]! -= part;
      }
      const list = settle(by);
      expect(after(by, list).every(isEven)).toBe(true);
      expect(list.length).toBeLessThan(people.length);
      expect(list.every((x) => x.amount > 0 && x.from !== x.to)).toBe(true);
    }
  });
  test('never more than the fewest that are possible', () => {
    /** The slow and certain way: try every payment that makes one of the two even. */
    const fewest = (all: Rial[]): number => {
      const left = all.filter(Boolean);
      if (!left.length) return 0;
      const [first, ...rest] = left as [Rial, ...Rial[]];
      return 1 + Math.min(...rest.flatMap((other, i) => (Math.sign(other) === Math.sign(first) ? [] : [fewest(rest.map((v, j) => (i === j ? other + first : v)))])));
    };
    let seed = 11;
    const random = (most: number): number => (seed = (seed * 48_271) % 2_147_483_647) % most;
    for (let round = 0; round < 60; round++) {
      const by = Array.from({ length: 3 + random(4) }, () => (random(9) - 4) * 100 * K);
      by.push(-sum(by));
      expect(settle(Object.fromEntries(by.map((v, i) => [`p${i}`, v])))).toHaveLength(fewest(by));
    }
  });
  test('a whole wedding party is still quick', () => {
    const by = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`p${i}`, (i % 2 ? -1 : 1) * (100 + Math.floor(i / 2)) * K]));
    const from = performance.now();
    const list = settle(by);
    expect(performance.now() - from).toBeLessThan(200);
    expect(after(by, list).every(isEven)).toBe(true);
    expect(list.length).toBeLessThan(40);
  });
});

describe('in the books of the user', () => {
  const MONTH = '1405-10';
  const TODAY = '1405-10-08';
  const bank: Account = { ...base(), id: 'bank', type: 'account', name: 'بانک', opening: 5_000 * K, openedAt: '1405-10-01 00:00', active: true, order: 0 };
  const friends: Category = { ...base(), id: 'friends', type: 'category', name: 'دوستان', icon: 'users', essential: false, order: 0, limits: { [MONTH]: 1_000 * K } };
  const mine = item({ paid: { [ME]: 1_000 * K }, parts: { [ME]: 200 * K, sara: 800 * K } });
  const theirs = item({ paid: { sara: 500 * K }, parts: { [ME]: 100 * K, sara: 400 * K } });
  const got = item({ paid: { sara: 700 * K }, parts: { [ME]: 700 * K }, back: true }, { kind: 'in', amount: 700 * K });
  const gave = item({ paid: { [ME]: 50 * K }, parts: { sara: 50 * K }, back: true }, { amount: 50 * K });

  test('only the own part is spent, whoever paid', () => {
    expect([mine, theirs, got, gave].map(spendingOf)).toEqual([200 * K, 100 * K, 0, 0]);
    expect(spentBy([mine, theirs, got, gave], MONTH).get('friends')).toBe(300 * K);
    expect(budgetOf([friends], [mine, theirs, got], MONTH, TODAY).rows[0]).toMatchObject({ spent: 300 * K, left: 700 * K });
    expect(byDay([mine, theirs, got], MONTH).get('1405-10-05')).toEqual({ out: 300 * K, in: 0 });
  });
  test('the account changes by what really went out of it or came in', () => {
    expect(balances([bank], [mine, theirs]).get('bank')).toBe(4_000 * K);
    expect(balances([bank], [mine, theirs, got, gave]).get('bank')).toBe(4_650 * K);
  });
  test('what comes back is no income, and nothing of it waits for a name', () => {
    expect(monthSum([got, mine], MONTH)).toEqual({ in: 0, out: 200 * K });
    expect(incomeBy([got], MONTH).size).toBe(0);
    expect(unnamed([mine, theirs, got, { ...gave, categoryId: undefined } as unknown as Txn])).toEqual([]);
    expect(frequent([mine, item(mine.shared), item(mine.shared)], TODAY)).toEqual([]);
  });
  test('the sum on the first page still adds up', () => {
    for (const list of [[mine], [theirs], [mine, theirs], [mine, theirs, got], [mine, theirs, got, gave]]) {
      const p = pocketOf([bank], list, MONTH);
      expect(p.before).toBe(5_000 * K);
      expect(p.before + p.in - p.out - p.lent).toBe(p.now);
    }
    expect(pocketOf([bank], [mine], MONTH).lent).toBe(800 * K);
    expect(pocketOf([bank], [theirs], MONTH).lent).toBe(-100 * K);
    expect(pocketOf([bank], [mine, theirs, got], MONTH).lent).toBe(0);
  });
});

describe('what is known before anything is asked', () => {
  const cost = (paid: Record<string, Rial>, more: Partial<Txn> = {}): Txn => item({ paid, parts: { [ME]: 10 * K } }, more);

  test('the user pays, unless somebody else paid the last two things alone', () => {
    expect(usualPayer([])).toBe(ME);
    expect(usualPayer([cost({ sara: 10 * K })])).toBe(ME);
    expect(usualPayer([cost({ sara: 10 * K }), cost({ sara: 20 * K })])).toBe('sara');
    expect(usualPayer([cost({ sara: 10 * K }), cost({ sara: 20 * K }), cost({ [ME]: 5 * K })])).toBe(ME);
    expect(usualPayer([cost({ sara: 10 * K, reza: 5 * K }), cost({ sara: 20 * K, reza: 1 * K })])).toBe(ME);
  });
  test('money given back and what was deleted say nothing about who pays', () => {
    const back = item({ paid: { reza: 5 * K }, parts: { sara: 5 * K }, back: true });
    expect(usualPayer([cost({ sara: 10 * K }), cost({ sara: 20 * K }), back, cost({ [ME]: 9 * K }, { deleted: true })])).toBe('sara');
  });
  test('the group that something was added to last is the one that is meant', () => {
    const at = (id: string, createdAt: number, done?: true): Group => ({ ...group, id, createdAt, ...(done ? { done } : {}) });
    const [flat, trip, old] = [at('flat', 5), at('trip', 9), at('old', 99, true)];
    const inFlat = item({ paid: { [ME]: K }, parts: { [ME]: K } }, { createdAt: 20 });
    inFlat.shared!.group = 'flat';
    expect(usualGroup([flat, trip, old], [])).toBe(trip);
    expect(usualGroup([flat, trip, old], [inFlat])).toBe(flat);
    expect(usualGroup([old], [])).toBeUndefined();
  });
  test('names that are typed or pasted together, each once', () => {
    expect(namesIn(' سارا ، رضا,مینا\nامید ')).toEqual(['سارا', 'رضا', 'مینا', 'امید']);
    expect(namesIn('سارا و رضا')).toEqual(['سارا', 'رضا']);
    expect(namesIn('سارا، رضا و')).toEqual(['سارا', 'رضا']);
    expect(namesIn('علی  اصغر، علی اصغر')).toEqual(['علی اصغر']);
    expect(namesIn(' ، ')).toEqual([]);
  });
  test('the same person in two groups stays the same person', () => {
    const known = [{ ...group, people: [{ id: ME, name: 'من' }, { id: 'p7', name: 'سارا' }] }];
    expect(personFor('سارا', known, [], () => 'new')).toEqual({ id: 'p7', name: 'سارا' });
    // Two with one name in one group are two people.
    const [second, third] = [personFor('سارا', known, [{ id: 'p7', name: 'سارا' }], () => 'new')].flatMap((p) => [p, personFor('سارا', known, [{ id: 'p7', name: 'سارا' }, p], () => 'new')]);
    expect(new Set(['p7', second!.id, third!.id]).size).toBe(3);
  });
  test('somebody new is the same person on two devices that do not know of each other', () => {
    const onPhone = personFor('رضا', [group], [{ id: ME, name: 'من' }], () => 'phone');
    expect(personFor('رضا', [], [], () => 'laptop')).toEqual(onPhone);
    // The keyboards of two devices may have different letters for the same name.
    expect(personFor('علي اكبر', [], [], () => 'laptop')).toEqual(personFor('علی اکبر', [], [], () => 'phone'));
    // Whoever had this name before and has another one by now is somebody else.
    const renamed = [{ ...group, people: [{ id: ME, name: 'من' }, { ...onPhone, name: 'رضا احمدی' }] }];
    expect(personFor('رضا', renamed, [], () => 'new')).toEqual({ id: 'new', name: 'رضا' });
    expect(personFor('رضا', [], renamed[0]!.people, () => 'new')).toEqual({ id: 'new', name: 'رضا' });
  });
});

describe('for the others to read', () => {
  const people = [{ id: ME, name: '' }, { id: 'sara', name: 'سارا' }, { id: 'reza', name: 'رضا' }];
  const three: Group = { ...group, name: 'ناهارِ نمونه', people };
  const lunch = item({ paid: { [ME]: 600 * K }, parts: { [ME]: 200 * K, sara: 200 * K, reza: 200 * K } });

  test('who paid, whose part is what, and who gives whom how much', () => {
    expect(letterOf(three, [lunch])).toBe([
      'حسابِ «ناهارِ نمونه»',
      'روی هم ۶۰۰٬۰۰۰ تومان خرج شد.',
      '',
      'من ۶۰۰٬۰۰۰ تومان دادم؛ سهمم ۲۰۰٬۰۰۰ بود.',
      'سارا چیزی نداد؛ سهمش ۲۰۰٬۰۰۰ بود.',
      'رضا چیزی نداد؛ سهمش ۲۰۰٬۰۰۰ بود.',
      '',
      'برای صاف شدن:',
      'سارا ۲۰۰٬۰۰۰ تومان به من بدهد.',
      'رضا ۲۰۰٬۰۰۰ تومان به من بدهد.',
    ].join('\n'));
  });
  test('what was already given back is said, and when nothing is left too', () => {
    const back = item({ paid: { sara: 200 * K }, parts: { [ME]: 200 * K }, back: true }, { kind: 'in', amount: 200 * K });
    expect(letterOf(three, [lunch, back])).toContain('سارا چیزی نداد؛ سهمش ۲۰۰٬۰۰۰ بود. ۲۰۰٬۰۰۰ پس داده.');
    expect(letterOf(three, [lunch, back])).not.toContain('سارا ۲۰۰٬۰۰۰ تومان به من بدهد.');
    const rest = item({ paid: { reza: 200 * K }, parts: { [ME]: 200 * K }, back: true }, { kind: 'in', amount: 200 * K });
    expect(letterOf(three, [lunch, back, rest]).split('\n').at(-1)).toBe('همه صاف‌ایم.');
  });
  test('the user pays somebody', () => {
    const theirs = item({ paid: { sara: 300 * K }, parts: { [ME]: 300 * K } });
    expect(letterOf(three, [theirs])).toContain('من ۳۰۰٬۰۰۰ تومان به سارا بدهم.');
  });
});
