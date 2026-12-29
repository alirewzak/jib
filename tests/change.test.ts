import { describe, expect, test } from 'vitest';
import { corrected, noted, toldAlready } from '../src/core/change.ts';
import { balances, isUnnamed } from '../src/core/ledger.ts';
import { touch } from '../src/core/merge.ts';
import { type Account, MISC_ID, type Txn } from '../src/core/model.ts';
import { GAP_NOTE, isTyped, placed, settled } from '../src/core/typed.ts';

// What is written when the user writes something down by hand, or says that it was something else. Every number here is made up.
const M = 1_000_000;
const DAY = '1405-10-08';
let n = 0;
const one: Account = { id: 'one', updatedAt: 1, by: 'a', type: 'account', name: 'بانک', opening: 100 * M, openedAt: '1405-10-01 08:00', active: true, order: 0 };
const two: Account = { ...one, id: 'two', order: 1 };
const ALL = [one, two];
const txn = (extra: Partial<Txn> = {}): Txn => ({
  id: `t${++n}`, updatedAt: n, by: 'a', type: 'txn', kind: 'out', accountId: 'one', amount: 5 * M, day: DAY, time: '12:00', createdAt: n, ...extra,
});

/** Everything as it is after something was written down. */
class Book {
  all = new Map<string, Txn>();
  constructor(...list: Txn[]) { this.put(list); }
  put(list: readonly Txn[]): void {
    for (const t of list) this.all.set(t.id, t);
    for (const t of settled(ALL, [...this.all.values()])) this.all.set(t.id, t);
  }
  get live(): Txn[] { return [...this.all.values()].filter((t) => !t.deleted); }
  get(id: string): Txn { return this.all.get(id)!; }
  get left(): number[] { const left = balances(ALL, this.live); return ALL.map((a) => left.get(a.id)! / M); }
  change(id: string, said: Partial<Txn>): Txn {
    const old = this.get(id);
    const { add, along } = corrected(old, { ...old, ...said }, `new${++n}`, ALL, this.live);
    const made = add.map((t) => txn(t));
    this.put([...made, ...along.map(([t, patch]) => touch(t, patch, 'a'))]);
    return made[0] ?? this.get(id);
  }
  write(input: Partial<Txn>): Txn {
    const t = txn(input);
    const { fields, along } = noted(t, this.live);
    this.put([{ ...t, ...fields }, ...along.map(([x, patch]) => touch(x, patch, 'a'))]);
    return this.get(t.id);
  }
}
/** 250 less than written was really there. */
const gap = (extra: Partial<Txn> = {}): Txn => txn({ id: 'gap', amount: 25 * M, time: '20:00', note: GAP_NOTE, left: 75 * M, ...extra });

