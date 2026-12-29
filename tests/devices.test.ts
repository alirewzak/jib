import { describe, expect, test } from 'vitest';
import { balances, monthSum, spendingOf } from '../src/core/ledger.ts';
import { checkCode, merge, settle, touch } from '../src/core/merge.ts';
import { type Account, type Feed, type Group, ME, MISC_ID, type Rec, type Txn } from '../src/core/model.ts';
import { addDays } from '../src/core/shamsi.ts';
import { entriesOf, keyOf, learn, read, sortOut, toldOf } from '../src/core/sms.ts';
import { GAP_NOTE, leftAfter } from '../src/core/typed.ts';

// Two devices that both went on, and were brought together later. Every name and number here is made up.
const TODAY = '1405-10-08';
const MIN = 60_000;
const T0 = 1_700_000_000_000;

const account = (id: string, extra: Partial<Account> = {}): Account => ({ id, updatedAt: T0, by: 'phone', type: 'account', name: id, opening: 100_000_000, openedAt: '1405-09-01 00:00', active: true, order: 0, ...extra });
const group = (extra: Partial<Group> = {}): Group => ({
  id: 'trip', updatedAt: T0, by: 'phone', type: 'group', name: 'سفرِ نمونه', icon: 'plane', createdAt: T0, people: [{ id: ME, name: 'من' }, { id: 's', name: 'سارا' }], ...extra,
});
const txn = (id: string, by: string, minute: number, extra: Partial<Txn> = {}): Txn => ({
  id, updatedAt: T0 + minute * MIN, by, type: 'txn', kind: 'out', accountId: 'one', amount: 5_000_000, day: '1405-10-05', time: '12:00', createdAt: T0 + minute * MIN, ...extra,
});
/** What a message became. */
const told = (key: string, minute: number, extra: Partial<Txn> = {}): Txn => txn(`sms-${key}`, 'phone', minute, { sms: [key], left: 95_000_000, ...extra });

const inOrder = (list: readonly Rec[]): Rec[] => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
const live = <K extends Rec['type']>(list: readonly Rec[], type: K) => list.filter((r): r is Extract<Rec, { type: K }> => r.type === type && !r.deleted);
/** What both devices have in the end: the same, whichever of them reads the file of the other one first, and nothing more from doing it again. */
function together(phone: Rec[], laptop: Rec[]): Rec[] {
  const both = inOrder(merge(phone, laptop).records);
  expect(inOrder(merge(laptop, phone).records)).toEqual(both);
  for (const old of [phone, laptop, both]) {
    const again = merge(both, old);
    expect(inOrder(again.records)).toEqual(both);
    expect([again.added, again.changed]).toEqual([0, 0]);
    expect(inOrder(merge(old, both).records)).toEqual(both);
  }
  return both;
}

describe('what one device threw away while the other one used it', () => {
  const [one, two] = [account('one'), account('two', { opening: 50_000_000 })];
  test('an account comes back with the money that went through it', () => {
    const phone = [one, two, txn('t', 'phone', 20, { kind: 'move', toId: 'two', amount: 30_000_000 })];
    const both = together(phone, [one, touch(two, { deleted: true }, 'laptop', T0 + 10 * MIN)]);
    expect(Object.fromEntries(balances(live(both, 'account'), live(both, 'txn')))).toEqual({ one: 70_000_000, two: 80_000_000 });
    // Also when it was thrown away later than it was used.
    expect(live(together(phone, [one, touch(two, { deleted: true }, 'laptop', T0 + 90 * MIN)]), 'account')).toHaveLength(2);
  });
  test('also one that only messages belong to', () => {
    const feed: Feed = { id: 'f', updatedAt: T0 + 5 * MIN, by: 'phone', type: 'feed', accountId: 'two', frame: '' };
    expect(live(together([one, two, feed], [one, touch(two, { deleted: true }, 'laptop', T0 + 10 * MIN)]), 'account')).toHaveLength(2);
  });
  test('a group comes back with its costs', () => {
    const shared = { group: 'trip', paid: { [ME]: 5_000_000 }, parts: { [ME]: 2_500_000, s: 2_500_000 } };
    const both = together([one, group(), txn('t', 'phone', 5, { shared })], [one, touch(group(), { deleted: true }, 'laptop', T0 + 10 * MIN)]);
    expect(live(both, 'group')).toMatchObject([{ name: 'سفرِ نمونه', people: [{ id: ME }, { id: 's' }] }]);
  });
  test('what nothing needs stays away', () => {
    const gone = [one, touch(two, { deleted: true }, 'laptop', T0 + 10 * MIN), touch(group(), { deleted: true }, 'laptop', T0 + 10 * MIN)];
    const used = txn('t', 'phone', 5, { kind: 'move', toId: 'two', shared: { group: 'trip', paid: {}, parts: {} } });
    const both = together([one, two, group(), touch(used, { deleted: true }, 'phone', T0 + 6 * MIN)], gone);
    expect([live(both, 'account').length, live(both, 'group').length]).toEqual([1, 0]);
  });
});

