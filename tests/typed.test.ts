import { describe, expect, test } from 'vitest';
import { balances, isUnnamed, spendingOf } from '../src/core/ledger.ts';
import { touch } from '../src/core/merge.ts';
import { type Account, MISC_ID, type Txn } from '../src/core/model.ts';
import { addDays } from '../src/core/shamsi.ts';
import { entriesOf, type Found, read, toldOf } from '../src/core/sms.ts';
import { hourFor, isTyped, leftAfter, settled, typedLater } from '../src/core/typed.ts';

// Every number here is made up.
const M = 1_000_000;
const DAY = '1405-10-05';
const NOTE = 'فاصله با عددِ واقعی';
let n = 0;
const one: Account = { id: 'one', updatedAt: 1, by: 'a', type: 'account', name: 'بانک', opening: 100 * M, openedAt: '1405-10-01 08:00', active: true, order: 0 };
const two: Account = { ...one, id: 'two', order: 1 };
const txn = (extra: Partial<Txn> = {}): Txn => ({
  id: `t${++n}`, updatedAt: n, by: 'a', type: 'txn', kind: 'out', accountId: 'one', amount: M, day: '1405-10-03', time: '12:00', createdAt: n, ...extra,
});
/** What a message became. */
const told = (key: string, extra: Partial<Txn> = {}): Txn => txn({ id: `sms-${key}`, sms: [key], ...extra });
/** On the evening of the fifth somebody typed in that there were 80 million, when 100 were written down. */
const typed = (extra: Partial<Txn> = {}): Txn => txn({ id: 'typed', left: 80 * M, amount: 20 * M, day: DAY, time: '19:00', note: NOTE, ...extra });

/** What the app does whenever something is saved. */
function save(txns: readonly Txn[], ...more: Txn[]): Txn[] {
  const all = new Map([...txns, ...more].map((t) => [t.id, t]));
  for (const t of settled([one, two], [...all.values()])) all.set(t.id, t);
  expect(settled([one, two], [...all.values()])).toEqual([]);
  return [...all.values()];
}
const live = (txns: readonly Txn[]): Txn[] => txns.filter((t) => !t.deleted);
const now = (txns: readonly Txn[], id = 'one'): number => balances([one, two], live(txns)).get(id)! / M;
/** What is still not explained, in millions; nothing when it is put away. */
const rest = (txns: readonly Txn[], id = 'typed'): number | null => {
  const c = live(txns).find((t) => t.id === id);
  return c ? (c.kind === 'in' ? c.amount : -c.amount) / M : null;
};

