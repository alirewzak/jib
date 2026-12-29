import { type Account, type Category, ME, RESALE_ID, type Source, type Txn } from './model.ts';
import type { Rial } from './money.ts';
import { addDays, addMonths, monthLen, monthOf, type Day, type Month } from './shamsi.ts';

const add = <K>(map: Map<K, Rial>, key: K, by: Rial): void => void map.set(key, (map.get(key) ?? 0) + by);
const sum = (values: Iterable<Rial>): Rial => [...values].reduce((a, b) => a + b, 0);
const momentOf = (t: Txn): string => `${t.day} ${t.time}`;

/** When an item changed this account. The two sides of a move may have done so in different minutes. */
export const momentIn = (t: Pick<Txn, 'day' | 'time' | 'toId' | 'toAt'>, accountId: string): string => (t.toAt && t.toId === accountId ? t.toAt : `${t.day} ${t.time}`);

/**
 * The hour of something whose hour nobody said. On the day when a balance was typed in, it is not before that balance: whoever
 * means that says so.
 */
export function sinceOpened(day: Day, time: string, accounts: readonly (Account | undefined)[]): string {
  const opened = accounts.flatMap((a) => (a?.openedAt.startsWith(day) ? [a.openedAt.slice(11)] : []));
  return [time, ...opened].sort().at(-1)!;
}

/** What is in each account now. Anything older than an account's first balance is already part of that balance. */
export function balances(accounts: readonly Account[], txns: readonly Txn[]): Map<string, Rial> {
  const result = new Map(accounts.map((a) => [a.id, a.opening]));
  const opened = new Map(accounts.map((a) => [a.id, a.openedAt]));
  const change = (id: string, t: Txn, by: Rial): void => {
    const since = opened.get(id);
    if (since !== undefined && !t.early && momentIn(t, id) >= since) add(result, id, by);
  };
  for (const t of txns) {
    change(t.accountId, t, t.kind === 'in' ? t.amount : -t.amount - (t.fee ?? 0));
    if (t.kind === 'move' && t.toId) change(t.toId, t, t.amount);
  }
  return result;
}

/** How much one item adds to spending. A refund takes spending back; a move costs only its fee, and what is shared only the own part. */
export function spendingOf(t: Txn): Rial {
  if (t.shared) return t.shared.back ? 0 : t.shared.parts[ME] ?? 0;
  if (t.kind === 'out') return t.amount;
  if (t.kind === 'move') return t.fee ?? 0;
  return t.source === 'refund' ? -t.amount : 0;
}

/** What one item adds to what was earned. */
const incomeOf = (t: Txn): Rial => (t.kind === 'in' && t.source !== 'refund' && !t.shared ? t.amount : 0);
/** What one item did to the pocket beside spending and earning: paid for others, or given back by them. */
const lentOf = (t: Txn): Rial => (t.shared ? (t.kind === 'in' ? -t.amount : t.amount) - spendingOf(t) : 0);

export function monthSum(txns: readonly Txn[], month: Month): { in: Rial; out: Rial } {
  const own = txns.filter((t) => monthOf(t.day) === month);
  return {
    in: sum(own.map(incomeOf)),
    out: sum(own.map(spendingOf)),
  };
}

/** Spending per category id. The empty key holds what has no name yet. */
export function spentBy(txns: readonly Txn[], month: Month): Map<string, Rial> {
  const result = new Map<string, Rial>();
  for (const t of txns) {
    const spent = monthOf(t.day) === month ? spendingOf(t) : 0;
    if (spent) add(result, t.categoryId ?? '', spent);
  }
  return result;
}

/** What came in, per source. The empty key holds what has no name yet. */
export function incomeBy(txns: readonly Txn[], month: Month): Map<Source | '', Rial> {
  const result = new Map<Source | '', Rial>();
  for (const t of txns) {
    if (incomeOf(t) && monthOf(t.day) === month) add(result, t.source ?? '', t.amount);
  }
  return result;
}

/** Buying to sell, over all months: what the goods cost and what sales brought in. */
export function tradeOf(txns: readonly Txn[]): { bought: Rial; sold: Rial } {
  return {
    bought: sum(txns.map((t) => (t.categoryId === RESALE_ID ? spendingOf(t) : 0))),
    sold: sum(txns.map((t) => (t.kind === 'in' && t.source === 'sale' ? t.amount : 0))),
  };
}