describe('people who were added to one group on both devices', () => {
  const cost = (id: string, by: string, minute: number, who: string): Txn =>
    txn(id, by, minute, { accountId: '', amount: 0, shared: { group: 'trip', paid: { [who]: 9_000_000 }, parts: { [ME]: 3_000_000, s: 3_000_000, [who]: 3_000_000 } } });
  const withOne = (id: string, name: string, by: string, minute: number): Group => touch(group(), { people: [...group().people, { id, name }] }, by, T0 + minute * MIN);

  test('all stay who have a part in something', () => {
    const both = together([withOne('r', 'رضا', 'phone', 5), cost('t1', 'phone', 6, 'r')], [withOne('m', 'مینا', 'laptop', 7), cost('t2', 'laptop', 8, 'm')]);
    expect(live(both, 'group')[0]!.people.map((p) => p.name).sort()).toEqual(['رضا', 'سارا', 'من', 'مینا'].sort());
  });
  test('the last name of somebody counts', () => {
    const phone = touch(withOne('r', 'رضا', 'phone', 5), { people: [...group().people, { id: 'r', name: 'رضا ۲' }] }, 'phone', T0 + 6 * MIN);
    const both = together([phone, cost('t1', 'phone', 6, 'r')], [withOne('m', 'مینا', 'laptop', 7)]);
    expect(live(both, 'group')[0]!.people.find((p) => p.id === 'r')).toEqual({ id: 'r', name: 'رضا ۲' });
  });
});