describe('a difference that the user explains', () => {
  test('a name for all of it stays on it', () => {
    const book = new Book(gap());
    const { add, along } = corrected(book.get('gap'), { ...book.get('gap'), categoryId: 'cat-cafe', note: undefined }, 'x', ALL, book.live);
    expect(add).toEqual([]);
    expect(along[0]![1]).toMatchObject({ categoryId: 'cat-cafe' });
    book.change('gap', { categoryId: 'cat-cafe', note: 'شام' });
    expect(book.live).toHaveLength(1);
    expect(isTyped(book.get('gap'))).toBe(true);
    expect(book.left).toEqual([75, 100]);
  });
  test('only a part of it: the number that was typed in stays true, and the rest is still asked about', () => {
    const book = new Book(gap());
    const dinner = book.change('gap', { amount: 16 * M, categoryId: 'cat-cafe' });
    expect(dinner).toMatchObject({ amount: 16 * M, categoryId: 'cat-cafe', day: DAY, time: '19:59' });
    expect(dinner.note).toBeUndefined();
    expect(dinner.left).toBeUndefined();
    expect(book.get('gap')).toMatchObject({ amount: 9 * M, left: 75 * M });
    expect(isUnnamed(book.get('gap'))).toBe(true);
    expect(book.left).toEqual([75, 100]);
  });
  test('a part of one that had a name already', () => {
    const book = new Book(gap({ categoryId: 'cat-gift', note: 'کادو' }));
    const present = book.change('gap', { amount: 10 * M });
    expect(present).toMatchObject({ categoryId: 'cat-gift', note: 'کادو', amount: 10 * M });
    expect(book.get('gap')).toMatchObject({ amount: 15 * M, note: GAP_NOTE });
    expect(isUnnamed(book.get('gap'))).toBe(true);
  });
  test('it went to another own account, and the message of that one belongs to it', () => {
    const got = txn({ id: 'sms-k', kind: 'in', accountId: 'two', amount: 25 * M, time: '18:30', sms: ['k'], left: 125 * M });
    const book = new Book(gap(), got);
    book.change('gap', { kind: 'move', toId: 'two' });
    expect(book.left).toEqual([75, 125]);
    expect(book.live).toHaveLength(1);
    expect(book.live[0]).toMatchObject({ kind: 'move', toId: 'two', sms: ['k'], toLeft: 125 * M });
    // Nothing is missing any more.
    expect(book.get('gap')).toMatchObject({ deleted: true, amount: 0 });
  });
  test('it was earlier that day, or in another account', () => {
    const book = new Book(gap());
    expect(book.change('gap', { time: '09:00', categoryId: 'cat-ride' })).toMatchObject({ time: '09:00', amount: 25 * M });
    expect(book.get('gap').deleted).toBe(true);
    const other = new Book(gap());
    other.change('gap', { accountId: 'two', categoryId: 'cat-ride' });
    // The number that was typed in for the first one is still true, so that is asked about as before.
    expect(other.left).toEqual([75, 75]);
    expect(isUnnamed(other.get('gap'))).toBe(true);
  });
  test('several people shared it', () => {
    const shared = { group: 'g', paid: { me: 25 * M }, parts: { me: 5 * M, sara: 20 * M } };
    const book = new Book(gap());
    expect(book.change('gap', { shared, categoryId: 'cat-friends', note: undefined })).toMatchObject({ shared, amount: 25 * M, time: '19:59' });
    expect(book.left).toEqual([75, 100]);
    // Somebody else paid, so it explains nothing.
    const others = new Book(gap());
    others.change('gap', { shared: { ...shared, paid: { sara: 25 * M } }, amount: 0, accountId: '', categoryId: 'cat-friends' });
    expect(others.left).toEqual([75, 100]);
    expect(others.get('gap')).toMatchObject({ amount: 25 * M });
  });
});

describe('an item of messages that the user corrects', () => {
  const pair = (): Txn => txn({ id: 'sms-k1', kind: 'move', toId: 'two', time: '12:00', toAt: `${DAY} 12:10`, sms: ['k1', 'k2'], left: 95 * M, toLeft: 105 * M });
  test('a move that was none is two things', () => {
    const book = new Book(pair());
    book.change('sms-k1', { kind: 'out', toId: undefined, categoryId: 'cat-clothes' });
    expect(book.left).toEqual([95, 105]);
    expect(book.live.map((t) => t.sms)).toEqual([['k1'], ['k2']]);
  });
  test('one half that is called a move takes the other one along', () => {
    const book = new Book(txn({ id: 'sms-k1', sms: ['k1'], left: 95 * M }), txn({ id: 'sms-k2', kind: 'in', accountId: 'two', time: '14:00', sms: ['k2'], left: 105 * M }));
    book.change('sms-k1', { kind: 'move', toId: 'two' });
    expect(book.live).toHaveLength(1);
    expect(book.left).toEqual([95, 105]);
    expect(book.get('sms-k2')).toMatchObject({ deleted: true });
    expect(book.get('sms-k2').sms).toBeUndefined();
  });
  test('something that was taken back meanwhile is there again', () => {
    const book = new Book(txn({ id: 'x', deleted: true }));
    book.change('x', { amount: 7 * M });
    expect(book.get('x').deleted).toBeUndefined();
    expect(book.left).toEqual([93, 100]);
  });
});

