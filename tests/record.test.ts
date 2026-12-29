import './browser.ts';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { changeTxn, nameTold, recordTxn, removeTxn } from '../src/app/record.ts';
import { addAccount, boot, dataOf, getState, recordSms, start, wipe } from '../src/app/store.ts';
import { forgetKept, kept, toast } from '../src/app/ui.ts';
import { balances } from '../src/core/ledger.ts';
import type { Txn } from '../src/core/model.ts';
import { now } from '../src/core/shamsi.ts';

// What the user is told after something was written down, and what the way back brings back. Every number is made up.
const M = 1_000_000;
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T08:30:00Z') });
const { day } = now();
/** Later than anything that these tests type in, and still today. */
const time = '23:50';
const data = () => dataOf(getState().records);
const idOf = (name: string): string => data().accounts.find((a) => a.name === name)!.id;
const left = (name: string): number => balances(data().accounts, data().txns).get(idOf(name))! / M;
const message = (key: string, kind: 'out' | 'in', account: string, amount: number, extra: Partial<Txn> = {}) =>
  ({ id: `sms-${key}`, kind, accountId: idOf(account), amount, day, time, sms: [key], ...extra });
const back = async (): Promise<void> => {
  const { records } = getState();
  toast.get()!.undo!();
  await expect.poll(() => getState().records).not.toBe(records);
};

beforeEach(async () => {
  await boot();
  if (getState().phase !== 'first') await wipe();
  await start('abcdef', [{ name: 'یک', opening: 100 * M }], 0);
  await addAccount('دو', 100 * M);
  toast.set(null);
}, 20_000);

describe('what is written down by hand', () => {
  test('a move takes the messages of both sides, and gives them back', async () => {
    await recordSms([message('a', 'out', 'یک', 7 * M), message('b', 'in', 'دو', 7 * M)], []);
    await recordTxn({ kind: 'move', accountId: idOf('یک'), toId: idOf('دو'), amount: 7 * M, day, time });
    expect(data().txns.map((t) => t.sms)).toEqual([['a', 'b']]);
    expect([left('یک'), left('دو')]).toEqual([93, 107]);
    await back();
    expect(data().txns.map((t) => [t.id, t.sms])).toEqual([['sms-a', ['a']], ['sms-b', ['b']]]);
    expect([left('یک'), left('دو')]).toEqual([93, 107]);
    // Its messages belong to the others again, so it may not keep them.
    expect([...getState().records.values()].filter((r) => r.type === 'txn' && r.deleted).map((r) => (r as Txn).sms)).toEqual([undefined]);
  });
  test('something that a message has told already gets its name, and is there once', async () => {
    await recordSms([message('a', 'out', 'یک', 7 * M, { note: 'فروشگاه', time: '10:00' })], []);
    const [told] = data().txns;
    await nameTold(told!, { kind: 'out', accountId: idOf('یک'), amount: 7 * M, day, time, categoryId: 'cat-ride' });
    expect(data().txns).toHaveLength(1);
    expect(data().txns[0]).toMatchObject({ id: 'sms-a', categoryId: 'cat-ride', note: 'فروشگاه', time: '10:00', sms: ['a'] });
    expect(toast.get()!.text).toBe('با پیامکش یکی شد؛ دو بار حساب نمی‌شود');
    await back();
    expect(data().txns[0]).toMatchObject({ id: 'sms-a', note: 'فروشگاه', sms: ['a'] });
    expect(data().txns[0]!.categoryId).toBeUndefined();
  });
  test('a purchase of a month that is over says so, and nothing about the room of that month', async () => {
    await recordTxn({ kind: 'out', accountId: idOf('یک'), amount: 7 * M, day: '1405-01-05', time, categoryId: 'cat-food' });
    expect(toast.get()).toMatchObject({ text: 'خوراکِ خانه برای فروردین ثبت شد', warn: false });
  });
});

describe('an item that is corrected', () => {
  test('tells when a message stands by itself again, and when the other one was found', async () => {
    await recordSms([message('a', 'out', 'یک', 7 * M), message('b', 'in', 'دو', 7 * M)], []);
    const [out] = data().txns;
    const move = { ...out!, kind: 'move' as const, toId: idOf('دو') };
    expect(await changeTxn(out!, move)).toBe('تغییر ذخیره شد؛ پیامکِ آن یکی حساب هم همین بود');
    expect(data().txns).toHaveLength(1);
    const [joined] = data().txns;
    expect(await changeTxn(joined!, { ...joined!, kind: 'out', toId: undefined, categoryId: 'cat-gift' })).toBe('تغییر ذخیره شد؛ پیامکِ آن یکی حساب جدا شد و اسمش را می‌پرسم');
    expect([left('یک'), left('دو'), data().txns.length]).toEqual([93, 107, 2]);
  });
  test('says nothing more when that is all, and brings back what was taken away meanwhile', async () => {
    await recordTxn({ kind: 'out', accountId: idOf('یک'), amount: 7 * M, day, time, categoryId: 'cat-food' });
    const [t] = data().txns;
    await removeTxn(t!);
    expect(await changeTxn(t!, { ...t!, amount: 8 * M })).toBeNull();
    expect([left('یک'), data().txns.length]).toEqual([92, 1]);
  });
});

test('what was closed half way is not offered any more once the same item has got a name', () => {
  kept.set({ kind: 'entry', id: 'x' });
  toast.set({ id: 1, text: 'نیمه‌کاره', warn: false });
  forgetKept('y');
  expect(toast.get()).not.toBeNull();
  forgetKept('x');
  expect(toast.get()).toBeNull();
  kept.set(null);
});