describe('the same purchase, by hand on one device and by its message on the other', () => {
  const one = account('one');
  const hand = (extra: Partial<Txn> = {}): Txn => txn('hand', 'laptop', 5, { time: '12:20', categoryId: 'cat-cafe', note: 'ناهار', ...extra });
  const items = (phone: Txn[], laptop: Txn[], accounts = [one]): Txn[] => live(together([...accounts, ...phone], [...accounts, ...laptop]), 'txn');

  test('counts once, with the name somebody gave it and the time the bank knows', () => {
    const both = items([told('k', 9)], [hand()]);
    expect(both).toMatchObject([{ id: 'hand', amount: 5_000_000, categoryId: 'cat-cafe', note: 'ناهار', sms: ['k'], left: 95_000_000, time: '12:00' }]);
    expect(monthSum(both, '1405-10').out).toBe(5_000_000);
    expect(toldOf(one, both)).toMatchObject({ bank: 95_000_000, book: 95_000_000 });
  });
  test('its message is known from then on', () => {
    const text = 'بانک نمونه\nخرید:5,000,000-\nحساب:12345\nمانده:95,000,000\n1005-12:00';
    const x = read(text, TODAY);
    const feed: Feed = { id: 'f', updatedAt: T0, by: 'phone', type: 'feed', accountId: 'one', frame: x.frame, brand: x.brand!, mark: x.mark! };
    const both = together([one, feed, told(keyOf(text), 9)], [one, feed, hand()]);
    const txns = both.filter((r) => r.type === 'txn');
    expect(sortOut(text, { feeds: [feed], txns, skipped: new Set(), today: TODAY })).toMatchObject({ fresh: [], old: 1 });
    // What was put away does not count as money that moved at the bank: a later purchase would seem to have a fee.
    const next = read(text.replaceAll('5,000,000', '1,000,000').replace('95,000,000', '94,000,000').replace('12:00', '13:00'), TODAY);
    expect(entriesOf([{ key: 'next', text: '', reading: next, feed }], txns, { day: TODAY, time: '12:00' })).toMatchObject({ add: [{ amount: 1_000_000 }], change: [] });
  });
  test('the last word about it counts, and what only one of them knows is kept', () => {
    expect(items([told('k', 9, { categoryId: 'cat-food' })], [hand()])).toMatchObject([{ categoryId: 'cat-food', note: 'ناهار' }]);
    expect(items([told('k', 2, { categoryId: 'cat-food', note: 'نان' })], [hand()])).toMatchObject([{ categoryId: 'cat-cafe', note: 'ناهار' }]);
    const shared = { group: 'trip', paid: { [ME]: 5_000_000 }, parts: { [ME]: 2_500_000, s: 2_500_000 } };
    expect(items([told('k', 9, { categoryId: 'cat-food' })], [hand({ shared })])).toMatchObject([{ categoryId: 'cat-food', shared }]);
  });
  test('each takes one, the nearest first', () => {
    const phone = [told('a', 9, { time: '09:00' }), told('b', 9, { time: '12:30', left: 90_000_000 }), told('c', 9, { time: '18:00', left: 85_000_000 })];
    const both = items(phone, [hand(), hand({ id: 'late', time: '17:00', note: 'شام' })]);
    expect(both.map((t) => [t.id, t.sms]).sort()).toEqual([['hand', ['b']], ['late', ['c']], ['sms-a', ['a']]]);
  });
  test('only when direction, account, amount and day are the same', () => {
    for (const other of [{ kind: 'in' as const }, { accountId: 'two' }, { amount: 5_100_000 }, { day: '1405-10-03' }]) expect(items([told('k', 9)], [hand(other)], [one, account('two')])).toHaveLength(2);
  });
  test('two that somebody has already seen side by side are two', () => {
    const known = told('k', 2);
    expect(items([known], [known, hand()])).toHaveLength(2);
    expect(items([known, hand()], [hand()])).toHaveLength(2);
    expect(items([known, hand()], [])).toHaveLength(2);
  });
  test('when both devices have read the message, it is still one', () => {
    expect(items([told('k', 9)], [hand({ sms: ['k'], left: 95_000_000, time: '12:00' })])).toMatchObject([{ id: 'hand', sms: ['k'], categoryId: 'cat-cafe' }]);
    // Even when it was changed on the phone after that.
    const both = together([one, told('k', 9)], [one, hand()]);
    const named = touch(told('k', 9), { categoryId: 'cat-food' }, 'phone', T0 + 60 * MIN);
    expect(live(together([one, named], both), 'txn')).toMatchObject([{ id: 'hand', sms: ['k'], categoryId: 'cat-food' }]);
  });
  test('a change that was made meanwhile is not lost', () => {
    // The phone has brought them together, while the laptop went on with its own one.
    const phone = merge([one, told('k', 9)], [one, hand()]).records;
    const laptop = [one, touch(hand(), { note: 'ناهار با سارا' }, 'laptop', T0 + 7 * MIN)];
    const [a, b] = [inOrder(merge(phone, merge(laptop, [one, told('k', 9)]).records).records), inOrder(merge(merge(laptop, [one, told('k', 9)]).records, phone).records)];
    expect(a).toEqual(b);
    expect(live(a, 'txn')).toMatchObject([{ note: 'ناهار با سارا', sms: ['k'] }]);
  });
  test('it keeps its message when the other device goes on writing in it without having heard of that', () => {
    const phone = merge([one, told('k', 9)], [one, hand()]).records;
    const edit = (patch: Partial<Txn>, now = phone) => live(together(now, [one, touch(hand(), patch, 'laptop', T0 + 60 * MIN)]), 'txn');
    expect(edit({ categoryId: 'cat-gym' })).toMatchObject([{ id: 'hand', categoryId: 'cat-gym', sms: ['k'], left: 95_000_000, time: '12:00' }]);
    // Also when the phone gave it the message by itself.
    expect(edit({ categoryId: 'cat-gym' }, [one, hand({ sms: ['k'], left: 95_000_000, time: '12:00', updatedAt: T0 + 20 * MIN })])).toMatchObject([{ categoryId: 'cat-gym', sms: ['k'] }]);
    // What is about another sum by now is not what the message told.
    expect(edit({ amount: 6_000_000 })[0]).not.toHaveProperty('sms');
  });
  test('the fee that was found for it still belongs to it', () => {
    const fee = txn('sms-k-fee', 'phone', 9, { amount: 7_200, categoryId: MISC_ID, note: 'کارمزدِ بانک' });
    const both = items([told('z', 1, { time: '08:00', amount: 1_000_000, left: 99_000_000 }), told('k', 9, { left: 93_992_800 }), fee], [hand()]);
    expect(both).toHaveLength(3);
    expect(toldOf(one, both)).toMatchObject({ bank: 93_992_800, book: 93_992_800 });
  });
});