describe('what somebody typed in stays true', () => {
  test('whatever comes to light from before it only takes its part of the difference', () => {
    let txns = save([typed()]);
    expect([now(txns), rest(txns)]).toEqual([80, -20]);
    txns = save(txns, told('a', { amount: 15 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, -5]);
    txns = save(txns, txn({ kind: 'in', source: 'salary', amount: 30 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, -35]);
    txns = save(txns, told('b', { amount: 40 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, 5]);
    // All of it is explained: nothing is left to ask about, and it still holds for what comes next.
    txns = save(txns, txn({ kind: 'in', source: 'gift', amount: 5 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, null]);
    txns = save(txns, told('c', { amount: 3 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, 3]);
    expect(live(txns).reduce((sum, t) => sum + spendingOf(t), 0)).toBe(58 * M);
  });
  test('what happened after it counts as always', () => {
    const txns = save([typed()], told('a', { day: DAY, time: '20:00', amount: 2 * M }), txn({ day: '1405-10-06', time: '09:00', kind: 'in', source: 'gift', amount: 5 * M }));
    expect([now(txns), rest(txns)]).toEqual([83, -20]);
  });
  test('of two numbers, that one which came next takes it', () => {
    const later = typed({ id: 'later', day: '1405-10-08', left: 70 * M, amount: 10 * M });
    let txns = save([typed(), later], told('a', { day: '1405-10-07', amount: 4 * M }));
    expect([now(txns), rest(txns), rest(txns, 'later')]).toEqual([70, -20, -6]);
    txns = save(txns, told('b', { amount: 20 * M }));
    expect([now(txns), rest(txns), rest(txns, 'later')]).toEqual([70, null, -6]);
  });
  test('what was changed or thrown away before it does not change it either', () => {
    const [buy, twice] = [txn({ amount: 12 * M }), txn({ amount: 12 * M })];
    // One purchase was written down twice, so four millions seemed to be too much.
    let txns = save([buy, twice, typed({ kind: 'in', amount: 4 * M })]);
    txns = save(txns, touch(twice, { deleted: true }, 'a'));
    expect([now(txns), rest(txns)]).toEqual([80, -8]);
    txns = save(txns, touch(buy, { amount: 20 * M }, 'a'));
    expect([now(txns), rest(txns)]).toEqual([80, null]);
    txns = save(txns, touch(buy, { day: '1405-10-06' }, 'a'));
    expect([now(txns), rest(txns)]).toEqual([68, -20]);
  });
  test('until the user throws it away, or makes something else of it', () => {
    const buy = told('a', { amount: 15 * M });
    expect(now(save([touch(typed(), { deleted: true }, 'a')], buy))).toBe(85);
    expect(now(save([typed({ left: undefined as never })], buy))).toBe(65);
    const shared = { group: 'g', paid: { me: 20 * M }, parts: { me: 10 * M, s: 10 * M } };
    for (const other of [{ sms: ['x'] }, { shared }, { early: true as const }, { kind: 'move' as const, toId: 'two' }]) expect(isTyped(typed(other))).toBe(false);
    expect([typed(), typed({ deleted: true, amount: 0 }), typed({ deleted: true })].map(isTyped)).toEqual([true, true, false]);
  });
  test('a name that the user gave it stays as long as something of it is left', () => {
    const named = typed({ categoryId: 'cat-cafe' });
    const part = save([named], told('a', { amount: 15 * M }));
    expect(part.find((t) => t.id === 'typed')).toMatchObject({ categoryId: 'cat-cafe', amount: 5 * M });
    // It said where money had gone, and not where it came from.
    const [more] = live(save([named], told('a', { amount: 25 * M }))).filter((t) => t.id === 'typed');
    expect([more!.kind, isUnnamed(more!)]).toEqual(['in', true]);
  });
  test('that is no new version of it, so it never wins over what somebody says about it', () => {
    const c = typed();
    const [other] = settled([one], [c, told('a')]);
    expect(other).toEqual({ ...c, amount: 19 * M });
  });
  test('it looks only at its own account, and at what counts there', () => {
    const txns = save([
      typed(), txn({ accountId: 'two', amount: 7 * M }), txn({ early: true, amount: 7 * M }), txn({ day: '1405-09-30', amount: 7 * M }),
      txn({ kind: 'move', toId: 'two', amount: 9 * M, fee: M }), txn({ kind: 'move', accountId: 'two', toId: 'one', amount: 3 * M, time: '11:00', toAt: `${DAY} 11:02` }),
    ]);
    expect([now(txns), rest(txns), now(txns, 'two')]).toEqual([80, -13, 99]);
    // It arrived later than the number was typed in.
    const late = save([typed(), txn({ kind: 'move', accountId: 'two', toId: 'one', amount: 3 * M, day: DAY, time: '18:58', toAt: `${DAY} 19:40` })]);
    expect([now(late), rest(late)]).toEqual([83, -20]);
  });
  test('a number from before the first balance, or of an account that is gone, says nothing', () => {
    expect(settled([one], [typed({ day: '1405-09-30' }), typed({ id: 'x', accountId: 'gone' }), told('a')])).toEqual([]);
    expect(settled([one], [txn(), told('a')])).toEqual([]);
  });
});

describe('in the minutes around it', () => {
  const at = (time: string, extra: Partial<Txn> = {}): Txn => told(`m${time}`, { day: DAY, time, amount: 2 * M, ...extra });
  test('a message of the same minute was there before, and something by hand when it was written before', () => {
    expect(now(save([typed()], at('19:00')))).toBe(80);
    const [before, c, after] = [txn({ day: DAY, time: '19:00', amount: 2 * M }), typed(), txn({ day: DAY, time: '19:00', amount: 3 * M })];
    const txns = save([before, c, after]);
    expect([now(txns), rest(txns)]).toEqual([77, -18]);
  });
  test('the fee of a message goes with it', () => {
    const txns = save([typed()], at('19:00'), txn({ id: 'sms-m19:00-fee', day: DAY, time: '19:00', amount: M, categoryId: MISC_ID }));
    expect([now(txns), rest(txns)]).toEqual([80, -17]);
  });
  test('the clock of the bank may be ahead: a message that tells the very same number was before it', () => {
    const txns = save([typed()], at('19:01', { amount: 5 * M }), at('19:03', { left: 80 * M }));
    expect([now(txns), rest(txns)]).toEqual([80, -13]);
    // Without that number, the hour decides.
    expect(now(save([typed()], at('19:03', { left: 78 * M })))).toBe(78);
  });
  test('or behind: a message that goes on from this number came after it', () => {
    const txns = save([typed()], at('18:40', { left: 80 * M }), at('18:58', { left: 78 * M }), at('18:59', { left: 76 * M }));
    expect([now(txns), rest(txns)]).toEqual([76, -18]);
    // Money that came back made it the same number again.
    const back = save([typed()], at('18:55', { left: 78 * M }), at('18:57', { kind: 'in', source: 'refund', left: 80 * M }));
    expect([now(back), rest(back)]).toEqual([80, -20]);
  });
  test('something that was written down before it stays before it when its message is a little ahead', () => {
    const buy = txn({ day: DAY, time: '18:55', amount: 2 * M, categoryId: 'cat-food' });
    const c = typed();
    const told = (time: string, extra: Partial<Txn> = {}) => save([touch(buy, { sms: ['x'], time, ...extra }, 'a'), c]);
    expect([now(told('19:03')), rest(told('19:03'))]).toEqual([80, -18]);
    // Later than any clock is wrong, or when the bank itself says that it came after.
    expect(now(told('19:20'))).toBe(78);
    expect(now(told('19:03', { left: 78 * M }))).toBe(78);
  });
  test('both in one minute', () => {
    const txns = save([typed()], at('19:00', { left: 80 * M }), told('next', { day: DAY, time: '19:00', amount: 3 * M, left: 77 * M }));
    expect([now(txns), rest(txns)]).toEqual([77, -18]);
  });
});

describe('what was left right after it', () => {
  test('is what is written down there, and it itself', () => {
    const txns = [txn({ amount: 6 * M }), txn({ day: '1405-10-07', amount: 9 * M })];
    expect(leftAfter(one, txns, typed({ left: undefined as never, amount: 4 * M }))).toBe(90 * M);
    expect(leftAfter(one, [...txns, typed()], typed({ id: 'later', day: '1405-10-08', kind: 'in', amount: M }))).toBe(72 * M);
  });
});

describe('the bank beside what was typed in', () => {
  const list = (...txns: Txn[]) => toldOf(one, save(txns));
  test('the last word counts, whoever said it', () => {
    // The bank knew of something that is not written down, and more has happened since.
    const [bank, by] = [told('a', { left: 95 * M, amount: M }), txn({ day: '1405-10-04', amount: 10 * M })];
    expect(list(bank, by)).toMatchObject({ bank: 95 * M, book: 99 * M });
    expect(list(bank, by, typed({ left: 82 * M }))).toMatchObject({ bank: 82 * M, book: 82 * M, day: DAY, time: '19:00' });
    // Also when all of it is explained.
    expect(list(bank, by, typed({ left: 89 * M }))).toMatchObject({ bank: 89 * M, book: 89 * M });
    expect(list(bank, by, typed({ left: 82 * M }), told('b', { day: '1405-10-06', left: 80 * M }))).toMatchObject({ bank: 80 * M, book: 81 * M });
  });
  test('what was written down after it is not taken for what was missing before', () => {
    // Four millions were missing at the bank, and later exactly as much was spent.
    const [bank, spent] = [told('a', { left: 95 * M, amount: M }), txn({ day: DAY, time: '20:00', amount: 4 * M })];
    expect(list(bank, typed({ left: 95 * M }), spent)).toMatchObject({ bank: 95 * M, book: 95 * M });
    const next = told('b', { day: '1405-10-06', left: 90 * M });
    expect(list(bank, typed({ left: 95 * M }), spent, next)).toMatchObject({ bank: 90 * M, book: 90 * M });
  });
});

describe('messages that are read after a number was typed in', () => {
  const feed = { id: 'f', updatedAt: 1, by: 'a', type: 'feed' as const, accountId: 'one', frame: '' };
  const got = (key: string, amount: number, day: string, time: string, balance: number | null = null): Found =>
    ({ key, text: key, feed, reading: { ...read('', DAY), way: 'out', amount, day, time, balance } });
  const at = { day: '1405-10-08', time: '10:00' };
  const take = (txns: Txn[], ...found: Found[]): Txn[] => {
    const { add, change } = entriesOf(found, txns, at);
    return save(txns, ...add.map((t) => txn(t)), ...change.map(([t, patch]) => touch(t, patch, 'a')));
  };
  test('a difference without a name is no purchase, also when one was just as large', () => {
    const txns = take([typed()], got('a', 20 * M, DAY, '12:00'));
    expect([now(txns), rest(txns), live(txns).length]).toEqual([80, null, 1]);
    // More of that day comes with a later file.
    const more = take(txns, got('b', 2 * M, DAY, '13:00'));
    expect([now(more), rest(more)]).toEqual([80, 2]);
  });
  test('one that the user has called by its name takes the message of it', () => {
    for (const left of [null, 83 * M]) {
      const txns = take([typed({ categoryId: 'cat-gym' })], got('a', 20 * M, DAY, '12:00', left));
      expect(live(txns)).toMatchObject([{ id: 'typed', sms: ['a'], categoryId: 'cat-gym', time: '12:00' }]);
      expect(live(txns)[0]!.left).toBe(left ?? undefined);
      expect(now(txns)).toBe(80);
    }
  });
  test('a small fee before it is still the fee of the bank, and one after it is found from it', () => {
    const before = take([told('z', { left: 99 * M })], got('a', 10 * M, '1405-10-04', '12:00', 88_992_800));
    expect(live(before).find((t) => t.id === 'sms-a-fee')).toMatchObject({ amount: 7_200 });
    const known = save([told('z', { left: 99 * M })], typed({ left: 88_992_800, amount: 10_007_200 }));
    const txns = take(known, got('a', 10 * M, '1405-10-04', '12:00', 88_992_800));
    expect([now(txns), rest(txns), live(txns).find((t) => t.id === 'sms-a-fee')?.amount]).toEqual([88.9928, null, 7_200]);
    const after = take([typed()], got('a', 10 * M, '1405-10-06', '12:00', 69_992_800));
    expect([now(after), live(after).find((t) => t.id === 'sms-a-fee')?.amount]).toEqual([69.9928, 7_200]);
  });
});

describe('messages that tell their day but no hour', () => {
  const feed = { id: 'f', updatedAt: 1, by: 'a', type: 'feed' as const, accountId: 'one', frame: '' };
  const got = (key: string, amount: number, left: number): Found => ({ key, text: key, feed, reading: { ...read('', DAY), way: 'out', amount, day: DAY, time: null, balance: left } });
  const take = (txns: Txn[], ...found: Found[]): Txn[] => {
    const { add, change } = entriesOf(found, txns, { day: '1405-10-08', time: '10:00' });
    return save(txns, ...add.map((t) => txn(t)), ...change.map(([t, patch]) => touch(t, patch, 'a')));
  };
  test('on the day a number was typed in: those before it are in it, and only those after it count on top', () => {
    const txns = take([typed()], got('a', 5 * M, 85 * M), got('b', 5 * M, 80 * M), got('c', 2 * M, 78 * M));
    expect([now(txns), rest(txns)]).toEqual([78, -10]);
    const many = take([typed()], got('a', 5 * M, 85 * M), got('b', 5 * M, 80 * M), got('c', 2 * M, 78 * M), got('d', 3 * M, 75 * M));
    expect([now(many), rest(many)]).toEqual([75, -10]);
    const late = take([typed({ time: '23:59' })], got('a', 5 * M, 85 * M), got('b', 5 * M, 80 * M));
    expect([now(late), rest(late)]).toEqual([80, -10]);
  });
  test('something written down by hand on that day tells when its message came, and so the bank and the app still agree', () => {
    const txns = take([txn({ day: DAY, time: '12:00', amount: 5 * M, categoryId: 'cat-food' })], got('a', 3 * M, 97 * M), got('b', 5 * M, 92 * M));
    expect(now(txns)).toBe(92);
    expect(toldOf(one, txns)).toMatchObject({ bank: 92 * M, book: 92 * M });
  });
});

describe('the hour of something whose hour nobody said', () => {
  const clock = { day: '1405-10-06', time: '09:15' };
  const spent = (amount: number, extra: Partial<Txn> = {}) => ({ kind: 'out' as const, accountId: 'one', amount, ...extra });
  const hour = (t: ReturnType<typeof spent>, day: string, txns: Txn[] = [], accounts: Account[] = [one, two]): string => hourFor(t, day, clock, accounts, txns);
  test('is the hour of now today, and the end of a day that is over', () => {
    expect(hour(spent(M), '1405-10-06')).toBe('09:15');
    expect(hour(spent(M), DAY)).toBe('23:59');
  });
  test('on the day a balance was typed in, it is not before that', () => {
    const [evening, night] = [{ ...one, openedAt: '1405-10-06 21:00' }, { ...two, openedAt: '1405-10-06 22:30' }];
    expect(hour(spent(M), '1405-10-06', [], [evening])).toBe('21:00');
    expect(hour(spent(M, { kind: 'move' as never, toId: 'two' }), '1405-10-06', [], [evening, night])).toBe('22:30');
    expect(hour(spent(M), '1405-10-06', [], [night])).toBe('09:15');
    expect(hour(spent(M), '1405-10-06', [], [{ ...one, openedAt: '1405-10-06 08:00' }])).toBe('09:15');
  });
  test('what can be a part of a difference without a name was before it', () => {
    const today = typed({ day: '1405-10-06', time: '08:00' });
    expect(hour(spent(20 * M), DAY, [typed()])).toBe('18:59');
    expect(hour(spent(3 * M), DAY, [typed()])).toBe('18:59');
    // Just now somebody may as well have bought something else.
    expect(hour(spent(3 * M), '1405-10-06', [today])).toBe('09:15');
    expect(hour(spent(20 * M), '1405-10-06', [today])).toBe('07:59');
    for (const c of [typed({ categoryId: 'cat-gym' }), typed({ deleted: true }), typed({ kind: 'in' }), typed({ accountId: 'two' }), typed({ day: '1405-10-04' }), typed({ time: '00:00' })]) {
      expect(hour(spent(3 * M), DAY, [c])).toBe('23:59');
    }
    expect(hour(spent(21 * M), DAY, [typed()])).toBe('23:59');
  });
});

describe('whether a number that was typed in later already has it in it', () => {
  test('tells which one', () => {
    const c = typed();
    expect(typedLater(txn(), 'one', [c])).toBe(c);
    expect(typedLater(txn({ day: '1405-10-06' }), 'one', [c])).toBeNull();
    expect(typedLater(txn(), 'two', [c])).toBeNull();
    expect(typedLater(txn(), 'one', [])).toBeNull();
  });
});

describe('weeks in which somebody types in what is there now and then', () => {
  /** Some purchases are told by messages, which are read late and in no order, and some are written by hand on their day. */
  test('after each time the app has what the bank had, and in the end what the bank has', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let s = seed * 7_919;
      const any = (max: number): number => (s = (s * 48_271) % 2_147_483_647) % max;
      let bank = 100 * M;
      let txns: Txn[] = [];
      const waiting: Txn[] = [];
      for (let step = 0; step < 40; step++) {
        const [day, time] = [addDays('1405-10-02', step >> 1), `${10 + (step % 2) * 6}:${10 + any(50)}`];
        const by = (any(5) ? -1 : 1) * (1 + any(400)) * 10_000;
        bank += by;
        const item = { kind: by < 0 ? 'out' as const : 'in' as const, amount: Math.abs(by), day, time, createdAt: step * 10 };
        const way = any(4);
        if (way === 0) txns = save(txns, txn(item));
        else waiting.push(way === 1 ? txn(item) : told(`${seed}-${step}`, { ...item, ...(way === 2 ? { left: bank } : {}) }));
        if (any(6) === 0) {
          const c = txn({ day, time: `${time.slice(0, 2)}:59`, createdAt: step * 10 + 5, note: NOTE });
          const gap = bank - balances([one], live(txns)).get('one')!;
          if (gap) txns = save(txns, { ...c, kind: gap < 0 ? 'out' : 'in', amount: Math.abs(gap), left: bank });
          expect([seed, step, now(txns)]).toEqual([seed, step, bank / M]);
        }
        while (waiting.length && any(3) === 0) txns = save(txns, ...waiting.splice(any(waiting.length), 1 + any(4)));
      }
      txns = save(txns, ...waiting.splice(0));
      expect([seed, now(txns)]).toEqual([seed, bank / M]);
      // Everything is known now, so there is nothing left to explain.
      expect([seed, live(txns).filter((t) => t.note === NOTE)]).toEqual([seed, []]);
      const last = toldOf(one, txns);
      if (last) expect([seed, last.book]).toEqual([seed, last.bank]);
    }
  });
});
