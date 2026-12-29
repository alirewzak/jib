import { describe, expect, test } from 'vitest';
import { balances, isUnnamed, monthSum } from '../src/core/ledger.ts';
import { touch } from '../src/core/merge.ts';
import { type Account, type Past, type Txn } from '../src/core/model.ts';
import { entriesOf, type Found, otherSide, read, retold, toldOf } from '../src/core/sms.ts';
import { explained, GAP_NOTE, gapFor, isTyped, remembered, settled } from '../src/core/typed.ts';

// What the user says about something that was already written down. Every number here is made up.
const M = 1_000_000;
const DAY = '1405-10-08';
let n = 0;
const one: Account = { id: 'one', updatedAt: 1, by: 'a', type: 'account', name: 'بانک', opening: 100 * M, openedAt: '1405-10-01 08:00', active: true, order: 0 };
const two: Account = { ...one, id: 'two', order: 1 };
const cash: Account = { ...one, id: 'cash', order: 2 };
const ALL = [one, two, cash];
const txn = (extra: Partial<Txn> = {}): Txn => ({
  id: `t${++n}`, updatedAt: n, by: 'a', type: 'txn', kind: 'out', accountId: 'one', amount: 5 * M, day: DAY, time: '12:00', createdAt: n, ...extra,
});
const live = (txns: readonly Txn[]): Txn[] => txns.filter((t) => !t.deleted);
/** Every account in millions, once whatever follows from it is written, too. */
function now(...list: Txn[]): number[] {
  const all = new Map(list.map((t) => [t.id, t]));
  for (const t of settled(ALL, list)) all.set(t.id, t);
  const left = balances(ALL, live([...all.values()]));
  return ALL.map((a) => left.get(a.id)! / M);
}
const say = (t: Txn, patch: Partial<Txn>): Txn => touch(t, patch, 'a');
const made = (t: Partial<Txn>): Txn => txn(t);

/** Two messages of two banks that the app took for one transfer. */
const joined = (extra: Partial<Txn> = {}): Txn =>
  txn({ id: 'sms-k1', kind: 'move', toId: 'two', amount: 5 * M, time: '12:00', toAt: `${DAY} 12:10`, sms: ['k1', 'k2'], left: 95 * M, toLeft: 105 * M, ...extra });