describe('a balance that somebody typed in on one device', () => {
  const one = account('one');
  /** There were 80 million on the evening of the fifth, and nobody knew why. */
  const typed = (extra: Partial<Txn> = {}): Txn => txn('typed', 'laptop', 5, { left: 80_000_000, amount: 20_000_000, time: '19:00', note: GAP_NOTE, ...extra });
  const join = (phone: Txn[], laptop: Txn[]) => {
    const both = live(together([one, ...phone], [one, ...laptop]), 'txn');
    return { now: balances([one], both).get('one'), both, gaps: both.filter((t) => t.note === GAP_NOTE).map((t) => (t.kind === 'in' ? t.amount : -t.amount)).sort((a, b) => a - b) };
  };
  const early = told('a', 9, { day: '1405-10-03', amount: 15_000_000, left: undefined as never });

  test('while the other one read what had happened: nothing counts twice', () => {
    expect(join([early], [typed()])).toMatchObject({ now: 80_000_000, gaps: [-5_000_000] });
    expect(join([early, told('b', 9, { time: '12:00' })], [typed()])).toMatchObject({ now: 80_000_000, gaps: [] });
    expect(join([early, told('c', 9, { day: '1405-10-06', left: undefined as never })], [typed()])).toMatchObject({ now: 75_000_000, gaps: [-5_000_000] });
  });
  test('and on the other one too, some hours later', () => {
    const later = typed({ id: 'later', by: 'phone', left: 78_000_000, amount: 22_000_000, day: '1405-10-06', time: '08:00' });
    expect(join([later], [typed()])).toMatchObject({ now: 78_000_000, gaps: [-20_000_000, -2_000_000] });
  });
  test('while each of them learned something else about it', () => {
    const [phone, laptop] = [typed({ amount: 5_000_000 }), typed({ amount: 17_000_000 })];
    expect(join([early, phone], [laptop, txn('hand', 'laptop', 20, { day: '1405-10-04', amount: 3_000_000 })])).toMatchObject({ now: 80_000_000, gaps: [-2_000_000] });
  });
  test('the name that somebody gave it is not lost when the app made it smaller on the other one', () => {
    const named = touch(typed(), { categoryId: 'cat-gym' }, 'laptop', T0 + 60 * MIN);
    expect(join([early, typed({ amount: 5_000_000 })], [named]).both.find((t) => t.id === 'typed')).toMatchObject({ categoryId: 'cat-gym', amount: 5_000_000 });
  });
  test('it is not the purchase that was just as large, but one that has a name is', () => {
    const buy = told('k', 9, { amount: 20_000_000, left: undefined as never });
    expect(join([buy], [typed()]).both).toMatchObject([{ id: 'sms-k' }]);
    const { both, now } = join([buy], [typed({ categoryId: 'cat-gym' })]);
    expect(both).toMatchObject([{ id: 'typed', categoryId: 'cat-gym', sms: ['k'], time: '12:00' }]);
    expect([now, both[0]!.left]).toEqual([80_000_000, undefined]);
  });
  test('what a message told stays with it when it was changed on a device that did not know of the message', () => {
    const named = typed({ categoryId: 'cat-gym' });
    const known = touch(named, { sms: ['k'], left: 81_000_000, time: '12:00' }, 'phone', T0 + 10 * MIN);
    const { both } = join([known], [touch(named, { note: 'شهریه' }, 'laptop', T0 + 60 * MIN)]);
    expect(both).toMatchObject([{ note: 'شهریه', sms: ['k'], left: 81_000_000, time: '12:00' }]);
  });
});

