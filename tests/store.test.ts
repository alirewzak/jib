import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { balances, limitAt } from '../src/core/ledger.ts';
import { CASH_ID, type Category, type Txn } from '../src/core/model.ts';
import type { NewTxn } from '../src/core/sms.ts';
import { GAP_NOTE } from '../src/core/typed.ts';

type Store = typeof import('../src/app/store.ts');

// Just enough of a browser for the store. Every window has a store of its own, and all share one disk.
const nothing = (): void => {};
vi.stubGlobal('location', { hash: '', replace: nothing, reload: nothing });
vi.stubGlobal('history', { pushState: nothing, replaceState: nothing, back: nothing });
vi.stubGlobal('document', { hidden: false, addEventListener: nothing, removeEventListener: nothing, documentElement: {} });
vi.stubGlobal('navigator', { userAgent: 'test', platform: 'test', maxTouchPoints: 0, storage: { persist: async () => true } });
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: nothing }));
for (const name of ['addEventListener', 'removeEventListener', 'scrollTo']) vi.stubGlobal(name, nothing);
vi.stubGlobal('window', globalThis);

let windows = 0;
const open = async (): Promise<Store> => {
  const path = `../src/app/store.ts?window=${++windows}`;
  const store = await import(/* @vite-ignore */ path) as Store;
  await store.boot();
  return store;
};
const soon = (check: () => void) => vi.waitFor(check, { timeout: 3_000 });
const dataOf = (s: Store) => s.dataOf(s.getState().records);
const lunch = (s: Store, amount = 1_000_000) => ({ kind: 'out' as const, accountId: dataOf(s).accounts[0]!.id, amount, day: '1405-10-05', time: '10:00', categoryId: 'cat-food' });

let s: Store;
beforeEach(async () => {
  s = await open();
  if (s.getState().phase !== 'first') {
    await s.wipe();
    s = await open();
  }
  await s.start('abcdef', [{ name: 'نمونه', opening: 100_000_000 }], 20_000_000);
}, 20_000);

