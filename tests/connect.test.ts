import { describe, expect, test } from 'vitest';
import { balances, spendingOf } from '../src/core/ledger.ts';
import { touch } from '../src/core/merge.ts';
import type { Account, Feed, Rec, Txn } from '../src/core/model.ts';
import { addDays } from '../src/core/shamsi.ts';
import { entriesOf, idsFor, learn, movedTo, read, type Reading, sortOut, startOf, toldOf } from '../src/core/sms.ts';

// An empty app and the messages of some months: one account after the other is connected. Every bank and number here is made up.
const at = { day: '1405-10-08', time: '12:00' };
const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const two = (n: number): string => String(n).padStart(2, '0');
interface Told { way: 'in' | 'out'; amount: number; left: number; day: string; time: string }
const BANKS: Record<string, (m: Told) => string> = {
  one: ({ way, amount, left, day, time }) => `بانک یک\n${way === 'in' ? 'واریز' : 'خرید'}:${grouped(amount)}${way === 'in' ? '+' : '-'}\nحساب:12345\nمانده:${grouped(left)}\n${day.slice(5).replace('-', '')}-${time}`,
  two: ({ way, amount, left, day, time }) => `کیف دو\n${way === 'in' ? 'واریز پول' : 'برداشت پول'}\nنام عزیز، ${grouped(amount)}ریال ${way === 'in' ? 'به حساب شما نشست' : 'از حساب شما پرید'}.\nموجودی: ${grouped(left)} ریال\n${time}\n${day.replaceAll('-', '.')}`,
  three: ({ way, amount, left, day, time }) => `بانک سه\n${way === 'in' ? 'واریز' : 'برداشت'}: ${grouped(amount)} ریال\nکارت: 6037**1234\nمانده ${grouped(left)} ریال\n${day.replaceAll('-', '/')}-${time}`,
};
const NAMES: Record<string, string> = { 'بانک یک': 'one', 'کیف دو': 'two', 'بانک سه': 'three' };

/** Everything the app would hold after the file was read and every sender in it was connected to a new account. */
function connected(file: string): { accounts: Account[]; txns: Txn[] } {
  const state = new Map<string, Rec>();
  const all = <K extends Rec['type']>(type: K) => [...state.values()].filter((r): r is Extract<Rec, { type: K }> => r.type === type);
  let clock = 1_000;
  const record = ({ add, change }: ReturnType<typeof entriesOf>, made: Rec[] = []): void => {
    clock += 1_000;
    for (const r of [...made, ...add.map((t, i): Txn => ({ ...t, type: 'txn', updatedAt: clock, by: 'x', createdAt: clock + i })), ...change.map(([t, patch]) => touch(t, patch, 'x', clock))]) state.set(r.id, r);
  };
  for (let round = 0; round < 9; round++) {
    const found = sortOut(file, { feeds: all('feed'), txns: all('txn'), skipped: new Set(), today: at.day });
    record(entriesOf(found.fresh, all('txn'), at));
    const [next] = found.unknown;
    if (!next) break;
    const shape = learn(next.text, { amount: next.reading.at.amount!, balance: next.reading.at.balance, mark: next.reading.at.mark, way: next.reading.way! });
    const reading = read(next.text, at.day, shape);
    const base = { updatedAt: clock, by: 'x' };
    const account: Account = { ...base, id: `a${round}`, type: 'account', name: reading.brand!, ...startOf(reading, at)!, active: true, order: round };
    const feed: Feed = { ...base, id: `f${round}`, type: 'feed', accountId: account.id, frame: reading.frame, shape, brand: reading.brand!, ...(reading.mark ? { mark: reading.mark } : {}) };
    record(entriesOf([{ ...next, reading, feed }], all('txn'), at), [account, feed]);
  }
  return { accounts: all('account'), txns: all('txn') };
}