describe('one transfer on two devices', () => {
  const accounts = [account('one'), account('two')];
  const now = (list: Txn[]): Record<string, number> => Object.fromEntries(balances(accounts, list));
  const items = (phone: Txn[], laptop: Txn[]): Txn[] => live(together([...accounts, ...phone], [...accounts, ...laptop]), 'txn');
  const out = told('a', 9);
  const into = told('b', 9, { kind: 'in', accountId: 'two', left: 105_000_000, time: '12:04' });
  const move = (id: string, by: string, minute: number, extra: Partial<Txn> = {}): Txn =>
    txn(id, by, minute, { kind: 'move', toId: 'two', sms: ['a', 'b'], left: 95_000_000, toLeft: 105_000_000, toAt: '1405-10-05 12:04', ...extra });
  const right = { one: 95_000_000, two: 105_000_000 };

  test('read at once on one of them, and one side after the other on the other', () => {
    const both = items([move('sms-a', 'phone', 9)], [move('sms-b', 'laptop', 20)]);
    expect([both.length, now(both)]).toEqual([1, right]);
  });
  test('of which one device knows only a side', () => {
    const both = items([out], [move('sms-b', 'laptop', 20)]);
    expect([both.length, now(both)]).toEqual([1, right]);
    expect(both).toMatchObject([{ kind: 'move', sms: ['a', 'b'] }]);
  });
  test('written by hand on one, and told by messages on the other', () => {
    const own = txn('hand', 'laptop', 5, { kind: 'move', toId: 'two', time: '12:20', note: 'پس‌انداز' });
    for (const phone of [[move('sms-a', 'phone', 9)], [out, into], [out], [into]]) {
      const both = items(phone, [own]);
      expect(both).toMatchObject([{ id: 'hand', kind: 'move', note: 'پس‌انداز' }]);
      expect(now(both)).toEqual(right);
      for (const a of accounts) expect(toldOf(a, both)?.book).toBe(toldOf(a, both)?.bank);
    }
    // The bank knows of a fee that nobody wrote down.
    const both = items([move('sms-a', 'phone', 9, { fee: 9_000, categoryId: MISC_ID, left: 94_991_000 })], [own]);
    expect(both).toMatchObject([{ id: 'hand', fee: 9_000, categoryId: MISC_ID }]);
    expect(now(both)).toEqual({ one: 94_991_000, two: 105_000_000 });
  });
  test('that each of them has tied to another message: every message counts once', () => {
    // A purchase of the same amount came shortly before. One device took it for the side that left, the other one did not.
    const [wrong, buy] = [move('sms-a', 'phone', 9, { sms: ['c', 'b'], time: '11:50' }), told('c', 20, { time: '11:50', left: 95_000_000 })];
    for (const laptop of [[move('sms-a', 'laptop', 20, { left: 90_000_000 }), buy], [move('sms-b', 'laptop', 20, { left: 90_000_000 }), buy], [move('hand', 'laptop', 5, { left: 90_000_000 }), { ...buy, categoryId: 'cat-food' }]]) {
      for (const phone of [[wrong], [{ ...wrong, id: 'sms-c' }], [{ ...wrong, id: 'sms-c' }, told('a', 9, { left: 90_000_000 })]]) {
        const both = items(phone, laptop);
        expect(both.flatMap((t) => t.sms).sort()).toEqual(['a', 'b', 'c']);
        expect(now(both)).toEqual({ one: 90_000_000, two: 105_000_000 });
      }
    }
  });
  test('keeps the messages of both sides, though it was changed on a device that knew only one', () => {
    const half = move('hand', 'laptop', 5, { sms: ['a'], toLeft: undefined, toAt: undefined });
    const both = items([move('hand', 'phone', 9)], [touch(half, { note: 'پس‌انداز' }, 'laptop', T0 + 60 * MIN)]);
    expect(both).toMatchObject([{ note: 'پس‌انداز', sms: ['a', 'b'], toLeft: 105_000_000, toAt: '1405-10-05 12:04' }]);
  });
  test('goes to the whole transfer, not to a purchase of the same amount that was closer to it', () => {
    const own = txn('hand', 'laptop', 5, { kind: 'move', toId: 'two', time: '12:20' });
    const both = items([move('sms-a', 'phone', 9), told('c', 9, { time: '12:18', left: 90_000_000 })], [own]);
    expect(both.map((t) => [t.id, t.sms])).toEqual([['hand', ['a', 'b']], ['sms-c', ['c']]]);
  });
  test('that the other device took for a purchase, because it had not heard of its other side', () => {
    const own = txn('hand', 'phone', 5, { kind: 'move', toId: 'two', time: '12:20' });
    const buy = txn('buy', 'laptop', 5, { time: '12:00', sms: ['c'], left: 90_000_000, categoryId: 'cat-food' });
    // The phone knows both messages of money that left, but not yet the one that tells where it arrived.
    const both = items([own, out, told('c', 9, { left: 90_000_000 })], [move('sms-a', 'laptop', 20), buy]);
    expect(both.map((t) => [t.id, t.sms])).toEqual([['buy', ['c']], ['hand', ['a', 'b']]]);
  });
  test('but not when one side already has a name of its own', () => {
    const own = txn('hand', 'laptop', 5, { kind: 'move', toId: 'two', time: '12:20' });
    expect(items([{ ...out, categoryId: 'cat-food' }], [own])).toHaveLength(2);
  });
});

