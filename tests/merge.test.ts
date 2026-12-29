import { describe, expect, test } from 'vitest';
import { limitAt } from '../src/core/ledger.ts';
import { type Account, CASH_ID, type Category, DEFAULT_CATEGORIES, type Rec, type Txn } from '../src/core/model.ts';
import { checkCode, merge, touch } from '../src/core/merge.ts';

const txn = (id: string, updatedAt: number, by: string, extra: Partial<Txn> = {}): Txn => ({
  type: 'txn', id, updatedAt, by, kind: 'out', accountId: 'bank', amount: 100, day: '1405-10-07', time: '10:00', createdAt: 1, ...extra,
});
const ids = (list: Rec[]) => list.map((r) => r.id).sort();
const get = (list: Rec[], id: string) => list.find((r) => r.id === id) as Txn;

describe('touch', () => {
  test('stamps the change and keeps the version before it', () => {
    const a = txn('x', 10, 'phone');
    const b = touch(a, { amount: 200 }, 'laptop', 50);
    expect(b).toMatchObject({ id: 'x', amount: 200, updatedAt: 50, by: 'laptop' });
    expect(b.past).toHaveLength(1);
    expect(b.past![0]).toMatchObject({ amount: 100, updatedAt: 10, by: 'phone' });
    expect(b.past![0]).not.toHaveProperty('past');
    expect(a.amount).toBe(100);
  });
  test('a change always wins over what it was made from, even if the clock went back', () => {
    expect(touch(txn('x', 1_000, 'phone'), { amount: 1 }, 'phone', 500).updatedAt).toBe(1_001);
  });
  test('keeps only the last five versions', () => {
    let r = txn('x', 1, 'a');
    for (let i = 2; i < 12; i++) r = touch(r, { amount: i }, 'a', i);
    expect(r.past!.map((p) => p.updatedAt)).toEqual([10, 9, 8, 7, 6]);
  });
  test('a field set to undefined is removed', () => {
    expect(touch(txn('x', 1, 'a', { note: 'n' }), { note: undefined }, 'a', 2)).not.toHaveProperty('note');
  });
});

describe('merge', () => {
  test('brings together what is only on one side', () => {
    const m = merge([txn('a', 1, 'phone')], [txn('b', 1, 'laptop')]);
    expect(ids(m.records)).toEqual(['a', 'b']);
    expect(m.added).toBe(1);
    expect(m.changed).toBe(0);
  });
  test('the newer version wins, whichever side it is on', () => {
    const old = txn('a', 1, 'phone', { amount: 5 });
    const fresh = txn('a', 9, 'laptop', { amount: 7 });
    expect(get(merge([old], [fresh]).records, 'a').amount).toBe(7);
    expect(get(merge([fresh], [old]).records, 'a').amount).toBe(7);
    expect(merge([old], [fresh]).changed).toBe(1);
    expect(merge([fresh], [old]).changed).toBe(0);
  });
  test('two different changes of one item: the later one stays, the other is kept in its past', () => {
    const start = txn('a', 1, 'phone', { amount: 5 });
    const phone = touch(start, { amount: 6 }, 'phone', 10);
    const laptop = touch(start, { amount: 7 }, 'laptop', 20);
    const r = get(merge([phone], [laptop]).records, 'a');
    expect(r.amount).toBe(7);
    expect(r.past!.map((p) => [p.updatedAt, p.amount])).toEqual([[10, 6], [1, 5]]);
  });
  test('gives the same result in both directions, also when the times are equal', () => {
    const start = txn('a', 1, 'phone', { amount: 5 });
    const x = [touch(start, { amount: 6 }, 'phone', 10), txn('b', 3, 'phone')];
    const y = [touch(start, { amount: 7 }, 'laptop', 10), txn('c', 3, 'laptop')];
    const sorted = (l: Rec[]) => [...l].sort((p, q) => (p.id < q.id ? -1 : 1));
    expect(sorted(merge(x, y).records)).toEqual(sorted(merge(y, x).records));
  });
  test('doing it again changes nothing', () => {
    const x = [txn('a', 1, 'phone')];
    const y = [touch(txn('a', 1, 'phone'), { amount: 9 }, 'laptop', 5), txn('b', 2, 'laptop')];
    const once = merge(x, y).records;
    const again = merge(once, y);
    expect(again.records).toEqual(once);
    expect([again.added, again.changed]).toEqual([0, 0]);
  });
  test('a deleted item stays deleted when an old copy of it comes back', () => {
    const start = txn('a', 1, 'phone');
    const gone = touch(start, { deleted: true }, 'phone', 5);
    expect(get(merge([gone], [start]).records, 'a').deleted).toBe(true);
    expect(get(merge([start], [gone]).records, 'a').deleted).toBe(true);
  });
});

