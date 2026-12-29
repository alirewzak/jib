import { changeIn, isUnnamed, momentIn } from './ledger.ts';
import type { Account, Txn } from './model.ts';
import type { Rial } from './money.ts';
import { type Day, minuteOf, type Moment, sooner } from './shamsi.ts';

/*
  Whoever types in what is really in an account says how much there was at that moment, and that stays true whatever comes to
  light later. So the item that is written for it does not keep what was missing on that day, but what is still not explained.
*/

/** What such an item is called, as long as nobody knows better. */
export const GAP_NOTE = 'فاصله با عددِ واقعی';

type Item = Omit<Txn, 'type' | 'updatedAt' | 'by' | 'createdAt'> & { createdAt?: number };

/** Whether somebody typed in what was really there: that is in `left` then. When all of it is explained, it is put away with nothing in it. */
export const isTyped = (t: Item): boolean => t.left !== undefined && !t.sms?.length && t.kind !== 'move' && !t.shared && !t.early && (!t.deleted || !t.amount);

const minuteIn = (t: Item, id: string): number => {
  const [day, time] = momentIn(t, id).split(' ') as [Day, string];
  return minuteOf({ day, time });
};
/** Something that is not saved yet comes last. */
const madeAt = (t: Item): number => t.createdAt ?? Number.MAX_SAFE_INTEGER;

/** So many minutes the clock of a bank, and the number that somebody has in mind, may be ahead or behind. */
const AROUND = 30;

/** What happened to an account up to a number that was typed in. The last part ends with none. */
export interface Part<T> { items: T[]; typed: T | null }

/** Cuts what happened to an account at every number that was typed in. */
export function partsOf<T extends Item>(id: string, items: readonly T[]): Part<T>[] {
  const isOwn = (t: T): boolean => t.accountId === id && isTyped(t);
  const inRow = (list: readonly T[]) => list.map((t) => ({ t, minute: minuteIn(t, id) }));
  const typed = inRow(items.filter(isOwn)).sort((a, b) => a.minute - b.minute || madeAt(a.t) - madeAt(b.t) || (a.t.id < b.t.id ? -1 : 1));
  if (!typed.length) return [{ items: [...items], typed: null }];
  const leftIn = (t: T): Rial | undefined => (t.accountId === id ? t.left : t.toLeft);

  let rest = inRow(items.filter((t) => !isOwn(t)));
  const parts = typed.map(({ t: c, minute }): Part<T> => {
    // Of messages that were read later and came at about the same time, those that say what was left tell the order.
    const near = rest.filter(({ t, minute: m }) => t.sms?.length && madeAt(t) > madeAt(c) && Math.abs(m - minute) <= AROUND);
    const last = Math.max(-1, ...near.filter(({ t }) => leftIn(t) === c.left).map((x) => x.minute));
    const next = near.filter(({ t, minute: m }) => m >= last && leftIn(t) === c.left! + changeIn(t, id)).map((x) => x.minute);
    const end = next.length ? Math.min(...next) : Math.max(minute, last) + 1;
    const isBefore = ({ t, minute: m }: (typeof rest)[number]): boolean => {
      if (!t.sms?.length && !t.id.startsWith('sms-')) return m < minute || (m === minute && madeAt(t) < madeAt(c));
      return madeAt(t) < madeAt(c) ? m <= minute : m < end || (m === end && leftIn(t) === c.left);
    };
    const own = rest.filter(isBefore);
    rest = rest.filter((x) => !isBefore(x));
    return { items: own.map((x) => x.t), typed: c };
  });
  return [...parts, { items: rest.map((x) => x.t), typed: null }];
}

/** What there was right before each number that was typed in, by all that is written down. */
function leftBefore(account: Account, txns: readonly Txn[]): Map<Txn, Rial> {
  const { id, opening, openedAt } = account;
  const own = txns.filter((t) => (t.accountId === id || (t.kind === 'move' && t.toId === id)) && (!t.deleted || isTyped(t)) && !t.early && momentIn(t, id) >= openedAt);
  const result = new Map<Txn, Rial>();
  let left = opening;
  for (const { items, typed } of partsOf(id, own)) {
    for (const t of items) left += changeIn(t, id);
    if (!typed) break;
    result.set(typed, left);
    left = typed.left!;
  }
  return result;
}

/** What there was right after `t`, which is written to make the numbers equal. */
export function leftAfter(account: Account, txns: readonly Txn[], t: Txn): Rial {
  const own = { ...t, left: 0 };
  return leftBefore(account, [...txns, own]).get(own)! + changeIn(t, account.id);
}

/**
 * The items that have to be different so that every number that was typed in is still true, after something else has changed. That
 * follows from everything else and is the same on every device. So it makes no new version, and never wins over what somebody said.
 */
export function settled(accounts: readonly Account[], txns: readonly Txn[]): Txn[] {
  const typed = new Set(txns.filter(isTyped).map((t) => t.accountId));
  return accounts.filter((a) => typed.has(a.id)).flatMap((a) => [...leftBefore(a, txns)].flatMap(([t, before]): Txn[] => {
    const by = t.left! - before;
    if (by === changeIn(t, a.id)) return [];
    const { deleted: _deleted, ...rest } = t;
    return [{ ...rest, kind: by < 0 ? 'out' : by ? 'in' : t.kind, amount: Math.abs(by), ...(by ? {} : { deleted: true }) }];
  }));
}

/** The number that was typed in after something, and already has it in it. */
export const typedLater = (t: Item, id: string, txns: readonly Txn[]): Item | null =>
  partsOf<Item>(id, [...txns.filter((c) => c.id !== t.id && c.accountId === id && isTyped(c)), t]).find((p) => p.items.includes(t))?.typed ?? null;

/** Stands for an hour that nobody said, on a day that is over: behind everything the bank told about that day. */
export const NO_HOUR = '23:59';
export const hasHour = (t: Pick<Txn, 'time' | 'sms'>): boolean => t.time !== NO_HOUR || Boolean(t.sms?.length);

/**
 * The hour of something whose hour nobody said. On the day when an account was added it is not before that: whoever means that says
 * so. What can be a part of a difference that nobody has explained yet was before that number was typed in.
 */
export function hourFor(t: Pick<Txn, 'kind' | 'accountId' | 'toId' | 'amount' | 'fee'>, day: Day, now: Moment, accounts: readonly Account[], txns: readonly Txn[]): string {
  const isOver = day < now.day;
  const own = accounts.filter((a) => a.id === t.accountId || (t.kind === 'move' && a.id === t.toId));
  for (const a of own) {
    const by = changeIn(t, a.id);
    const explains = (gap: Rial): boolean => gap === by || (isOver && Math.sign(gap) === Math.sign(by) && Math.abs(gap) > Math.abs(by));
    const c = txns.findLast((x) => x.accountId === a.id && x.day === day && !x.deleted && isTyped(x) && isUnnamed(x) && explains(changeIn(x, a.id)));
    const before = c && sooner(c, a.openedAt);
    if (before && before.day === day && before.time !== c.time) return before.time;
  }
  if (isOver) return NO_HOUR;
  return [now.time, ...own.filter((a) => a.openedAt.startsWith(day)).map((a) => a.openedAt.slice(11))].sort().at(-1)!;
}