describe('what a new account begins with', () => {
  const reading = (extra: Partial<Reading>): Reading => ({ ...read('', at.day), way: 'out', amount: 100, balance: 900, day: '1405-10-05', time: '12:30', ...extra });
  test('is what was in it before its first message, at that minute', () => {
    expect(startOf(reading({}), at)).toEqual({ opening: 1_000, openedAt: '1405-10-05 12:30' });
    expect(startOf(reading({ way: 'in' }), at)).toEqual({ opening: 800, openedAt: '1405-10-05 12:30' });
    expect(startOf(reading({ way: 'in', balance: 50 }), at)).toMatchObject({ opening: -50 });
  });
  test('is not known when nobody says what is left', () => expect(startOf(reading({ balance: null }), at)).toBeNull());
  test('is never later than the message itself is written down', () => {
    for (const [day, time] of [['1405-10-05', '12:30'], ['1405-10-05', null], [at.day, null], [null, '09:15'], [null, '23:30'], [null, null]] as const) {
      const it = reading({ day, time });
      const [t] = entriesOf([{ key: 'k', text: '', reading: it, feed: { type: 'feed', id: 'f', updatedAt: 1, by: 'x', accountId: 'a', frame: '' } }], [], at).add;
      expect(startOf(it, at)!.openedAt).toBe(`${t!.day} ${t!.time}`);
    }
  });
});

describe('accounts that are connected from their messages', () => {
  const OUT = BANKS.one!({ way: 'out', amount: 6_400_000, left: 73_600_000, day: '1405-10-05', time: '19:01' });
  const IN = BANKS.two!({ way: 'in', amount: 6_400_000, left: 96_400_000, day: '1405-10-05', time: '19:03' });
  test.each([['the money left first', [OUT, IN]], ['it arrived first', [IN, OUT]]])('one transfer between two of them, %s', (_, messages) => {
    const { accounts, txns } = connected(messages.join('\n###'));
    expect(txns).toMatchObject([{ kind: 'move', day: '1405-10-05', time: '19:01', toAt: '1405-10-05 19:03' }]);
    const now = balances(accounts, txns);
    expect(Object.fromEntries(accounts.map((a) => [NAMES[a.name], now.get(a.id)]))).toEqual({ one: 73_600_000, two: 96_400_000 });
    for (const a of accounts) expect(toldOf(a, txns)).toMatchObject({ bank: now.get(a.id), book: now.get(a.id) });
  });

  test('agree with their banks in the end, whatever happened', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let s = seed * 7_919;
      const any = (n: number): number => (s = (s * 48_271) % 2_147_483_647) % n;
      const bank = new Map([['one', 80_000_000], ['two', 60_000_000], ['three', 90_000_000]]);
      const ids = [...bank.keys()];
      const list: { at: number; text: string }[] = [];
      let spent = 0;
      const tell = (id: string, way: 'in' | 'out', amount: number, minute: number, late = 0): void => {
        bank.set(id, bank.get(id)! + (way === 'in' ? amount : -amount));
        const day = addDays('1405-09-20', Math.floor(minute / 1_440));
        const time = `${two(Math.floor((minute % 1_440) / 60))}:${two(minute % 60)}`;
        list.push({ at: minute + late, text: BANKS[id]!({ way, amount, left: bank.get(id)!, day, time }) });
      };
      for (const minute of Array.from({ length: 40 }, () => 420 + any(18 * 1_440)).sort((a, b) => a - b)) {
        const id = ids[any(3)]!;
        const amount = (5 + any(300)) * 10_000;
        if (any(5) === 0) {
          tell(id, 'out', amount, minute, any(3));
          tell(ids.filter((x) => x !== id)[any(2)]!, 'in', amount, minute + any(4), any(3));
        } else {
          const way = any(7) ? 'out' : 'in';
          if (way === 'out') spent += amount;
          tell(id, way, amount, minute);
        }
      }
      const { accounts, txns } = connected(list.sort((a, b) => a.at - b.at).map((m) => `###${m.text}`).join('\n'));
      const now = balances(accounts, txns);
      expect([seed, Object.fromEntries(accounts.map((a) => [NAMES[a.name], now.get(a.id)]))]).toEqual([seed, Object.fromEntries(bank)]);
      expect([seed, txns.reduce((sum, t) => sum + spendingOf(t), 0)]).toEqual([seed, spent]);
    }
  });
});