describe('what the app put there by itself on the first day', () => {
  const food = (updatedAt: number, by: string, extra: Partial<Category> = {}): Category => ({ ...DEFAULT_CATEGORIES[0]!, type: 'category', updatedAt, by, order: 0, limits: {}, ...extra });
  const cash = (updatedAt: number, by: string, openedAt: string, extra: Partial<Account> = {}): Account => ({ type: 'account', id: CASH_ID, updatedAt, by, name: 'پولِ نقد', opening: 0, openedAt, active: true, order: 0, ...extra });
  /** The same from both sides, and nothing more from doing it again. */
  const joined = <R extends Rec>(a: R, b: R): R => {
    const [one, two] = [merge([a], [b]), merge([b], [a])];
    expect(two.records).toEqual(one.records);
    expect(merge(one.records, [b]).records).toEqual(one.records);
    expect(merge(one.records, [a]).records).toEqual(one.records);
    return one.records[0] as R;
  };

  test('never wins over what somebody set, however much later the app was started again', () => {
    const set = touch(food(1_000, 'phone'), { limits: { '1405-09': 50_000_000 } }, 'phone', 2_000);
    expect(limitAt(joined(set, food(9_000, 'laptop')), '1405-09')).toBe(50_000_000);
    expect(joined(touch(food(1_000, 'phone'), { hidden: true }, 'phone', 2_000), food(9_000, 'laptop')).hidden).toBe(true);
    // Bringing the backup into the fresh start is a change, the other way round it is none.
    expect(merge([food(9_000, 'laptop')], [set]).changed).toBe(1);
    expect(merge([set], [food(9_000, 'laptop')]).changed).toBe(0);
  });
  test('the cash somebody counted stays, and so does what became of it since', () => {
    const counted = cash(1_000, 'phone', '1405-09-10 09:00', { opening: 20_000_000 });
    expect(joined(counted, cash(9_000, 'laptop', '1405-09-20 20:00'))).toMatchObject({ opening: 20_000_000, openedAt: '1405-09-10 09:00' });
    const corrected = touch(cash(1_000, 'phone', '1405-09-10 09:00'), { opening: 7_000_000 }, 'phone', 2_000);
    expect(joined(corrected, cash(9_000, 'laptop', '1405-09-20 20:00')).opening).toBe(7_000_000);
  });
  test('when nobody touched either of them, nothing is counted as changed and nobody seems to have touched it', () => {
    const one = joined(food(1_000, 'phone'), food(9_000, 'laptop'));
    expect(one).not.toHaveProperty('past');
    expect(merge([food(1_000, 'phone')], [food(9_000, 'laptop')])).toMatchObject({ added: 0, changed: 0 });
    // What was set on a third device before all of that still comes through.
    const set = touch(food(500, 'watch'), { limits: { '1405-09': 1 } }, 'watch', 600);
    expect(limitAt(joined(one, set), '1405-09')).toBe(1);
  });
  test('empty cash counts from the first of the two starts, so nothing paid from it is forgotten', () => {
    const early = cash(1_000, 'phone', '1405-09-10 09:00');
    const late = cash(9_000, 'laptop', '1405-09-20 20:00');
    expect(joined(early, late)).toEqual(early);
    expect(merge([late], [early]).changed).toBe(0);
  });
  test('what somebody set on both sides goes by the time, as everything else', () => {
    const phone = touch(food(1, 'phone'), { limits: { '1405-09': 5 } }, 'phone', 10);
    const laptop = touch(food(2, 'laptop'), { limits: { '1405-09': 7 } }, 'laptop', 20);
    expect(limitAt(joined(phone, laptop), '1405-09')).toBe(7);
  });
  test('a category of their own is nothing the app put there', () => {
    const own = (updatedAt: number, by: string, name: string): Category => food(updatedAt, by, { id: 'own', name });
    expect(joined(own(1, 'phone', 'قدیم'), own(5, 'laptop', 'تازه'))).toMatchObject({ name: 'تازه', past: [{ name: 'قدیم' }] });
  });
});

describe('check code', () => {
  test('six digits, equal for equal data in any order', async () => {
    const a = txn('a', 1, 'phone', { note: 'x' });
    const b = txn('b', 1, 'phone');
    const code = await checkCode([a, b]);
    expect(code).toMatch(/^\d{6}$/);
    expect(await checkCode([b, a])).toBe(code);
    const { note, ...rest } = a;
    expect(await checkCode([{ note, ...rest } as Txn, b])).toBe(code);
  });
  test('ignores deleted items and old versions', async () => {
    const a = txn('a', 1, 'phone');
    expect(await checkCode([{ ...a, past: [{ updatedAt: 0, by: 'z' }] }, txn('d', 1, 'x', { deleted: true })])).toBe(await checkCode([a]));
  });
  test('changes when an amount changes', async () => {
    expect(await checkCode([txn('a', 1, 'phone', { amount: 1 })])).not.toBe(await checkCode([txn('a', 1, 'phone', { amount: 2 })]));
  });
});
