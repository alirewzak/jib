import { CASH_ID, DEFAULT_CATEGORIES, type Past, type Person, type Rec, type Txn } from './model.ts';
import { HIDDEN, sameThings } from './sms.ts';
import { settled } from './typed.ts';

const KEEP = 5;

type Version = { updatedAt: number; by: string };
const same = (a: Version, b: Version): boolean => a.updatedAt === b.updatedAt && a.by === b.by;
const newestFirst = (a: Version, b: Version): number => b.updatedAt - a.updatedAt || (a.by < b.by ? 1 : a.by > b.by ? -1 : 0);

function asPast(r: Rec): Past {
  const { past: _past, id: _id, type: _type, ...rest } = r;
  return rest;
}

/** Earlier versions of `current`: newest first, each once, only the last few. */
function pastOf(current: Rec, ...older: Past[]): Past[] {
  const list: Past[] = [];
  for (const p of older.sort(newestFirst)) {
    if (!same(p, current) && !list.some((q) => same(p, q))) list.push(p);
  }
  return list.slice(0, KEEP);
}

/** A changed copy of a record, stamped with this device and the time, with the version before it kept. */
export function touch<R extends Rec>(record: R, changes: Partial<R>, by: string, at: number = Date.now()): R {
  const next = { ...record, ...changes, by, updatedAt: Math.max(at, record.updatedAt + 1) };
  for (const key of Object.keys(changes) as (keyof R)[]) if (changes[key] === undefined) delete next[key];
  next.past = pastOf(next, asPast(record), ...(record.past ?? []));
  return next;
}

/** What has to be written again among these, so that every balance that somebody typed in is still true. */
export function settle(records: Iterable<Rec>): Txn[] {
  const all = [...records];
  return settled(all.filter((r) => r.type === 'account').filter((a) => !a.deleted), all.filter((r) => r.type === 'txn'));
}

const DEFAULTS: ReadonlySet<string> = new Set(DEFAULT_CATEGORIES.map((c) => c.id));

/** What the app itself put there on the first day, as long as nobody changed it. */
const untouched = (r: Rec): boolean =>
  !r.past && !r.deleted && (r.type === 'category' ? DEFAULTS.has(r.id) : r.type === 'account' && r.id === CASH_ID && r.opening === 0);

/** What it was made from. */
const before = (r: Rec): Version => r.past?.[0] ?? { updatedAt: 0, by: '' };

/**
 * Which version stays comes first. What somebody did comes before what the app did, or starting again would undo all of it. Cash
 * that nobody counted begins with the first of two starts, because what was paid from it counts from then on. Two devices may also
 * have made the same of something at the same time: then the one stays that was made from the later version.
 */
function staysFirst(a: Rec, b: Rec): number {
  const byApp = untouched(a);
  if (byApp !== untouched(b)) return byApp ? 1 : -1;
  const [x, y] = byApp && a.type === 'account' && b.type === 'account' ? [a.openedAt, b.openedAt] : ['', ''];
  return x < y ? -1 : x > y ? 1 : newestFirst(a, b) || newestFirst(before(a), before(b));
}

/** What messages told about an item, when somebody has changed it since on a device that had not heard of them. */
function toldTo(win: Rec, lose: Rec): Partial<Txn> | null {
  if (win.type !== 'txn' || lose.type !== 'txn' || win.deleted) return null;
  const [own, more] = [win.sms ?? [], lose.sms ?? []];
  const same = win.kind === lose.kind && win.accountId === lose.accountId && win.toId === lose.toId && win.amount === lose.amount;
  if (!same || more.length <= own.length || !own.every((key) => more.includes(key))) return null;
  const { sms, day, time, toAt } = lose;
  // Without a message, what was left had only been typed in, and that was at another moment.
  return { sms, day, time, toAt, left: own.length ? win.left ?? lose.left : lose.left, toLeft: win.toLeft ?? lose.toLeft } as Partial<Txn>;
}

const sameHistory = (a: Rec, b: Rec): boolean =>
  same(a, b) && (a.past ?? []).length === (b.past ?? []).length && (a.past ?? []).every((p, i) => same(p, b.past![i]!));

function join(a: Rec, b: Rec): Rec {
  if (sameHistory(a, b)) return a;
  const [win, lose] = staysFirst(a, b) <= 0 ? [a, b] : [b, a];
  // There is nothing in it to be kept, and with an earlier version the other one would look as if somebody had changed it.
  if (untouched(lose)) return win;
  const past = pastOf(win, ...(win.past ?? []), ...(lose.past ?? []), asPast(lose));
  const joined = past.length ? { ...win, past } : win;
  const told = toldTo(win, lose);
  return told ? touch(joined, told, win.by, 0) : joined;
}

type Records = Map<string, Rec>;

/**
 * The messages of a bank were moved to another account on one device, while the other one went on writing them into the old one. They go
 * along, unless the device that moved the sender knows them there, or another sender still tells about that account.
 */