export interface Pocket {
  before: Rial;
  in: Rial;
  out: Rial;
  /** What was paid for others, less what they paid and gave back: it went out or came in, but was neither spent nor earned. */
  lent: Rial;
  now: Rial;
}

/** The simple sum behind the first page: before + in - out - lent = now. */
export function pocketOf(accounts: readonly Account[], txns: readonly Txn[], month: Month): Pocket {
  const each = balances(accounts, txns);
  const now = sum(accounts.filter((a) => a.active).map((a) => each.get(a.id)!));
  const m = monthSum(txns, month);
  const lent = sum(txns.map((t) => (monthOf(t.day) === month ? lentOf(t) : 0)));
  return { now, in: m.in, out: m.out, lent, before: now - m.in + m.out + lent };
}

/** The limit that holds in a month: the latest one set in it or before it. */
export function limitAt(category: Category, month: Month): Rial | null {
  if (category.id === RESALE_ID) return null;
  let found: Month = '';
  for (const key of Object.keys(category.limits)) if (key <= month && key > found) found = key;
  return found ? category.limits[found]! : null;
}

export interface BudgetRow { category: Category; spent: Rial; limit: Rial | null; left: Rial | null }
export interface Budget {
  limit: Rial | null;
  spent: Rial;
  left: Rial | null;
  /** What can be spent each day until the month ends. Null for a month that is not running. */
  perDay: Rial | null;
  pace: 'none' | 'ok' | 'fast' | 'over';
  /** Share of the limit already used minus share of the month already passed. Null when there is nothing to compare. */
  lead: number | null;
  /** Share of the month that has passed, 0 to 1. */
  elapsed: number;
  rows: BudgetRow[];
}

/** Smaller differences between spending and the days of the month say nothing. */
export const TOO_FAST = 0.1;

export function budgetOf(categories: readonly Category[], txns: readonly Txn[], month: Month, today: Day): Budget {
  const spent = spentBy(txns, month);
  const rows = categories
    .filter((c) => !c.hidden || spent.has(c.id))
    .sort((a, b) => a.order - b.order)
    .map((category): BudgetRow => {
      const limit = limitAt(category, month);
      const own = spent.get(category.id) ?? 0;
      return { category, spent: own, limit, left: limit === null ? null : limit - own };
    });
  const limited = rows.filter((r) => r.limit !== null);
  const total = sum(limited.map((r) => r.spent)) + (spent.get('') ?? 0);

  const current = monthOf(today);
  const length = monthLen(month);
  const date = Number(today.slice(8));
  const elapsed = month < current ? 1 : month > current ? 0 : date / length;
  if (!limited.length) return { limit: null, spent: total, left: null, perDay: null, pace: 'none', lead: null, elapsed, rows };

  const limit = sum(limited.map((r) => r.limit!));
  const left = limit - total;
  return {
    limit,
    spent: total,
    left,
    perDay: month === current ? Math.floor(Math.max(0, left) / (length - date + 1) / 10) * 10 : null,
    pace: left < 0 ? 'over' : total / limit - elapsed > TOO_FAST ? 'fast' : 'ok',
    lead: month === current && limit > 0 ? total / limit - elapsed : null,
    elapsed,
    rows,
  };
}

export interface Covered { months: { month: Month; need: Rial; have: Rial }[]; until: Month | null }

/** How many months the money at hand lasts, filled one month after the other. */
export function coveredMonths(free: Rial, needNow: Rial, month: Month, needOf: (month: Month) => Rial): Covered {
  const months: Covered['months'] = [];
  let until: Month | null = null;
  let rest = Math.max(0, free);
  for (let i = 0; i < 12; i++) {
    const m = addMonths(month, i);
    const need = i ? needOf(m) : needNow;
    const have = Math.min(rest, need);
    months.push({ month: m, need, have });
    if (have < need) break;
    rest -= have;
    until = m;
  }
  return { months, until };
}

const MILLION_TOMAN = 10_000_000;

/** Limits proposed from what was really spent, rounded up to a number that is easy to remember. */
export function suggestLimits(spent: ReadonlyMap<string, Rial>): Map<string, Rial> {
  const result = new Map<string, Rial>();
  for (const [id, amount] of spent) {
    if (!id || id === RESALE_ID || amount <= 0) continue;
    const step = amount < MILLION_TOMAN ? MILLION_TOMAN / 20 : MILLION_TOMAN / 10;
    result.set(id, Math.ceil(amount / step) * step);
  }
  return result;
}

export const NEAR = 0.8;

