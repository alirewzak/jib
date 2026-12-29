import { CASH_ID, DEFAULT_CATEGORIES, type Past, type Rec } from './model.ts';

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

const DEFAULTS: ReadonlySet<string> = new Set(DEFAULT_CATEGORIES.map((c) => c.id));

/** What the app itself put there on the first day, as long as nobody changed it. */
const untouched = (r: Rec): boolean =>
  !r.past && !r.deleted && (r.type === 'category' ? DEFAULTS.has(r.id) : r.type === 'account' && r.id === CASH_ID && r.opening === 0);

/**
 * Which version stays comes first. What somebody did comes before what the app did, or starting again would undo all of it. Cash
 * that nobody counted begins with the first of two starts, because what was paid from it counts from then on.
 */
function staysFirst(a: Rec, b: Rec): number {
  const byApp = untouched(a);
  if (byApp !== untouched(b)) return byApp ? 1 : -1;
  const [x, y] = byApp && a.type === 'account' && b.type === 'account' ? [a.openedAt, b.openedAt] : ['', ''];
  return x < y ? -1 : x > y ? 1 : newestFirst(a, b);
}

function join(a: Rec, b: Rec): Rec {
  const [win, lose] = staysFirst(a, b) <= 0 ? [a, b] : [b, a];
  // There is nothing in it to be kept, and with an earlier version the other one would look as if somebody had changed it.
  if (untouched(lose)) return win;
  const past = pastOf(win, ...(win.past ?? []), ...(lose.past ?? []), asPast(lose));
  return past.length ? { ...win, past } : win;
}

export interface Merged { records: Rec[]; added: number; changed: number }

/** Joins two copies of the data. For each record the newer version stays, so both devices end up with the same result. */
export function merge(mine: readonly Rec[], theirs: readonly Rec[]): Merged {
  const result = new Map(mine.map((r) => [r.id, r]));
  let added = 0;
  let changed = 0;
  for (const r of theirs) {
    const own = result.get(r.id);
    const joined = own ? join(own, r) : r;
    if (!own) added += r.deleted ? 0 : 1;
    else if (!same(own, joined) && !untouched(joined)) changed++;
    result.set(r.id, joined);
  }
  return { records: [...result.values()], added, changed };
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