describe('what the messages of an item told, when the user says that it was something else', () => {
  const change = (was: Txn, now: Partial<Txn>) => {
    const { patch, add } = retold(was, { ...was, toId: undefined, ...now });
    return [say(was, { toId: undefined, ...now, ...patch }), ...add.map(made)] as [Txn, ...Txn[]];
  };
  test('a purchase, so the money that came into the other account is something by itself', () => {
    const [mine, other, ...more] = change(joined(), { kind: 'out', categoryId: 'cat-clothes' });
    expect(more).toEqual([]);
    expect(mine).toMatchObject({ kind: 'out', accountId: 'one', time: '12:00', sms: ['k1'], left: 95 * M });
    for (const key of ['toLeft', 'toAt', 'toId']) expect(mine).not.toHaveProperty(key);
    expect(other).toMatchObject({ id: 'sms-k2', kind: 'in', accountId: 'two', amount: 5 * M, time: '12:10', sms: ['k2'], left: 105 * M });
    expect(isUnnamed(other!)).toBe(true);
    expect(now(mine, other!)).toEqual([95, 105, 100]);
  });
  test('money that came in, so the purchase from the other account is', () => {
    const [mine, other] = change(joined(), { kind: 'in', accountId: 'two', source: 'gift' });
    expect(mine).toMatchObject({ kind: 'in', accountId: 'two', time: '12:10', sms: ['k2'], left: 105 * M });
    expect(other).toMatchObject({ kind: 'out', accountId: 'one', time: '12:00', sms: ['k1'], left: 95 * M });
    // The first message has given the item its name already.
    expect(other!.id).not.toBe(mine.id);
    expect(other!.id.startsWith('sms-')).toBe(true);
    expect(now(mine, other!)).toEqual([95, 105, 100]);
  });
  test('money that went somewhere else, or came from somewhere else', () => {
    const [out, into] = change(joined(), { toId: 'cash' });
    expect(out).toMatchObject({ kind: 'move', toId: 'cash', sms: ['k1'], left: 95 * M });
    expect(into).toMatchObject({ kind: 'in', accountId: 'two', sms: ['k2'] });
    expect(now(out, into!)).toEqual([95, 105, 105]);
    const [from, spent] = change(joined(), { accountId: 'cash', toId: 'two' });
    expect(from).toMatchObject({ kind: 'move', accountId: 'cash', toId: 'two', sms: ['k2'], toLeft: 105 * M, time: '12:10' });
    expect(spent).toMatchObject({ kind: 'out', accountId: 'one', sms: ['k1'] });
    expect(now(from, spent!)).toEqual([95, 105, 95]);
  });
  test('the fee of a transfer that was none belongs to the purchase', () => {
    const was = joined({ amount: 4.95 * M, fee: 0.05 * M, categoryId: 'cat-misc' });
    const [mine, other] = change(was, { kind: 'out', fee: undefined });
    expect([mine.amount, other!.amount]).toEqual([5 * M, 4.95 * M]);
    // Unless the user has typed in another amount.
    expect(change(was, { kind: 'out', fee: undefined, amount: 3 * M })[0].amount).toBe(3 * M);
  });
  test('one message stays with its item, and what the bank said was left as long as it still fits', () => {
    const got = txn({ kind: 'in', sms: ['k'], left: 105 * M });
    const [move, ...more] = change(got, { kind: 'move', accountId: 'cash', toId: 'one' });
    expect(more).toEqual([]);
    expect(move).toMatchObject({ sms: ['k'], toLeft: 105 * M, toAt: `${DAY} 12:00` });
    expect(move).not.toHaveProperty('left');
    expect(change(got, { source: 'gift' })[0]).toMatchObject({ sms: ['k'], left: 105 * M });
    expect(change(got, { accountId: 'two' })[0]).toEqual(expect.not.objectContaining({ left: expect.anything() }));
    const later = change(got, { time: '15:00' })[0];
    expect(later).toMatchObject({ sms: ['k'], time: '15:00' });
    expect(later).not.toHaveProperty('left');
  });
  test('the same move with another note stays as it is', () => {
    const was = joined();
    const [mine, ...more] = change(was, { toId: 'two', note: 'سفر' });
    expect(more).toEqual([]);
    expect(mine).toMatchObject({ sms: ['k1', 'k2'], left: 95 * M, toLeft: 105 * M, toAt: `${DAY} 12:10`, note: 'سفر' });
  });
  test('something without a message keeps nothing that a bank could have said', () => {
    expect(change(txn(), { kind: 'move', toId: 'two' })).toHaveLength(1);
  });
  test('the bank and the app agree afterwards, and the next message does, too', () => {
    const [mine, other] = change(joined(), { kind: 'out' });
    const next = txn({ kind: 'out', accountId: 'two', amount: M, time: '18:00', sms: ['k3'], left: 104 * M });
    expect(toldOf(two, [mine, other!, next])).toMatchObject({ bank: 104 * M, book: 104 * M });
    expect(toldOf(one, [mine, other!, next])).toMatchObject({ bank: 95 * M, book: 95 * M });
  });
});