/** A made-up life with a phone that gets the messages and a laptop. What is written by hand is written once, on any of the two. */
function live2(seed: number, sameAmounts: boolean, typing = false): { phone: Rec[]; laptop: Rec[]; bank: Map<string, number>; spent: number } {
  let s = seed * 7_919;
  const any = (n: number): number => (s = (s * 48_271) % 2_147_483_647) % n;
  const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
  const two = (n: number): string => String(n).padStart(2, '0');
  const place = (minute: number): { day: string; time: string } => ({ day: addDays('1405-09-20', Math.floor(minute / 1_440)), time: `${two(Math.floor((minute % 1_440) / 60))}:${two(minute % 60)}` });
  const bank = new Map([['one', 100_000_000], ['two', 100_000_000]]);
  const textOf = (id: string, way: 'in' | 'out', amount: number, minute: number): string => {
    const { day, time } = place(minute);
    return id === 'one' ? `بانک یک\n${way === 'in' ? 'واریز' : 'خرید'}:${grouped(amount)}${way === 'in' ? '+' : '-'}\nحساب:12345\nمانده:${grouped(bank.get(id)!)}\n${day.slice(5).replace('-', '')}-${time}`
      : `کیف دو\n${way === 'in' ? 'واریز پول' : 'برداشت پول'}\nنام عزیز، ${grouped(amount)}ریال ${way === 'in' ? 'به حساب شما نشست' : 'از حساب شما پرید'}.\nموجودی: ${grouped(bank.get(id)!)} ریال\n${time}\n${day.replaceAll('-', '.')}`;
  };
  const accounts = [account('one'), account('two', { order: 1 })];
  const feeds = accounts.map(({ id }): Feed => {
    const text = textOf(id, 'out', 1_000_000, 700);
    const x = read(text, TODAY);
    return { id: `f-${id}`, updatedAt: T0, by: 'phone', type: 'feed', accountId: id, frame: x.frame, brand: x.brand!, ...(x.mark ? { mark: x.mark } : {}), shape: learn(text, { amount: x.at.amount!, balance: x.at.balance, mark: x.at.mark, way: 'out' }) };
  });
  const state = { phone: [...accounts, ...feeds] as Rec[], laptop: [...accounts, ...feeds] as Rec[] };
  type Device = keyof typeof state;
  const other = { phone: 'laptop', laptop: 'phone' } as const;
  const put = (d: Device, list: readonly Rec[]): void => {
    const all = [...new Map([...state[d], ...list].map((r) => [r.id, r])).values()];
    state[d] = [...new Map([...all, ...settle(all)].map((r) => [r.id, r])).values()];
  };
  const txnsOf = (d: Device): Txn[] => state[d].filter((r) => r.type === 'txn');
  const messages: { text: string; id: string; key: string }[] = [];
  const readAll = (d: Device, minute: number): void => {
    const txns = txnsOf(d);
    const at = place(minute);
    const { fresh, unknown } = sortOut(messages.map((m) => `###${m.text}`).join('\n'), { feeds, txns, skipped: new Set(), today: at.day });
    expect(unknown).toEqual([]);
    const { add, change } = entriesOf(fresh, txns, at);
    put(d, [...add.map((t, i): Txn => ({ ...t, type: 'txn', updatedAt: T0 + minute * MIN, by: d, createdAt: T0 + minute * MIN + i })), ...change.map(([t, patch]) => touch(t, patch, d, T0 + minute * MIN))]);
  };
  let [spent, made] = [0, 0];
  let file: { from: Device; list: Rec[] } | null = null;
  const minutes = Array.from({ length: 60 }, () => 420 + any(16 * 1_440)).sort((a, b) => a - b);
  // Whoever looks at the bank and types in what is there does so before anything else happens.
  for (const minute of minutes.filter((m, i) => !typing || !i || m - minutes[i - 1]! > 30)) {
    const [id, to] = any(2) ? ['one', 'two'] : ['two', 'one'];
    const amount = sameAmounts ? [500_000, 1_000_000, 2_000_000][any(3)]! : (5 + any(300)) * 10_000 + any(1_000) * 10;
    const d: Device = any(2) ? 'phone' : 'laptop';
    const move = any(6) === 0;
    bank.set(id, bank.get(id)! - amount);
    const keys = [textOf(id, 'out', amount, minute)];
    if (move) {
      bank.set(to, bank.get(to)! + amount);
      keys.push(textOf(to, 'in', amount, minute + any(3)));
    } else spent += amount;
    // Whoever writes something down does so before that device knows it from its messages.
    if (any(2)) put(d, [txn(`hand-${++made}`, d, minute + 1, { ...place(minute + any(20)), amount, accountId: id, ...(move ? { kind: 'move', toId: to } : { categoryId: 'cat-food' }) })]);
    messages.push(...keys.map((text) => ({ text, id, key: keyOf(text) })));
    if (any(3) === 0) readAll('phone', minute + 25);
    if (any(8) === 0) readAll('laptop', minute + 26);
    if (any(5) === 0) file = { from: d, list: state[d] };
    if (file && any(3) === 0) {
      put(other[file.from], merge(state[other[file.from]], file.list).records);
      file = null;
    }
    // Somebody looks at the bank and types in what is there.
    if (typing && any(6) === 0) {
      const at = accounts[any(2)]!;
      const by = bank.get(at.id)! - balances(accounts, live(state[d], 'txn')).get(at.id)!;
      const c = txn(`typed-${++made}`, d, minute + 28, { ...place(minute + 25), accountId: at.id, kind: by < 0 ? 'out' : 'in', amount: Math.abs(by), note: GAP_NOTE });
      if (by) put(d, [{ ...c, left: leftAfter(at, txnsOf(d), c) }]);
    }
    // Somebody has another idea about something, but nobody calls a difference by a wrong name.
    const some = txnsOf(d).filter((t) => !t.deleted && t.kind === 'out' && t.note !== GAP_NOTE);
    if (some.length && any(4) === 0) put(d, [touch(some[any(some.length)]!, { categoryId: ['cat-cafe', 'cat-gym'][any(2)]! }, d, T0 + (minute + 27) * MIN)]);
  }
  put('phone', merge(state.phone, state.laptop).records);
  readAll('phone', 20 * 1_440);
  put('laptop', merge(state.laptop, state.phone).records);
  put('phone', merge(state.phone, state.laptop).records);
  return { ...state, bank, spent };
}