function follow(records: Records, mine: readonly Rec[], theirs: readonly Rec[]): void {
  const [own, other] = [mine, theirs].map((list) => new Map(list.map((r) => [r.id, r]))) as [Records, Records];
  const all = [...records.values()];
  for (const feed of all) {
    const [a, b] = [own.get(feed.id), other.get(feed.id)];
    if (feed.type !== 'feed' || a?.type !== 'feed' || b?.type !== 'feed' || a.accountId === b.accountId) continue;
    const to = feed.accountId;
    const [from, knows] = a.accountId === to ? [b.accountId, own] : [a.accountId, other];
    if (all.some((f) => f.type === 'feed' && !f.deleted && f.accountId === from)) continue;
    for (const t of [...records.values()]) {
      if (t.type !== 'txn' || !(t.sms?.length || HIDDEN.test(t.id))) continue;
      const there = knows.get(t.id);
      if (there?.type === 'txn' && there.accountId !== to && there.toId !== to) continue;
      const patch = t.accountId === from && t.toId !== to ? { accountId: to } : t.toId === from && t.accountId !== to ? { toId: to } : null;
      if (patch) records.set(t.id, touch(t, patch, feed.by, t.updatedAt + 1));
    }
  }
}

/** What a device knew before: its items, and what it made of which message. */
function knownTo(list: readonly Rec[]): { has: (t: Txn) => boolean; hasSeen: (told: Txn) => boolean } {
  const ids = new Set(list.map((r) => r.id));
  const seen = new Set(list.flatMap((r) => (r.type === 'txn' ? (r.sms ?? []).map((key) => `${r.kind} ${key}`) : [])));
  return { has: (t) => ids.has(t.id), hasSeen: (told) => told.sms!.every((key) => seen.has(`${told.kind} ${key}`)) };
}

/** One purchase that each device knows in its own way is not two. */
function unite(records: Records, mine: readonly Rec[], theirs: readonly Rec[]): void {
  const both = [knownTo(mine), knownTo(theirs)];
  const strangers = (byHand: Txn, told: Txn): boolean => {
    const [one, other] = both.filter((d) => d.has(byHand));
    return !other && !one!.hasSeen(told);
  };
  for (const { stay, go } of sameThings([...records.values()].filter((r) => r.type === 'txn'), strangers)) {
    const [last] = [...stay.map(([t]) => t), ...go].sort(newestFirst) as [Rec];
    // The same stamp on both devices, because both make the same of it.
    const at = last.updatedAt + 1;
    for (const [t, patch] of stay) records.set(t.id, touch(t, patch, last.by, at));
    // The message belongs to another one now.
    for (const t of go) records.set(t.id, touch(t, { deleted: true, sms: undefined }, last.by, at));
  }
}

/** What was thrown away on one device while the other one went on using it comes back, and so do people who were on the list of only one. */
function bringBack(records: Records): void {
  const live = [...records.values()].filter((r) => !r.deleted);
  const back = <R extends Rec>(r: R, patch: Partial<R>): void => void records.set(r.id, touch(r, patch, r.by, 0));
  const people = new Map<string, Set<string>>();
  for (const r of live) {
    if (r.type !== 'txn' && r.type !== 'feed') continue;
    const shared = r.type === 'txn' ? r.shared : undefined;
    for (const id of [r.accountId, r.type === 'txn' ? r.toId : undefined, shared?.group]) {
      const used = id ? records.get(id) : undefined;
      if (used?.deleted) back(used, { deleted: undefined });
    }
    if (shared) people.set(shared.group, new Set([...(people.get(shared.group) ?? []), ...Object.keys(shared.paid), ...Object.keys(shared.parts)]));
  }
  for (const [id, needed] of people) {
    const group = records.get(id);
    if (group?.type !== 'group') continue;
    for (const p of group.people) needed.delete(p.id);
    const lost = (group.past ?? []).flatMap((p) => (p.people ?? []) as Person[]).filter((p) => needed.delete(p.id));
    if (lost.length) back(group, { people: [...group.people, ...lost] });
  }
}

export interface Merged { records: Rec[]; added: number; changed: number }

/**
 * Joins two copies of the data. For each record the newer version stays. After that it is put right what does not fit together,
 * because neither device knew what the other one did. Both devices end up with the same result.
 */
export function merge(mine: readonly Rec[], theirs: readonly Rec[]): Merged {
  const own = new Map(mine.map((r) => [r.id, r]));
  const records: Records = new Map(own);
  for (const r of theirs) {
    const known = own.get(r.id);
    records.set(r.id, known ? join(known, r) : r);
  }
  follow(records, mine, theirs);
  unite(records, mine, theirs);
  bringBack(records);
  for (const t of settle(records.values())) records.set(t.id, t);

  let added = 0;
  let changed = 0;
  for (const r of records.values()) {
    const known = own.get(r.id);
    if (!known) added += r.deleted ? 0 : 1;
    else if (known !== r && !same(known, r) && !untouched(r)) changed++;
  }
  return { records: [...records.values()], added, changed };
}

/** Text that is equal for equal data, whatever the order of its keys. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/** Six digits that two devices show alike exactly when they hold the same data. */
export async function checkCode(records: readonly Rec[]): Promise<string> {
  const live = records
    .filter((r) => !r.deleted)
    .map(({ past: _past, updatedAt: _at, by: _by, ...content }) => content)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(live)));
  return String(new DataView(hash).getUint32(0) % 1_000_000).padStart(6, '0');
}