describe('a move whose messages were already written down as things by themselves', () => {
  const out = txn({ id: 'sms-a', amount: 7 * M, time: '10:30', sms: ['a'], left: 93 * M });
  const into = txn({ id: 'sms-b', kind: 'in', accountId: 'two', amount: 7 * M, time: '12:10', sms: ['b'], left: 107 * M });
  const take = (move: Txn, txns: Txn[]): Txn[] => {
    const { patch, go } = otherSide(move, txns);
    return [say(move, patch), ...txns.filter((t) => t.id !== move.id && !go.includes(t)), ...go.map((t) => say(t, { deleted: true, sms: undefined }))];
  };
  test('one half was made the move: it takes the other half', () => {
    for (const [mine, other] of [[out, into], [into, out]] as const) {
      const said = { ...mine, kind: 'move' as const, accountId: 'one', toId: 'two' };
      const move = say(mine, { ...said, ...retold(mine, said).patch });
      const all = take(move, [out, into]);
      expect(now(...all)).toEqual([93, 107, 100]);
      expect(live(all)).toHaveLength(1);
      expect(live(all)[0]).toMatchObject({ sms: ['a', 'b'], left: 93 * M, toLeft: 107 * M, time: '10:30', toAt: `${DAY} 12:10` });
      expect(other.sms).toHaveLength(1);
    }
  });
  test('it was written down by hand after both had been read', () => {
    const all = take(txn({ kind: 'move', toId: 'two', amount: 7 * M, time: '20:00' }), [out, into]);
    expect(now(...all)).toEqual([93, 107, 100]);
    expect(monthSum(live(all), '1405-10')).toEqual({ in: 0, out: 0 });
  });
  test('a fee that the bank kept is found with it', () => {
    const [move] = take(txn({ kind: 'move', toId: 'two', amount: 7 * M, time: '20:00' }), [{ ...out, amount: 7.009 * M }]);
    expect(move).toMatchObject({ amount: 7 * M, fee: 0.009 * M, sms: ['a'] });
  });
  test('what has a name, another amount or another account is something else', () => {
    const others = [say(out, { categoryId: 'cat-food' }), say(into, { source: 'gift' }), { ...out, id: 'x', amount: 6 * M }, { ...into, id: 'y', accountId: 'cash' }, { ...out, id: 'z', day: '1405-10-05' }];
    expect(otherSide(txn({ kind: 'move', toId: 'two', amount: 7 * M, time: '20:00' }), others)).toEqual({ patch: {}, go: [] });
  });
  test('the message of the side that comes later is taken too, also when that bank does not say what is left', () => {
    const feed = { id: 'f', updatedAt: 1, by: 'a', type: 'feed' as const, accountId: 'one', frame: '' };
    const late: Found = { key: 'a', text: 'a', feed, reading: { ...read('', DAY), way: 'out', amount: 7 * M, day: DAY, time: '10:30' } };
    const { left: _, ...quiet } = into;
    const said = { ...quiet, kind: 'move' as const, accountId: 'one', toId: 'two' };
    const { add, change } = entriesOf([late], [say(quiet, { ...said, ...retold(quiet, said).patch })], { day: DAY, time: '21:00' });
    expect(add).toEqual([]);
    expect(change[0]![1]).toMatchObject({ sms: ['a', 'b'], time: '10:30' });
  });
});

describe('what a difference was that nobody could explain', () => {
  /** Somebody typed in that there were 94 millions, when 100 were written down. */
  const gap = txn({ id: 'gap', amount: 6 * M, left: 94 * M, time: '19:00', note: GAP_NOTE });
  const told = (said: Partial<Txn>): Txn[] => {
    const all = { ...gap, note: undefined, left: undefined, ...said } as Txn;
    const at = explained(gap, all, one.openedAt);
    expect(at).not.toBeNull();
    return [gap, txn({ ...all, ...at, id: 'said', createdAt: gap.createdAt + 1 })];
  };
  test.each([
    ['cash that was taken out', { kind: 'move', toId: 'cash' }, 0], ['a smaller purchase', { amount: 4 * M }, 2], ['a larger one', { amount: 7 * M }, -1],
    ['something of the day before', { day: '1405-10-07', time: '13:00' }, 0], ['something shared', { shared: { group: 'g', paid: { me: 6 * M }, parts: { me: 3 * M, s: 3 * M } } }, 0],
  ] as [string, Partial<Txn>, number][])('%s stands beside it, and the number stays true', (_, said, rest) => {
    const all = told(said);
    expect(now(...all)[0]).toBe(94);
    const [left] = settled(ALL, all);
    expect(rest ? { ...left, by: left!.kind === 'out' ? left!.amount / M : -left!.amount / M } : left).toMatchObject(rest ? { by: rest } : { deleted: true });
    // Something else comes to light later.
    expect(now(...all, txn({ day: '1405-10-07', amount: M }))[0]).toBe(94);
  });
  test('money that nobody could explain came from somewhere else', () => {
    const more = txn({ id: 'gap', kind: 'in', amount: 6 * M, left: 106 * M, time: '19:00', note: GAP_NOTE });
    const said = { ...more, kind: 'move' as const, accountId: 'cash', toId: 'one' };
    expect(explained(more, said, one.openedAt)).toEqual({ day: DAY, time: '18:59' });
    expect(now(more, txn({ ...said, id: 'said', left: undefined as never, time: '18:59' }))).toEqual([106, 100, 94]);
  });
  test('it cannot be something of another account, or something later', () => {
    expect(explained(gap, { ...gap, accountId: 'two' }, one.openedAt)).toBeNull();
    expect(explained(gap, { ...gap, time: '20:00' }, one.openedAt)).toBeNull();
    expect(explained(gap, gap, `${DAY} 19:00`)).toBeNull();
  });
  test('something that is remembered on the same day may be a part of it, and only the user knows', () => {
    const spent = (amount: number, extra: Partial<Txn> = {}) => ({ kind: 'out' as const, accountId: 'one', amount, ...extra });
    expect(gapFor(spent(2 * M), DAY, ALL, [gap])).toMatchObject({ gap, at: { day: DAY, time: '18:59' } });
    expect(gapFor(spent(6 * M), DAY, ALL, [gap])).toMatchObject({ gap });
    for (const [t, list] of [[spent(7 * M), [gap]], [spent(2 * M, { accountId: 'two' }), [gap]], [spent(2 * M), [say(gap, { categoryId: 'cat-gym' })]], [spent(2 * M), []]] as const) {
      expect(gapFor(t, DAY, ALL, list)).toBeNull();
    }
    expect(gapFor({ ...spent(2 * M), kind: 'in' }, DAY, ALL, [gap])).toBeNull();
    // One that is just as large goes first.
    const small = txn({ id: 'small', amount: 2 * M, left: 98 * M, time: '09:00', note: GAP_NOTE });
    expect(gapFor(spent(2 * M), DAY, ALL, [small, gap])).toMatchObject({ gap: small });
  });
});