describe('something new by hand', () => {
  test('a move takes both messages that were read as things by themselves', () => {
    const book = new Book(txn({ id: 'sms-k1', sms: ['k1'], left: 95 * M }), txn({ id: 'sms-k2', kind: 'in', accountId: 'two', time: '14:00', sms: ['k2'], left: 105 * M }));
    const move = book.write({ kind: 'move', toId: 'two', time: '15:00' });
    expect(move.sms).toEqual(['k1', 'k2']);
    expect(book.live).toHaveLength(1);
    expect(book.left).toEqual([95, 105]);
  });
  test('a small purchase takes the place of a fee that was only a guess', () => {
    const fee = txn({ id: 'sms-k-fee', amount: 0.06 * M, categoryId: MISC_ID, note: 'کارمزدِ بانک' });
    const book = new Book(fee);
    book.write({ amount: 0.06 * M, categoryId: 'cat-food', time: '16:00' });
    expect(book.live.map((t) => t.categoryId)).toEqual(['cat-food']);
    // Another amount, another day, another account: that is something else.
    for (const other of [{ amount: 0.07 * M }, { day: '1405-10-07' }, { accountId: 'two' }]) {
      const now = new Book(fee);
      now.write({ amount: 0.06 * M, categoryId: 'cat-food', ...other });
      expect(now.live).toHaveLength(2);
    }
  });
  test('nothing else changes anything', () => {
    const input = txn({ categoryId: 'cat-food' });
    expect(noted(input, [txn({ sms: ['k'] })])).toEqual({ fields: input, along: [] });
  });
});

describe('what a message has told already', () => {
  const taxi = txn({ id: 'sms-k', sms: ['k'], time: '14:10' });
  const by = (extra: Partial<Txn> = {}) => ({ kind: 'out' as const, accountId: 'one', amount: 5 * M, day: DAY, ...extra });
  test('the same amount from the same account on the same day', () => {
    expect(toldAlready(by(), [taxi])).toEqual({ told: taxi, isSame: true });
    for (const other of [{ amount: 6 * M }, { accountId: 'two' }, { day: '1405-10-07' }, { kind: 'in' as const }]) expect(toldAlready(by(other), [taxi])).toBeNull();
    expect(toldAlready(by(), [txn()])).toBeNull();
    expect(toldAlready(by({ amount: 0 }), [txn({ amount: 0, sms: ['k'] })])).toBeNull();
  });
  test('one that has a name already may as well be another one', () => {
    const named = { ...taxi, categoryId: 'cat-ride' };
    expect(toldAlready(by(), [named])).toEqual({ told: named, isSame: false });
    expect(toldAlready(by(), [taxi, { ...named, id: 'later', time: '16:00' }])?.told).toBe(taxi);
  });
  test('an hour that the user has said has to be about the same', () => {
    expect(toldAlready(by({ time: '14:30' }), [taxi])?.isSame).toBe(true);
    expect(toldAlready(by({ time: '19:30' }), [taxi])?.isSame).toBe(false);
  });
  test('a move between the same two accounts, and nothing that is shared', () => {
    const move = txn({ kind: 'move', toId: 'two', sms: ['a', 'b'] });
    expect(toldAlready(by({ kind: 'move', toId: 'two' }), [move])).toEqual({ told: move, isSame: true });
    expect(toldAlready(by({ kind: 'move', toId: 'cash' }), [move])).toBeNull();
    expect(toldAlready(by(), [{ ...taxi, shared: { group: 'g', paid: {}, parts: {} } }])).toBeNull();
  });
});

describe('the hour of something that may be a part of a difference', () => {
  const at = { day: DAY, time: '20:30' };
  const by = (amount: number, extra: Partial<Txn> = {}) => ({ kind: 'out' as const, accountId: 'one', amount, ...extra });
  test('all of it is taken for it, less of it only when the user says so', () => {
    const missing = gap();
    expect(placed(by(25 * M), DAY, at, ALL, [missing], null)).toEqual({ time: '19:59', gap: missing, isPart: true });
    expect(placed(by(25 * M), DAY, at, ALL, [missing], false)).toEqual({ time: '20:30', gap: missing, isPart: false });
    expect(placed(by(10 * M), DAY, at, ALL, [missing], null)).toEqual({ time: '20:30', gap: missing, isPart: false });
    expect(placed(by(10 * M), DAY, at, ALL, [missing], true)).toEqual({ time: '19:59', gap: missing, isPart: true });
  });
  test('nobody is asked when there is none, or when that day is over', () => {
    expect(placed(by(30 * M), DAY, at, ALL, [gap()], true)).toEqual({ time: '20:30', gap: null, isPart: false });
    expect(placed(by(10 * M), DAY, at, ALL, [], true)).toEqual({ time: '20:30', gap: null, isPart: false });
    expect(placed(by(10 * M), DAY, { day: '1405-10-09', time: '08:00' }, ALL, [gap()], null)).toEqual({ time: '19:59', gap: null, isPart: false });
  });
});