describe('the store', () => {
  test('a phone that was lost: starting again and then opening the backup brings back everything that was set', async () => {
    const [food, gym] = ['cat-food', 'cat-gym'].map((id) => dataOf(s).categories.find((c) => c.id === id)!) as [Category, Category];
    await s.change<Category>([food, { limits: { '1405-09': 50_000_000 } }], [gym, { hidden: true }]);
    await s.addTxn({ ...lunch(s), accountId: CASH_ID });
    const file = await s.backupText();
    await s.wipe();

    const next = await open();
    await next.start('zyxwvu', [], 0);
    await expect(next.bringIn(file)).rejects.toThrow();
    await next.bringIn(file, 'abcdef');
    const { accounts, categories, txns } = dataOf(next);
    expect(limitAt(categories.find((c) => c.id === 'cat-food')!, '1405-10')).toBe(50_000_000);
    expect(categories.find((c) => c.id === 'cat-gym')!.hidden).toBe(true);
    expect(accounts.map((a) => a.name)).toEqual(['نمونه', 'پولِ نقد']);
    // Its first balance was counted at another time than the item was written for, so only the opening is looked at.
    expect(accounts.find((a) => a.id === CASH_ID)!.opening).toBe(20_000_000);
    expect(txns).toHaveLength(1);
    // The same file once more brings nothing.
    expect(await next.bringIn(file, 'abcdef')).toEqual({ added: 0, changed: 0 });
  }, 30_000);

  test('an item that is saved is never refused, also when the last account cannot be remembered', async () => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (key === 'prefs') throw new DOMException('no room', 'QuotaExceededError');
      return put.call(this, value, key);
    };
    try {
      await expect(s.addTxn(lunch(s))).resolves.toMatchObject({ amount: 1_000_000 });
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    expect(dataOf(s).txns).toHaveLength(1);
  });

  test('two windows see what the other one writes and chooses', async () => {
    const other = await open();
    await other.unlock('abcdef');
    await s.setPrefs({ smsSkipped: ['a'] });
    await other.setPrefs({ lockAfter: 1 });
    await soon(() => expect(other.getState().prefs).toMatchObject({ smsSkipped: ['a'], lockAfter: 1 }));
    await soon(() => expect(s.getState().prefs).toMatchObject({ smsSkipped: ['a'], lockAfter: 1 }));
    const third = await open();
    expect(third.getState().prefs).toMatchObject({ smsSkipped: ['a'], lockAfter: 1 });

    for (let i = 0; i < 12; i++) await Promise.all([s.addTxn(lunch(s, 10 * (i + 1))), other.addTxn(lunch(other, 10_000 * (i + 1)))]);
    await soon(() => expect([dataOf(s).txns.length, dataOf(other).txns.length]).toEqual([24, 24]));
    expect(balances(dataOf(s).accounts, dataOf(s).txns)).toEqual(balances(dataOf(other).accounts, dataOf(other).txns));
  }, 30_000);

  test('what a window writes while it reads what another one wrote stays on its screen', async () => {
    const other = await open();
    await other.unlock('abcdef');
    const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    const slowly = vi.spyOn(crypto.subtle, 'decrypt').mockImplementation(async (...how) => { await wait(80); return decrypt(...how); });
    try {
      await other.addTxn(lunch(other, 10));
      await wait(40);
      await s.addTxn(lunch(s, 20));
      await wait(500);
      expect(dataOf(s).txns.map((t) => t.amount).sort()).toEqual([10, 20]);
    } finally {
      slowly.mockRestore();
    }
  });

  test('a correction of an account and the item that explains it are saved together', async () => {
    const [account] = dataOf(s).accounts;
    await s.correctAccount(account!, { name: 'نامِ تازه' }, [{ by: -5_000_000, at: { day: '1499-01-01', time: '10:00' } }]);
    const { accounts, txns } = dataOf(s);
    expect([accounts[0]!.name, txns.length, balances(accounts, txns).get(account!.id)]).toEqual(['نامِ تازه', 1, 95_000_000]);
    // Never before the first balance, where it would change nothing.
    await s.correctAccount(account!, {}, [{ by: 1_000_000, at: { day: '1399-01-01', time: '10:00' } }]);
    expect(now(s)).toBe(96_000_000);
  });

  const now = (w: Store): number => balances(dataOf(w).accounts, dataOf(w).txns).get(dataOf(w).accounts[0]!.id)!;
  const gaps = (w: Store): number[] => dataOf(w).txns.filter((t) => t.note === GAP_NOTE).map((t) => (t.kind === 'in' ? t.amount : -t.amount));
  const spent = (w: Store, amount: number, day: string) => ({ ...lunch(w, amount), day });
  const message = (w: Store, key: string, amount: number, day: string): NewTxn => ({ ...spent(w, amount, day), id: `sms-${key}`, sms: [key] });

  test('a balance that was typed in stays true, whatever is written down for the time before', async () => {
    const [account] = dataOf(s).accounts;
    await s.correctAccount(account!, {}, [{ by: -5_000_000, at: { day: '1499-01-05', time: '19:00' } }]);
    const buy = await s.addTxn(spent(s, 3_000_000, '1499-01-04'));
    expect([now(s), gaps(s)]).toEqual([95_000_000, [-2_000_000]]);
    await s.recordSms([message(s, 'a', 2_000_000, '1499-01-03')], []);
    expect([now(s), gaps(s)]).toEqual([95_000_000, []]);
    await s.recordSms([message(s, 'b', 1_000_000, '1499-01-03'), message(s, 'c', 4_000_000, '1499-01-06')], []);
    expect([now(s), gaps(s)]).toEqual([91_000_000, [1_000_000]]);
    await s.change<Txn>([buy, { deleted: true }]);
    expect([now(s), gaps(s)]).toEqual([91_000_000, [-2_000_000]]);
    await s.change<Txn>([buy, { deleted: undefined }]);
    expect([now(s), gaps(s)]).toEqual([91_000_000, [1_000_000]]);

    // It was stored just like that, and a second window sees the same.
    const other = await open();
    await other.unlock('abcdef');
    expect([now(other), gaps(other)]).toEqual([91_000_000, [1_000_000]]);
    // Who throws that item away does not mean that number any more.
    await s.change<Txn>([dataOf(s).txns.find((t) => t.note === GAP_NOTE)!, { deleted: true }]);
    expect([now(s), gaps(s)]).toEqual([90_000_000, []]);
  }, 20_000);

  test('two differences at once: what the bank was missing before its message, and what is missing since', async () => {
    const [account] = dataOf(s).accounts;
    await s.addTxn(spent(s, 1_000_000, '1499-01-02'));
    await s.addTxn(spent(s, 1_000_000, '1499-01-04'));
    await s.correctAccount(account!, {}, [{ by: -5_000_000, at: { day: '1499-01-03', time: '10:00' } }, { by: -3_000_000, at: { day: '1499-01-05', time: '10:00' } }]);
    expect([now(s), gaps(s)]).toEqual([90_000_000, [-5_000_000, -3_000_000]]);
    await s.recordSms([message(s, 'a', 4_000_000, '1499-01-01'), message(s, 'b', 3_000_000, '1499-01-04')], []);
    expect([now(s), gaps(s)]).toEqual([90_000_000, [-1_000_000]]);
  });

  test('when the first balance was a mistake, everything that was typed in since goes along', async () => {
    const [account] = dataOf(s).accounts;
    await s.correctAccount(account!, {}, [{ by: -5_000_000, at: { day: '1499-01-05', time: '19:00' } }]);
    await s.correctAccount(account!, { opening: 110_000_000 }, [{ by: -2_000_000, at: { day: '1499-01-06', time: '19:00' } }]);
    expect([now(s), gaps(s)]).toEqual([103_000_000, [-5_000_000, -2_000_000]]);
    await s.addTxn(spent(s, 1_000_000, '1499-01-04'));
    expect([now(s), gaps(s)]).toEqual([103_000_000, [-4_000_000, -2_000_000]]);
  });

  test('two windows that write at the same moment do not forget half of it', async () => {
    const [account] = dataOf(s).accounts;
    await s.correctAccount(account!, {}, [{ by: -9_000_000, at: { day: '1499-01-05', time: '19:00' } }]);
    const other = await open();
    await other.unlock('abcdef');
    await Promise.all([s.addTxn(spent(s, 2_000_000, '1499-01-02')), other.addTxn(spent(other, 3_000_000, '1499-01-03')), s.addTxn(spent(s, 1_000_000, '1499-01-02'))]);
    for (const w of [s, other]) await soon(() => expect([now(w), gaps(w)]).toEqual([91_000_000, [-3_000_000]]));
    const third = await open();
    await third.unlock('abcdef');
    expect([now(third), gaps(third)]).toEqual([91_000_000, [-3_000_000]]);
  }, 20_000);
});