/** Whether one more expense has just brought a category near its limit or past it. */
export function alertFor(limit: Rial | null, before: Rial, after: Rial): 'near' | 'over' | null {
  if (limit === null) return null;
  if (after > limit) return before <= limit ? 'over' : null;
  return after >= limit * NEAR && before < limit * NEAR ? 'near' : null;
}

const newer = (a: Txn, b: Txn): number => {
  const [x, y] = [momentOf(a), momentOf(b)];
  return x === y ? b.createdAt - a.createdAt : x < y ? 1 : -1;
};

export const sortNewest = (txns: readonly Txn[]): Txn[] => [...txns].sort(newer);

/** About so many of a sorted list, but always whole days, because a day is shown with its sum. */
export function newestDays(sorted: readonly Txn[], about: number): Txn[] {
  let end = Math.min(about, sorted.length);
  while (end > 0 && end < sorted.length && sorted[end]!.day === sorted[end - 1]!.day) end++;
  return sorted.slice(0, end);
}

export const isUnnamed = (t: Txn): boolean => !t.shared && ((t.kind === 'out' && !t.categoryId) || (t.kind === 'in' && !t.source));

/** Items that still need a name, oldest first. */
export const unnamed = (txns: readonly Txn[]): Txn[] => sortNewest(txns.filter(isUnnamed)).reverse();

/** Half a hundred thousand toman, in rial. Many different things cost a multiple of it. */
const ROUND = 500_000;
/** So many of the latest have to agree. */
const LATEST = 3;

/**
 * What an item without a name probably is: the same amount went the same way before, each time for the same thing. Null when
 * that is not sure, because a wrong guess costs more than none.
 */
export function guessFor(t: Txn, txns: readonly Txn[]): Pick<Txn, 'categoryId' | 'source' | 'note'> | null {
  if (t.note) return null;
  const same = sortNewest(txns.filter((o) => o.id !== t.id && o.kind === t.kind && o.amount === t.amount && !o.shared && !isUnnamed(o))).slice(0, LATEST);
  const [last] = same;
  if (!last || same.length < (t.amount % ROUND ? 1 : 2) || last.source === 'refund') return null;
  const agree = (key: 'categoryId' | 'source' | 'note'): boolean => same.every((o) => o[key] === last[key]);
  if (!agree('categoryId') || !agree('source')) return null;
  return {
    ...(last.categoryId ? { categoryId: last.categoryId } : {}), ...(last.source ? { source: last.source } : {}),
    ...(last.note && agree('note') ? { note: last.note } : {}),
  };
}

export interface Frequent { categoryId: string; amount: Rial; accountId: string; note: string | undefined }

const HABIT_DAYS = 60;

/** Things bought again and again for the same amount, so they can be recorded with one tap. */
export function frequent(txns: readonly Txn[], today: Day): Frequent[] {
  const since = addDays(today, -HABIT_DAYS);
  const groups = new Map<string, { last: Txn; count: number }>();
  for (const t of sortNewest(txns)) {
    if (t.kind !== 'out' || t.shared || !t.categoryId || t.day < since) continue;
    const key = JSON.stringify([t.categoryId, t.amount, t.note ?? '']);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { last: t, count: 1 });
  }
  return [...groups.values()]
    .filter((g) => g.count > 1)
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map(({ last }) => ({ categoryId: last.categoryId!, amount: last.amount, accountId: last.accountId, note: last.note }));
}

/** Spending up to today against the same number of days of last month, once last month was recorded from its start. */
export function sameTimeLastMonth(txns: readonly Txn[], today: Day): { now: Rial; then: Rial } | null {
  const month = monthOf(today);
  const last = addMonths(month, -1);
  if (!txns.some((t) => t.day <= `${last}-03`)) return null;
  const upTo = (m: Month): Rial =>
    sum(txns.filter((t) => t.categoryId !== RESALE_ID && monthOf(t.day) === m && t.day.slice(8) <= today.slice(8)).map(spendingOf));
  return { now: upTo(month), then: upTo(last) };
}

export function byDay(txns: readonly Txn[], month: Month): Map<Day, { out: Rial; in: Rial }> {
  const result = new Map<Day, { out: Rial; in: Rial }>();
  for (const t of txns) {
    if (monthOf(t.day) !== month) continue;
    const d = result.get(t.day) ?? { out: 0, in: 0 };
    d.out += spendingOf(t);
    d.in += incomeOf(t);
    result.set(t.day, d);
  }
  return result;
}