describe('a slow transfer that each device knows in its own way', () => {
  const [one, two] = [account('one'), account('two', { opening: 50_000_000 })];
  const move = (id: string, by: string, minute: number, sms: string[], extra: Partial<Txn> = {}): Txn =>
    txn(id, by, minute, { kind: 'move', toId: 'two', amount: 20_000_000, time: '10:00', sms, left: 80_000_000, ...extra });
  const both = { toAt: '1405-10-05 12:10', toLeft: 70_000_000 };
  const into = (extra: Partial<Txn> = {}): Txn => told('k2', 60, { kind: 'in', accountId: 'two', amount: 20_000_000, time: '12:10', left: 70_000_000, ...extra });
  const there = (list: readonly Rec[]) => [Object.fromEntries(balances(live(list, 'account'), live(list, 'txn'))), live(list, 'txn').map((t) => [t.kind, t.sms])];
  test('stays one move with both messages, whatever became of the second half on the other device', () => {
    const phone = [one, two, move('hand', 'phone', 30, ['k1', 'k2'], both)];
    const half = move('sms-k1', 'laptop', 90, ['k1']);
    for (const other of [[], [into()], [touch(into(), { deleted: true }, 'laptop', T0 + 95 * MIN)]]) {
      expect(there(together(phone, [one, two, half, ...other]))).toEqual([{ one: 80_000_000, two: 70_000_000 }, [['move', ['k1', 'k2']]]]);
    }
  });
  test('but what somebody called something else is something else', () => {
    const phone = [one, two, move('hand', 'phone', 30, ['k1', 'k2'], both)];
    const [balance] = there(together(phone, [one, two, move('sms-k1', 'laptop', 90, ['k1'], { kind: 'out', toId: undefined as never, categoryId: 'cat-gym' }), into()]));
    expect(balance).toEqual({ one: 80_000_000, two: 70_000_000 });
  });
});