describe('messages that turn out to belong to another account', () => {
  const M = 1_000_000;
  const txn = (extra: Partial<Txn>): Txn => ({ id: 'x', type: 'txn', updatedAt: 1, by: 'x', kind: 'out', accountId: 'wrong', amount: 5 * M, day: '1405-10-08', time: '10:00', createdAt: 1, ...extra });
  const after = (list: Txn[]): Txn[] => {
    const all = new Map(list.map((t) => [t.id, t]));
    for (const [t, patch] of movedTo('wrong', 'right', list)) all.set(t.id, touch(t, patch, 'x'));
    return [...all.values()].filter((t) => !t.deleted);
  };
  test('what was before the start of the wrong one is not before the start of the right one', () => {
    const [first] = after([txn({ id: 'sms-a', sms: ['a'], early: true })]);
    expect(first).toMatchObject({ accountId: 'right', sms: ['a'] });
    expect(first!.early).toBeUndefined();
  });
  test('what was written there by hand takes its message', () => {
    const now = after([txn({ id: 'hand', accountId: 'right', time: '10:05', categoryId: 'cat-food' }), txn({ id: 'sms-a', sms: ['a'] }), txn({ id: 'sms-b', sms: ['b'], amount: 7 * M })]);
    expect(now.map((t) => [t.id, t.accountId, t.sms])).toEqual([['hand', 'right', ['a']], ['sms-b', 'right', ['b']]]);
  });
  test('by hand in the wrong account, side by side with its message: those are two', () => {
    const now = after([txn({ id: 'hand', categoryId: 'cat-food' }), txn({ id: 'sms-a', sms: ['a'] })]);
    expect(now.map((t) => [t.id, t.accountId])).toEqual([['hand', 'wrong'], ['sms-a', 'right']]);
  });
  test('a move between the two stays, and the other end of any other one goes along', () => {
    const now = after([txn({ id: 'm1', kind: 'move', toId: 'right', sms: ['a'] }), txn({ id: 'm2', kind: 'move', accountId: 'cash', toId: 'wrong', amount: 7 * M, sms: ['b'], toAt: '1405-10-08 10:00' })]);
    expect(now.map((t) => [t.accountId, t.toId])).toEqual([['wrong', 'right'], ['cash', 'right']]);
  });
});

describe('the same bank on two devices', () => {
  const by = (brand: string | null, mark: string | null, frame = 'f') => idsFor({ brand, mark, frame });
  test('gives its account and its messages the same names', () => {
    expect(by('بانک یک', '12345678')).toEqual(by('بانک یک', '12345678'));
    const ids = [by('بانک یک', '12345678'), by('بانک یک', '12345679'), by('بانک دو', '12345678'), by('بانک یک', null)];
    expect(new Set(ids.map((x) => x!.account)).size).toBe(4);
    const [one, two] = [by('بانک یک', '12345678', 'خرید #'), by('بانک یک', '12345678', 'واریز #')];
    expect(one!.account).toBe(two!.account);
    expect(one!.feed).not.toBe(two!.feed);
  });
  test('which tell nobody what the number of the account is: thousands of them would be called the same', () => {
    const { account, feed } = by('بانک یک', '12345678')!;
    expect(account).toMatch(/^acc-[0-9a-z]{4}$/);
    expect(feed.startsWith(`feed-${account.slice(4)}-`)).toBe(true);
    expect(feed).toBe(`feed-${account.slice(4)}-${by('بانک نه', '99', 'f')!.feed.slice(-4)}`);
  });
  test('without a name or a number there is nothing to go by', () => expect(by(null, null)).toBeNull());
});