describe('a correction that the first version of the app wrote down', () => {
  /** That one did not keep the number, only the difference to what was written down at that moment. */
  const buy = txn({ amount: 3 * M, time: '09:00', updatedAt: 10, createdAt: 10 });
  const old = txn({ id: 'old', amount: 7 * M, time: '12:00', note: GAP_NOTE, updatedAt: 20, createdAt: 20 });
  const past = (t: Txn): Past => { const { id: _id, type: _type, past: _past, ...rest } = t; return rest as unknown as Past; };
  test('gets its number back from what was known then', () => {
    expect(remembered(ALL, [buy, old])).toEqual([{ ...old, left: 90 * M }]);
    // Messages from before it that are read now take their part of the difference.
    const [mine] = remembered(ALL, [buy, old]) as [Txn];
    expect(isTyped(mine)).toBe(true);
    expect(now(buy, mine, txn({ amount: 4 * M, time: '10:00', sms: ['x'], createdAt: 30 }))[0]).toBe(90);
  });
  test('also when it was given a name, or something was written down or changed after it', () => {
    const named = { ...old, categoryId: 'cat-food', updatedAt: 25, past: [past(old)] };
    const changed = { ...buy, amount: 4 * M, updatedAt: 30, past: [past(buy)] };
    const added = txn({ amount: M, time: '11:00', updatedAt: 40, createdAt: 40 });
    expect(remembered(ALL, [changed, named, added])).toEqual([{ ...named, left: 90 * M }]);
  });
  test('when the user has made it smaller since, the number of that day still holds', () => {
    // Half of it was remembered, written down by itself, and taken from the difference by hand.
    const smaller = { ...old, amount: 5 * M, updatedAt: 30, past: [past(old)] };
    const part = txn({ amount: 2 * M, time: '11:00', updatedAt: 29, createdAt: 29 });
    expect(now(buy, part, ...remembered(ALL, [buy, part, smaller]))[0]).toBe(90);
  });
  test('nothing else is taken for one', () => {
    const others = [
      { ...old, left: 1 }, { ...old, deleted: true as const }, { ...old, sms: ['k'] }, { ...old, note: 'ناهار' }, { ...old, accountId: 'gone' },
      { ...old, time: '15:00', updatedAt: 30, past: [past(old)] }, { ...old, updatedAt: 30, past: [past({ ...old, left: 5 })] }, { ...old, updatedAt: 9_000 },
    ];
    for (const t of others) expect(remembered(ALL, [buy, t])).toEqual([]);
  });
});