describe('messages that one device has moved to another account', () => {
  const [one, two] = [account('one'), account('two', { opening: 50_000_000 })];
  const feed: Feed = { id: 'f', updatedAt: T0, by: 'phone', type: 'feed', accountId: 'one', frame: '' };
  const [a, b] = [told('a', 5, { left: undefined as never }), told('b', 6, { left: undefined as never, time: '13:00', amount: 2_000_000 })];
  /** The laptop has moved the sender and what it had written down. */
  const moved = [one, two, touch(feed, { accountId: 'two' }, 'laptop', T0 + 60 * MIN), touch(a, { accountId: 'two' }, 'laptop', T0 + 60 * MIN)];
  const left = (list: readonly Rec[]) => Object.fromEntries(balances(live(list, 'account'), live(list, 'txn')));
  test('takes along what the other device went on reading into the old one', () => {
    expect(left(together([one, two, feed, a, b], moved))).toEqual({ one: 100_000_000, two: 43_000_000 });
    // And what only got a name there, after it was moved here.
    const named = touch(a, { categoryId: 'cat-gym' }, 'phone', T0 + 90 * MIN);
    const both = together([one, two, feed, named, b], moved);
    expect(left(both)).toEqual({ one: 100_000_000, two: 43_000_000 });
    expect(live(both, 'txn').find((t) => t.id === 'sms-a')).toMatchObject({ categoryId: 'cat-gym' });
  });
  test('but not what was written by hand, nor what another sender still tells about the old one', () => {
    const hand = txn('hand', 'phone', 20, { amount: 1_000_000 });
    expect(left(together([one, two, feed, a, hand], moved))).toEqual({ one: 99_000_000, two: 45_000_000 });
    const other: Feed = { ...feed, id: 'g' };
    expect(left(together([one, two, feed, other, a, b], [...moved, other]))).toEqual({ one: 98_000_000, two: 45_000_000 });
  });
});

describe('two devices that go on for weeks and are brought together now and then', () => {
  test.each([
    ['amounts of every kind', false, false], ['the same few amounts again and again', true, false], ['balances typed in now and then', false, true],
  ])('%s: both end with the same, and it agrees with the bank', async (_, sameAmounts, typing) => {
    for (let seed = 1; seed <= 60; seed++) {
      const { phone, laptop, bank, spent } = live2(seed, sameAmounts, typing);
      expect([seed, await checkCode(phone)]).toEqual([seed, await checkCode(laptop)]);
      const txns = live(phone, 'txn');
      expect([seed, Object.fromEntries(balances(live(phone, 'account'), txns))]).toEqual([seed, Object.fromEntries(bank)]);
      expect([seed, txns.reduce((sum, t) => sum + spendingOf(t), 0)]).toEqual([seed, spent]);
    }
  });
});

describe('years of items on two devices', () => {
  let s = 7;
  const any = (n: number): number => (s = (s * 48_271) % 2_147_483_647) % n;
  const some = (n: number, id: string, by: string, sms: boolean): Txn[] => Array.from({ length: n }, (_, i) => txn(`${id}${i}`, by, i, {
    kind: any(9) ? 'out' : 'move', accountId: ['one', 'two'][any(2)]!, toId: 'three', amount: (1 + any(400)) * 50_000, day: addDays('1404-01-01', any(700)), time: `1${any(10)}:${10 + any(50)}`,
    ...(sms ? { sms: [`${id}${i}`] } : {}), past: [{ updatedAt: 5, by }],
  }));
  const taken = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  test('are brought together while somebody waits for it', () => {
    const [phone, laptop] = [some(4_000, 'sms-', 'phone', true), some(1_000, 'hand', 'laptop', false)];
    expect(taken(() => merge(phone, laptop))).toBeLessThan(1_500);
  });
  test('what is the same on both is not written again', () => {
    const all = some(300, 'sms-', 'phone', true);
    const { records, changed, added } = merge(all, JSON.parse(JSON.stringify(all)) as Rec[]);
    expect(records.every((r, i) => r === all[i])).toBe(true);
    expect([changed, added]).toEqual([0, 0]);
  });
});
